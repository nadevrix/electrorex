const MINUTE_MS = 60_000;
const MAX_KEYS = 20_000;

/** Counts requests per minute and key, in memory. */
export class RateCounter {
  /** In order of age: a key goes to the end when its minute starts again. */
  private readonly seen = new Map<string, { since: number; count: number }>();

  /** Counts one; returns the seconds to wait when `key` has made more than `max` in a minute. */
  hit(key: string, max: number, now = Date.now()): number {
    let entry = this.seen.get(key);
    if (!entry || now - entry.since >= MINUTE_MS) {
      this.seen.delete(key);
      this.makeRoom(now);
      this.seen.set(key, (entry = { since: now, count: 0 }));
    }
    return ++entry.count > max ? Math.ceil((entry.since + MINUTE_MS - now) / 1000) : 0;
  }

  /** Forgets the finished minutes; the oldest one that still counts, only when there is no other way. */
  private makeRoom(now: number): void {
    for (const [key, { since }] of this.seen) {
      if (now - since < MINUTE_MS && this.seen.size < MAX_KEYS) return;
      this.seen.delete(key);
    }
  }
}
