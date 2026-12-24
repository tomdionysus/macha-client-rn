import type { CatalogueListApi, CatalogueShardCache } from '@machafoundation/core';

/** What the probe needs from outside: a clock, a new task, and somewhere to write. */
export interface ProbeHost {
  now(): number;
  /** Resolves in a new task, after whatever is waiting has run. */
  tick(): Promise<void>;
  log(line: string): void;
}

export type ShardSource = Pick<CatalogueListApi, 'shards' | 'shard'>;

/**
 * The longest the JavaScript thread went without a turn, measured by how late
 * a chain of new tasks runs. It reads a little high (a timer's own minimum),
 * never low.
 */
export class LagMonitor {
  private running = false;
  private longest = 0;

  constructor(private readonly host: ProbeHost) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.loop();
  }

  stop(): void {
    this.running = false;
  }

  /** The longest gap since the last call, in ms. */
  take(): number {
    const longest = this.longest;
    this.longest = 0;
    return tenths(longest);
  }

  private async loop(): Promise<void> {
    while (this.running) {
      const before = this.host.now();
      await this.host.tick();
      this.longest = Math.max(this.longest, this.host.now() - before);
    }
  }
}

/** One way for a slice to give the thread back. */
export interface PauseKind {
  name: string;
  pause(): Promise<void>;
}

/**
 * A pause that counts itself and the longest slice between pauses: the time
 * from one pause resolving to the next being asked for.
 */
export class CountedPause {
  private count = 0;
  private longest = 0;
  private resumed: number;

  constructor(
    private readonly kind: PauseKind,
    private readonly now: () => number,
  ) {
    this.resumed = now();
  }

  readonly pause = async (): Promise<void> => {
    this.longest = Math.max(this.longest, this.now() - this.resumed);
    this.count += 1;
    await this.kind.pause();
    this.resumed = this.now();
  };

  /** Pauses and the longest slice since the last call. */
  take(): string {
    const line = `yields=${this.count} longest-slice-ms=${tenths(this.longest)}`;
    this.count = 0;
    this.longest = 0;
    this.resumed = this.now();
    return line;
  }
}

type CacheOver = (source: ShardSource, pause: () => Promise<void>) => CatalogueShardCache;

/** Every shard read once and held, so timings leave out the fake building them. */
async function heldSource(lists: CatalogueListApi): Promise<ShardSource> {
  const index = await lists.shards();
  const held = new Map<string, Awaited<ReturnType<CatalogueListApi['shard']>>>();
  // A shard with no id holds nothing and is never fetched.
  for (const ref of index.shards) if (ref.id !== null) held.set(ref.id, await lists.shard(ref.id));
  return { shards: async () => index, shard: async (id) => held.get(id)! };
}

/**
 * Times, on the device, what core cannot slice or has sliced: one shard's
 * `JSON.parse`, 10,000 collator comparisons, 50,000 clock reads, then for each
 * kind of pause, 100 empty pauses, a whole refresh and a typed find, each with
 * the longest gap the lag monitor saw and the longest slice. Written as
 * `macha-probe` lines.
 */
export async function probeLists(
  lists: CatalogueListApi,
  cache: CacheOver,
  kinds: PauseKind[],
  lag: LagMonitor,
  host: ProbeHost,
): Promise<void> {
  const timed = async <T>(name: string, counted: CountedPause, work: () => Promise<T>, detail: (result: T) => string) => {
    // Let the monitor record whatever ran before, so it is not charged here.
    await host.tick();
    await host.tick();
    lag.take();
    counted.take();
    const started = host.now();
    const result = await work();
    const ms = tenths(host.now() - started);
    host.log(`macha-probe ${name} ms=${ms} longest-task-ms=${lag.take()} ${counted.take()} ${detail(result)}`);
  };

  const source = await heldSource(lists);
  const index = await source.shards();
  const firstId = index.shards.find((ref) => ref.id !== null)?.id;
  if (!firstId) {
    host.log('macha-probe lists skipped: every shard is empty');
    return;
  }
  const first = await source.shard(firstId);

  const text = JSON.stringify(first);
  let started = host.now();
  const parsed = JSON.parse(text) as unknown[];
  host.log(`macha-probe shard-parse ms=${tenths(host.now() - started)} chars=${text.length} items=${parsed.length} shards=${index.shards.length}`);

  const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
  started = host.now();
  for (let i = 0; i < 10_000; i += 1) collator.compare('Meadow 12', 'Meadow 13');
  host.log(`macha-probe collator-10000 ms=${tenths(host.now() - started)}`);

  started = host.now();
  let last = 0;
  for (let i = 0; i < 50_000; i += 1) last = host.now();
  host.log(`macha-probe clock-50000 ms=${tenths(last - started)}`);

  for (const kind of kinds) {
    const counted = new CountedPause(kind, host.now);
    await timed(`pause-100 kind=${kind.name}`, counted, async () => {
      for (let i = 0; i < 100; i += 1) await counted.pause();
    }, () => '');
    const shards = cache(source, counted.pause);
    await timed(`refresh kind=${kind.name}`, counted, () => shards.refresh(), () => '');
    await timed(`find-typed kind=${kind.name}`, counted, () => shards.find('movie', 'mead'), (items) => `items=${items.length}`);
  }
}

/**
 * Runs the typed find over and over for `ms`, so the grid can be scrolled
 * while it works. Logs how many finds finished and the longest gap and slice.
 */
export async function filterLoop(
  lists: CatalogueListApi,
  cache: CacheOver,
  kind: PauseKind,
  ms: number,
  lag: LagMonitor,
  host: ProbeHost,
): Promise<void> {
  const source = await heldSource(lists);
  const counted = new CountedPause(kind, host.now);
  const shards = cache(source, counted.pause);
  await shards.refresh();
  host.log(`macha-probe filter-loop start kind=${kind.name}`);
  lag.take();
  counted.take();
  const started = host.now();
  let finds = 0;
  while (host.now() - started < ms) {
    await shards.find('movie', 'mead');
    finds += 1;
  }
  host.log(`macha-probe filter-loop kind=${kind.name} finds=${finds} ms=${tenths(host.now() - started)} longest-task-ms=${lag.take()} ${counted.take()}`);
}

/** One whole-list call, and the sort the screen runs over its answer, in one go and in slices. */
export interface WholeListStep {
  name: string;
  load(): Promise<readonly unknown[]>;
  sortOnce(items: readonly unknown[]): unknown;
  sortSliced(items: readonly unknown[]): Promise<unknown>;
}

/**
 * Times the whole-list path against a real cluster, one list at a time: the
 * call (whose longest task is core's parse, copy and summaries), the sort in
 * one go, the sort in slices with the longest task during it, and
 * `JSON.parse` alone over the answer's JSON. Written as `macha-probe` lines.
 */
export async function probeWholeLists(steps: WholeListStep[], lag: LagMonitor, host: ProbeHost): Promise<void> {
  const settle = async () => {
    // Let the monitor record whatever ran before, so it is not charged here.
    await host.tick();
    await host.tick();
    lag.take();
  };
  for (const step of steps) {
    await settle();
    let started = host.now();
    const items = await step.load();
    const loadMs = tenths(host.now() - started);
    const loadTask = await settledTake(lag, host);

    await settle();
    started = host.now();
    step.sortOnce(items);
    const sortMs = tenths(host.now() - started);

    await settle();
    started = host.now();
    await step.sortSliced(items);
    const slicedMs = tenths(host.now() - started);
    const slicedTask = await settledTake(lag, host);

    await settle();
    const text = JSON.stringify(items);
    started = host.now();
    JSON.parse(text);
    const parseMs = tenths(host.now() - started);

    host.log(
      `macha-probe whole ${step.name} items=${items.length} chars=${text.length} load-ms=${loadMs} ` +
        `load-longest-task-ms=${loadTask} sort-ms=${sortMs} sliced-sort-ms=${slicedMs} ` +
        `sliced-longest-task-ms=${slicedTask} parse-ms=${parseMs}`,
    );
  }
}

/**
 * The monitor's longest gap including the task that just finished: its tick
 * records a gap only once it runs, so two ticks are let through first.
 */
async function settledTake(lag: LagMonitor, host: ProbeHost): Promise<number> {
  await host.tick();
  await host.tick();
  return lag.take();
}

/** One catalogue list straight from a node, by whole answer or by pages. */
export interface RawListStep {
  name: string;
  /** Query string after `catalogue/items?`, without a cursor. */
  query: string;
}

/**
 * Times catalogue lists straight from a node with the session's fetch, with
 * no core mapping: for each list and page size, the raw characters, the
 * longest `JSON.parse` of one answer, wall time, pages, and the longest task
 * from the first request to the end. `get` takes a path under `/api/v1/`.
 */
export async function probeRawLists(
  steps: RawListStep[],
  limits: (number | undefined)[],
  get: (path: string) => Promise<Response>,
  lag: LagMonitor,
  host: ProbeHost,
): Promise<void> {
  for (const step of steps) {
    for (const limit of limits) {
      await host.tick();
      await host.tick();
      lag.take();
      const started = host.now();
      let cursor: string | undefined;
      let pages = 0;
      let chars = 0;
      let items = 0;
      let longestParse = 0;
      do {
        const query = `${step.query}${limit ? `&limit=${limit}` : ''}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
        const response = await get(`catalogue/items?${query}`);
        const text = await response.text();
        const parseStarted = host.now();
        const body = JSON.parse(text) as { items?: unknown[]; next_cursor?: string | null };
        longestParse = Math.max(longestParse, host.now() - parseStarted);
        pages += 1;
        chars += text.length;
        items += body.items?.length ?? 0;
        // A node that ignores `limit` answers whole once; never follow a cursor
        // without one.
        cursor = limit ? (body.next_cursor ?? undefined) : undefined;
      } while (cursor);
      const ms = tenths(host.now() - started);
      const task = await settledTake(lag, host);
      host.log(
        `macha-probe raw ${step.name} limit=${limit ?? 'none'} pages=${pages} items=${items} chars=${chars} ` +
          `ms=${ms} longest-parse-ms=${tenths(longestParse)} longest-task-ms=${task}`,
      );
    }
  }
}

function tenths(ms: number): number {
  return Math.round(ms * 10) / 10;
}
