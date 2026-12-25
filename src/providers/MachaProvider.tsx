import * as Crypto from 'expo-crypto';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { connectionKindOf, setConnectionKind } from '../playback/quality';
import { ClusterCatalogueApi } from '../api/catalogue';
import {
  CatalogueShardCache,
  ClusterEndpointRouter,
  DEFAULT_LIBRARY_SORT,
  LIBRARY_SORTS,
  orderMedia,
  orderMediaInSlices,
  ContinueWatchingStore,
  EndpointBandwidth,
  EndpointHealthMonitor,
  EndpointRegistry,
  MachaMediaListApi,
  PlaybackQueueStore,
  TimeSlices,
  bootstrapEndpoints,
  configureMachaHost,
  subscribeConnectionState,
  type CatalogueKind,
  type CatalogueListApi,
  type SessionIdentityChange,
  type TitleArticles,
} from '@machafoundation/core';
import { MediaApi } from '../api/media';
import { ClusterUsersApi, type CurrentSession } from '../api/users';
import { describeAccount, type AccountDisplay } from '../account/marker';
import { describeMediaAccess, mayRequestMedia, type MediaAccess } from '../account/access';
import { describeProblems, type Problem } from '../state/problems';
import { ClusterPlaybackApi } from '../api/playback';
import { ClusterStatusRouter } from '../api/status';
import { SessionManager, type AuthenticatedFetch, type SessionCredentials } from '../api/session';
import {
  getClientId,
  getConfiguredEndpoints,
  getDiscoveredEndpoints,
  recoverClientId,
  setConfiguredEndpoints,
  setDiscoveredEndpoints,
} from '../state/connection';
import { DownloadStore } from '../state/downloads';
import { Connectivity } from '../state/connectivity';
import { OfflineLibrary } from '../api/offlineLibrary';
import { TitleArticlesSource } from '../api/titleArticles';
import { slowLists } from '../api/slowLists';
import {
  filterLoop,
  LagMonitor,
  probeLists,
  probeRawLists,
  probeWholeLists,
  type PauseKind,
  type ProbeHost,
  type RawListStep,
  type ShardSource,
  type WholeListStep,
} from '../bench/listProbe';
import { DownloadManager } from '../downloads/DownloadManager';
import { MusicLibraryStore, PlaylistStore } from '@machafoundation/core';
import type { MediaSummary } from '../types';

import { clientStore } from '../state/storage';
import { secureStorage } from '../state/secureStorage';
import { reclaimOrphans, SessionLedger } from '../playback/sessionLedger';

// Core's host seam. `clientStore` is a synchronous `StorageLike` over an
// AsyncStorage cache hydrated at startup.
configureMachaHost({
  storage: clientStore,
  // Session token lives here, not in plaintext `storage`.
  secureStorage,
  now: Date.now,
  uuid: () => Crypto.randomUUID(),
});

// Plaintext session tokens under these keys are deleted, not migrated: a copy
// would be one more path handling the secret, and the cost is one login.
clientStore.removeItem('macha.session.v1');
clientStore.removeItem('macha-session');

// Module-scoped: playback services are rebuilt per connection generation, and
// the ledger's once-only orphan snapshot must outlive them.
const sessionLedger = new SessionLedger(clientStore);

/**
 * A test build's stand-in for the cluster's lists: core's fake catalogue of
 * EXPO_PUBLIC_MACHA_FAKE_CATALOGUE titles of each kind in
 * EXPO_PUBLIC_MACHA_FAKE_KINDS (comma-separated, default films only), each
 * page answered EXPO_PUBLIC_MACHA_FAKE_DELAY_MS late. Unset in a release, so
 * the fake is never loaded.
 */
function fakeLists(): CatalogueListApi | undefined {
  const count = Number(process.env.EXPO_PUBLIC_MACHA_FAKE_CATALOGUE ?? 0);
  if (!count) return undefined;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { FakeCatalogueLists } = require('@machafoundation/core/testing') as typeof import('@machafoundation/core/testing');
  const kinds = (process.env.EXPO_PUBLIC_MACHA_FAKE_KINDS ?? 'movie').split(',') as CatalogueKind[];
  return slowLists(new FakeCatalogueLists(count, kinds), Number(process.env.EXPO_PUBLIC_MACHA_FAKE_DELAY_MS ?? 0));
}

/** Core's stores that belong to the signed-in account, not the device. */
interface AccountStores {
  continueWatching: ContinueWatchingStore;
  queue: PlaybackQueueStore;
  playlists: PlaylistStore;
  musicLibrary: MusicLibraryStore;
}

export interface MachaServices extends AccountStores {
  registry: EndpointRegistry;
  auth: AuthenticatedFetch;
  media: MediaApi;
  playback: ClusterPlaybackApi;
  status: ClusterStatusRouter;
  users: ClusterUsersApi;
  downloads: DownloadStore;
  downloadManager: DownloadManager;
  connectivity: Connectivity;
  clientId: string;
  /** The server's leading title words, for ordering and search; asked at each use. */
  articles: () => TitleArticles;
  /** Sorted pages of the library, for lists too long to load whole. */
  lists: MachaMediaListApi;
  /** The one budget for long list work, such as sorting a whole list. */
  slices: TimeSlices;
}

/** Who the current token belongs to, and whether the cluster actually said. */
export interface AccountState {
  session?: CurrentSession;
  known: boolean;
  /** Core's `lastIdentityChange` at the same read, so a named account replaced by an anonymous session can be told. */
  identityChange?: SessionIdentityChange;
}

interface MachaContextValue extends MachaServices {
  account: AccountState;
  /** Whether the cluster will serve media to us. Only `denied` may gate anything; see `account/access.ts`. */
  access: MediaAccess;
  /** Root causes standing between this device and the cluster's media; empty when nothing is wrong. */
  problems: Problem[];
  /** Re-reads the whoami. Call after anything that changes the session. */
  refreshAccount(): void;
  /** Exchanges credentials for a session belonging to that account. Rejects on a refusal. */
  signIn(credentials: SessionCredentials): Promise<void>;
  /**
   * Revokes this session cluster-wide and takes an anonymous one. The local
   * sign-out always happens; a rejection means the revoke was not delivered and
   * the token stays live elsewhere until it expires.
   */
  signOut(): Promise<void>;
  /** True once persisted client state has been read; nothing renders before this. */
  hydrated: boolean;
  endpoints: string[];
  /** Replaces the configured bootstrap seeds and restarts the session lifecycle. */
  configure(endpoints: readonly string[]): void;
  /** Bumped whenever services are rebuilt, so screens can re-run their loads. */
  generation: number;
}

/** Test builds that log the main thread's stalls and launch marks. */
const LAG_LOG = process.env.EXPO_PUBLIC_MACHA_LAG_LOG === '1';
/**
 * The longest a list slice waits for the phone to be idle. Long enough that
 * scrolling and touches, a frame or two each, come first; short enough that a
 * sort on a busy phone still moves several times a second. A first value, to
 * measure on the A85 against the 50,000-title fake.
 */
const SLICE_IDLE_TIMEOUT_MS = 100;

const MachaContext = createContext<MachaContextValue | undefined>(undefined);

/**
 * What a card draws from, apart from the rest of the provider's state. Every
 * card reading the whole context re-rendered on each change of endpoints,
 * account, access or problems, which `memo` on the card could not stop.
 */
export interface CardServices {
  media: MediaApi;
  downloads: DownloadStore;
  downloadManager: DownloadManager;
}

const CardServicesContext = createContext<CardServices | undefined>(undefined);
const AuthHeadersContext = createContext<Record<string, string> | undefined>(undefined);

export function useCardServices(): CardServices {
  const value = useContext(CardServicesContext);
  if (!value) throw new Error('useCardServices must be used inside <MachaProvider>.');
  return value;
}

export function useMacha(): MachaContextValue {
  const value = useContext(MachaContext);
  if (!value) throw new Error('useMacha must be used inside <MachaProvider>.');
  return value;
}

export function MachaProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(clientStore.isHydrated);
  const [endpoints, setEndpoints] = useState<string[]>([]);
  const [clientId, setClientId] = useState('');
  const [generation, setGeneration] = useState(0);

  /**
   * The endpoint registry with a throughput store attached; without one,
   * `recordTransferByUrl` is a silent no-op. (Core's `createMachaServices` does
   * this, but this client builds its services by hand.)
   *
   * The client id is a function resolved at write time and gated on
   * `isHydrated`: `getClientId()` mints when the key looks absent, so calling it
   * before hydration would mint a fresh identity every launch. Core's
   * `restore()` waits until the id is defined.
   */
  const registry = useMemo(() => {
    const created = new EndpointRegistry([]);
    created.attachBandwidth(
      new EndpointBandwidth(() => (clientStore.isHydrated ? getClientId() : undefined)),
    );
    return created;
  }, []);
  const router = useMemo(() => new ClusterEndpointRouter(registry), [registry]);
  // A ref, so learning our access does not rebuild every service.
  const accessRef = useRef<MediaAccess>({ kind: 'unknown' });
  const [networkDown, setNetworkDown] = useState(false);
  // Kept so a returning radio can force a health cycle at once.
  const monitorRef = useRef<EndpointHealthMonitor | undefined>(undefined);
  const sessions = useMemo(() => new SessionManager(), []);
  // App-wide, outliving service rebuilds.
  const connectivity = useMemo(() => new Connectivity(), []);
  // One budget for all long work, so the thread that draws is never held.
  // Each slice gives way through an idle callback: touches, timers and React's
  // work run first, and unlike a timer it does not wait for the next frame
  // (on the A85 a typed find took 100 ms this way and 300 ms by timer, with
  // no frame worse while scrolling). The timeout keeps the work going while
  // the phone stays busy: law 2 forbids background work waiting for quiet.
  const fake = useMemo(fakeLists, []);
  const slices = useMemo(
    () =>
      new TimeSlices(
        () => performance.now(),
        () => new Promise<void>((resolve) => { requestIdleCallback(() => resolve(), { timeout: SLICE_IDLE_TIMEOUT_MS }); }),
      ),
    [],
  );
  /** Set when a session is started; the first readiness after it reloads every screen. */
  const awaitingSession = useRef(false);
  /** Sessions a previous process left open, waiting for a seeded registry. */
  const orphansRef = useRef<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void clientStore.hydrate().then(() => {
      if (cancelled) return;
      // Before any session can exist, so none of this process's are included.
      // A remount in the same process gets none.
      orphansRef.current = sessionLedger.takeOrphans();
      recoverClientId();
      setClientId(getClientId());
      setEndpoints(getConfiguredEndpoints());
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Seed the registry with configured endpoints plus whatever this client
  // reached last time, then (re)start the anonymous session lifecycle.
  useEffect(() => {
    if (!hydrated) return;
    const seedStarted = performance.now();
    registry.replace(bootstrapEndpoints(endpoints, 'bootstrap'));
    // Replaces the discovered set wholesale (keeping others), so a node that
    // left the cluster disappears.
    registry.applyAdvertisement(getDiscoveredEndpoints().map((baseUrl) => ({ apiBaseUrls: [baseUrl] })));
    if (endpoints.length > 0) {
      // Screens reload once the session is ready (below): a load before
      // then can only be answered from the downloads.
      awaitingSession.current = true;
      const startCalled = performance.now();
      sessions.start(registry);
      if (LAG_LOG) {
        const now = performance.now();
        console.log(`macha-probe mark seed ms=${(startCalled - seedStarted).toFixed(1)} session-start ms=${(now - startCalled).toFixed(1)} at=${Math.round(seedStarted)}`);
      }
    } else {
      sessions.stop();
      // No session will come, so reload now, onto the downloads.
      setGeneration((value) => value + 1);
    }
    return () => sessions.stop();
  }, [hydrated, endpoints, registry, router, sessions]);

  // Every screen reloads when a started session first becomes ready (core
  // clears readiness in `start()`, without telling subscribers). This is the
  // one reload that reaches the catalogue on launch; before it there were
  // three, two of them answered from the downloads.
  useEffect(
    () =>
      sessions.subscribe(() => {
        if (LAG_LOG) console.log(`macha-probe mark session-notify ready=${sessions.isReady} at=${Math.round(performance.now())}`);
        if (!awaitingSession.current || !sessions.isReady) return;
        awaitingSession.current = false;
        setGeneration((value) => value + 1);
      }),
    [sessions],
  );

  const { services, titleArticles } = useMemo(() => {
    const buildStarted = performance.now();
    const auth = sessions;
    const catalogue = new ClusterCatalogueApi(router, auth);
    const playbackApi = new ClusterPlaybackApi(router, auth, sessionLedger);
    const downloads = new DownloadStore(clientId || 'anonymous');
    const shards = new CatalogueShardCache(catalogue, slices);
    const articles = new TitleArticlesSource(shards, clientStore, `macha.title-articles.${clientId || 'anonymous'}`);
    const mediaApi = new MediaApi(catalogue, slices, articles.current, new OfflineLibrary(downloads, articles.current), connectivity, () =>
      mayRequestMedia(accessRef.current),
    );
    const built: Omit<MachaServices, keyof AccountStores> = {
      registry,
      auth,
      media: mediaApi,
      playback: playbackApi,
      status: new ClusterStatusRouter(router, auth),
      users: new ClusterUsersApi(router, auth),
      downloads,
      downloadManager: new DownloadManager(downloads, playbackApi, mediaApi, registry),
      connectivity,
      clientId,
      articles: articles.current,
      lists: new MachaMediaListApi(fake ?? catalogue),
      slices,
    };
    if (LAG_LOG) console.log(`macha-probe mark services-built ms=${(performance.now() - buildStarted).toFixed(1)} at=${Math.round(buildStarted)}`);
    return { services: built, titleArticles: articles };
    // `generation` is deliberate: reconfiguring must hand screens fresh services.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, router, sessions, connectivity, slices, fake, clientId, generation]);

  // A test build on the fake catalogue times the list work on the device and
  // writes it to the log: the longest JavaScript task of every two seconds,
  // and once, a minute in, after a screen measurement has finished, the probe.
  useEffect(() => {
    if (!fake) return;
    const host: ProbeHost = {
      now: () => performance.now(),
      tick: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
      log: (line) => console.log(line),
    };
    // Two, so the reports do not reset what a probe step is measuring.
    const lag = new LagMonitor(host);
    const probeLag = new LagMonitor(host);
    lag.start();
    probeLag.start();
    // Two ways to pause a slice. A timer waits for the next frame on React
    // Native; an idle callback runs once the scheduler has nothing more urgent.
    const timeout: PauseKind = { name: 'timeout', pause: host.tick };
    const idle: PauseKind = {
      name: 'idle',
      pause: () => new Promise<void>((resolve) => { requestIdleCallback(() => resolve(), { timeout: SLICE_IDLE_TIMEOUT_MS }); }),
    };
    const cache = (source: ShardSource, pause: () => Promise<void>) =>
      new CatalogueShardCache(source, new TimeSlices(host.now, pause));
    const failed = (error: unknown) => host.log(`macha-probe failed ${String(error)}`);
    // The probe a minute in; then the typed find on a loop, each kind for 15 s,
    // while the grid is scrolled.
    const timers = [
      setTimeout(() => probeLists(fake, cache, [timeout, idle], probeLag, host).catch(failed), 60_000),
      setTimeout(() => filterLoop(fake, cache, timeout, 15_000, probeLag, host).catch(failed), 100_000),
      setTimeout(() => filterLoop(fake, cache, idle, 15_000, probeLag, host).catch(failed), 130_000),
    ];
    const report = setInterval(() => host.log(`macha-probe lag longest-task-ms=${lag.take()}`), 2000);
    return () => {
      timers.forEach(clearTimeout);
      clearInterval(report);
      lag.stop();
      probeLag.stop();
    };
  }, [fake]);

  // A test build against a real cluster logs the longest JavaScript task of
  // every half second, so a lock-up can be placed against what was on screen.
  useEffect(() => {
    if (fake || process.env.EXPO_PUBLIC_MACHA_LAG_LOG !== '1') return;
    const host: ProbeHost = {
      now: () => performance.now(),
      tick: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
      log: (line) => console.log(line),
    };
    const lag = new LagMonitor(host);
    const probeLag = new LagMonitor(host);
    lag.start();
    probeLag.start();
    // Each stall over 50 ms, logged as it ends, so logcat shows what ran in it.
    let watching = true;
    void (async () => {
      while (watching) {
        const before = host.now();
        await host.tick();
        const gap = host.now() - before;
        if (gap > 50) host.log(`macha-probe stall ms=${Math.round(gap)} from=${Math.round(before)}`);
      }
    })();
    const report = setInterval(() => lag.take(), 500);
    const sortOnce = (items: readonly unknown[]) =>
      orderMedia(items as readonly MediaSummary[], DEFAULT_LIBRARY_SORT, LIBRARY_SORTS, services.articles());
    const sortSliced = (items: readonly unknown[]) =>
      orderMediaInSlices(items as readonly MediaSummary[], DEFAULT_LIBRARY_SORT, LIBRARY_SORTS, services.articles(), services.slices);
    const steps: WholeListStep[] = (['movies', 'shows', 'albums', 'artists', 'tracks'] as const).map((name) => ({
      name,
      load: () => services.media[name](),
      sortOnce,
      sortSliced,
    }));
    // Straight from a node, for core to choose a page size.
    const probeRouter = new ClusterEndpointRouter(services.registry);
    const get = (path: string) =>
      probeRouter.request(async (endpoint) => {
        const response = await services.auth.fetch(`${endpoint.baseUrl}/api/v1/${path}`);
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
        return response;
      });
    const raw: RawListStep[] = [
      { name: 'movies', query: 'type=movie' },
      { name: 'tracks', query: 'type=track' },
    ];
    const failed = (error: unknown) => host.log(`macha-probe failed ${String(error)}`);
    const probe = setTimeout(() => {
      probeWholeLists(steps, probeLag, host)
        .then(() => probeRawLists(raw, [undefined, 100, 200, 500], get, probeLag, host))
        .catch(failed);
    }, 40_000);
    return () => {
      watching = false;
      clearTimeout(probe);
      clearInterval(report);
      lag.stop();
      probeLag.stop();
    };
  }, [fake, services]);

  useEffect(() => {
    if (process.env.EXPO_PUBLIC_MACHA_LAG_LOG === '1') console.log(`macha-probe mark hydrated=${hydrated} generation=${generation} at=${Math.round(performance.now())}`);
  }, [hydrated, generation]);

  // Learn the server's title words once a session can ask; until then the
  // saved list serves.
  useEffect(() => {
    let learned = false;
    const learn = () => {
      if (learned || !sessions.isReady) return;
      learned = true;
      void titleArticles.learn();
    };
    learn();
    return sessions.subscribe(learn);
  }, [sessions, titleArticles]);

  /**
   * The account the per-account stores are keyed by; undefined is none. Read
   * only once core is ready, so a restart of the lifecycle keeps the last answer.
   */
  const [username, setUsername] = useState<string>();
  useEffect(() => {
    const read = () => {
      if (sessions.isReady) setUsername(sessions.username);
    };
    read();
    return sessions.subscribe(read);
  }, [sessions]);

  // Apart from `services`, so a sign-in does not rebuild the download manager.
  const accountStores = useMemo<AccountStores>(() => {
    const client = clientId || 'anonymous';
    const buildStarted = performance.now();
    const stores = {
      continueWatching: new ContinueWatchingStore(client, username),
      queue: new PlaybackQueueStore(client, username),
      playlists: new PlaylistStore(client, username),
      // Unix time, not a duration clock: plays are ordered across launches.
      musicLibrary: new MusicLibraryStore(client, username, clientStore, Date.now),
    };
    if (LAG_LOG) console.log(`macha-probe mark account-stores-built ms=${(performance.now() - buildStarted).toFixed(1)} at=${Math.round(buildStarted)}`);
    return stores;
    // `generation` for the same reason as above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, username, generation]);

  // Close sessions a killed process left open, once the registry is seeded (core
  // finds each session's node from its id, so the node must be registered).
  // Otherwise each holds a transcode slot for thirty minutes.
  useEffect(() => {
    if (generation === 0 || orphansRef.current.length === 0) return;
    const orphans = orphansRef.current;
    orphansRef.current = [];
    console.log('[macha] [playback] orphan-sessions-reclaim', { count: orphans.length });
    void reclaimOrphans(orphans, sessionLedger, (sessionId) => services.playback.stopById(sessionId));
  }, [generation, services]);

  // Going offline or back invalidates every screen's loads, like reconfiguring.
  useEffect(
    () => connectivity.subscribe(() => setGeneration((value) => value + 1)),
    [connectivity],
  );

  /**
   * Core's health monitor: discovers members and records the latency and
   * capacity that endpoint ranking runs on. Foreground only.
   */
  useEffect(() => {
    if (!hydrated || endpoints.length === 0) return;
    const monitorStarted = performance.now();
    const monitor = new EndpointHealthMonitor({
      registry,
      clusterStatusApi: services.status,
      auth: sessions,
    });
    monitorRef.current = monitor;

    // Discovered bases are persisted as a startup hint, only when the set changes
    // (the registry notifies on every health change).
    let lastPersisted = '';
    const persist = registry.subscribe(() => {
      const discovered = registry
        .snapshot()
        .map(({ endpoint }) => endpoint)
        .filter((endpoint) => endpoint.source === 'discovered')
        .map((endpoint) => endpoint.baseUrl);
      const key = discovered.join('\n');
      if (key === lastPersisted) return;
      lastPersisted = key;
      setDiscoveredEndpoints(discovered);
    });

    const apply = (state: AppStateStatus) => {
      if (state === 'active') monitor.start();
      else monitor.stop();
    };
    apply(AppState.currentState);
    const subscription = AppState.addEventListener('change', apply);
    if (LAG_LOG) console.log(`macha-probe mark monitor-start ms=${(performance.now() - monitorStarted).toFixed(1)} at=${Math.round(monitorStarted)}`);

    return () => {
      subscription.remove();
      persist();
      monitor.stop();
      if (monitorRef.current === monitor) monitorRef.current = undefined;
    };
  }, [hydrated, endpoints, registry, services, sessions]);

  /**
   * Reachability is core's verdict, mirrored rather than re-decided. (Probing
   * `/api/v1/status` instead would need `view_status`.)
   */
  useEffect(
    () =>
      subscribeConnectionState((event) => {
        if (event.type === 'reachable') connectivity.reportReachable();
        else connectivity.reportUnreachable();
      }),
    [connectivity],
  );

  /**
   * The device's radio, which core cannot see. Not a reachability verdict: it
   * lets the problem list report "no network" at once, and re-probes the moment
   * the radio returns. `isInternetReachable` is ignored because a LAN without
   * internet is a fine home for a cluster.
   */
  useEffect(
    () =>
      NetInfo.addEventListener((state) => {
        // Mobile data has its own ceiling on automatic play; see `playback/quality.ts`.
        setConnectionKind(connectionKindOf(state.type));
        const down = state.isConnected === false;
        setNetworkDown(down);
        if (down) return;
        // `probeNow` joins a running cycle and leaves a backgrounded monitor stopped,
        // which `stop()`/`start()` would not.
        void monitorRef.current?.probeNow().catch(() => undefined);
      }),
    [],
  );

  const configure = useCallback((nextEndpoints: readonly string[]) => {
    const normalized = setConfiguredEndpoints(nextEndpoints);
    setDiscoveredEndpoints([]);
    setEndpoints(normalized);
  }, []);

  const [account, setAccount] = useState<AccountState>({ known: false });
  const [accountAttempt, setAccountAttempt] = useState(0);
  const refreshAccount = useCallback(() => setAccountAttempt((value) => value + 1), []);

  /**
   * Who the current token belongs to, re-read on every token change: core
   * answers a 401 by re-minting anonymously, so a signed-in viewer can be
   * downgraded silently. `known` is separate because "the cluster did not say"
   * must never render as "nobody is signed in".
   */
  useEffect(() => {
    if (!hydrated || endpoints.length === 0) {
      // Keep the same object when already clear, or this effect retriggers itself.
      setAccount((current) => (current.known || current.session ? { known: false } : current));
      return;
    }
    const controller = new AbortController();
    const read = () => {
      services.users.currentSession(controller.signal).then(
        (session) => {
          if (!controller.signal.aborted) setAccount({ session, known: true, identityChange: sessions.lastIdentityChange });
        },
        () => {
          // Too old to answer or unreachable: identity is unknown.
          if (!controller.signal.aborted) setAccount({ known: false });
        },
      );
    };
    read();
    const unsubscribe = sessions.subscribe(read);
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, [hydrated, endpoints, services, sessions, accountAttempt]);

  /**
   * The session lifecycle as three separate facts. `settled` is core's
   * `isReady` (minted or gave up); before it nothing else is evidence. Only `mintRefused` means a node said no.
   */
  const [sessionFacts, setSessionFacts] = useState({ settled: false, hasToken: false, mintRefused: false });

  useEffect(() => {
    if (!hydrated || endpoints.length === 0) {
      setSessionFacts((current) =>
        current.settled || current.hasToken || current.mintRefused
          ? { settled: false, hasToken: false, mintRefused: false }
          : current,
      );
      return;
    }
    let cancelled = false;
    const read = () => {
      // `authorization()` waits on an in-flight mint, so this does not race it.
      void sessions.authorization().then((authorization) => {
        if (cancelled) return;
        const settled = sessions.isReady;
        const hasToken = authorization !== undefined;
        // Only `refused` may offer a login; `unreachable` is the away-from-home
        // case and must stay quiet and serve downloads. Core clears it on success.
        const mintRefused = sessions.lastMintFailure?.reason === 'refused';
        setSessionFacts((current) =>
          current.settled === settled && current.hasToken === hasToken && current.mintRefused === mintRefused
            ? current
            : { settled, hasToken, mintRefused },
        );
      });
    };
    read();
    const unsubscribe = sessions.subscribe(read);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [hydrated, endpoints, sessions, generation]);

  const access = useMemo(
    () => describeMediaAccess({ ...sessionFacts, session: account.session, known: account.known }),
    [sessionFacts, account],
  );
  accessRef.current = access;

  const [clusterUnreachable, setClusterUnreachable] = useState(connectivity.isOffline);
  useEffect(
    () => connectivity.subscribe(() => setClusterUnreachable(connectivity.isOffline)),
    [connectivity],
  );

  const problems = useMemo(
    () =>
      describeProblems({
        endpointsConfigured: endpoints.length > 0,
        networkDown,
        // Otherwise a restatement of `networkDown`.
        clusterUnreachable: clusterUnreachable && !networkDown,
        access,
      }),
    [endpoints, networkDown, clusterUnreachable, access],
  );

  /**
   * A change in whether the cluster may be asked re-runs every screen's load.
   * Access is learned after the first (optimistic) load, so a refused viewer's
   * failed load would otherwise stick even though `MediaApi` could now serve
   * the local library. `unknown` to `granted` changes nothing, so it does not
   * reload: the session-ready reload has already asked.
   */
  const mayRequest = mayRequestMedia(access);
  const lastMayRequest = useRef(mayRequest);
  useEffect(() => {
    if (lastMayRequest.current === mayRequest) return;
    lastMayRequest.current = mayRequest;
    setGeneration((value) => value + 1);
  }, [mayRequest]);

  const signIn = useCallback(
    async (credentials: SessionCredentials) => {
      await sessions.signIn(credentials);
      refreshAccount();
    },
    [refreshAccount, sessions],
  );

  const signOut = useCallback(async () => {
    // Core forgets the token locally, then revokes it, throwing if that fails.
    // Do not also call `users.logout()`.
    try {
      await sessions.signOut();
    } finally {
      refreshAccount();
    }
  }, [refreshAccount, sessions]);

  const value = useMemo<MachaContextValue>(
    () => ({ ...services, ...accountStores, hydrated, endpoints, configure, generation, account, access, problems, refreshAccount, signIn, signOut }),
    [services, accountStores, hydrated, endpoints, configure, generation, account, access, problems, refreshAccount, signIn, signOut],
  );

  const cardServices = useMemo<CardServices>(
    () => ({ media: services.media, downloads: services.downloads, downloadManager: services.downloadManager }),
    [services],
  );
  const authHeaders = useSessionAuthHeaders(sessions);

  return (
    <MachaContext.Provider value={value}>
      <CardServicesContext.Provider value={cardServices}>
        <AuthHeadersContext.Provider value={authHeaders}>{children}</AuthHeadersContext.Provider>
      </CardServicesContext.Provider>
    </MachaContext.Provider>
  );
}

/** The session's auth headers, read once for the whole app and replaced with the token. */
function useSessionAuthHeaders(sessions: SessionManager): Record<string, string> | undefined {
  const [authorization, setAuthorization] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    // Waits on an in-flight mint, so a cold-start view does not load unauthenticated.
    const refresh = () => {
      void sessions.authorization().then((value) => {
        if (!cancelled) setAuthorization(value);
      });
    };
    refresh();
    const unsubscribe = sessions.subscribe(refresh);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [sessions]);

  // Core returns the whole header value. Never put the token in a query string.
  return useMemo(() => (authorization ? { Authorization: authorization } : undefined), [authorization]);
}

/**
 * Auth headers for image or media requests to a node's own object URLs (signed
 * capability URLs need none). Re-renders only when the token is replaced.
 */
export function useAuthHeaders(): Record<string, string> | undefined {
  return useContext(AuthHeadersContext);
}

/** The account marker's view of the session; `display` is the four-state reading. */
export function useAccount(): { display: AccountDisplay; session?: CurrentSession; known: boolean; refresh(): void } {
  const { account, access, refreshAccount } = useMacha();
  const display = useMemo(() => describeAccount(account, access), [account, access]);
  return { display, session: account.session, known: account.known, refresh: refreshAccount };
}

/** Whether the cluster will serve media, and why not. `unknown` is not a refusal; never block on it. */
export function useMediaAccess(): MediaAccess {
  return useMacha().access;
}

/** Everything standing between this device and the cluster's media: the one list every view reads. */
export function useProblems(): Problem[] {
  return useMacha().problems;
}

/** Subscribes to the app-wide reachability state. */
export function useConnectivity(): { offline: boolean } {
  const { connectivity } = useMacha();
  const [offline, setOffline] = useState(connectivity.isOffline);
  useEffect(() => connectivity.subscribe(() => setOffline(connectivity.isOffline)), [connectivity]);
  return { offline };
}
