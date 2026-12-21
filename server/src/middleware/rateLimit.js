import { HttpError } from '../utils/HttpError.js';

// Allows `max` requests per key in each time window. Counts live in memory,
// so they reset on restart and are not shared between several servers.
export function rateLimit({ max, windowMs = 60_000, keyOf }) {
  const windows = new Map();

  return (req, res, next) => {
    const now = Date.now();
    for (const [key, entry] of windows) {
      if (entry.endsAt > now) break; // oldest first, so the rest are still active
      windows.delete(key);
    }

    const key = keyOf(req);
    const entry = windows.get(key) ?? { count: 0, endsAt: now + windowMs };
    windows.set(key, entry);
    entry.count += 1;

    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.endsAt - now) / 1000)));
      throw new HttpError(429, 'Too many requests, try again later');
    }
    next();
  };
}
