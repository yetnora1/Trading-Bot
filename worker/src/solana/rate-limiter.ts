import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Token-bucket limiter so a burst of new pools never blows through the RPC
 * free tier. Every HTTP call the worker makes is scheduled through one of
 * these; callers can check `backlog` and shed load instead of queueing
 * unboundedly during busy periods.
 */
export class RateLimiter {
  private queue: Array<() => void> = [];
  private tokens: number;

  constructor(private readonly maxPerSecond: number) {
    this.tokens = maxPerSecond;
    const interval = setInterval(() => {
      this.tokens = this.maxPerSecond;
      this.drain();
    }, 1000);
    interval.unref();
  }

  /** Number of calls currently waiting for a slot. */
  get backlog(): number {
    return this.queue.length;
  }

  private drain(): void {
    while (this.tokens > 0 && this.queue.length > 0) {
      this.tokens -= 1;
      this.queue.shift()!();
    }
  }

  private acquire(): Promise<void> {
    return new Promise((resolve) => {
      this.queue.push(resolve);
      this.drain();
    });
  }

  /** Run `fn` under the rate limit, retrying with exponential backoff on 429s. */
  async schedule<T>(fn: () => Promise<T>, retries = 4): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      await this.acquire();
      try {
        return await fn();
      } catch (err) {
        const text = String(err);
        const retryable = text.includes('429') || /rate.?limit|too many requests/i.test(text);
        if (!retryable || attempt >= retries) throw err;
        await sleep(Math.min(30_000, 500 * 2 ** attempt) + Math.random() * 250);
      }
    }
  }
}
