import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { DAY, hash, jsonl } from './util.js';
import { weight } from './cost.js';

const FORMAT = 3;
export const home = (env = process.env) => env.BRAKELIGHT_HOME ?? join(env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'brakelight');
export function roots(env = process.env) {
  const c = env.CLAUDE_CONFIG_DIR ? env.CLAUDE_CONFIG_DIR.split(',').map((d) => join(d.trim(), 'projects')) : [join(homedir(), '.claude', 'projects')], x = env.CODEX_HOME ?? join(homedir(), '.codex');
  return { claude: c, codex: [join(x, 'sessions'), join(x, 'archived_sessions')] };
}
export const clean = (m) => String(m ?? 'unknown').replace(/^(?:.*\/)?(?:\w+\.)?anthropic\./, '').replace(/\[1m\]$/, '').replace(/-20\d{6}$/, '');

/** Cost after every tenth request, so a run that is under way can be compared with runs that got as far. */
class Tally {
  constructor() { this.units = 0; this.steps = 0; this.at = []; this.late = 0; this.fresh = 0; this.read = 0; this.wrote = 0; this.out = 0; }
  add(u, model) { const x = weight(u, model); this.units += x; this.steps++; if (this.steps > 80) this.late += x; if (this.steps % 10 === 0) this.at.push(Math.round(this.units)); this.fresh += u.input; this.read += u.read; this.wrote += u.write; this.out += u.output; }
  row(o) { return { ...o, u: Math.round(this.units), n: this.steps, at: this.at, late: Math.round(this.late), tok: this.fresh + this.read + this.wrote + this.out, read: this.read }; }
}

/** One Claude Code file: a session, or one subagent of it. Costs are grouped by the prompt that caused them. */
export async function readClaude(file) {
  const agent = file.includes(`${sep}subagents${sep}`), last = new Map(); let prompt = null, first = null, type = 'main', depth = 0;
  if (agent) { try { const m = JSON.parse(readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8')); type = m.agentType ?? 'unknown'; depth = m.spawnDepth ?? 1; } catch { type = 'unknown'; depth = 1; } }
  const turn = new Map(), order = [];
  for await (const [o] of jsonl(file, (l) => l.includes('"usage"') || l.includes('"promptId"'))) {
    if (o.promptId) prompt = o.promptId;
    if (o.type !== 'assistant' || !o.message?.usage || o.message.model === '<synthetic>') continue;
    // One reply is several lines with one id. The last line has the final output count.
    const id = o.message.id ?? o.uuid; if (!last.has(id)) order.push(id);
    first ??= Date.parse(o.timestamp) || 0; last.set(id, { u: o.message.usage, m: clean(o.message.model), p: prompt, t: Date.parse(o.timestamp) || 0 });
  }
  for (const id of order) { const x = last.get(id), k = agent ? 'run' : x.p ?? 'none'; if (!turn.has(k)) turn.set(k, { tally: new Tally(), t: x.t, m: x.m, p: x.p }); turn.get(k).e = x.t; turn.get(k).tally.add({ input: x.u.input_tokens ?? 0, read: x.u.cache_read_input_tokens ?? 0, write: x.u.cache_creation_input_tokens ?? 0, output: x.u.output_tokens ?? 0 }, x.m); }
  return [...turn.values()].map((x) => x.tally.row({ a: 'claude', k: agent ? 'agent' : 'main', type, depth, m: x.m, p: x.p, t: x.t, e: x.e }));
}

/** One Codex file: a thread. The quota readings in it teach us what a percent costs. */
export async function readCodex(file) {
  const turns = new Map(), quota = []; let agent = false, type = 'main', depth = 0, turn = null, model = 'unknown', seen = '';
  for await (const [o] of jsonl(file, (l) => /"type":\s*"(?:session_meta|turn_context|token_count)"/.test(l.slice(0, 400)))) {
    const p = o.payload ?? {}, t = Date.parse(o.timestamp) || 0;
    if (o.type === 'session_meta') { const s = p.source?.subagent?.thread_spawn; if (p.source?.subagent || p.thread_source === 'subagent') { agent = true; type = p.agent_role ?? s?.agent_role ?? 'default'; depth = s?.depth ?? 1; } continue; }
    if (o.type === 'turn_context') { turn = p.root_turn_id ?? p.turn_id ?? turn; model = clean(p.model ?? model); continue; }
    if (p.type !== 'token_count') continue;
    const r = p.rate_limits; if (r?.primary || r?.secondary) for (const w of [r.primary, r.secondary]) if (w?.used_percent !== undefined && w.window_minutes) quota.push([t, w.window_minutes, w.used_percent, w.resets_at ?? 0]);
    const u = p.info?.last_token_usage; if (!u) continue; const sig = JSON.stringify(p.info.total_token_usage ?? u); if (sig === seen) continue; seen = sig;
    const k = agent ? 'run' : turn ?? 'none'; if (!turns.has(k)) turns.set(k, { tally: new Tally(), t, m: model, p: turn });
    turns.get(k).e = t; turns.get(k).tally.add({ input: Math.max(0, (u.input_tokens ?? 0) - (u.cached_input_tokens ?? 0) - (u.cache_write_input_tokens ?? 0)), read: u.cached_input_tokens ?? 0, write: u.cache_write_input_tokens ?? 0, output: u.output_tokens ?? 0 }, model);
  }
  const rows = [...turns.values()].map((x) => x.tally.row({ a: 'codex', k: agent ? 'agent' : 'main', type, depth, m: x.m, p: x.p, t: x.t, e: x.e }));
  if (quota.length) rows.push({ a: 'codex', k: 'quota', t: quota[0][0], q: changes(quota) });
  return rows;
}

/** Readings that differ from the one before in the same window. */
const changes = (q) => { const last = {}; return q.filter((x) => { const p = last[x[1]]; last[x[1]] = x; return !p || p[2] !== x[2] || p[3] !== x[3]; }); };
function* walk(d) { let l; try { l = readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of l) { const p = join(d, e.name); if (e.isDirectory()) { if (e.name !== 'tool-results' && e.name !== 'memory') yield* walk(p); } else if (e.name.endsWith('.jsonl')) yield p; } }

export async function load({ env = process.env, since = 0, onProgress } = {}) {
  const r = roots(env), dir = home(env), where = join(dir, `history-${hash(JSON.stringify(r))}.json`), files = [];
  for (const [a, ds] of Object.entries(r)) for (const d of ds) for (const f of walk(d)) { const s = statSync(f, { throwIfNoEntry: false }); if (s?.size && s.mtimeMs >= since) files.push([a, f, s.size, Math.round(s.mtimeMs)]); }
  let old = {}; try { const j = JSON.parse(readFileSync(where, 'utf8')); if (j.format === FORMAT) old = j.files; } catch {}
  const next = { ...old }; let i = 0, fresh = 0;
  for (const [a, f, size, at] of files) {
    const id = hash(f); if (next[id]?.size !== size || next[id]?.at !== at) { try { next[id] = { size, at, rows: await (a === 'claude' ? readClaude : readCodex)(f) }; fresh++; } catch { continue; } }
    onProgress?.(++i, files.length);
  }
  if (fresh || !existsSync(where)) { mkdirSync(dir, { recursive: true, mode: 0o700 }); const tmp = `${where}.${process.pid}`; writeFileSync(tmp, JSON.stringify({ format: FORMAT, files: next }), { mode: 0o600 }); renameSync(tmp, where); }
  return Object.values(next).flatMap((x) => x.rows).filter((x) => x.t >= since).sort((x, y) => x.t - y.t);
}

/** Turns with everything their prompt caused, main thread and agents together. */
export function turns(rows) {
  const m = new Map();
  for (const r of rows) { if (r.k === 'quota') continue; const id = `${r.a}:${r.p ?? `${r.t}`}`; let x = m.get(id); if (!x) m.set(id, (x = { id, a: r.a, t: r.t, main: 0, runs: [] })); x.t = Math.min(x.t, r.t); if (r.k === 'main') x.main += r.u; else x.runs.push(r); }
  return [...m.values()].sort((a, b) => a.t - b.t);
}
export { DAY, basename, dirname };
