export type Clock = () => number;

export interface TokenBucketOptions {
  capacity: number;
  /** Tokens added per second. */
  refillPerSecond: number;
  clock?: Clock;
}

/** Classic token bucket: allows bursts up to `capacity`, sustained rate `refillPerSecond`. */
export class TokenBucket {
  readonly capacity: number;
  readonly refillPerSecond: number;
  private tokens: number;
  private last: number;
  private clock: Clock;

  constructor(opts: TokenBucketOptions) {
    if (opts.capacity <= 0 || opts.refillPerSecond <= 0) throw new RangeError("capacity and refillPerSecond must be > 0");
    this.capacity = opts.capacity;
    this.refillPerSecond = opts.refillPerSecond;
    this.clock = opts.clock ?? Date.now;
    this.tokens = opts.capacity;
    this.last = this.clock();
  }

  private refill(): void {
    const now = this.clock();
    const elapsed = (now - this.last) / 1000;
    if (elapsed > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSecond);
      this.last = now;
    }
  }

  /** Current (fractional) token count. */
  available(): number {
    this.refill();
    return this.tokens;
  }

  tryRemove(count = 1): boolean {
    this.refill();
    if (this.tokens >= count) {
      this.tokens -= count;
      return true;
    }
    return false;
  }

  /** Milliseconds until `count` tokens are available (0 if available now). */
  msUntil(count = 1): number {
    this.refill();
    if (count > this.capacity) return Infinity;
    const missing = count - this.tokens;
    return missing <= 0 ? 0 : Math.ceil((missing / this.refillPerSecond) * 1000);
  }
}

export interface SlidingWindowOptions {
  limit: number;
  windowMs: number;
  clock?: Clock;
}

export interface LimitResult {
  allowed: boolean;
  remaining: number;
  /** Milliseconds until the next request would be allowed. */
  retryAfterMs: number;
}

/** Sliding-window log limiter with independent counters per key (IP, API key, user id…). */
export class SlidingWindowLimiter {
  private hits = new Map<string, number[]>();
  private limit: number;
  private windowMs: number;
  private clock: Clock;

  constructor(opts: SlidingWindowOptions) {
    this.limit = opts.limit;
    this.windowMs = opts.windowMs;
    this.clock = opts.clock ?? Date.now;
  }

  hit(key: string): LimitResult {
    const now = this.clock();
    const from = now - this.windowMs;
    const log = (this.hits.get(key) ?? []).filter((t) => t > from);
    if (log.length >= this.limit) {
      this.hits.set(key, log);
      return { allowed: false, remaining: 0, retryAfterMs: log[0] + this.windowMs - now };
    }
    log.push(now);
    this.hits.set(key, log);
    return { allowed: true, remaining: this.limit - log.length, retryAfterMs: 0 };
  }

  reset(key?: string): void {
    if (key === undefined) this.hits.clear();
    else this.hits.delete(key);
  }

  /** Remove keys with no recent hits; call periodically to bound memory. */
  prune(): number {
    const from = this.clock() - this.windowMs;
    let removed = 0;
    for (const [key, log] of this.hits) {
      if (!log.some((t) => t > from)) {
        this.hits.delete(key);
        removed++;
      }
    }
    return removed;
  }
}

interface MiniReq { ip?: string; headers?: Record<string, string | string[] | undefined> }
interface MiniRes { setHeader(name: string, value: string | number): unknown; statusCode: number; end(body?: string): unknown }

/** Express/Connect compatible middleware built on SlidingWindowLimiter. */
export function rateLimit(opts: SlidingWindowOptions & { key?: (req: MiniReq) => string }) {
  const limiter = new SlidingWindowLimiter(opts);
  const keyFn = opts.key ?? ((req: MiniReq) => req.ip ?? "anonymous");
  return (req: MiniReq, res: MiniRes, next: () => void) => {
    const r = limiter.hit(keyFn(req));
    res.setHeader("RateLimit-Limit", opts.limit);
    res.setHeader("RateLimit-Remaining", r.remaining);
    if (!r.allowed) {
      res.setHeader("Retry-After", Math.ceil(r.retryAfterMs / 1000));
      res.statusCode = 429;
      res.end("Too Many Requests");
      return;
    }
    next();
  };
}
