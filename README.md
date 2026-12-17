# token-bucket-limiter

[![CI](https://github.com/rahmatanik/token-bucket-limiter/actions/workflows/ci.yml/badge.svg)](https://github.com/rahmatanik/token-bucket-limiter/actions/workflows/ci.yml) ![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white) ![Node](https://img.shields.io/badge/node-%3E%3D22.6-339933?logo=node.js&logoColor=white) ![Zero deps](https://img.shields.io/badge/dependencies-0-brightgreen) ![License](https://img.shields.io/badge/license-MIT-blue)

Two rate-limiting algorithms in one tiny, typed package:

- **`TokenBucket`** — smooth sustained rate with bursts, great for *outgoing* calls (respecting CRM/API quotas)
- **`SlidingWindowLimiter`** — exact N requests per window per key, great for *incoming* traffic
- **`rateLimit()`** — drop-in Express/Connect middleware with `RateLimit-*` and `Retry-After` headers
- Injectable clock → deterministic tests

## Throttle outgoing API calls

```ts
import { TokenBucket } from "token-bucket-limiter";

// e.g. an API that allows 10 requests/second with short bursts of 20
const bucket = new TokenBucket({ capacity: 20, refillPerSecond: 10 });

async function call(url: string) {
  while (!bucket.tryRemove()) await new Promise((r) => setTimeout(r, bucket.msUntil()));
  return fetch(url);
}
```

## Protect an endpoint

```ts
import express from "express";
import { rateLimit } from "token-bucket-limiter";

const app = express();
app.use("/api", rateLimit({ limit: 100, windowMs: 60_000, key: (req) => req.headers?.["x-api-key"] as string }));
```

## Choosing an algorithm

| | Token bucket | Sliding window |
|---|---|---|
| Bursts | Up to `capacity` | No |
| Memory per key | O(1) | O(limit) |
| Best for | Client-side throttling | Server-side fairness |

## License

MIT © Rahmat Ullah
