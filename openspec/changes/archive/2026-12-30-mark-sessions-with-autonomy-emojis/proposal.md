# Proposal

## Why

A managed session is titled `auto <stage emoji> <name> (<task id>)`. In the session manager's list the `auto` prefix spends columns the name needs, and the title does not say whether the task is `AFK` or `HITL`, so a session that needs the human looks like one that does not (linear:DOT-192).

## What Changes

- A new session is titled `🦾|<autonomy><stage> <name> (<task id>)`, as in `🦾|🌴🔥 Login fix (DOT-121)`. 🦾 marks the session as Autonomous's. The autonomy emoji is 🌴 for `AFK`, 🙋 for `HITL` and ❔ with no autonomy label; a task in `grill-me` shows its provisional label when it has one. The emojis are fixed in code.
- A session launched by a loop on another machine has 📡 instead of 🦾, and no longer a `⌂`: `📡|🌴🔥 …`.
- The loop's launch notice shows the pair before the stage, without 🦾 or 📡: `▶ launched 🌴📝 proposal beads:X-12`.
- The logbook heading shows the pair, in stage entries and the merge entry: `### 🌴🔥 grill-me · attempt 1`. The discard entry is unchanged.
- Sessions already open keep their `auto …` title until they end.

Not in scope: the stage emojis, the name inference, the session's group and the `⋯ launch` step line.

Release: `feat(autonomous)`, minor. Nothing outside the plugin reads the `auto` prefix, and the logbook finds entries by their marker, not their heading.

## Capabilities

### New Capabilities

none

### Modified Capabilities

- `stage-sessions`: the session title, and the autonomy emojis.
- `autonomous-loop`: the launch in the summary line.
- `stage-logbook`: a new requirement for the autonomy in the entry heading.
- `grill-me-stage`, `code-review-stage`, `external-review-stage`, `qa-stage`, `wrap-up-stage`: their launch scenario quotes the old title.
- `task-loop`: a scenario quotes the old launch line.

## Impact

`plugins/autonomous`: the session naming, the launch step's report data, the loop notices, the logbook header, the autonomy label definitions, their tests and the README. No configuration, record schema or host protocol changes.
