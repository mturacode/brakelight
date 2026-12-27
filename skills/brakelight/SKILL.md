---
name: brakelight
description: Shows what subagents cost the user, from their own Claude Code and Codex logs. Use when they ask why their quota ran out, what their agents cost, or how to spend less on subagents.
---

Run `node "<this skill's folder>/../../bin/brakelight.js" --json` and answer from its numbers.

- Lead with the share of usage that went to subagents, then the one or two heaviest turns.
- `week` is percent of a weekly quota. `times` means times a usual turn, used when quota readings are not known yet. Never turn `times` into percent or money.
- If one agent type takes most of the share, suggest what to change there: a smaller model, a narrower task, fewer at once.
- `replay` is what the brake would have done on past turns. It is a replay, not a saving that happened.
- If brakelight stopped you from starting an agent, do not look for a way around it. Work with what you have, or tell the user what the agent was for. Only a message from the user that starts with "brakelight ok" lifts it.
