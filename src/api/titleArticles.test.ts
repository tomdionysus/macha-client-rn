import { describe, expect, it } from 'vitest';
import { TitleArticlesSource } from './titleArticles';

function memoryStore(initial: Record<string, string> = {}) {
  const rows = new Map(Object.entries(initial));
  return {
    rows,
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => void rows.set(key, value),
  };
}

function shards(articles?: readonly string[], read: () => Promise<readonly string[]> = async () => []) {
  return { articles, readArticles: read };
}

describe('TitleArticlesSource', () => {
  it('answers the list the shard cache holds', () => {
    const source = new TitleArticlesSource(shards(['the']), memoryStore(), 'k');
    expect(source.current()).toEqual(['the']);
  });

  it('answers the saved list while the cache has none, as offline', () => {
    const source = new TitleArticlesSource(shards(), memoryStore({ k: '["the","a"]' }), 'k');
    expect(source.current()).toEqual(['the', 'a']);
  });

  it('answers none when nothing is held or saved, as Tom ruled', () => {
    const source = new TitleArticlesSource(shards(), memoryStore(), 'k');
    expect(source.current()).toBeUndefined();
  });

  it('ignores a damaged saved list', () => {
    for (const saved of ['not json', '{"a":1}', '[1,2]']) {
      const source = new TitleArticlesSource(shards(), memoryStore({ k: saved }), 'k');
      expect(source.current()).toBeUndefined();
    }
  });

  it('saves the list a node sends', async () => {
    const store = memoryStore();
    const source = new TitleArticlesSource(shards(undefined, async () => ['the', "l'"]), store, 'k');
    await source.learn();
    expect(store.rows.get('k')).toBe('["the","l\'"]');
  });

  it('keeps the saved list when no node answers', async () => {
    const store = memoryStore({ k: '["the"]' });
    const source = new TitleArticlesSource(shards(undefined, async () => Promise.reject(new TypeError('offline'))), store, 'k');
    await source.learn();
    expect(store.rows.get('k')).toBe('["the"]');
    expect(source.current()).toEqual(['the']);
  });
});
