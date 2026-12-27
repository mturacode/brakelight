import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { home, load, turns } from './history.js';
import { learn, perPercent } from './forecast.js';
import { backtest } from './backtest.js';
import { hook, refresh } from './hook.js';
import { config, readQuota, saveQuota, setConfig } from './state.js';
import { DAY, median, quantile, sum } from './util.js';

const HELP = `brakelight - see what a turn's subagents will cost before they run

  brakelight              what agents cost you, and when it would have asked
  brakelight setup        let the Claude Code status line share your quota readings
  brakelight config       show settings
  brakelight config k v   change one: mode ask|deny|tell, turnWeek, turnShort, agents, nudge on|off, stop on|off

  --days N   how far back to look (default 60)
  --json     the same as data`;
const stdin = () => { try { return readFileSync(0, 'utf8'); } catch { return ''; } };
const NAME = { claude: 'Claude Code', codex: 'Codex' };

export function report(rows, tool, samples = []) {
  const mine = rows.filter((r) => r.a === tool), h = learn(rows, tool); if (tool === 'claude') h.perPercent = perPercent(rows, tool, samples); if (!mine.some((r) => r.k !== 'quota')) return null;
  const ts = turns(mine), all = sum(ts.map((t) => t.main + sum(t.runs.map((r) => r.u)))), agents = sum(h.runs.map((r) => r.u)), usual = median(h.sizes) || 1, b = backtest(rows, tool, { perPercent: h.perPercent }), types = new Map();
  for (const r of h.runs) { if (!types.has(r.type)) types.set(r.type, []); types.get(r.type).push(r); }
  const asked = b.filter((x) => x.asked), judged = b.filter((x) => x.first), W = h.perPercent.week, size = (u) => (W ? { week: u / W } : { times: u / usual });
  return { tool, turns: ts.length, withAgents: h.fans.length, runs: h.runs.length, share: all ? agents / all : 0, knowsQuota: !!(W || h.perPercent.short),
    heaviest: ts.filter((t) => t.runs.length).map((t) => ({ t: t.t, agents: t.runs.length, ...size(sum(t.runs.map((r) => r.u))) })).sort((x, y) => (y.week ?? y.times) - (x.week ?? x.times)).slice(0, 5),
    types: [...types].map(([type, r]) => ({ type, runs: r.length, share: sum(r.map((x) => x.u)) / agents, calls: Math.round(median(r.map((x) => x.n))), calls90: Math.round(quantile(r.map((x) => x.n), 0.9)) })).sort((x, y) => y.share - x.share).slice(0, 8),
    replay: { judged: judged.length, asked: asked.length, after: asked.length ? sum(asked.map((x) => x.final - x.asked.committed)) / agents : 0, under80: judged.length >= 20 ? judged.filter((x) => x.final <= x.first.p80).length / judged.length : null } };
}

const P = (x) => (x > 0 && x < 0.01 ? '<1%' : `${Math.round(x * 100)}%`), big = (x) => (x.week !== undefined ? `${x.week < 1 ? '<1' : Math.round(x.week)}% of a week` : `${x.times < 10 ? x.times.toFixed(1) : Math.round(x.times)}x a usual turn`);
export function text(r, { color = false } = {}) {
  const c = (n) => (s) => (color ? `\x1b[${n}m${s}\x1b[0m` : s), B = c(1), D = c(2), R = c(31), L = [], bar = (x) => R('█'.repeat(Math.round(x * 24))) + D('░'.repeat(24 - Math.round(x * 24)));
  L.push('', `${B(NAME[r.tool])}  ${r.turns} turns, ${r.withAgents} of them started agents (${r.runs} runs)`, '');
  if (!r.runs) return [...L, 'No subagents yet, so there is nothing to brake.', ''].join('\n');
  L.push(`${bar(r.share)}  ${B(P(r.share))} of your usage went to subagents`, '', B('Heaviest turns')); for (const x of r.heaviest) L.push(`  ${new Date(x.t).toISOString().slice(0, 10)}  ${String(x.agents).padStart(3)} agent${x.agents === 1 ? ' ' : 's'}  ${big(x)}`);
  const w = Math.max(10, ...r.types.map((t) => t.type.length)); L.push('', B(`${'Agent'.padEnd(w + 2)}  runs  share  tool rounds (usual / 9 in 10)`)); for (const t of r.types) L.push(`  ${t.type.padEnd(w)}  ${String(t.runs).padStart(4)}  ${P(t.share).padStart(5)}  ${t.calls} / ${t.calls90}`);
  const y = r.replay; L.push('', B('If brakelight had been on')); L.push(y.judged < 10 ? '  Not enough history to replay yet.' : y.asked ? `  It would have asked in ${y.asked} of ${y.judged} turns with agents. ${P(y.after)} of all agent usage came after those questions.` : `  It would not have asked once in ${y.judged} turns.`);
  if (y.under80 !== null) L.push(`  At the first agent it gives an 80% line. The turn ended under it ${P(y.under80)} of the time.`);
  if (!r.knowsQuota) L.push('', D(r.tool === 'claude' ? 'Sizes are relative, because your quota readings are not known yet. Run "brakelight setup" to get percent of a week.' : 'Sizes are relative until Codex has logged enough quota readings.'));
  return [...L, ''].join('\n');
}

/** Copies itself to a fixed place, so the status line keeps working after an update of the plugin or the npx cache. */
export function setup(env = process.env) {
  const app = join(home(env), 'app'), root = fileURLToPath(new URL('..', import.meta.url)); for (const d of ['bin', 'src']) cpSync(join(root, d), join(app, d), { recursive: true }); copyFileSync(join(root, 'package.json'), join(app, 'package.json'));
  const dir = env.CLAUDE_CONFIG_DIR?.split(',')[0].trim() ?? join(homedir(), '.claude'), file = join(dir, 'settings.json'); let s = {};
  if (existsSync(file)) { try { s = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new Error(`${file} is not valid JSON, so I left it alone.`); } }
  const old = s.statusLine?.command ?? ''; if (old.includes('brakelight.js')) return { file, again: true };
  if (existsSync(file)) copyFileSync(file, `${file}.before-brakelight`); mkdirSync(dir, { recursive: true });
  if (old) writeFileSync(join(home(env), 'statusline.json'), JSON.stringify({ command: old }));
  s.statusLine = { ...(s.statusLine ?? {}), type: 'command', command: `node "${join(app, 'bin', 'brakelight.js')}" statusline` }; writeFileSync(file, `${JSON.stringify(s, null, 2)}\n`); return { file, kept: old };
}

export function statusline(input, env = process.env) {
  let j = {}; try { j = JSON.parse(input); } catch {} const q = j.rate_limits; if (q) saveQuota(env, q);
  let keep; try { keep = JSON.parse(readFileSync(join(home(env), 'statusline.json'), 'utf8')).command; } catch {}
  if (keep) { try { return execSync(keep, { input, encoding: 'utf8', env, timeout: 5000, stdio: ['pipe', 'pipe', 'ignore'] }).trimEnd(); } catch { return ''; } }
  const w = [['5h', q?.five_hour], ['week', q?.seven_day]].filter(([, x]) => typeof x?.used_percentage === 'number').map(([n, x]) => `${n} ${Math.round(x.used_percentage)}%`); return [j.model?.display_name, ...w].filter(Boolean).join('  ');
}

export async function main(argv, env = process.env, out = (s) => process.stdout.write(`${s}\n`)) {
  const a = [...argv], flag = (n) => { const i = a.indexOf(n); return i < 0 ? null : a.splice(i, 2)[1]; }, days = flag('--days') ?? '60', json = a.includes('--json'); if (json) a.splice(a.indexOf('--json'), 1); const cmd = a[0] ?? 'report';
  if (cmd === 'hook') { try { const r = await hook(JSON.parse(stdin()), { env }); if (r) out(JSON.stringify(r)); } catch {} return 0; } // A broken brake must never stop the car.
  if (cmd === 'statusline') { out(statusline(stdin(), env)); return 0; }
  if (cmd === 'refresh') { await refresh(env); return 0; }
  if (['help', '--help', '-h'].includes(cmd)) { out(HELP); return 0; }
  if (cmd === 'setup') { const r = setup(env); out(r.again ? 'Already set up.' : `Done. ${r.file} now runs the brakelight status line${r.kept ? ', which still shows yours' : ''}. The old file is next to it, ending in .before-brakelight.\nAfter your weekly quota has moved by 4 points, brakelight speaks in percent of a week.`); return 0; }
  if (cmd === 'config') { if (a.length === 3) setConfig(env, a[1], a[2]); else if (a.length !== 1) { out(HELP); return 2; } out(Object.entries(config(env)).map(([k, v]) => `${k.padEnd(10)} ${v}`).join('\n')); return 0; }
  if (cmd !== 'report') { out(`Unknown command: ${cmd}\n\n${HELP}`); return 2; }
  if (!(Number(days) > 0)) { out('--days needs a number above 0'); return 2; }
  const rows = await load({ env, since: Date.now() - Number(days) * DAY }), r = ['claude', 'codex'].map((t) => report(rows, t, t === 'claude' ? readQuota(env) : [])).filter(Boolean);
  if (json) { out(JSON.stringify(r, null, 1)); return 0; } if (!r.length) { out('No Claude Code or Codex sessions found on this machine.'); return 0; }
  out(r.map((x) => text(x, { color: process.stdout.isTTY && !env.NO_COLOR })).join('\n')); return 0;
}
