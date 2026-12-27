import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { clean, load, readClaude, readCodex } from './history.js';
import { forecast, learn, perPercent, verdict } from './forecast.js';
import { config, events, note, quotaNow, readLearned, readQuota, saveLearned, sweep } from './state.js';
import { DAY, quantile } from './util.js';

const SPAWN = /^(?:Agent|Task)$|spawn_agent$/;
export const toolOf = (i) => (/spawn_agent$/.test(i.tool_name ?? '') || /[\\/](?:sessions|archived_sessions)[\\/]/.test(i.transcript_path ?? '') || i.turn_id ? 'codex' : 'claude');
const pct = (x) => (x < 1 ? 'under 1%' : `${Math.round(x)}%`);

/** Learns from the logs. Runs in the background; the hooks only ever read the result. */
export async function refresh(env = process.env, now = Date.now()) {
  const rows = await load({ env, since: now - 60 * DAY }), q = readQuota(env), out = { at: now };
  for (const t of ['claude', 'codex']) { const h = learn(rows, t); if (t === 'claude') h.perPercent = perPercent(rows, t, q); h.runs = h.runs.slice(-600).map(({ type, m, u, n }) => ({ type, m, u, n })); h.fans = h.fans.slice(-400); h.sizes = h.sizes.slice(-1500); h.quota = t === 'claude' ? [] : rows.filter((r) => r.k === 'quota').flatMap((r) => r.q).slice(-40); out[t] = h; }
  saveLearned(env, out); sweep(env, now); return out;
}
function background(env) { try { spawn(process.execPath, [fileURLToPath(new URL('../bin/brakelight.js', import.meta.url)), 'refresh'], { detached: true, stdio: 'ignore', env, windowsHide: true }).unref(); } catch {} }

/** The turn as the hooks have seen it so far. */
export function live(ev, turn, now = Date.now()) {
  const agents = []; let allowed = 0;
  for (const e of ev) {
    if (e.e === 'spawn' && e.turn === turn) agents.push({ type: e.type, model: e.model, steps: 0, id: null, at: e.at });
    else if (e.e === 'start') { const a = agents.find((x) => !x.id && (x.type === e.type || !x.type)) ?? agents.find((x) => !x.id); if (a) a.id = e.id; }
    else if (e.e === 'step') { const a = agents.find((x) => x.id === e.id); if (a) a.steps++; }
    else if (e.e === 'stop') { const a = agents.find((x) => x.id === e.id); if (a) { a.done = true; if (e.u !== undefined) a.u = e.u; } }
    else if (e.e === 'prompt') allowed = e.ok ? 1e9 : 0;
    else if (e.e === 'ok' && e.turn === turn) allowed = Math.max(allowed, e.level);
  }
  // A start that was refused elsewhere never becomes an agent.
  return { agents: agents.filter((a) => a.id || !a.at || now - a.at < 12e4), allowed };
}

export function sentence(f, v) {
  const odds = (x) => (pct(x.p80) === pct(x.p50) ? '' : ` (1 in 5 chance of more than ${pct(x.p80)})`), w = v.week ? `about ${pct(v.week.p50)} of your week${odds(v.week)}` : v.short ? `about ${pct(v.short.p50)} of your 5-hour quota${odds(v.short)}` : `about ${Math.round(v.times)} times a usual turn of yours`;
  const end = v.why === 'week-end' ? ' That could finish your week.' : v.why === 'short-end' ? ' That could finish your 5 hours.' : '';
  return `brakelight: with ${f.agents} agent${f.agents === 1 ? '' : 's'} so far, this turn is heading for ${w}.${end}${f.more > 0 ? ` Turns that got this far usually end with ${f.agents + f.more}.` : ''}`;
}

export async function hook(i, { env = process.env, now = Date.now(), start = background } = {}) {
  if (env.BRAKELIGHT_OFF) return null;
  const name = i.hook_event_name, tool = toolOf(i), sid = `${tool}:${i.session_id}`, turn = i.prompt_id ?? i.turn_id ?? 'turn', out = (o) => ({ hookSpecificOutput: { hookEventName: name, ...o } });
  if (name === 'SessionStart' || name === 'Stop') { const b = readLearned(env); if (!b || now - b.at > (name === 'Stop' ? 20 : 60) * 6e4) start(env); return null; }
  // Only a message typed by the user lifts the brake. A command would let the agent lift it alone.
  if (name === 'UserPromptSubmit') { note(env, sid, { e: 'prompt', ok: /^\s*brakelight ok\b/i.test(i.prompt ?? '') }); return null; }
  if (name === 'SubagentStart') { note(env, sid, { e: 'start', id: i.agent_id, type: i.agent_type ?? 'default' }); return null; }
  if (name === 'SubagentStop') { let u; try { u = (await (tool === 'claude' ? readClaude : readCodex)(i.agent_transcript_path)).reduce((a, r) => a + (r.u ?? 0), 0); } catch {} note(env, sid, { e: 'stop', id: i.agent_id, u: u || undefined }); return null; }
  const c = config(env);

  if (name === 'PreToolUse' && SPAWN.test(i.tool_name ?? '')) {
    const type = i.tool_input?.subagent_type ?? i.tool_input?.agent_type ?? (tool === 'codex' ? 'default' : 'general-purpose'), model = clean(i.tool_input?.model ?? i.model), next = { type, model, steps: 0 };
    // An agent that starts agents belongs to the turn that started it. Its own turn id is another one.
    const ev = events(env, sid), root = i.agent_id ? ev.filter((e) => e.e === 'spawn').at(-1)?.turn ?? turn : turn, { agents, allowed } = live(ev, root), h = readLearned(env)?.[tool], f = h ? forecast(h, { agents, next }) : null;
    let v = f ? verdict(h, f, quotaNow(tool === 'claude' ? readQuota(env) : h.quota, now), c) : null, level = v ? (v.week ?? v.short)?.p50 ?? v.times : 0, text = v ? sentence(f, v) : '';
    if (!f && agents.length + 1 >= c.agents) { v = { why: 'count' }; level = agents.length + 1; text = `brakelight: this would be agent number ${agents.length + 1} in one turn. There is not enough history yet to say what that costs.`; }
    // Once you said yes, it asks again only when things look twice as heavy.
    if (!v || level < 2 * allowed) { note(env, sid, { e: 'spawn', turn: root, type, model }); return null; }
    note(env, sid, { e: 'asked', turn: root, level });
    if (c.mode === 'tell') { note(env, sid, { e: 'spawn', turn: root, type, model }); note(env, sid, { e: 'ok', turn: root, level }); return { ...out({ additionalContext: `${text} Start no more agents than you need.` }), systemMessage: text }; }
    if (c.mode === 'deny' || tool === 'codex') return out({ permissionDecision: 'deny', permissionDecisionReason: `${text} Do not start this agent now. Use what the running ones bring back, do the rest yourself, or ask the user. Only the user can allow it, by sending a message that starts with: brakelight ok` });
    return out({ permissionDecision: 'ask', permissionDecisionReason: text });
  }
  if (name === 'PostToolUse' && SPAWN.test(i.tool_name ?? '') && !i.agent_id) {
    // It ran, so a question that was open was answered with yes.
    const ev = events(env, sid), a = ev.filter((e) => e.turn === turn && (e.e === 'asked' || e.e === 'spawn' || e.e === 'ok')).at(-1);
    if (a?.e === 'asked') { note(env, sid, { e: 'ok', turn, level: a.level }); note(env, sid, { e: 'spawn', turn, type: i.tool_input?.subagent_type ?? 'general-purpose', model: clean(i.tool_input?.model ?? i.model) }); }
    return null;
  }
  if (name === 'PostToolUse' && i.agent_id) {
    note(env, sid, { e: 'step', id: i.agent_id });
    if (!c.nudge && !c.stop) return null;
    const ev = events(env, sid), n = ev.filter((e) => e.e === 'step' && e.id === i.agent_id).length, h = readLearned(env)?.[tool], past = (h?.runs ?? []).filter((r) => r.type === i.agent_type).map((r) => r.n), all = past.length >= 8 ? past : (h?.runs ?? []).map((r) => r.n), limit = Math.max(40, all.length >= 10 ? Math.ceil(quantile(all, 0.9)) : 60);
    if (c.nudge && n === limit) return out({ additionalContext: `You have made ${n} tool calls, more than ${all.length >= 10 ? 'nine in ten runs like yours' : 'most runs need'}. Each further call resends everything you have read. Finish with what you have: report what you found, what is missing and where you would look next.` });
    if (c.stop && n >= 2 * limit) return { decision: 'block', reason: `Stop here. ${n} tool calls, twice the limit. Write your report now with what you have.` };
  }
  return null;
}

