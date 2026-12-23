import type { CatalogueListApi, CatalogueShardCache } from '@machafoundation/core';

/** What the probe needs from outside: a clock, a new task, and somewhere to write. */
export interface ProbeHost {
  now(): number;
  /** Resolves in a new task, after whatever is waiting has run. */
  tick(): Promise<void>;
  log(line: string): void;
}

type ShardSource = Pick<CatalogueListApi, 'shards' | 'shard'>;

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

/**
 * Times, on the device, what core cannot slice or has sliced: one shard's
 * `JSON.parse`, 10,000 collator comparisons, 50,000 clock reads, a whole refresh, and a find with
 * text and with none, each with the longest task seen while it ran. Every
 * shard is read first, and `cache` makes the cache over what was read, so the
 * timings leave out the fake building them. Written as `macha-probe` lines.
 */
export async function probeLists(
  lists: CatalogueListApi,
  cache: (source: ShardSource) => CatalogueShardCache,
  /** How many times the cache's slices have yielded so far. */
  yields: () => number,
  lag: LagMonitor,
  host: ProbeHost,
): Promise<void> {
  const timed = async <T>(name: string, work: () => Promise<T>, detail: (result: T) => string) => {
    // Let the monitor record whatever ran before, so it is not charged here.
    await host.tick();
    await host.tick();
    lag.take();
    const yielded = yields();
    const started = host.now();
    const result = await work();
    const ms = tenths(host.now() - started);
    host.log(`macha-probe ${name} ms=${ms} longest-task-ms=${lag.take()} yields=${yields() - yielded} ${detail(result)}`);
  };

  const index = await lists.shards();
  const held = new Map<string, Awaited<ReturnType<CatalogueListApi['shard']>>>();
  for (const ref of index.shards) held.set(ref.id, await lists.shard(ref.id));
  const source: ShardSource = {
    shards: async () => index,
    shard: async (id) => held.get(id)!,
  };

  const text = JSON.stringify(held.get(index.shards[0]!.id));
  let started = host.now();
  const parsed = JSON.parse(text) as unknown[];
  host.log(`macha-probe shard-parse ms=${tenths(host.now() - started)} chars=${text.length} items=${parsed.length} shards=${held.size}`);

  const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
  started = host.now();
  for (let i = 0; i < 10_000; i += 1) collator.compare('Meadow 12', 'Meadow 13');
  host.log(`macha-probe collator-10000 ms=${tenths(host.now() - started)}`);

  // The clock the slices read, which find() reads once a title.
  started = host.now();
  let last = 0;
  for (let i = 0; i < 50_000; i += 1) last = host.now();
  host.log(`macha-probe clock-50000 ms=${tenths(last - started)}`);

  const shards = cache(source);
  await timed('refresh', () => shards.refresh(), () => '');
  await timed('find-typed', () => shards.find('movie', 'mead'), (items) => `items=${items.length}`);
  await timed('find-empty', () => shards.find('movie', ''), (items) => `items=${items.length}`);
}

function tenths(ms: number): number {
  return Math.round(ms * 10) / 10;
}
