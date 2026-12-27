// Made-up developers with a known truth. When does each brake ask, and how much of the turn is already spent by then?
import { mkdirSync, writeFileSync } from 'node:fs';
import { backtest } from '../src/backtest.js';
import { rng, sum } from '../src/util.js';

const N = Number(process.argv[2] ?? 300), UNIT = 1000, normal = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
/** heavy: this person's agents are light (x0.3), usual (x1) or heavy (x3). A usual agent takes 0.4% of a week. Agents start in waves of up to five. */
export function person(seed, heavy) {
  const r = rng(seed), rows = []; let t = Date.UTC(2026, 9, 1); const wide = 0.5 + r() * 0.6;
  for (let i = 0; i < 160; i++) {
    t += 36e5 * (1 + 4 * r()); const x = r(), n = x < 0.55 ? 0 : x < 0.88 ? 1 + Math.floor(3 * r()) : x < 0.97 ? 4 + Math.floor(5 * r()) : 15 + Math.floor(45 * r()), mood = normal(r) * 0.4;
    rows.push({ a: 'claude', k: 'main', p: `p${i}`, t, e: t, m: 'claude-opus-5', u: 200 + 600 * r(), n: 5 });
    for (let j = 0; j < n; j++) { const at = t + 1000 + Math.floor(j / 5) * 4e5 + (j % 5) * 500, z = Math.exp(normal(r) * wide + mood); rows.push({ a: 'claude', k: 'agent', type: r() < 0.6 ? 'Explore' : 'general-purpose', p: `p${i}`, t: at, e: at + 3e5, m: 'claude-opus-5', u: Math.round(0.4 * UNIT * heavy * z), n: Math.max(1, Math.round(14 * z)) }); }
  }
  return rows;
}
const cap = (k) => (x) => (x.n > k ? { at: k + 1 } : null), arms = { brakelight: (x) => x.asked, 'fixed limit of 5': cap(5), 'fixed limit of 10': cap(10), 'fixed limit of 20': cap(20) };
export function bench(n = N) {
  const res = [];
  for (const [name, heavy] of [['light agents', 0.3], ['usual agents', 1], ['heavy agents', 3]]) {
    const all = []; for (let s = 1; s <= n; s++) all.push(...backtest(person(s * 7 + heavy * 1000, heavy), 'claude', { perPercent: { week: UNIT, short: null }, seed: s }).filter((x) => x.first));
    const big = all.filter((x) => x.week >= 10), fine = all.filter((x) => x.week < 10), arm = {};
    for (const [k, f] of Object.entries(arms)) { const hit = big.filter((x) => f(x)); arm[k] = { caught: hit.length / big.length, startedBefore: hit.length ? sum(hit.map((x) => (f(x).at - 1) / x.n)) / hit.length : null, wrong: fine.filter((x) => f(x)).length / fine.length }; }
    res.push({ name, big: big.length, fine: fine.length, under80: all.filter((x) => x.final <= x.first.p80).length / all.length, arm });
  }
  return res;
}
if (process.argv[1]?.endsWith('run.js')) {
  const r = bench(), p = (x) => (x === null ? '-' : `${(x * 100).toFixed(1)}%`); mkdirSync('bench', { recursive: true }); writeFileSync(new URL('results.json', import.meta.url), JSON.stringify({ people: N, results: r }, null, 1));
  for (const c of r) { console.log(`\n${c.name}: ${c.big} turns took 10% of a week or more, ${c.fine} did not. Under the 80% line: ${p(c.under80)}`); for (const [k, a] of Object.entries(c.arm)) console.log(`  ${k.padEnd(18)} noticed ${p(a.caught).padStart(6)}  already started ${p(a.startedBefore).padStart(6)}  asked for nothing ${p(a.wrong).padStart(6)}`); }
}
