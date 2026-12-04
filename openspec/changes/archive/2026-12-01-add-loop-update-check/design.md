# Design

## Context

See proposal.md - Why. The runner as it is today:

- `/autonomous:loop --apply` starts `bun ${CLAUDE_PLUGIN_ROOT}/src/run.ts --loop` as a background task of the session, then relays `loop.notices` through `--notices <n>`. `${CLAUDE_PLUGIN_ROOT}` is expanded in the command's text, so the loop's process runs from the version the session loaded.
- The loop reads files of its own directory while it runs. `config.defaults.json` is read on every iteration (`loadConfig`, `intervalMs`), and the stage skills are read when it launches. When Claude Code removes the directory, the next iteration throws and the loop stops with `■ loop stopped: runner error: …`.
- Claude Code's plugin cache keeps one directory per version, `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/`. When a new version is installed, it writes `.orphaned_at` (milliseconds since the epoch) into the old directory and removes that directory 14 days later. The local cache holds markers on 2.2.0 to 2.6.0.
- `claude plugin list --json` reports, per install, `id` (`<plugin>@<marketplace>`), `version`, `scope` and `installPath`. `claude plugin update <id> --json` prints one JSON object on its last line, with `outcome` set to `ok` or `failed`, and does not refresh the marketplace; `claude plugin marketplace update <name> --json` does. Only a person can run `/reload-plugins`.
- `MainDeps.login` already runs `claude` through `execCommand`. `runner-settings.ts` resolves `runner.*` from a flag, then the file, then the shipped default.

## Goals / Non-Goals

**Goals:**

- The loop's process runs the installed version within one check interval of a release, with no human action, while the session that relays it is open.
- A loop nobody restarts ends with a stop line that says why, never with a runner error.
- Every decision (whether to restart, on which directory, with which arguments) is made by the script. The command's text only copies a printed line.

**Non-Goals:**

- Hot reloading in the loop's process, a detached re-exec, or iterations in child processes (ADR 0010).
- Updating plugins other than `autonomous`, or reloading the session's plugins.
- Choosing a version: the check always takes the one the marketplace offers.

## Decisions

### D1. An installed copy is recognised by its parent directory

The runner's own directory is `<src>/..`, where `config.defaults.json` already sits. A copy is installed when its parent directory equals the parent of the `installPath` of the user-scope install whose `id` starts with `autonomous@`. Equality with `installPath` itself would not do: once Claude Code's own auto-update has moved the install to 2.8.0, a loop still running 2.7.0 would be taken for a foreign copy and would never restart. Both directories are compared by their real path (falling back to the path as written when it cannot be resolved), because the runner's own directory arrives with symlinks resolved while `installPath` is recorded as written, so a linked `~/.claude` must not make the check skip. The plugin id, and so the marketplace name for `marketplace update`, comes from that install's `id`, and the list read after `plugin update` selects the install by that same `id`, so a second `autonomous@` install from another marketplace can never stand in for it. The running version comes from the copy's `.claude-plugin/plugin.json`.

Only the user-scope install is considered. `plugin list` also reports project-scope installs of other projects, which share the same cache directory. Updating one of them would touch a project the loop knows nothing about.

Alternative rejected: `CLAUDE_PLUGIN_ROOT` from the environment. The loop's process does not inherit it reliably, because the variable is expanded in the command's text, not exported to Bash.

### D2. The install sequence

The install runs `claude plugin marketplace update <marketplace> --json`, then `claude plugin update <id> --scope user --json` (only the last line is parsed, and `outcome` must be `ok`), then `claude plugin list --json`. It never passes `-y` or `--accept-command`, so a marketplace that declares a command makes the update fail rather than run it. Each call uses the shared `CLI_TIMEOUT_MS`, except in the `--update-check` mode, where it gets what is left of the mode's deadline (D5), at most `CLI_TIMEOUT_MS`. All three outputs are validated strictly, and any mismatch is a failed check.

Without `--apply`, the check refreshes the marketplace (Claude Code's own cache, which the explicit apply rule allows) and reads the offered version without installing. The read is the marketplace's manifest in its install location: `claude plugin marketplace list --json` gives the marketplace's `installLocation`, and the plugin's entry in `<installLocation>/.claude-plugin/marketplace.json` gives its `version`. `claude plugin list --available --json` cannot serve: its `available` list leaves installed plugins out, and it runs to about 1 MB (verified on Claude Code 2.1.332, 2026-11-28; fixtures in `src/update/fixtures/`).

### D3. Where each check runs

- **Before the loop starts**: a separate mode, `--update-check`, run by `/autonomous:loop --apply` as its first step. The loop's process must already start from the installed directory, and only the session can start a background task, so the check cannot live inside the loop's process.
    - The commands run it with `--json`, show its `line`, ask its `question` when there is one, and start `bun "<root>/src/run.ts" --loop $ARGUMENTS`.
    - `/autonomous:loop-restart` runs it the same way before `--restart-loop`.
- **Between iterations**: inside the loop's process, after the iteration's report and before its notices are built. Its lines join the iteration's record, so the relay spends one turn.
- **At the start of a run**: inside `runPipeline`, before `runSteps`, in the same run-lock section. `runLoopMode` calls `pipelineReport` directly and so never reaches it. Answer mode and the other modes dispatch before `runPipeline`.

### D4. The session's copy drives the text, the loop moves

`--triage-questions`, the answer invocations, `--notices` and `--restart-loop` run from `${CLAUDE_PLUGIN_ROOT}`, the session's loaded copy. Those are the steps whose output the command's text reads, so the text and the script come from one version. Only the loop's process starts from the installed directory. The lines the relay reads (notices, `next:`, the stop line, the restart line, `root:` and `start:`) are therefore a contract between versions (ADR 0010). Their formats are pinned by tests and change only in ways an older command text still reads.

### D5. A check holds the run lock

The install runs inside `withLock` on the state directory's run lock. A manual run and the loop's check then never install at once. A check that finds the lock held is skipped, logged, and tried again after the next iteration. The `--update-check` mode, the step the commands run first, waits for the lock instead: it polls every 250 ms for up to 8 minutes, counting the polls as the restart counts its wait, and is skipped only when the lock is still held then. The whole mode ends within 9 minutes of its start, its wait included, inside the Bash tool's 10-minute limit with a minute to spare: the wait also ends when the clock reaches 8 minutes, each `claude` call gets what is left of the 9 minutes as its timeout, at most `CLI_TIMEOUT_MS`, and none runs after them. With less than 30 s left before `claude plugin update`, the time the update and the list after it need, the check does not install: it fails with the line `update check failed: plugin update: not run: too little time left before the check's deadline` and reports the pending holds of its root, as any failed check does. A restart asked during an iteration then still asks the installed copy's hold before anything stops. Only this mode waits; the run, the loop's checks and `--restart-loop`'s own first check do not. Claude Code's own auto-update can still overlap with it. That case surfaces as a failed check, under the failure rule.

### D6. The loop's update memory lives in its process

`LoopIo` gains an `updateCheck()` and an `updateMinutes()`. The loop keeps in memory:

- the time of its last check;
- the version and time of the last restart or held line;
- whether the last check failed;
- whether it has said "skipped";
- the time it first saw another version.

A restart is a new loop and starts from nothing, like the stuck memory ("Scenario: New loop"). An announcement that did not lead to a restart is repeated after 24 hours. That gives an agent that missed the line another chance, and keeps a person who reads the notices later informed.

### D7. Lines

- The restart and held lines carry a time and stand on their own (`↻`, `⚠`), after the iteration's summary and detail lines, in the same atomic replacement of `loop.notices`.
- A failure (`⚠`) and the one "skipped" line (`↻`) are detail lines of that iteration.
- The relay recognises a restart line as a line whose text after the time starts with `↻`, then the word `update`, and holds `: restarting the loop`. A held line starts with `⚠`, so it never matches.

### D8. Update holds are declared by releases and accepted per machine

`plugins/autonomous/update-holds.json` ships with the plugin as `{ "holds": [{ "id": "<kebab-case>", "reason": "<one line>" }] }`. The first release ships an empty list. A pull request whose release must wait for a person adds an entry. A later release may drop it once no machine is likely to still need it.

Holds use ids, not versions: release-please assigns the version only when the release pull request is cut, so the author of a change cannot know it.

The state directory keeps `update-holds.accepted.json` (`{ "accepted": ["<id>", …] }`). A hold is pending while the installed copy declares it and that file lacks its id. The comparison is with the machine, not with the running copy. After a reboot, Claude Code has already installed the held version and a new session loads it. A comparison with the running copy would then find nothing to hold, and the loop would launch the new stage's tasks at once.

A hold protects the loop's runner only: it does not move to the held version. It does not protect the stage sessions the loop launches. They are plain `claude` sessions that load the installed copy, and nothing pins them to the runner's copy (only the pasted skill bodies are pinned, see `plugin-skill.ts`). Once a held release is installed, by the check or by the marketplace's own auto-update, the `/autonomous:run` modes those sessions run are the held version's until a person accepts the hold.

Only `--update-check --apply --accept-hold <ids>` writes the file, and the commands run it only on a person's `Use` answer. The loop's process and `--no-handoff` never do. The question is composed by the runner, with the same shape as a handoff's question, so the command copies it verbatim.

A check that is off, skipped or failed still keeps a copy that will start, so it reports the pending holds the copy at its root declares, with the question, and `--accept-hold` records them as for a settled check. The read is of that copy's file and the state directory, never a CLI call, so an off check still runs no `claude` command. Without it, a start with checks off, a start after a reboot whose check failed, and a restart during an iteration would pass a pending hold without a person's `Use` answer. `--restart-loop` stops before the signal whenever its first check carries a pending hold. The loop's process reads the same file before its first iteration: `--loop --apply` from a copy that declares a pending hold prints the held line and `loop not started: run /autonomous:loop --apply to answer its hold`, and exits with 3 before it takes the loop lock. A start whose update check timed out, and which therefore starts the session's own copy, cannot pass a hold either.

A file that exists and does not validate counts as one pending hold, which cannot be accepted: an unreadable declaration is never taken as permission. A missing file declares no hold: every release from this one on ships the file, so a copy without it is a version released before holds existed, which a rollback or a restart onto it must reach. A test validates the shipped file. The README's upgrade notes say when to add an entry, in place of "Stop the loop before installing".

### D9. The restart

`--restart-loop` runs these steps in order:

1. Read the loop lock. With no live owner, print `loop stopped: not running` and `start one with /autonomous:loop --apply`, and exit with 2.
2. Read the recorded arguments and overlay the given flags (`grills`, `parallel`, `interval` by value; `force`, `json` when given). A recorded `--force` or `--json` cannot be dropped by a restart: starting a new loop does that.
3. Run the update check with `--apply`.
4. Send one SIGTERM through `deps.signalLoop`.
5. Poll `loopIsAlive` every 250 ms until 9 minutes after the restart began, its update check included, so the whole command fits within the Bash tool's 10-minute limit.
6. When step 3 found the run lock held, as it is during an iteration, run the update check with `--apply` again, print its line and take the root from it. That check makes up to four `claude` calls of up to 2 minutes each, so it runs only when what is left of the 9 minutes holds 8 minutes; otherwise print `loop restart: no time left to check again; starting the previous version` and go on as for a pending hold below, which keeps the whole command within the Bash tool's limit. If that check reports a pending hold, start the loop again on its previous version instead: take the root the loop recorded (D10), or this copy's directory when none is recorded, and go to step 7. When that copy declares a pending hold too (a file read, as for an off check), print `loop restart: waiting for you; the loop stopped and nothing started` and exit with 2: `/autonomous:loop --apply` asks the hold.
7. When the check that gave the root read no installed version (off, skipped, or failed before it read the install), its root is this copy, which can be older than the one the loop runs: start the loop again on its previous version, as for a pending hold in step 6. Print `start: bun '<root>/src/run.ts' --loop <args>`, quoted with the same single-quote escaping `exec` uses, and exit with 0.

The command runs that line with Bash `run_in_background`, then `--notices 0`. `--no-handoff` and `--next <m>` belong to the command and are never passed to the runner. The relay passes `--next` with the count of notices it has shown, so that when the command ends before starting a loop (a hold under `--no-handoff`, or `--restart-loop` exiting other than 0), it waits again with `--notices <m>` and the loop that kept running is still relayed.

A pending hold is handled before step 1 by the command, through `--update-check --apply --json` and its question, so that `Later` leaves the loop running. If a hold is still pending when `--restart-loop` runs its own check, for instance one published in between, it exits with 2 before the signal.

The questions of a manual restart come after the stop, matching "loop stop, then loop". Asking them first would run `--triage-questions` against a loop that may not exist.

### D10. Recorded arguments

When `runLoop` holds the loop lock, it writes `loop.args.json` (`{ "args": [...], "root": "<dir>" }`, the flags after `--loop` and the plugin directory of the copy it runs from) next to `loop.lock`, replacing it. Only `--restart-loop` reads it. A dry loop never takes the lock, so the file always describes an `--apply` loop.

### D11. Stop before removal

After every iteration, whether checks are on or off, the loop reads `.orphaned_at` in its own directory. The read is cheap, needs no CLI, and Claude Code's loading documentation describes the marker ("Cleanup of previous versions"). A value that is not a positive integer counts as absent, and so does a missing file; the fallback is the first check that saw another version, and a later check that finds the running version installed clears it: the directory is no longer replaced, so there is nothing to count from. At 13 days, one day before the documented 14-day removal, the loop stops through the same path as a stop request, with its own reason. The wait after an iteration is cut to the time left before that point, so an interval of a day or more cannot carry the next iteration past the removal. Without the mark that date is only the loop's own sighting, which can be later than the real replacement, so the reason is hedged ("may have been replaced … may be removed soon") instead of stating the removal as fact.

### D12. Configuration

`runner.updateCheckMinutes` joins `RUNNER_KEYS` as `integerAtLeast(…, 0)` with 60 in `config.defaults.json`, and shows in `config.example.json`. It has no flag, so `resolveRunnerSettings` reads it from the file or the default only. When the configuration does not load, the shipped default is read as `intervalMs` does.

## Risks / Trade-offs

- [The command's text and a newer script drift apart] → D4 keeps the text-driven steps on one version. The relay contract is pinned by tests, and ADR 0010 records it.
- [The `claude plugin` CLI changes its JSON] → every field is validated, and a mismatch is a failed check: the loop stays on its version and says so once.
- [Another tool updates the install at the same moment] → the run lock serialises the runner's own checks, and a clash with Claude Code's auto-update is a failure retried at the next check.
- [The relay agent ignores the restart line] → the line repeats daily, and the loop stops cleanly before its files go.
- [A held release is adopted without the person] → holds are pending per machine until a person answers `Use`. That covers a start after a reboot, when the session already runs the held version.
- [A new machine or a fresh state directory asks for old holds] → one question at its first start; releases drop holds that no longer matter.
- [A new version that fails to start leaves no loop] → its error is shown (ADR 0010); returning to the previous version is a non-goal.
- [A git fetch of the marketplace every hour] → one request an hour per machine, and `0` turns it off.

## Migration Plan

The release that ships this change runs no check in loops started before it. Those loops are restarted by hand once (`/autonomous:loop-stop`, then `/autonomous:loop --apply`), and the README's upgrade note for this release says so. From that release on, restarts are automatic. Rolling back means reverting the release. A loop on this version then finds a lower installed version and restarts onto it, which a person who reverted wants. A version from before this change rejects `runner.updateCheckMinutes` as an unknown key, so a configuration that sets it must drop it first.
