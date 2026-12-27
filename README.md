<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg">
    <img src="docs/banner-light.svg" alt="brakelight: see what subagents will cost before they run" width="100%">
  </picture>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-2b50d8?style=flat-square" alt="MIT license">
  <img src="https://img.shields.io/badge/dependencies-0-218a56?style=flat-square" alt="No dependencies">
  <img src="https://img.shields.io/badge/node-20%2B-2b50d8?style=flat-square" alt="Node 20 or newer">
</p>

<p align="center"><a href="README.zh-CN.md">简体中文</a> · <a href="#install">Install</a> · <a href="#how-well-does-it-work">How well does it work?</a> · <a href="#settings">Settings</a> · <a href="#limits">Limits</a></p>

One message, forty agents, and your week is gone. `brakelight` learns from your own logs what agents cost you, forecasts a turn while it grows, and asks before it gets out of hand.

<p align="center"><img src="docs/demo.svg" alt="brakelight report: 75% of usage went to subagents, with the heaviest turns"></p>

Look at your own past first. This only reads logs, and changes nothing:

```sh
npx github:mturacode/brakelight
```

## Install

```sh
# Claude Code, typed as messages
/plugin marketplace add mturacode/brakelight
/plugin install brakelight@brakelight

# Codex
codex plugin marketplace add mturacode/brakelight
codex plugin add brakelight@brakelight
```

Codex asks you to trust a plugin's hooks before they run. Say yes, or nothing happens.

From then on it stays quiet, until a turn is more likely than not to take 10% of your week. Then you see something like this:

> brakelight: with 7 agents so far, this turn is heading for about 12% of your week (1 in 5 chance of more than 19%). Turns that got this far usually end with 15.

**Claude Code** asks you. **Codex** hooks cannot ask, so the agent is told to work with what it has. Start your next message with `brakelight ok` to let that turn run. Only a typed message lifts the brake, so an agent cannot lift it alone.

An agent that made more tool calls than nine in ten of its kind is told once to finish and report.

### Percent of your week

Codex writes quota readings into its logs, so this works by itself. Claude Code shows them only to the status line. `npx github:mturacode/brakelight setup` lets brakelight listen there. Your own status line keeps working, and your old settings are saved next to the new ones. Until then, sizes are "times a usual turn".

## How well does it work?

I made up 300 developers for each column, so the truth is known. Each pair says: *noticed turns that really took 10% of a week or more / asked about turns that did not*.

| | light agents | usual agents | heavy agents |
|---|---|---|---|
| brakelight | 98% / 1% | 95% / 6% | 81% / 16% |
| fixed limit of 5 | 100% / 18% | 96% / 14% | 70% / 7% |
| fixed limit of 10 | 100% / 6% | 88% / 1% | 35% / 0% |
| fixed limit of 20 | 99% / 5% | 83% / 1% | 31% / 0% |

- A fixed limit works well **if you pick the right number for yourself**. brakelight learns that number from you.
- When it asked, a quarter to just over half of the turn's agents had already started. It limits a runaway turn. It does not prevent one.
- Its "1 in 5 chance of more" line held in 78% to 79% of turns (80% would be perfect).
- These people are simulated. Run it yourself with `npm run bench`, and see your own replay in the report.

## Settings

`npx github:mturacode/brakelight config <name> <value>`

| | default | |
|---|---|---|
| `mode` | `ask` | `ask`, `deny`, or `tell` (only says it) |
| `turnWeek` | `10` | percent of a week one turn may take |
| `turnShort` | `50` | the same for the 5-hour window, when the week is not known |
| `agents` | `12` | asks at this many agents while there is no history yet |
| `nudge` | `on` | tell a long agent to finish |
| `stop` | `off` | stop it at twice that length |

`BRAKELIGHT_OFF=1` switches everything off.

## Limits

- It needs about ten past agent runs before it can forecast.
- Weights come from public list prices. Your plan is charged differently, so percent is learned from your readings, not computed from prices.
- Tested live with Codex 0.180. The Claude Code hooks are tested with recorded inputs, not in a live session.
- Logs are read on your machine. Nothing is sent anywhere.

MIT
