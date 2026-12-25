# Proposal

## Why

The loop runs as its own process from the plugin version that was installed when it started. Claude Code updates the plugin on its own, and the sessions the loop launches pick the new version up, but the loop itself keeps the old runner until a person stops it and starts it again. Fourteen days after a new version is installed, Claude Code deletes the old version's files, which the loop reads in every iteration, so a loop nobody restarts ends with a runner error that does not say why (DOT-182). There is also no command to restart the loop: a person runs `/autonomous:loop-stop` and then `/autonomous:loop`, typing again the arguments they remember.

## What Changes

- An **update check** installs the latest released `autonomous` (`claude plugin marketplace update`, then `claude plugin update`) and compares the installed version with the one running. Without `--apply` it only reports.
- It runs:
    - before the loop starts, as the first step of `/autonomous:loop --apply`, so that the loop's process starts from the installed version;
    - every `runner.updateCheckMinutes` between two iterations (new optional key, shipped default 60);
    - at the start of `/autonomous:run` in its pipeline and `--task` modes.

    `0` turns every check off.
- When the installed version differs from the one the loop runs, the loop records `<time> ↻ update <old> → <new>: restarting the loop · /reload-plugins to load it here` and keeps iterating. `/autonomous:loop` answers that line by running `/autonomous:loop-restart --no-handoff`. A line nobody answers is repeated once a day, and the loop stops cleanly 13 days after its version was replaced, a day before Claude Code removes its files.
- New command `/autonomous:loop-restart` and runner mode `--restart-loop`:
    - It stops the live loop between two iterations and starts it again from the installed version, with the arguments the loop recorded. Arguments given to the restart replace the recorded ones.
    - It refuses when no loop is alive.
    - A manual restart with `--apply` asks the update-hold question, when one is pending, before the stop (`Later` leaves the loop running), then the triage questions after the stop and before the new start; `--no-handoff` asks nothing.
- The loop records its arguments in the state directory.
- A release can declare an **update hold** in `update-holds.json`: an id and the reason a person must act first. A hold stays pending on a machine until a person accepts it.
    - A loop that finds a pending hold records `⚠ update <old> → <new> waits for you: <reason> · /autonomous:loop-restart when ready` instead of the restart line, and nothing restarts it.
    - A person who starts or restarts the loop is asked first: `Use <version>` accepts the hold, and `Later` starts nothing.

    Holds replace the README's "Stop the loop before installing" notes.
- A failed check leaves the loop on its version. Every failure is logged; only the first of a streak is told.
- A copy that is not the installed one (`--plugin-dir`, a checkout) is never updated or restarted.
- New runner mode `--update-check` for the command's start step.

No breaking change. The `--notices` protocol and the `next: <m>` line do not change. The restart line is a new kind of notice line, and the run report gains an optional `update` field.

## Capabilities

### New Capabilities

- `update-check`: what the update check does wherever it runs: which copy it may update, how it installs and compares versions, update holds, its cadence setting, its failures and the `--update-check` mode.

### Modified Capabilities

- `autonomous-loop`: the check before the loop starts and between iterations; the restart and held lines and the `↻` symbol; the recorded arguments; `--restart-loop` and `/autonomous:loop-restart`; the relay's answer to a restart line; the clean stop before the loop's files are removed.
- `autonomous-run`: the plugin exposes four commands; the check at the start of the pipeline and `--task` modes.

## Impact

- New `plugins/autonomous/src/update/`: the installed copy, the install, the comparison and the check's report.
- `plugins/autonomous/src/loop/`:
    - `loop.ts`: the check between iterations, the restart line, the stop before removal;
    - `files.ts`: the recorded arguments;
    - `notices.ts`: the new lines;
    - a new `restart.ts`.
- Other runner sources:
    - `src/args.ts`: `--update-check` and `--restart-loop`;
    - `src/run.ts`: the modes, the `claude plugin` exec and the pipeline check;
    - `src/config.ts`, `config.defaults.json` and `config.example.json`: `runner.updateCheckMinutes`;
    - `src/report.ts`: the `update` field of the run report.
- Commands and docs:
    - `commands/loop.md`: the start step and the restart rule;
    - a new `commands/loop-restart.md`;
    - the README, whose upgrade notes point to update holds;
    - a new `update-holds.json`, shipped with an empty list.

    `commands/run.md` needs no change: it relays the report, which now carries the update line.

    The glossary (Update check, Loop restart) and ADR 0010 are already written.
- The loop's process runs the `claude plugin` CLI about once an hour, which includes a git fetch of the marketplace.
- Released as `feat(autonomous)`, a minor version.
