import { DEFAULT_LIBRARY_SORT, LIBRARY_SORTS, orderMediaInSlices } from '@machafoundation/core';
import { useRouter } from 'expo-router';
import { albumLabel, playlistName } from '../../ui/labels';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { newestCatalogueFirst } from '../../api/media';
import { useAsync } from '../../hooks/useAsync';
import { useMacha } from '../../providers/MachaProvider';
import { usePlayback } from '../../providers/PlaybackProvider';
import { orderByIds } from '../../state/musicLibrary';
import type { MediaSummary } from '../../types';
import { AddToPlaylistSheet } from '../../ui/AddToPlaylistSheet';
import { DownloadButton } from '../../ui/DownloadButton';
import { Artwork } from '../../ui/Artwork';
import { AvailabilityBadge, UNAVAILABLE_OPACITY, useUnavailable } from '../../ui/AvailabilityBadge';
import { ChevronRightIcon, DownloadIcon, HeartFilledIcon, HeartIcon, PlusIcon, ShuffleIcon } from '../../ui/Icons';
import { PagedLibrary } from '../../ui/PagedLibrary';
import { HeaderButton, Screen } from '../../ui/Screen';
import { EmptyState, ErrorState, Loading } from '../../ui/Status';
import { Button, Segmented } from '../../ui/controls';
import { pluralize } from '../../ui/format';
import { useBottomChromeInset } from '../../ui/chrome';
import { usePlaylists, useMusicLibrary } from '../../hooks/usePlaylists';
import { colors, radius, space, type as typography, TOUCH_TARGET } from '../../ui/theme';

type MusicView = 'albums' | 'artists' | 'tracks' | 'playlists';
/** The library-depth cuts. All of these except "added" are local listening state. */
type TrackFilter = 'all' | 'favourites' | 'recent' | 'most' | 'added';

const FILTERS: Array<{ value: TrackFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'favourites', label: 'Favourites' },
  { value: 'recent', label: 'Recently played' },
  { value: 'most', label: 'Most played' },
  { value: 'added', label: 'Recently added' },
];

const ALBUM_NOUN = ['album', 'albums'] as const;
const ARTIST_NOUN = ['artist', 'artists'] as const;

export default function MusicScreen() {
  const { media, generation, playlists, articles, slices } = useMacha();
  const musicLibrary = useMusicLibrary();
  const router = useRouter();
  const { start, setShuffle, busy } = usePlayback();
  const bottomInset = useBottomChromeInset();

  const [view, setView] = useState<MusicView>('albums');
  const [filter, setFilter] = useState<TrackFilter>('all');
  const [adding, setAdding] = useState<MediaSummary[] | undefined>(undefined);

  // Only tracks are loaded whole here, for their local filters; albums and
  // artists are paged by `PagedLibrary`.
  const library = useAsync(
    async (signal) =>
      view === 'tracks'
        ? // The server lists in key order, so title order is ours to impose,
          // in slices, so a long list never holds the thread.
          orderMediaInSlices(await media.tracks(signal), DEFAULT_LIBRARY_SORT, LIBRARY_SORTS, articles(), slices, signal)
        : [],
    [media, generation, view, slices, articles],
  );
  const wholeAlbums = useCallback((signal: AbortSignal) => media.albums(signal), [media]);
  const wholeArtists = useCallback((signal: AbortSignal) => media.artists(signal), [media]);

  const tracks = useMemo((): MediaSummary[] => {
    if (view !== 'tracks') return [];
    const all = library.value ?? [];
    switch (filter) {
      case 'favourites': {
        const favourites = new Set(musicLibrary.favourites());
        return all.filter((track) => favourites.has(track.id));
      }
      case 'recent':
        return orderByIds(all, musicLibrary.recentIds());
      case 'most':
        return orderByIds(all, musicLibrary.mostPlayedIds());
      case 'added':
        return newestCatalogueFirst(all);
      default:
        return all;
    }
  }, [view, library.value, filter, musicLibrary]);

  const closeAdding = useCallback(() => setAdding(undefined), []);

  const playTracks = useCallback(
    (items: readonly MediaSummary[], index: number, shuffled = false) => {
      if (items.length === 0) return;
      setShuffle(shuffled);
      void start(items, index);
      router.navigate('/play');
    },
    [router, setShuffle, start],
  );

  const playlistList = usePlaylists();

  const segments = (
    <View style={{ marginBottom: space.lg }}>
      <Segmented<MusicView>
        value={view}
        onChange={setView}
        options={[
          { value: 'albums', label: 'Albums' },
          { value: 'artists', label: 'Artists' },
          { value: 'tracks', label: 'Tracks' },
          { value: 'playlists', label: 'Playlists' },
        ]}
      />
    </View>
  );

  const filterChips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
      {FILTERS.map((entry) => (
        <Pressable
          key={entry.value}
          accessibilityRole="tab"
          accessibilityState={{ selected: filter === entry.value }}
          onPress={() => setFilter(entry.value)}
          style={[styles.chip, filter === entry.value && styles.chipActive]}>
          <Text style={[styles.chipLabel, filter === entry.value && styles.chipLabelActive]}>{entry.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );

  // The track view owns a virtualized list rather than sitting in the screen's
  // ScrollView: rendering hundreds of rows at once fires an image request per row
  // and leaves most artwork blank.
  if (view === 'tracks') {
    return (
      <Screen
        title="Music"
        scrollable={false}
        headerRight={
          <HeaderButton label="Downloads" onPress={() => router.navigate('/downloads')}>
            <DownloadIcon size={19} />
          </HeaderButton>
        }>
        <FlatList
          data={tracks}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingBottom: bottomInset }}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={12}
          windowSize={7}
          removeClippedSubviews
          ListHeaderComponent={
            <>
              {segments}
              {filterChips}
              {tracks.length > 0 ? (
                <View style={styles.trackActions}>
                  <Button
                    label={`Shuffle ${pluralize(tracks.length, 'track')}`}
                    variant="secondary"
                    icon={<ShuffleIcon size={18} color={colors.text} />}
                    disabled={busy}
                    onPress={() => playTracks(tracks, Math.floor(Math.random() * tracks.length), true)}
                  />
                </View>
              ) : null}
            </>
          }
          ListEmptyComponent={
            library.loading && !library.value ? (
              <Loading />
            ) : library.error && !library.value ? (
              <ErrorState error={library.error} onRetry={library.refresh} />
            ) : (
              <EmptyState
                title={filter === 'all' ? 'No tracks yet' : 'Nothing in this list yet'}
                detail={filter === 'favourites' ? 'Tap the heart on a track while it plays.' : undefined}
              />
            )
          }
          renderItem={({ item, index }) => (
            <TrackRow
              track={item}
              favourite={musicLibrary.isFavourite(item.id)}
              playCount={musicLibrary.playCount(item.id)}
              onPlay={() => playTracks(tracks, index, false)}
              onAdd={() => setAdding([item])}
              onToggleFavourite={() => musicLibrary.toggleFavourite(item.id)}
            />
          )}
        />
        <AddToPlaylistSheet visible={adding !== undefined} items={adding ?? []} onClose={() => setAdding(undefined)} />
      </Screen>
    );
  }

  // Albums and artists are a paged grid that owns the scroll, like the tracks list.
  if (view === 'albums' || view === 'artists') {
    return (
      <Screen
        title="Music"
        scrollable={false}
        headerRight={
          <HeaderButton label="Downloads" onPress={() => router.navigate('/downloads')}>
            <DownloadIcon size={19} />
          </HeaderButton>
        }>
        <PagedLibrary
          key={view}
          kind={view === 'albums' ? 'album' : 'artist'}
          shape="square"
          noun={view === 'albums' ? ALBUM_NOUN : ARTIST_NOUN}
          whole={view === 'albums' ? wholeAlbums : wholeArtists}
          header={segments}
        />
      </Screen>
    );
  }

  return (
    <Screen
      title="Music"
      headerRight={
        <HeaderButton label="Downloads" onPress={() => router.navigate('/downloads')}>
          <DownloadIcon size={19} />
        </HeaderButton>
      }>
      {segments}
      <PlaylistList
        playlists={playlistList}
        onOpen={(id) => router.navigate(`/music/playlists/${encodeURIComponent(id)}` as never)}
        onCreate={() => playlists.create('New playlist')}
      />
      <AddToPlaylistSheet visible={adding !== undefined} items={adding ?? []} onClose={closeAdding} />
    </Screen>
  );
}

function PlaylistList({
  playlists,
  onOpen,
  onCreate,
}: {
  playlists: Array<{ id: string; name: string; items: MediaSummary[] }>;
  onOpen(id: string): void;
  onCreate(): void;
}) {
  return (
    <View style={{ paddingHorizontal: space.lg }}>
      <Button label="New playlist" icon={<PlusIcon size={18} color={colors.text} />} onPress={onCreate} />
      {playlists.length === 0 ? (
        <EmptyState title="No playlists yet" detail="Create one, then add tracks from any album." />
      ) : (
        <View style={{ marginTop: space.lg }}>
          {playlists.map((playlist) => (
            <Pressable
              key={playlist.id}
              accessibilityRole="button"
              accessibilityLabel={playlistName(playlist)}
              onPress={() => onOpen(playlist.id)}
              style={({ pressed }) => [styles.playlistRow, pressed && styles.pressed]}>
              <Artwork
                artwork={playlist.items[0]?.artwork?.poster ?? playlist.items[0]?.musicContext?.artwork}
                fallbackText={playlistName(playlist)}
                style={styles.playlistArt}
                borderRadius={radius.sm}
              />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={styles.playlistName}>
                  {playlistName(playlist)}
                </Text>
                <Text style={styles.playlistCount}>{pluralize(playlist.items.length, 'track')}</Text>
              </View>
              <ChevronRightIcon size={18} color={colors.textFaint} />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

function TrackRow({
  track,
  favourite,
  playCount,
  onPlay,
  onAdd,
  onToggleFavourite,
}: {
  track: MediaSummary;
  favourite: boolean;
  playCount: number;
  onPlay(): void;
  onAdd(): void;
  onToggleFavourite(): void;
}) {
  const blocked = useUnavailable(track);
  return (
    <View style={[styles.trackRow, blocked && { opacity: UNAVAILABLE_OPACITY }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Play ${track.title}`}
        accessibilityState={{ disabled: blocked }}
        disabled={blocked}
        onPress={onPlay}
        style={styles.trackMain}>
        <View>
          <Artwork
            artwork={track.artwork?.poster ?? track.musicContext?.artwork}
            fallbackText={track.title}
            style={styles.trackArt}
            borderRadius={radius.sm}
          />
          <AvailabilityBadge item={track} size={10} />
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={styles.trackTitle}>
            {track.title}
          </Text>
          <Text numberOfLines={1} style={styles.trackSubtitle}>
            {track.musicContext ? albumLabel(track.musicContext.album) : ''}
            {playCount > 0 ? `  ·  ${playCount} play${playCount === 1 ? '' : 's'}` : ''}
          </Text>
          {track.musicContext?.artist ? (
            <Text numberOfLines={1} style={styles.trackSubtitle}>
              {track.musicContext.artist.title}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={favourite ? 'Remove from favourites' : 'Add to favourites'}
        hitSlop={6}
        onPress={onToggleFavourite}
        style={styles.trackButton}>
        {favourite ? <HeartFilledIcon size={18} /> : <HeartIcon size={18} color={colors.textFaint} />}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add ${track.title} to a playlist`}
        hitSlop={6}
        onPress={onAdd}
        style={styles.trackButton}>
        <PlusIcon size={18} color={colors.textDim} />
      </Pressable>
      <DownloadButton item={track} compact />
    </View>
  );
}

const styles = StyleSheet.create({
  filters: {
    paddingHorizontal: space.lg,
    gap: space.sm,
    paddingBottom: space.lg,
  },
  chip: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.accentSurfaceStrong,
    borderColor: colors.accentEdge,
  },
  chipLabel: {
    ...typography.caption,
    color: colors.textFaint,
  },
  chipLabelActive: {
    color: colors.text,
  },
  trackActions: {
    paddingHorizontal: space.lg,
    marginBottom: space.md,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
  },
  trackMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
    minHeight: TOUCH_TARGET,
  },
  trackArt: {
    width: 40,
    height: 40,
  },
  trackTitle: {
    ...typography.body,
    color: colors.text,
  },
  trackSubtitle: {
    ...typography.caption,
    color: colors.textFaint,
    marginTop: 1,
  },
  trackButton: {
    width: 34,
    height: TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playlistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
    minHeight: TOUCH_TARGET + 8,
  },
  pressed: {
    opacity: 0.7,
  },
  playlistArt: {
    width: 46,
    height: 46,
  },
  playlistName: {
    ...typography.body,
    color: colors.text,
  },
  playlistCount: {
    ...typography.caption,
    color: colors.textFaint,
    marginTop: 1,
  },
});
