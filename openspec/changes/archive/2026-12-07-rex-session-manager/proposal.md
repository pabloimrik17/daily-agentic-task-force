# Proposal

## Why

The autonomous runner opens every stage session through Agent of Empires (`aoe`), wired in as the only session manager. Rex is now the terminal the agents run in day to day, and it reports what a program is doing (working, blocked on a person, idle, exited) and how to resume it without scraping the screen. The session manager contract already exists, but it is selected nowhere and parts of it are shaped by AoE.

## What Changes

- Add **Rex** as a second session manager behind the existing contract. A managed session in Rex is one tab holding one terminal, in the Rex session of the task's project.
- Add the setting `sessions.manager` (`rex` or `aoe`), optional, with **`rex` as the shipped default**. A user who sets nothing moves from AoE to Rex for new launches; `"manager": "aoe"` keeps the old behaviour. The configuration schema stays `autonomous.config.v1`.
- Add the flag `--session-manager <rex|aoe>` to the commands that can launch a session: the run (with or without `--task`), the loop, the task loop and the loop restart. Precedence: flag, then the user's file, then the shipped default.
- An attempt stays with the session manager that launched it: reconcile, discard and the captures use the manager in the attempt's record, so attempts opened in AoE before the update are still followed in AoE.
- No fallback between managers: when the selected manager cannot be reached, nothing is launched and the reason names the failed command.
- Adjust the contract where it was shaped by AoE: the project's group is decided by the manager instead of by the launch (AoE: the one existing group that matches, else a new group named in sentence case, as today; Rex: an existing session or a new one), and the recovery of a pending attempt asks the manager with the path, the title and the attempt id (Rex finds it by an exact label).
- AoE stays supported with no change of behaviour and no retirement date.

Not in this change: merging `create` and `start` into one operation (kept as a follow-up), showing why an agent is blocked (permission, question, credential), and Rex sessions on another machine.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `stage-sessions`: supported session managers, an attempt keeps its manager, no fallback, placement of a session in the project's group, the shape and the observed state of a Rex session, recovery of a pending attempt per manager, and trust of the workspace worded for both managers.
- `label-contract`: the `sessions` block gains `manager`, with `rex` as the shipped default, and `profile` becomes a setting of AoE only.
- `autonomous-run`: the run accepts `--session-manager`.
- `autonomous-loop`: the loop and its restart accept `--session-manager`, recorded with the loop's arguments.
- `task-loop`: a task loop accepts `--session-manager`.

## Impact

- Code, all under `plugins/autonomous/src`: `sessions/` (contract, a new Rex adapter, a registry, the AoE adapter moved to the adjusted contract), `attempts/` (launch, reconcile, discard, record and state validation), `config.ts`, `config.defaults.json`, `config.example.json`, `args.ts`, `run.ts`, `runner.ts`, `loop/` (recorded arguments, restart).
- Documentation: the plugin README (requirements, settings table, session manager section, flags), `GLOSSARY.md`, the command prompts under `commands/`, and one ADR.
- Dependencies: the `rex` CLI on `PATH` (verified against 1.0.1) when the manager is Rex; `aoe` only for users who keep it or still have attempts opened in it. No package dependency changes.
- Release: `feat(autonomous)`, a minor version. The default change is announced in the README; no migration of the user's file is needed.
- Users: a person with open AoE attempts keeps `aoe` installed until they are finalised or discarded.
