import { describe, expect, it } from 'vitest';
import type { MediaSummary } from '../types';
import { searchOffline } from './offlineLibrary';

// Offline search must follow core's live-search rules.

const item = (title: string, kind: MediaSummary['kind'], extra: Partial<MediaSummary> = {}) =>
  ({ id: `${kind}:${title}`, title, kind, ...extra }) as MediaSummary;

const library: MediaSummary[] = [
  item('The Matrix', 'movie'),
  item('Dark', 'show'),
  item('Secrets', 'episode', { playbackContext: { series: { id: 's', title: 'Dark' }, season: { id: 'se', title: 'Season 1', seasonNumber: 1 } } }),
  item('Homogenic', 'album'),
  item('Jóga', 'track', { musicContext: { album: { id: 'a', title: 'Homogenic' }, artist: { id: 'b', title: 'Björk' } } }),
];

// The server's list, as a node would send it.
const articles = ['the', 'a', 'an'];

const titles = (items: readonly MediaSummary[]) => items.map((entry) => entry.title);

describe('searchOffline', () => {
  it('does not match on the words titles are not ordered by', () => {
    // "the" alone would match "The Matrix" by substring; it must match nothing.
    expect(searchOffline(library, 'the', articles)).toEqual([]);
    expect(searchOffline(library, 'a', articles)).toEqual([]);
  });

  it('drops the ignored words and searches on what is left', () => {
    expect(titles(searchOffline(library, 'the matrix', articles))).toEqual(['The Matrix']);
  });

  it('skips no word when no list is known', () => {
    expect(titles(searchOffline(library, 'the', undefined))).toEqual(['The Matrix']);
  });

  it('needs two characters left over', () => {
    expect(searchOffline(library, 'x', articles)).toEqual([]);
  });

  it('still finds a track by its album or artist, and an episode by its series', () => {
    expect(titles(searchOffline(library, 'homogenic', articles))).toEqual(['Homogenic', 'Jóga']);
    expect(titles(searchOffline(library, 'dark', articles))).toEqual(['Dark', 'Secrets']);
  });

  it('narrows to the categories switched on', () => {
    expect(titles(searchOffline(library, 'dark', articles, ['movies']))).toEqual([]);
    expect(titles(searchOffline(library, 'homogenic', articles, ['music']))).toEqual(['Homogenic', 'Jóga']);
    expect(titles(searchOffline(library, 'dark', articles, ['shows']))).toEqual(['Dark', 'Secrets']);
  });

  it('returns nothing with every category off', () => {
    expect(searchOffline(library, 'dark', articles, [])).toEqual([]);
  });
});
