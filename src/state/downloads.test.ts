import { describe, expect, it, vi } from 'vitest';
import { DownloadStore } from './downloads';
import { clientStore } from './storage';

const KEY = 'macha.downloads.v1.parse-once';

function record(mediaId: string) {
  return {
    mediaId,
    itemId: `item:${mediaId}`,
    state: 'complete',
    localUri: `file:///docs/macha/media/${mediaId}.mp4`,
    updatedAt: 1,
    media: { id: `item:${mediaId}`, mediaIds: [mediaId] },
  };
}

describe('the download store', () => {
  // Every card asks it twice per render (badge and greying), so a parse per
  // read cost Home about 60 ms on the A85 (Hermes profile, 2026-12-25).
  it('parses the stored row once, and again only when it changes', () => {
    clientStore.setItem(KEY, JSON.stringify({ version: 1, records: { a: record('a') } }));
    const store = new DownloadStore('parse-once');
    const parse = vi.spyOn(JSON, 'parse');
    try {
      for (let i = 0; i < 10; i++) store.localFor({ id: 'item:x', mediaIds: ['x'] });
      expect(store.localFor({ id: 'item:a', mediaIds: ['a'] })?.mediaId).toBe('a');
      expect(parse).toHaveBeenCalledTimes(1);

      store.put(record('b') as never);
      expect(store.localFor({ id: 'item:b', mediaIds: ['b'] })?.mediaId).toBe('b');
      expect(store.localFor({ id: 'item:a', mediaIds: ['a'] })?.mediaId).toBe('a');
      expect(parse).toHaveBeenCalledTimes(2);

      // A write from elsewhere (another store instance, a restore) is seen.
      clientStore.setItem(KEY, JSON.stringify({ version: 1, records: {} }));
      expect(store.localFor({ id: 'item:a', mediaIds: ['a'] })).toBeUndefined();
    } finally {
      parse.mockRestore();
      clientStore.removeItem(KEY);
    }
  });
});
