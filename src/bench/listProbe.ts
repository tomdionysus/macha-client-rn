import type { CatalogueListApi, CatalogueShardCache } from '@machafoundation/core';

/** What the probe needs from outside: a clock, a new task, and somewhere to write. */
export interface ProbeHost {
  now(): number;
  /** Resolves in a new task, after whatever is waiting has run. */
  tick(): Promise<void>;
  log(line: string): void;
}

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
    return Math.round(longest * 10) / 10;
  }

  private async loop(): Promise<void> {
    while (this.running) {
      const before = this.host.now();
      await this.host.tick();
      this.longest = Math.max(this.longest, this.host.now() - before);
    }
  }
}

/**
 * Times, on the device, what core cannot slice or has sliced: one shard's
 * `JSON.parse`, a whole refresh, and a find with no text and with text, each
 * with the longest task seen while it ran. Written as `macha-probe` lines.
 */
export async function probeLists(lists: CatalogueListApi, shards: CatalogueShardCache, lag: LagMonitor, host: ProbeHost): Promise<void> {
  const timed = async <T>(name: string, work: () => Promise<T>, detail: (result: T) => string) => {
    lag.take();
    const started = host.now();
    const result = await work();
    const ms = Math.round((host.now() - started) * 10) / 10;
    host.log(`macha-probe ${name} ms=${ms} longest-task-ms=${lag.take()} ${detail(result)}`);
  };

  const { shards: refs } = await lists.shards();
  const text = JSON.stringify(await lists.shard(refs[0]!.id));
  const started = host.now();
  const parsed = JSON.parse(text) as unknown[];
  host.log(`macha-probe shard-parse ms=${Math.round((host.now() - started) * 10) / 10} chars=${text.length} items=${parsed.length}`);

  await timed('refresh', () => shards.refresh(), () => '');
  await timed('find-empty', () => shards.find('movie', ''), (items) => `items=${items.length}`);
  await timed('find-typed', () => shards.find('movie', 'mead'), (items) => `items=${items.length}`);
}
