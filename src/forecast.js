import { quantile, rng } from './util.js';
import { ratio } from './cost.js';
import { turns } from './history.js';

/** What your own past says about agents: how much a run costs, and how many more tend to follow. */
export function learn(rows, tool) {
  const mine = rows.filter((r) => r.a === tool), runs = mine.filter((r) => r.k === 'agent' && r.n > 0), ts = turns(mine).filter((t) => t.runs.length);
  return { tool, runs, fans: ts.map((t) => t.runs.length), sizes: turns(mine).map((t) => t.main + t.runs.reduce((a, r) => a + r.u, 0)), perPercent: perPercent(rows, tool) };
}

/** Weight behind one percent of quota, from pairs of readings and the work between them. Codex writes readings in its logs, Claude Code gives them to the status line. */
export function perPercent(rows, tool, samples = []) {
  const work = rows.filter((r) => r.a === tool && r.k !== 'quota').map((r) => [r.t, r.u]).sort((a, b) => a[0] - b[0]), all = [...rows.filter((r) => r.a === tool && r.k === 'quota').flatMap((r) => r.q), ...samples], out = {};
  for (const [name, lo, hi] of [['short', 1, 1440], ['week', 1441, 1e6]]) {
    const q = all.filter((x) => x[1] >= lo && x[1] <= hi).sort((a, b) => a[0] - b[0]); let pct = 0, units = 0, a = q[0];
    // Join readings of the same window into stretches of at least two percent, so rounding does not dominate.
    for (const b of q.slice(1)) { if (Math.abs(b[3] - a[3]) > 120 || b[2] < a[2]) { a = b; continue; } if (b[2] - a[2] < 2) continue; let u = 0; for (const [t, w] of work) if (t > a[0] && t <= b[0]) u += w; if (u) { pct += b[2] - a[2]; units += u; } a = b; }
    out[name] = pct >= 4 ? units / pct : null;
  }
  return out;
}

/** Runs to draw from: same kind of agent if there are enough, otherwise all, scaled to the model. */
function pool(h, type, model) {
  let p = h.runs.filter((r) => r.type === type), scope = 'type'; if (p.length < 8) { p = h.runs; scope = 'all'; }
  const recent = p.slice(-200), same = recent.filter((r) => r.m === model); return { scope, runs: same.length >= 8 ? same.map((r) => ({ ...r, x: 1 })) : recent.map((r) => ({ ...r, x: r.m === model || !model ? 1 : ratio(model, r.m) })) };
}

/**
 * The finished cost of a turn, seen from now. `agents` are those already started ({type, model, steps, done, u}), `next` is the one asking to start.
 * Every open run is drawn from your past runs that got at least as far, and the number still to come from your past turns that had at least as many.
 */
export function forecast(h, { agents = [], next = null, seed = 5, draws = 500 } = {}) {
  if (h.runs.length < 10) return null;
  const rand = rng(seed), open = [...agents, ...(next ? [next] : [])], n = open.length, later = h.fans.filter((f) => f >= n), sums = [], pools = new Map();
  const from = (a) => { const k = `${a.type}|${a.model}`; if (!pools.has(k)) pools.set(k, pool(h, a.type, a.model)); return pools.get(k); };
  const cand = open.map((a) => { if (a.done && a.u !== undefined) return null; const p = from(a), s = a.steps ?? 0, far = p.runs.filter((r) => r.n >= s); return far.length >= 3 ? far : p.runs; }), usual = from(open.at(-1) ?? {}).runs;
  for (let d = 0; d < draws; d++) {
    // Runs of one turn resemble each other: with luck they are all short, without it they are all long.
    const mood = rand(); let t = 0; const pick = (list) => { const q = rand() < 0.5 ? mood : rand(), s = list.sorted ?? (list.sorted = [...list].sort((a, b) => a.u * a.x - b.u * b.x)); const r = s[Math.min(s.length - 1, Math.floor(q * s.length))]; return r.u * r.x; };
    open.forEach((a, i) => { t += cand[i] ? pick(cand[i]) : a.u; });
    const extra = later.length ? later[Math.floor(rand() * later.length)] - n : Math.round(n * 0.5 * rand()); for (let i = 0; i < extra; i++) t += pick(usual);
    sums.push(t);
  }
  return { p50: quantile(sums, 0.5), p80: quantile(sums, 0.8), agents: n, more: later.length ? Math.round(quantile(later, 0.5)) - n : null, basis: h.runs.length };
}

export const DEFAULTS = { mode: 'ask', turnWeek: 10, turnShort: 50, agents: 12, nudge: true, stop: false };

/** Should the next agent start? Returns null for yes. */
export function verdict(h, f, quota = {}, c = DEFAULTS) {
  const pc = (w) => (f && h.perPercent[w] ? { p50: f.p50 / h.perPercent[w], p80: f.p80 / h.perPercent[w] } : null), week = pc('week'), short = pc('short'), out = { week, short };
  if (week && quota.week !== undefined && quota.week + week.p80 >= 100) return { ...out, why: 'week-end' };
  if (short && quota.short !== undefined && quota.short + short.p80 >= 100 && short.p80 >= 10) return { ...out, why: 'short-end' };
  // Ask when it is more likely than not, not merely possible: a brake that asks too often gets switched off.
  if (week && week.p50 >= c.turnWeek) return { ...out, why: 'week' };
  if (short && !week && short.p50 >= c.turnShort) return { ...out, why: 'short' };
  if (f && !week && !short) { const usual = quantile(h.sizes, 0.9); if (h.sizes.length >= 30 && f.p50 > 4 * usual && f.agents >= 4) return { ...out, why: 'unusual', times: f.p50 / quantile(h.sizes, 0.5) }; }
  return null;
}
