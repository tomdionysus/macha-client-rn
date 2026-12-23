import type { CatalogueShardCache, TitleArticles } from '@machafoundation/core';

interface Rows {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isWordList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((word) => typeof word === 'string');
}

/**
 * The words titles are ordered and searched without, from the server. The
 * last list a node sent is saved, so ordering holds offline; with none, no
 * word is skipped (Tom's ruling: there is no built-in list).
 */
export class TitleArticlesSource {
  constructor(
    private readonly shards: Pick<CatalogueShardCache, 'articles' | 'readArticles'>,
    private readonly rows: Rows,
    private readonly key: string,
  ) {}

  readonly current = (): TitleArticles => this.shards.articles ?? this.saved();

  /** Ask a node for the list and save it; with no answer, the saved one stays. */
  async learn(): Promise<void> {
    try {
      this.rows.setItem(this.key, JSON.stringify(await this.shards.readArticles()));
    } catch {
      // Unreachable or an older node: keep what was saved.
    }
  }

  private saved(): TitleArticles {
    try {
      const value: unknown = JSON.parse(this.rows.getItem(this.key) ?? 'null');
      return isWordList(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }
}
