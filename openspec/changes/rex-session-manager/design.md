# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- The contract exists: `sessions/manager.ts` defines `SessionManager` (`create`, `start`, `observe`, `findByPath`, `listGroups`, `capture`, `remove`) and `sessions/aoe.ts` implements it. `run.ts` wires `aoeSessions` as the only factory, and `attempts/launch.ts`, `reconcile.ts` and `discard.ts` each receive one `SessionManager`.
- The attempt record already stores `session.manager`, and `attempts/state.ts` accepts only `"aoe"` there.
- The launch derives the group itself: it calls `listGroups()` and matches the repository name. `groupFor` in `workspace/infer.ts` returns the one group whose last segment matches, and otherwise (none, or several) the directory's name in sentence case, which `aoe add --group` creates.
- `loop/restart.ts` imports `shellQuote` from `sessions/aoe.ts`.
- Rex 1.0.1 (API revision 31), checked on this machine:
    - A Rex session holds windows (tabs), and a window holds blocks (terminals). Ids are stable; a block keeps its id when its tab moves to another session.
    - `session.new_window` and `session.create` take an `idempotency_key`; `session.create` can create its first window in the same call.
    - The terminal block takes `command` as an argument list, `cwd`, a label and an exit policy, so nothing is spliced into a shell string.
    - A terminal answers `process` (the foreground program and `last_exit`), `program_status` (the records programs report with OSC 7501: `idle`, `working`, `done`, `blocked`, `error`) and `program_resume_records` (for Claude Code, `claude --resume <uuid>`, reported by the hook of `rex skill setup`).
    - Claude Code 2.1.337 and Codex 0.173.0 both report `program_status`. For Codex only `working` and `error` were seen.
    - A command on a block that no longer exists fails with exit code 3 and "not found".
    - After a server restart Rex restores tabs and resumes Claude Code in the same terminal; a program it does not trust comes back as a plain shell.

## Goals / Non-Goals

**Goals:**

- Rex and AoE behind one contract, selected per launch and fixed per attempt.
- No branch on the manager's name outside `sessions/`.
- AoE's observable behaviour unchanged.

**Non-Goals:**

- Merging `create` and `start`, or retiring the `created` attempt state. Kept as a follow-up task (D3).
- Exposing why an agent is blocked (`kind`, `msg`); `needsHuman` stays a boolean.
- Rex on another machine (`rex -S`); always the local server.
- Retiring AoE or its `sessions.profile`.
- Migrating open AoE attempts to Rex.

## Decisions

### D1. A registry, and a resolver instead of one manager

`sessions/registry.ts` maps `"rex" | "aoe"` (`SessionManagerName`) to a factory. The run builds one resolver, `(name) => SessionManager`, that creates each manager at most once. `launch` asks it for the selected name; `reconcile`, `discard` and every capture ask it for `record.session.manager`. `attempts/state.ts` accepts both names; `attempts/record.ts` types the field as `SessionManagerName`.

Alternative: pass both managers and branch at each call site. Rejected: every new call site would need the branch, and a third manager would touch them all.

### D2. Selection: flag, then file, then shipped default

`sessions.manager` joins `SESSIONS_KEYS` and `config.defaults.json` (`"rex"`), so the existing `fill` reports it as defaulted (ADR 0003). `--session-manager` is a valued flag in `args.ts`, valid only with the run, `--task`, `--loop` and `--restart-loop`; the modes that run no step already reject any flag outside their own list. The effective name is `args.sessionManager ?? config.sessions.manager`, computed once per run. `loop/loop-args.ts` carries the flag so the recorded arguments and the restart keep it.

Alternative: accept the flag in every mode and ignore it where nothing is launched. Rejected: every other flag of the runner is a usage error where it has no effect, and an ignored flag on `--discard` would suggest it moves the attempt.

### D3. Contract changes

| Today | After | Why |
| --- | --- | --- |
| `listGroups(): string[]`, matched by the launch | `placement(project): string`, read-only, never null | Both adapters always name a group. For "no match" AoE humanises the name and lets `aoe add` create the group; Rex creates the session; only the adapter knows |
| `SessionSpec.group` | `SessionSpec.project` and `SessionSpec.attempt` (the attempt id) | The adapter places the session, and Rex labels the terminal and keys the creation with the id |
| `create` returns `{ id }` | `create` returns `{ id, group }`, with `group: string` | The record's `session.group` is where the session landed |
| `findByPath(path)` | `find({ path, title, attempt })` | AoE lists by path; Rex looks up an exact label |
| `create` then `start` | unchanged | See below |

The name comparison (`/`, `_`, `-` as spaces, case-insensitive) stays one shared function, moved from the launch's use in `workspace/infer.ts` to where both adapters import it. `launch.ts` filters the result of `find` no further: the adapter returns candidates already narrowed.

`create` and `start` stay two operations. AoE needs both, the attempt state `created` and the requirement "Created attempts are started" rest on the split, and records on disk carry that state. In Rex the agent starts in `create` and `start` only confirms the terminal still exists. Merging them is a follow-up task, not part of this change.

### D4. The Rex adapter

`sessions/rex.ts`, over the `rex` CLI through the existing `Exec`, with `--color never`. Every error names the `rex` command that failed.

- **placement(project)**: `rex ls --json`; the first session whose label matches the project name, else the sentence-case name it would create (`daily-agentic-task-force` → `Daily agentic task force`). Read-only.
- **create(spec)**: one window with one terminal block: `command` = `[binary ?? tool, ...args, instruction]`, `cwd` = the workspace, block label = the attempt id, window label = the title, kept open after exit, `focus: false`. Into an existing session: `rex api call session.new_window`. Into a missing one: `rex api call session.create` with the label and that window as `initial_windows`. Both carry `idempotency_key` = the attempt id. The id returned is the block id, confirmed with `rex block inspect`.
- **start(id)**: `rex block inspect`; an error when the block is gone.
- **observe(id)**: `rex block call -b <id> process`, `program_status` and `program_resume_records`. Not found (exit 3) → `gone`. `last_exit` set, or the foreground program is not the agent's → `exited`. Otherwise `open`: `needsHuman` when any record is `blocked`; `busy` when any is `working` or there is no record. `status` is the root record's state, or `no status`. `agentSessionId` is the id in the chosen resume record, else null.
- **find({ attempt })**: `rex api call target.resolve` for blocks labelled with the attempt id, in every session.
- **capture(id, lines)**: `rex capture -b <id> --trim`, keeping the last `lines` lines.
- **remove(id)**: `rex block close <id>`; the block is alone in its tab, so the tab closes. Already gone counts as removed. Never `rex kill`.

"The foreground program is the agent's" compares the foreground process with the configured tool or binary, and accepts the process that reported the status records (their `owner`), because Claude Code's process is named after its version.

The API is used for creation only, for the `idempotency_key` and the block options the CLI does not expose; the CLI porcelain covers the rest and tracks API changes.

Alternative: one Rex session per attempt. Rejected: it fills the session list, and the person asked for agents grouped by repository.
Alternative: create a shell and type the command with `rex send` in `start`. Rejected: it depends on the shell's prompt and leaves the command in its history.

### D5. Trust of the workspace in Rex

AoE trusts the workspace with `--trust-hooks`. Rex has no such switch, so the Rex adapter adds the tool's own arguments in front of the stage's: for `claude`, settings that enable the project's MCP servers. It never writes `~/.claude.json`, which Claude Code rewrites itself.

Whether a new worktree under an already trusted `workspace.root` skips Claude Code's folder question is not verified. Task 1.1 checks it before the adapter is written. If arguments alone cannot meet the requirement "Session creation trusts the workspace", the work stops there and the person decides the next step.

### D6. Neutral helpers

`shellQuote` moves from `sessions/aoe.ts` to a module both the AoE adapter and `loop/restart.ts` import. The comments that say "AoE group" in `workspace/infer.ts` and `launch.ts` are reworded to "group".

### D7. Reports

The `launch` step data gains `manager`, and its `group` comes from `placement`. Each attempt in the `reconcile` data gains `manager`. The text report prints them beside the fields it already shows.

## Risks / Trade-offs

- [A user with open AoE attempts uninstalls `aoe` after the update] → Those attempts report the failed command at each reconcile and stay as they are; the README says to finalise or discard them first.
- [Claude Code asks to trust a new worktree, and the session waits unseen] → Task 1.1 runs before any adapter code. The session would show as `blocked`, so it reaches the "needs a person" notice rather than hanging silently.
- [An agent reports no status, so the session is busy for as long as it runs] → It is never finalised early, which is the safe side; it ends when the program exits. Codex's `blocked` report is checked in task 1.2 and documented either way.
- [After a Rex restart an agent started through `sessions.binary` does not resume] → The terminal is a plain shell, observed as `exited`, and the attempt is retained like any exited session.
- [The `idempotency_key` only holds "a short time"] → It covers a retry inside one run. Across runs the recovery by label does.
- [Rex's CLI or API changes shape] → The adapter parses with the strict validators of `validate.ts`, so a change fails with the command's name instead of a wrong state. The README records the verified version.
- [Two Rex sessions share a matching label] → The first in Rex's order is used; the report names it.
- [The complexity budget of `fallow audit`] → The adapter is split into small functions per operation, as `aoe.ts` is.

## Migration Plan

- No migration of the user's file: a missing `sessions.manager` takes `rex`.
- Open AoE attempts keep working through AoE (D1). A user who wants to stay on AoE adds `"manager": "aoe"`.
- Rollback: set `"manager": "aoe"`, or pass `--session-manager aoe`. Attempts opened in Rex stay followed in Rex.
- The running loop keeps its recorded arguments; it picks up the new default at its next restart after the release.

## Deviations from the proposal

- 2026-12-05. The proposal said AoE stays supported with no change of behaviour, yet this change's first drafts said AoE uses "an existing group or none". The code does not do that: `groupFor` returns the one existing group whose last segment matches, and otherwise the directory's name in sentence case, which `aoe add --group` creates. The person decided AoE keeps today's behaviour. Effect on the contract: `placement(project)` returns `string` and never null, `create` returns `{ id, group }` with `group: string`, and both managers follow one rule: an existing group, or a new one named in sentence case.
