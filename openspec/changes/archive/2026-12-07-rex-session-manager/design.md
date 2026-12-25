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
    - Claude Code 2.1.337 and Codex 0.173.0 both report `program_status`. Codex reports `working`, `done`, `idle`, `error` and, while it waits for an approval, `blocked` (`evidence/status.md`).
    - A command on a block that no longer exists fails with exit code 3 and `block target "<id>" not found`.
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

`sessions/registry.ts` maps `"rex" | "aoe"` (`SessionManagerName`) to a factory. The run builds one resolver, `(name) => SessionManager`, that creates each manager at most once; production hands back the same resolver for the same configuration object, so reconcile and launch share it. `launch` asks it for the selected name; `reconcile`, `discard` and every capture ask it for `record.session.manager`. `attempts/state.ts` accepts both names; `attempts/record.ts` types the field as `SessionManagerName`.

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

`sessions/rex.ts`, over the `rex` CLI through the existing `Exec`, with `--color never` and `--autostart=false`. With no Rex server running a command fails instead of starting a headless one, where nobody would see the agent. Every error names the `rex` command that failed.

- **placement(project)**: `rex ls --json`; the first session whose label matches the project name, else the sentence-case name it would create (`daily-agentic-task-force` → `Daily agentic task force`). Read-only.
- **create(spec)**: one window with one terminal block: `command` = `[binary ?? tool, ...args, instruction]`, `cwd` = the workspace, block label = the attempt id, window label = the title, kept open after exit, `interactive: true`. Into an existing session: `rex api call session.new_window` with `focus: false`. Into a missing one: `rex api call session.create`, which takes no `focus`, with the label and that window as `initial_windows`. Both carry `idempotency_key` = the attempt id. The id returned is the block id, confirmed with `rex block inspect`.
- **start(id)**: `rex block inspect`; an error when the block is gone. Then it waits, polling `process` every 500 ms for at most 20 s, until the agent holds the foreground or has exited; a timeout still succeeds.
- **observe(id)**: `rex block call -b <id> process`, `program_status` and `program_resume_records`. The message `block target "<id>" not found` (exit 3) → `gone`; "not found" alone is not enough, because a missing `rex` says it too. `last_exit` set, no `foreground`, or a foreground program that is not the agent's → `exited`. Otherwise `open`: `needsHuman` when any record is `blocked`; `busy` when any is `working` or there is no record. `status` is the root record's state, or `no status`. `agentSessionId` is the id in the chosen resume record, else null.
- **find({ attempt })**: `rex api call target.resolve` for blocks labelled with the attempt id, in every session. Rex matches labels ignoring case, so only an exact label is kept. The result has no window label, so a candidate's title is the block label.
- **capture(id, lines)**: `rex capture -b <id> --trim`, keeping the last `lines` lines.
- **remove(id)**: `rex block close <id>`; the block is alone in its tab, so the tab closes. Already gone counts as removed. Never `rex kill`.

"The foreground program is the agent's" compares the basename of the foreground process's name, path, invoked path and `argv0` with the configured tool or the binary's basename, and accepts the process that reported the status records (their `owner` pid), because Claude Code's process is named after its version.

The API is used for creation only, for the `idempotency_key` and the block options the CLI does not expose; the CLI porcelain covers the rest and tracks API changes.

Alternative: one Rex session per attempt. Rejected: it fills the session list, and the person asked for agents grouped by repository.
Alternative: create a shell and type the command with `rex send` in `start`. Rejected: it depends on the shell's prompt and leaves the command in its history.

### D5. Trust of the workspace in Rex

AoE trusts the workspace with `--trust-hooks`. Rex has no such switch, so the Rex adapter adds the tool's own arguments in front of the stage's: for `claude`, `--settings` enabling the project's MCP servers; for `codex`, none. It never writes `~/.claude.json`, which Claude Code rewrites itself.

No argument covers Claude Code's folder question. Claude Code must already trust `workspace.root`; a new worktree under it inherits that trust (`evidence/trust.md`). The README states this as a requirement.

### D6. Neutral helpers

`shellQuote` moves from `sessions/aoe.ts` to a module both the AoE adapter and `loop/restart.ts` import. The comments that say "AoE group" in `workspace/infer.ts` and `launch.ts` are reworded to "group".

### D7. Reports

The `launch` step data gains `manager`, and its `group` comes from `placement`. Each attempt in the `reconcile` data gains `manager`. The text report prints them beside the fields it already shows.

## Risks / Trade-offs

- [A user with open AoE attempts uninstalls `aoe` after the update] → Those attempts report the failed command at each reconcile and stay as they are; the README says to finalise or discard them first.
- [Claude Code asks a trust question, and the session waits unseen] → The adapter enables the project's MCP servers, and the README requires a trusted `workspace.root`. While Claude Code waits on the project MCP question it reports no status, so such a session reads as busy, not as needing a person, and raises no "needs a person" notice.
- [An agent reports no status, so the session is busy for as long as it runs] → It is never finalised early, which is the safe side; it ends when the program exits. Codex reports `blocked` while it waits for an approval; a Codex question was not tried.
- [After a Rex restart an agent started through `sessions.binary` resumes without the wrapper] → Seen with a wrapper that `exec`s `claude`: it comes back as `claude --resume`, and is recognised by the status records' owner. A wrapper that runs `claude` as a child was not tried; a terminal that comes back as a plain shell is observed as `exited`.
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
- 2026-12-05. Design Context said that only `working` and `error` were seen for Codex. Codex 0.173.0 also reports `blocked`, with kind `permission`, while it waits for an approval; the adapter reads it as needing a person, as for any agent. Reason: `evidence/status.md`. An observed fact, not a decision.
- 2026-12-05. Design Risks said that a session waiting on a trust question would show as `blocked`. While Claude Code waits on the project MCP question it reports no status, so the adapter reads the session as busy, not as needing a person. Reason: `evidence/trust.md` and `evidence/status.md`. An observed fact, not a decision.
- 2026-12-05. D4 gave `focus: false` to every creation. Only `session.new_window` carries it; `session.create` takes no `focus`. Reason: `evidence/status.md`. Decided in the implementation.
- 2026-12-05. D4 did not set `interactive`. The terminal block is created with `interactive: true`. Reason: `evidence/trust.md`: without it the shell does not read `~/.zshrc`, and the person's hooks could not find `node`. Decided in the implementation.
- 2026-12-05. D4 read `exited` from a set `last_exit` or a foreground program that is not the agent's. A set `last_exit` still counts, but exit detection rests on the foreground process, missing or not the agent's: after a Rex restart `last_exit` stays null when the resumed agent exits. The agent's process is recognised by the basename of the tool or binary across name, path, invoked path and `argv0`, or by the status records' owner pid. Reason: `evidence/restart.md`. Decided in the implementation.
- 2026-12-05. D3 and D4 said that `find` looks up an exact label, with `target.resolve`. `target.resolve` matches labels ignoring case and returns no window label, so `find` keeps exact labels only and a candidate's title is the block label. Reason: `evidence/status.md`. Decided in the implementation.
- 2026-12-05. Design Risks said that an agent started through `sessions.binary` would not resume after a Rex restart. Through a wrapper that `exec`s `claude` it resumes, as `claude --resume` without the wrapper. Reason: `evidence/restart.md`. An observed fact, not a decision.
- 2026-12-05. D4 read `gone` from "not found" (exit 3). A closed block is recognised by the message `block target "<id>" not found`, never by "not found" alone. Reason: a missing `rex` also says "not found", and would read as a session that is gone (`evidence/status.md` has the message). Decided in the implementation.
- 2026-12-05. D1 said that the run builds one resolver, and the first wiring built one per step. Production now hands back the same resolver for the same configuration object, so reconcile and launch share it. Reason: D1. Decided in the implementation.
- 2026-12-05. D4 did not say what happens with no Rex server running. Every `rex` command carries `--autostart=false`: `rex` would otherwise start a headless server, where the agent would run unseen. The command now fails, and the `launch` step is `not-evaluable` naming it, as "No fallback between session managers" requires. The person's decision.
- 2026-12-05. D5 left the folder question unverified, and the spec promised no question in a workspace never trusted. `claude --help` (2.1.337) offers no argument for folder trust short of `--print`, which is not an interactive session. On this machine the question never appeared, because Claude Code already trusts the workspace root and a new worktree inherits it (`evidence/trust.md`). The README states as a requirement that Claude Code trusts `workspace.root`, and the spec takes that as its condition. The person's decision.
- 2026-12-05. D4 said `start` only confirms that the terminal still exists. It now also waits, for at most 20 s, until the agent holds the foreground or has exited. Reason: for 2.5 s to 5.3 s after `create` the foreground is the shell reading its startup files (`interactive: true`), so `observe` reads `exited`, and a reconcile with `--apply` in that window would retain an attempt whose agent is starting (`evidence/adapter.md`). The launch records `started` only after `start`, and runs take the run lock one at a time, so no reconcile sees that window. A `created` attempt that reconcile starts can now take up to 20 s. Decided in the implementation.
- 2026-12-05. The reason of an ambiguous recovery said "N sessions share <path>", which is wrong for Rex, whose candidates share the attempt's label. It now reads "N sessions match the attempt". Decided in the implementation.
