import { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DAY, hash } from './util.js';
import { home } from './history.js';
import { DEFAULTS } from './forecast.js';

const dir = (env) => { const d = join(home(env), 'live'); mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };
const file = (env, sid) => join(dir(env), `${hash(sid)}.jsonl`);
/** Hooks run side by side, so state is a log that is only ever appended to. */
export const note = (env, sid, o) => appendFileSync(file(env, sid), `${JSON.stringify({ ...o, at: o.at ?? Date.now() })}\n`, { mode: 0o600 });
export function events(env, sid) { try { return readFileSync(file(env, sid), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; } }
export function sweep(env, now) { for (const f of readdirSync(dir(env))) { const p = join(dir(env), f); try { if (now - statSync(p).mtimeMs > 7 * DAY) unlinkSync(p); } catch {} } }

export function config(env = process.env) { let c = {}; try { c = JSON.parse(readFileSync(join(home(env), 'config.json'), 'utf8')); } catch {} return { ...DEFAULTS, ...c }; }
export function setConfig(env, k, v) {
  if (!(k in DEFAULTS)) throw new Error(`Settings are: ${Object.keys(DEFAULTS).join(', ')}`);
  const d = DEFAULTS[k], x = typeof d === 'number' ? Number(v) : typeof d === 'boolean' ? { on: true, true: true, off: false, false: false }[v] : v;
  if (x === undefined || Number.isNaN(x) || (typeof x === 'number' && x <= 0) || (k === 'mode' && !['ask', 'deny', 'tell'].includes(x))) throw new Error(`${k} cannot be "${v}"`);
  let c = {}; try { c = JSON.parse(readFileSync(join(home(env), 'config.json'), 'utf8')); } catch {}
  mkdirSync(home(env), { recursive: true, mode: 0o700 }); writeFileSync(join(home(env), 'config.json'), `${JSON.stringify({ ...c, [k]: x }, null, 1)}\n`);
}

const samples = (env) => join(home(env), 'quota.jsonl');
/** Claude Code tells the quota only to the status line. Every change is written down. */
export function saveQuota(env, limits, now = Date.now()) {
  const old = readQuota(env), out = [];
  for (const [k, min] of [['five_hour', 300], ['seven_day', 10080]]) { const w = limits?.[k]; if (typeof w?.used_percentage !== 'number') continue; const p = old.filter((x) => x[1] === min).at(-1); if (!p || p[2] !== w.used_percentage || p[3] !== w.resets_at) out.push([now, min, w.used_percentage, w.resets_at ?? 0]); }
  if (out.length) { mkdirSync(home(env), { recursive: true, mode: 0o700 }); appendFileSync(samples(env), out.map((x) => `${JSON.stringify(x)}\n`).join(''), { mode: 0o600 }); }
}
export function readQuota(env) { try { return readFileSync(samples(env), 'utf8').split('\n').filter(Boolean).slice(-20000).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; } }
/** Latest reading of each window that has not been reset since. */
export function quotaNow(list, now = Date.now()) { const o = {}; for (const x of [...list].sort((a, b) => a[0] - b[0])) if (!x[3] || x[3] * 1000 > now) o[x[1] <= 1440 ? 'short' : 'week'] = x[2]; return o; }

const brain = (env) => join(home(env), 'learned.json');
export const saveLearned = (env, x) => { mkdirSync(home(env), { recursive: true, mode: 0o700 }); writeFileSync(brain(env), JSON.stringify(x), { mode: 0o600 }); };
export const readLearned = (env) => { try { return JSON.parse(readFileSync(brain(env), 'utf8')); } catch { return null; } };
