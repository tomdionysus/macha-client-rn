import { memo } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import type { MediaSummary, PlaybackProgress } from '../types';
import { Artwork } from './Artwork';
import { AvailabilityBadge, UNAVAILABLE_OPACITY, useUnavailable } from './AvailabilityBadge';
import { CloseIcon, PlayIcon } from './Icons';
import { albumLabel, episodeCode, episodeLabel, trackNumberLabel } from './labels';
import { hrefFor } from './navigation';
import { colors, radius, space, type as typography } from './theme';

import { ASPECT, type CardShape } from './gridLayout';

export { ASPECT, type CardShape };

export function shapeFor(kind: MediaSummary['kind']): CardShape {
  if (kind === 'episode') return 'still';
  if (kind === 'album' || kind === 'artist' || kind === 'track') return 'square';
  return 'poster';
}

interface Props {
  item: MediaSummary;
  width: number;
  onPress(item: MediaSummary): void;
  shape?: CardShape;
  /** Draws a resume bar under the artwork and a play badge over it. */
  progress?: PlaybackProgress;
  onRemove?(item: MediaSummary): void;
  style?: StyleProp<ViewStyle>;
}

/** Memoised, so a grid redraws only the cards whose props changed. */
export const MediaCard = memo(function MediaCard({ item, width, onPress, shape, progress, onRemove, style }: Props) {
  const router = useRouter();
  const blocked = useUnavailable(item);
  const cardShape = shape ?? shapeFor(item.kind);
  const episode = episodeLinks(item);
  const track = item.kind === 'track' ? item.musicContext : undefined;
  const trackNumber = item.kind === 'track' ? trackNumberLabel(item) : undefined;
  const albumArtist = item.kind === 'album' ? item.musicContext?.artist : undefined;
  const height = width / ASPECT[cardShape];
  const artwork = cardArtwork(item, cardShape);

  const fraction = progress && progress.durationMs > 0 ? Math.min(1, progress.positionMs / progress.durationMs) : 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.title}
      accessibilityState={{ disabled: blocked }}
      disabled={blocked}
      onPress={() => onPress(item)}
      style={({ pressed }) => [{ width }, style, pressed && styles.pressed, blocked && { opacity: UNAVAILABLE_OPACITY }]}>
      <View style={[styles.artworkFrame, { width, height }]}>
        <Artwork artwork={artwork} fallbackText={item.title} style={StyleSheet.absoluteFill} width={width} />
        <AvailabilityBadge item={item} />
        {progress ? (
          <>
            <View style={styles.playBadge}>
              <PlayIcon size={18} color={colors.text} />
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(fraction * 100)}%` }]} />
            </View>
          </>
        ) : null}
        {onRemove ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${item.title} from Continue Watching`}
            hitSlop={10}
            onPress={() => onRemove(item)}
            style={styles.removeButton}>
            <CloseIcon size={14} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
      <Text numberOfLines={2} style={styles.title}>
        {item.title}
      </Text>
      {episode ? (
        <>
          <Text
            numberOfLines={1}
            accessibilityRole="link"
            onPress={() => navigateTo(router, hrefFor('show', episode.series.id))}
            style={styles.subtitle}>
            {episode.series.title}
          </Text>
          {episode.label ? (
            <Text
              numberOfLines={1}
              accessibilityRole="link"
              onPress={() => navigateTo(router, hrefFor('season', episode.seasonId))}
              style={styles.subtitle}>
              {episode.label}
            </Text>
          ) : null}
        </>
      ) : track ? (
        <>
          {/* Album and artist links, then the track number. */}
          <Text
            numberOfLines={1}
            accessibilityRole="link"
            onPress={() => navigateTo(router, hrefFor('album', track.album.id))}
            style={styles.subtitle}>
            {albumLabel(track.album)}
          </Text>
          {track.artist ? (
            <Text
              numberOfLines={1}
              accessibilityRole="link"
              onPress={() => navigateTo(router, hrefFor('artist', track.artist!.id))}
              style={styles.subtitle}>
              {track.artist.title}
            </Text>
          ) : null}
          {trackNumber ? (
            <Text numberOfLines={1} style={styles.subtitle}>
              {trackNumber}
            </Text>
          ) : null}
        </>
      ) : albumArtist ? (
        <>
          {/* Core omits the artist on the artist's own page. */}
          <Text
            numberOfLines={1}
            accessibilityRole="link"
            onPress={() => navigateTo(router, hrefFor('artist', albumArtist.id))}
            style={styles.subtitle}>
            {albumArtist.title}
          </Text>
          {item.year ? (
            <Text numberOfLines={1} style={styles.subtitle}>
              {String(item.year)}
            </Text>
          ) : null}
        </>
      ) : cardSubtitle(item) ? (
        <Text numberOfLines={1} style={styles.subtitle}>
          {cardSubtitle(item)}
        </Text>
      ) : null}
    </Pressable>
  );
});

/**
 * Series and "Season 1 Episode 4" links for an episode shown outside its
 * season. Without `playbackContext` the card falls back to a plain line.
 */
function episodeLinks(
  item: MediaSummary,
): { series: { id: string; title: string }; seasonId: string; label: string | undefined } | undefined {
  if (item.kind !== 'episode' || !item.playbackContext) return undefined;
  const { series, season } = item.playbackContext;
  // A stored snapshot can lack `episodeNumber`, leaving `label` undefined.
  return { series, seasonId: season.id, label: episodeLabel(item) };
}

function navigateTo(router: ReturnType<typeof useRouter>, href: string | undefined): void {
  if (href) router.navigate(href as never);
}

/** The artwork a card of `shape` shows: a still prefers the thumbnail, others the poster. */
export function cardArtwork(item: MediaSummary, shape: CardShape) {
  return shape === 'still'
    ? (item.artwork?.thumbnail ?? item.artwork?.backdrop ?? item.artwork?.poster)
    : (item.artwork?.poster ?? item.artwork?.thumbnail ?? item.artwork?.backdrop);
}

/** The one line under a card's title. */
export function cardSubtitle(item: MediaSummary): string | undefined {
  if (item.kind === 'episode') {
    const context = item.playbackContext?.series.title;
    return [episodeCode(item), context].filter(Boolean).join(' · ') || undefined;
  }
  return item.year ? String(item.year) : undefined;
}

const styles = StyleSheet.create({
  artworkFrame: {
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surface2,
  },
  pressed: {
    opacity: 0.72,
  },
  title: {
    ...typography.label,
    color: colors.text,
    marginTop: space.sm,
  },
  subtitle: {
    ...typography.caption,
    color: colors.textFaint,
    marginTop: 2,
  },
  playBadge: {
    position: 'absolute',
    left: space.sm,
    bottom: space.md,
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 2,
    backgroundColor: colors.accentSurfaceStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  removeButton: {
    position: 'absolute',
    right: space.xs,
    top: space.xs,
    width: 26,
    height: 26,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.scrim,
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: colors.track,
  },
  progressFill: {
    height: 3,
    backgroundColor: colors.progress,
  },
});
