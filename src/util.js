import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';

/** Reads a .jsonl file line by line. Yields [object, lineNumber]; broken or half-written lines are skipped. */
export async function* jsonl(file, keep = () => true) {
  let rest = [], size = 0, n = 0;
  const parse = (buf) => {
    n++;
    if (!buf.length) return null;
    const s = buf.toString('utf8');
    if (!keep(s)) return null;
    try { const v = JSON.parse(s); return v && typeof v === 'object' ? [v, n] : null; } catch { return null; }
  };
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 20 })) {
    let from = 0, at;
    while ((at = chunk.indexOf(10, from)) !== -1) {
      const piece = chunk.subarray(from, at);
      const line = size ? Buffer.concat([...rest, piece]) : piece;
      rest = []; size = 0; from = at + 1;
      const r = parse(line);
      if (r) yield r;
    }
    if (from < chunk.length) { rest.push(Buffer.from(chunk.subarray(from))); size += chunk.length - from; }
  }
  if (size) { const r = parse(Buffer.concat(rest)); if (r) yield r; }
}

export const hash = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 10);
export const sum = (a) => { let t = 0; for (const x of a) t += x; return t; };
export const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const DAY = 864e5;
/** Small seeded random generator: the same history always gives the same forecast. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const quantile = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, f = Math.floor(i); return s[f] + (s[Math.min(s.length - 1, f + 1)] - s[f]) * (i - f); };
