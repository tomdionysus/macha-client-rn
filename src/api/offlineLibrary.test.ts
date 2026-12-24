import { describe, expect, it } from 'vitest';
import type { DownloadRecord, DownloadStore } from '../state/downloads';
import type { MediaSummary } from '../types';
import { OfflineLibrary } from './offlineLibrary';

const record = (media: Partial<MediaSummary>) => ({ media: { kind: 'movie', mediaIds: [], ...media } }) as DownloadRecord;

describe('OfflineLibrary order', () => {
  it('files a title under the one it is filed under, as the server pages do', () => {
    const downloads = {
      complete: () => [
        record({ id: 'b', title: 'Batman' }),
        // Shown as "Zebra", filed by hand under "Aardvark": first.
        record({ id: 'z', title: 'Zebra', sortTitle: 'Aardvark' }),
        record({ id: 'c', title: 'Casablanca' }),
      ],
    } as unknown as DownloadStore;
    const library = new OfflineLibrary(downloads, () => []);
    expect(library.movies().map((item) => item.title)).toEqual(['Zebra', 'Batman', 'Casablanca']);
  });
});
