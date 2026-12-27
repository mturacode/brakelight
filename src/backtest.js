import { DEFAULTS, forecast, learn, verdict } from './forecast.js';
import { turns } from './history.js';
import { sum } from './util.js';

/** Replays your past. At every agent start it knows only what was known then, and never the rest of that turn. */
export function backtest(rows, tool, { perPercent, c = DEFAULTS, seed = 5 } = {}) {
  const ts = turns(rows.filter((r) => r.a === tool)), past = { tool, runs: [], fans: [], sizes: [], perPercent }, out = [];
  for (const t of ts) {
    const runs = [...t.runs].sort((a, b) => a.t - b.t), final = sum(runs.map((r) => r.u)); let asked = null, first = null;
    if (runs.length && past.runs.length >= 10) for (let i = 0; i < runs.length && !asked; i++) {
      const now = runs[i].t, agents = runs.slice(0, i).map((r) => (r.e <= now ? { type: r.type, model: r.m, done: true, u: r.u } : { type: r.type, model: r.m, steps: 0 }));
      const f = forecast(past, { agents, next: { type: runs[i].type, model: runs[i].m, steps: 0 }, seed, draws: 200 }), v = verdict(past, f, {}, c); if (i === 0) first = f;
      // Work that runs on after the question is not saved by it, so agents already started count in full.
      if (v) asked = { at: i + 1, why: v.why, committed: sum(runs.slice(0, i).map((r) => r.u)) };
    }
    if (runs.length) out.push({ t: t.t, n: runs.length, final, week: perPercent?.week ? final / perPercent.week : null, asked, first, main: t.main });
    past.runs.push(...runs.filter((r) => r.n > 0)); if (past.runs.length > 600) past.runs = past.runs.slice(-600); if (runs.length) past.fans.push(runs.length); past.sizes.push(t.main + final);
  }
  return out;
}
export { learn };
