import { test } from "node:test";
import assert from "node:assert/strict";
import { TokenBucket, SlidingWindowLimiter, rateLimit } from "../src/index.ts";

test("token bucket allows burst then refills", () => {
  let now = 0;
  const b = new TokenBucket({ capacity: 3, refillPerSecond: 1, clock: () => now });
  assert.equal([1, 2, 3, 4].map(() => b.tryRemove()).filter(Boolean).length, 3);
  assert.equal(b.msUntil(), 1000);
  now = 1500;
  assert.equal(b.tryRemove(), true);
  assert.ok(Math.abs(b.available() - 0.5) < 1e-9);
  assert.equal(b.msUntil(5), Infinity);
});

test("sliding window counts per key", () => {
  let now = 0;
  const l = new SlidingWindowLimiter({ limit: 2, windowMs: 1000, clock: () => now });
  assert.equal(l.hit("a").remaining, 1);
  assert.equal(l.hit("a").allowed, true);
  const blocked = l.hit("a");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 1000);
  assert.equal(l.hit("b").allowed, true);
  now = 1001;
  assert.equal(l.hit("a").allowed, true);
  now = 5000;
  assert.equal(l.prune(), 2);
});

test("middleware sets headers and 429", () => {
  const mw = rateLimit({ limit: 1, windowMs: 60_000 });
  const headers: Record<string, unknown> = {};
  const res = { statusCode: 200, setHeader: (k: string, v: unknown) => { headers[k] = v; }, end: () => {} };
  let nexted = 0;
  mw({ ip: "1.1.1.1" }, res, () => nexted++);
  mw({ ip: "1.1.1.1" }, res, () => nexted++);
  assert.equal(nexted, 1);
  assert.equal(res.statusCode, 429);
  assert.equal(headers["Retry-After"], 60);
});
