import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hook, live } from '../src/hook.js';
import { forecast, learn, perPercent, verdict, DEFAULTS } from '../src/forecast.js';
import { load, readClaude, readCodex, turns } from '../src/history.js';
import { config, quotaNow, readQuota, saveLearned, saveQuota, setConfig } from '../src/state.js';
import { backtest } from '../src/backtest.js';
import { main, report, setup, statusline, text } from '../src/cli.js';
import { bench, person } from '../bench/run.js';

const box = () => { const d = mkdtempSync(join(tmpdir(), 'bl-')); return { BRAKELIGHT_HOME: join(d, 'h'), CLAUDE_CONFIG_DIR: join(d, 'c'), CODEX_HOME: join(d, 'x'), PATH: process.env.PATH, d }; };
const lines = (a) => a.map((x) => JSON.stringify(x)).join('\n');
/** Every agent used to take u; turns end with the given number of agents. */
const brain = (env, tool, { u = 100, fans = [1, 2, 3], week = 100, quota = [] } = {}) => saveLearned(env, { at: 1e12, [tool]: { tool, runs: Array.from({ length: 30 }, () => ({ type: 'Explore', m: 'claude-opus-5', u, n: 10 })), fans, sizes: Array(40).fill(300), perPercent: { week, short: null }, quota } });
const spawn = (o = {}) => ({ hook_event_name: 'PreToolUse', session_id: 's', prompt_id: 'p', tool_name: 'Agent', tool_input: { subagent_type: 'Explore' }, model: 'claude-opus-5', ...o });
const cspawn = (o = {}) => ({ hook_event_name: 'PreToolUse', session_id: 's', turn_id: 'p', tool_name: 'collaborationspawn_agent', tool_input: { task_name: 'x', agent_type: 'Explore' }, model: 'claude-opus-5', ...o });
const decision = (r) => r?.hookSpecificOutput?.permissionDecision;
const at = { now: 1e12, start() {} };

test('reads a Claude Code agent once per reply, with its last token count', async () => {
  const e = box(), dir = join(e.CLAUDE_CONFIG_DIR, 'projects', 'p', 'sess', 'subagents'); mkdirSync(dir, { recursive: true });
  const f = join(dir, 'agent-1.jsonl'), a = (id, out, t) => ({ type: 'assistant', timestamp: t, message: { id, model: 'claude-opus-5-20260101', usage: { input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: out } } });
  writeFileSync(f, `${lines([{ type: 'user', promptId: 'P1' }, a('m1', 1, '2026-12-01T10:00:00Z'), a('m1', 50, '2026-12-01T10:00:01Z'), a('m2', 10, '2026-12-01T10:02:00Z')])}\n{"type":"assist`); writeFileSync(join(dir, 'agent-1.meta.json'), '{"agentType":"Explore"}');
  const [r] = await readClaude(f); assert.equal(r.type, 'Explore'); assert.equal(r.p, 'P1'); assert.equal(r.n, 2); assert.equal(r.m, 'claude-opus-5'); assert.equal(r.u, Math.round(200 * 4 + 2000 * 0.2 + 60 * 20)); assert.equal(r.e - r.t, 119000);
});
test('reads a Codex agent and its quota, and skips a repeated count', async () => {
  const e = box(), f = join(e.d, 'r.jsonl'), tok = (total) => ({ type: 'event_msg', timestamp: '2026-12-01T10:00:00Z', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 1000, cached_input_tokens: 900, output_tokens: 10 }, total_token_usage: { total } }, rate_limits: { primary: { used_percent: 3, window_minutes: 300, resets_at: 9 }, secondary: { used_percent: 7, window_minutes: 10080, resets_at: 99 } } } });
  writeFileSync(f, lines([{ type: 'session_meta', payload: { source: { subagent: { thread_spawn: { depth: 1, agent_role: 'explorer' } } } } }, { type: 'turn_context', payload: { turn_id: 'own', root_turn_id: 'ROOT', model: 'gpt-6-sol' } }, tok(1), tok(1), tok(2)]));
  const r = await readCodex(f); assert.equal(r[0].k, 'agent'); assert.equal(r[0].type, 'explorer'); assert.equal(r[0].p, 'ROOT'); assert.equal(r[0].n, 2); assert.equal(r[0].u, 2 * (100 * 50 + 900 * 2.5 + 10 * 250)); assert.deepEqual(r[1].q.map((x) => x[2]), [3, 7]);
});
test('learns what one percent weighs, and ignores a reset', () => {
  const rows = [1, 2, 3, 4].map((i) => ({ a: 'claude', k: 'main', t: i * 100 + 50, u: 500 })), q = [[100, 10080, 10, 5000], [200, 10080, 15, 5000], [300, 10080, 20, 5000], [400, 10080, 1, 9000], [500, 10080, 6, 9000]];
  assert.equal(perPercent(rows, 'claude', q).week, 100); assert.equal(perPercent(rows, 'claude', q.slice(0, 1)).week, null);
});
test('forecast adds open agents and those that usually follow', () => {
  const h = { runs: Array.from({ length: 20 }, () => ({ type: 'Explore', m: 'claude-opus-5', u: 100, n: 10 })), fans: [4, 4, 4, 4], sizes: [], perPercent: {} }, next = { type: 'Explore', model: 'claude-opus-5', steps: 0 };
  assert.equal(forecast(h, { next }).p50, 400); assert.equal(forecast(h, { agents: [{ done: true, u: 1000 }], next }).p50, 1300); assert.equal(forecast({ ...h, runs: h.runs.slice(0, 9) }, { next }), null);
  assert.equal(forecast(h, { next: { ...next, model: 'claude-haiku-4-5' } }).p50 < 400, true);
});
test('says no when the quota would run out', () => {
  const h = { perPercent: { week: 100, short: null }, sizes: [] }, f = { p50: 300, p80: 500, agents: 2 };
  assert.equal(verdict(h, f, { week: 50 }), null); assert.equal(verdict(h, f, { week: 95 }).why, 'week-end'); assert.equal(verdict(h, { ...f, p50: 1000, p80: 1500 }).why, 'week');
});
test('normal turns pass without a word', async () => { const e = box(); brain(e, 'claude'); for (let i = 0; i < 3; i++) assert.equal(await hook(spawn(), { env: e, ...at }), null); });
test('asks when a turn grows, and not again right after a yes', async () => {
  const e = box(); brain(e, 'claude', { u: 250 }); const r = [], go = async () => { const x = await hook(spawn(), { env: e, ...at }); r.push(decision(x) ?? '-'); await hook({ ...spawn(), hook_event_name: 'PostToolUse' }, { env: e, ...at }); };
  for (let i = 0; i < 12; i++) await go(); assert.deepEqual(r.slice(0, 5), ['-', '-', '-', 'ask', '-']); assert.equal(r.filter((x) => x === 'ask').length, 2);
});
test('Codex is refused, and only a typed message lifts it', async () => {
  const e = box(); brain(e, 'codex', { u: 600 }); const o = { env: e, ...at }; await hook(cspawn(), o); const r = await hook(cspawn(), o); assert.equal(decision(r), 'deny'); assert.match(r.hookSpecificOutput.permissionDecisionReason, /brakelight ok/);
  assert.equal(decision(await hook(cspawn(), o)), 'deny'); const say = (prompt) => hook({ hook_event_name: 'UserPromptSubmit', session_id: 's', turn_id: 'q', prompt }, o);
  await say('is brakelight ok?'); assert.equal(decision(await hook(cspawn({ turn_id: 'q' }), o)) ?? decision(await hook(cspawn({ turn_id: 'q' }), o)), 'deny');
  await say('brakelight ok, go on'); for (let i = 0; i < 5; i++) assert.equal(await hook(cspawn({ turn_id: 'z' }), o), null); await say('next thing'); await hook(cspawn({ turn_id: 'n' }), o); assert.equal(decision(await hook(cspawn({ turn_id: 'n' }), o)), 'deny');
});
test('without history it counts', async () => { const e = box(), r = []; for (let i = 0; i < 12; i++) r.push(decision(await hook(spawn(), { env: e, ...at }))); assert.equal(r.slice(0, 11).some(Boolean), false); assert.equal(r[11], 'ask'); });
test('tell mode never stops anything', async () => { const e = box(); brain(e, 'claude', { u: 5000 }); setConfig(e, 'mode', 'tell'); const r = await hook(spawn(), { env: e, ...at }); assert.equal(decision(r), undefined); assert.match(r.systemMessage, /heading for about/); });
test('a long agent is told once to finish, and stopped only if you chose that', async () => {
  const e = box(); brain(e, 'claude'); const o = { env: e, ...at }, step = () => hook({ hook_event_name: 'PostToolUse', session_id: 's', agent_id: 'A', agent_type: 'Explore', tool_name: 'Read' }, o); let r = []; for (let i = 1; i <= 90; i++) if (await step()) r.push(i); assert.deepEqual(r, [40]);
  setConfig(e, 'stop', 'on'); assert.equal((await step()).decision, 'block');
});
test('state follows agents through start and stop', () => { const l = live([{ e: 'spawn', turn: 'p', type: 'Explore' }, { e: 'start', id: 1, type: 'Explore' }, { e: 'step', id: 1 }, { e: 'stop', id: 1, u: 9 }], 'p'); assert.deepEqual(l.agents[0], { type: 'Explore', model: undefined, steps: 1, id: 1, at: undefined, done: true, u: 9 }); assert.equal(live([{ e: 'spawn', turn: 'p', at: 1 }], 'p', 2e5).agents.length, 0); assert.equal(live([{ e: 'spawn', turn: 'p', at: 1 }], 'p', 1e5).agents.length, 1); });
test('switched off means off', async () => { const e = box(); brain(e, 'claude', { u: 9000 }); assert.equal(await hook(spawn(), { env: { ...e, BRAKELIGHT_OFF: '1' }, ...at }), null); });
test('settings refuse nonsense', () => { const e = box(); assert.throws(() => setConfig(e, 'mode', 'maybe')); assert.throws(() => setConfig(e, 'turnWeek', '-3')); assert.throws(() => setConfig(e, 'zzz', '1')); setConfig(e, 'turnWeek', '25'); assert.equal(config(e).turnWeek, 25); assert.equal(config(box()).turnWeek, DEFAULTS.turnWeek); });
test('quota readings are kept when they change, and dropped after a reset', () => { const e = box(), q = (p) => ({ seven_day: { used_percentage: p, resets_at: 2000 } }); saveQuota(e, q(5), 1000); saveQuota(e, q(5), 2000); saveQuota(e, q(6), 3000); assert.equal(readQuota(e).length, 2); assert.equal(quotaNow(readQuota(e), 4000).week, 6); assert.equal(quotaNow(readQuota(e), 3e6).week, undefined); });
test('setup keeps your status line and a copy of your settings', () => {
  const e = box(); mkdirSync(e.CLAUDE_CONFIG_DIR, { recursive: true }); const f = join(e.CLAUDE_CONFIG_DIR, 'settings.json'); writeFileSync(f, '{"theme":"dark","statusLine":{"type":"command","command":"echo mine"}}'); setup(e);
  const s = JSON.parse(readFileSync(f, 'utf8')); assert.equal(s.theme, 'dark'); assert.match(s.statusLine.command, /brakelight\.js" statusline/); assert.ok(existsSync(`${f}.before-brakelight`)); assert.equal(statusline('{"rate_limits":{"seven_day":{"used_percentage":12,"resets_at":1}}}', e), 'mine'); assert.equal(readQuota(e)[0][2], 12); assert.equal(setup(e).again, true);
  writeFileSync(f, '{broken'); assert.throws(() => setup(e), /left it alone/); assert.equal(readFileSync(f, 'utf8'), '{broken');
});
test('replay knows only the past', () => { const rows = person(3, 1), full = backtest(rows, 'claude', { perPercent: { week: 1000, short: null } }), cut = turns(rows)[80].t, half = backtest(rows.filter((r) => r.t < cut), 'claude', { perPercent: { week: 1000, short: null } }); assert.deepEqual(half.map((x) => x.asked), full.slice(0, half.length).map((x) => x.asked)); });
test('benchmark stays honest', () => { for (const c of bench(12)) { assert.ok(c.under80 > 0.7 && c.under80 < 0.9, `${c.name} ${c.under80}`); if (c.big > 20) assert.ok(c.arm.brakelight.caught > 0.65); assert.ok(c.arm.brakelight.wrong < 0.25); } });
test('report, empty machine and bad commands', async () => {
  const e = box(), run = async (...a) => { let s = ''; const c = await main(a, e, (x) => { s += x; }); return [c, s]; }; assert.match((await run())[1], /No Claude Code or Codex/); assert.equal((await run('nope'))[0], 2); assert.equal((await run('--days', 'x'))[0], 2);
  const r = report(person(4, 1), 'claude'); assert.equal(r.knowsQuota, false); assert.match(text(r), /usual turn/); assert.doesNotMatch(text(r), /% of a week/); assert.ok(r.share > 0.5 && r.share <= 1); assert.equal((await load({ env: e })).length, 0); assert.ok(learn(person(4, 1), 'claude').fans.length);
});
