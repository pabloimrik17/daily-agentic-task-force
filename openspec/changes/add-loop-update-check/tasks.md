# Tasks

## 1. Baseline

- [x] 1.1 Verify the starting point on `feature/DOT-182-loop-update-check` (on top of `87503f7`): `bun run test` and `bun run typecheck` pass before any code change.
- [x] 1.2 Capture the real `claude plugin` outputs and save them, with home paths replaced, as fixtures under `plugins/autonomous/src/update/fixtures/`:
    - `claude plugin list --json` and `claude plugin list --available --json`;
    - `claude plugin marketplace update daily-agentic-task-force --json`;
    - `claude plugin update autonomous@daily-agentic-task-force --scope user --json` while the install is already at the latest version. This one changes nothing on disk; run it only after the person's go-ahead.

    Record in design D2 which read gives the offered version for a check without `--apply`. Verify: the fixtures exist and D2 names the read.

## 2. Update check core

- [x] 2.1 Add `src/update/` with the installed copy and the versions (design D1): the running directory and version, the user-scope install, the parent-directory match, and the two "skipped" reasons. Verify with `update/copy.test.ts`, built on the 1.2 fixtures: one test per scenario of "Only an installed copy is updated" and "Comparing versions".
- [x] 2.2 Add the install sequence and the dry read (design D2) behind an injected `Exec` for `claude`, with strict validation of each output, timeouts and the declared-command refusal. Verify with `update/install.test.ts`: one test per scenario of "Installing the latest version", "A check without apply" and "A failed check".
- [x] 2.3 Add `plugins/autonomous/update-holds.json` with an empty `holds` list, its reader, the accepted ids in the state directory, the pending comparison and the hold question (design D8). Verify with `update/holds.test.ts`: one test per scenario of "Update holds", "Accepting a hold" and "The hold question", plus a test that the shipped file validates.

## 3. Configuration

- [x] 3.1 Add `runner.updateCheckMinutes` (design D12) to `config.ts`, `config.defaults.json` and `config.example.json`, with no flag, and add it to the README's configuration table. Verify with `config.test.ts` and `runner-settings.test.ts`: the scenarios of "The cadence setting" (shipped default, out of range), and `bun run lint:markdownlint`.

## 4. The update check mode

- [x] 4.1 Add `--update-check` and `--accept-hold` to `args.ts` and `run.ts`, with the `claude` exec in `MainDeps`, the run lock (design D5), the text output ending in `root:`, and the `autonomous.update.v1` document with its `question`. Add the flag to the README's flags table. Verify with `args.test.ts` and `run.test.ts`: one test per scenario of "The update check mode" and "The update check report", the update half of "Restart and update check flags", and the "Turned off" scenario of "The cadence setting".

## 5. The run's start check

- [x] 5.1 Run the check in `runPipeline` before the steps (design D3), carry it as `update` in the run report, and show its line in the text report unless the version is current. Describe it in the README's run section. Verify with `run.test.ts` and `report.test.ts`: one test per scenario of "Update check at the start of a run" and "The update in the run report".

## 6. The loop

- [x] 6.1 Record the loop's arguments in `loop.args.json` when it takes its lock (design D10). Verify with `files.test.ts` and `loop.test.ts`: the scenario of "Recorded loop arguments".
- [x] 6.2 Run the check between iterations on its cadence (design D3, D6), with its lines in the iteration's record. Verify with `loop.test.ts`: one test per scenario of "Update check between iterations".
- [x] 6.3 Build the restart, held, failure and skipped lines with their repetition and streak rules (design D7), and add `↻` to the symbols. Verify with `notices.test.ts` and `loop.test.ts`: one test per scenario of "The restart line", "A held update", "Failed update checks in the loop", "A loop that does not run from an installed copy" and the modified "Notice symbols".
- [x] 6.4 Stop the loop 13 days after its directory was replaced (design D11), checks on or off. Verify with `loop.test.ts`, with a fixed clock and a fixture `.orphaned_at`: one test per scenario of "Stopping before the loop's files are removed".

## 7. The restart

- [x] 7.1 Add `--restart-loop` (design D9) in `loop/restart.ts`, `args.ts` and `run.ts`: the live-loop check, the merged arguments, the update check, one signal, the 9-minute wait and the quoted start line. Verify with `restart.test.ts` and a process test modelled on `stop.process.test.ts`: one test per scenario of the following requirements.
    - "Restart when no loop is alive", "Restart arguments" and "A restart that meets a hold";
    - "Restarting the loop" and "The restart's start line";
    - the restart half of "Restart and update check flags";
    - the modified "Loop flags".

## 8. Commands and docs

- [x] 8.1 Update `commands/loop.md`:
    - its first step runs `--update-check --apply` and shows its line;
    - the loop's process starts from `root:`;
    - the questions and the waits stay on `${CLAUDE_PLUGIN_ROOT}`;
    - a hold question is asked before the triage questions;
    - a batch with a restart line runs `/autonomous:loop-restart --no-handoff` instead of waiting again;
    - a held line does not.

    Verify each scenario of these requirements against the text:
    - "Update check before the loop starts", "A hold at the start" and "The relay answers a restart line";
    - the modified "The command relays only notices";
    - "A new version that does not start".

    Also verify with `bun run lint:markdownlint`.
- [x] 8.2 Add `commands/loop-restart.md`:
    - it runs `--update-check --apply --json` and asks its hold question unless given `--no-handoff`;
    - it runs `--restart-loop` without `--no-handoff` and shows everything but the start line;
    - after the stop it asks the triage questions unless given `--no-handoff`;
    - it starts the start line in the background and relays as `loop.md` does.

    Verify each scenario of "A hold at a restart", "The restart command" and "Questions before a restart" against the text, and run `claude plugin validate plugins/autonomous`.
- [x] 8.3 Update the README:
    - the loop section: the update check, the restart and held lines, the restart command, the stop before removal;
    - the four commands;
    - an "Update holds" section saying when and how to add one, in place of future "Stop the loop before installing" notes;
    - the upgrade note of this release: restart running loops by hand once.

    Re-read the glossary's Update check, Loop restart and Update hold entries and ADR 0010 against the final behaviour. Verify with `bun run lint:markdownlint`, and check that every link in the new sections resolves.

## 9. Checks

- [x] 9.1 These pass:
    - `bun run test` and `bun run typecheck`;
    - `bun run lint:eslint`, `bun run lint:oxfmt`, `bun run lint:markdownlint`;
    - `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:marketplace`;
    - `openspec validate add-loop-update-check --strict`.
- [x] 9.2 With the person present, run the restart end to end:
    - Set `AUTONOMOUS_CONFIG` (with `runner.updateCheckMinutes: 1`) and `AUTONOMOUS_STATE` to temporary paths.
    - Make a copy of the branch's plugin with a different version in the plugin cache. Touching the cache needs the person's go-ahead, and the copy is removed afterwards.
    - Start a loop from that copy with `--interval 1`, from a session that has the branch's commands.
    - Show the person the `↻` line, the relay's `/autonomous:loop-restart --no-handoff`, and the notices of the restarted loop.

    This task is why the change is `HITL`.

    Repeated after the review fixes, at `1001d16`, in a sandbox Claude Code
    configuration: `evidence/end-to-end-rerun.md`.

## Workflow follow-up

- After the release that ships this change, restart the running loops by hand once.
- At the next release, confirm with the person that a loop restarted itself: its `↻` line and the new version.
- Archive the change once its pull request is merged.
