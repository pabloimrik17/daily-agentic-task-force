# Design

## Context

See proposal.md for the motivation. The shipped defaults live in `plugins/autonomous/config.defaults.json`. `src/config.ts` fills every missing key of the user's file from it and lists the filled paths, and `src/runner-settings.ts` resolves each runner setting in the order flag, file, default and reports the source. Neither file holds the number itself, so raising the default is a data change plus the documents and tests that restate it.

## Goals / Non-Goals

**Goals:**

- Every place that states or asserts the shipped work slot limit says 3, and nothing else changes.

**Non-Goals:**

- The grill (1) and merge (2) slot limits, the quota gate, and any guard against machine load (DOT-248). See proposal.md.
- Rewriting example values. A scenario, README example or test fixture that uses 2 work slots as an input or an illustration stays as it is.

## Decisions

### D1. Change the default in one data file, and restate it where it is documented

The number moves only in `config.defaults.json`. `config.example.json` and the README's example configuration block mirror that file in full, so they change with it, and the README defaults table row for `runner.parallel` says `3`. Alternative considered: a constant in `runner-settings.ts`. Rejected: the defaults file is already the single source the loader reads, and a second source could disagree.

### D2. Which tests change: only the assertions of the shipped default

A test changes when it asserts what the code fills in when the user gives no value, or when it sets a value because it equals the default:

- `src/runner-settings.test.ts`, "takes the shipped default of every setting when the file has no runner block": `parallel` becomes `{ value: 3, source: "default" }`.
- `src/runner-settings.test.ts`, "reports a file value equal to the shipped default as the file's": the file's `parallel` becomes `3`, so the case still sets a value equal to the default.
- `src/config.test.ts`, "takes the shipped defaults from the defaults file": `runner.parallel` becomes `3`.
- `src/config.test.ts`, "fills every key of a file without the blocks and lists every path": the filled `runner.parallel` becomes `3`.

A test keeps its 2 when the value is an input the test supplies: the `valid()` fixture of `config.test.ts` and the assertions that echo it, `label-triage/test-fixtures.ts`, `label-contract/bootstrap.test.ts`, `loop/loop-args.test.ts`, `args.test.ts`, and the other file and flag cases of `runner-settings.test.ts`. Alternative considered: change every `parallel: 2` the grill listed. Rejected: those values do not claim to be the default, and changing them would make the change look larger than it is and hide the real assertions.

### D3. Two specs state the default, and both change

The "Shipped defaults" scenario of `slot-limits` and the "Runner settings" requirement of `label-contract` (its text, "The shipped defaults SHALL be 1, 2, 2 and 10", and its "Shipped defaults" scenario) both state it. The other mentions of 2 work slots in `autonomous-loop`, `slot-limits` and `label-contract` are example values and stay.

### D4. A scenario for a file value over the default

`slot-limits` gains the scenario "File over default": a file that sets `runner.parallel` to 2 keeps 2. It covers the acceptance criterion that a value set in the file still replaces the default, and it is the way back documented in the proposal. The existing "Flag over file" scenario already covers the flag.

## Assumptions (AFK, no human asked)

- A1. The `label-contract` "Runner settings" requirement is in scope, although the definition named only the `slot-limits` scenario: the definition says everything that states the default changes, and this requirement states it.
- A2. The README's notice example (`work slots 2/2`) and capacity report example (`work slots 1/2  limit from file`) are example values and stay.
- A3. The test fixtures and argument tests listed in D2 as inputs stay at 2, although the grill's list of files named some of them.
- A4. Adding the "File over default" scenario (D4) is part of the spec change, not a new requirement.
- A5. (implement stage) `src/capacity/render.test.ts`, "names flag for a limit given as a flag and default for a shipped default", keeps `work slots 0/2  limit from default`. Its limit of 2 comes from the test's own context fixture, and only the source label "default" comes from the `defaulted` list it supplies, so it asserts how a defaulted limit is rendered, not the shipped number. It passes with the new default.

## Deviations found while implementing

- V1. Tasks 1.1 and 1.2 say to verify with `bun run test` in `plugins/autonomous`. That package defines no `test` script, so the command fails with "script not found". The tests ran from the repository root instead, with `bun run test -- plugins/autonomous` and then the full `bun run test`, which covers every plugin workspace.

## Risks / Trade-offs

- [Quota runs out sooner with 3 work sessions] → The quota gate still says `wait` once an evaluated window is used up; sessions already running keep going.
- [One more stage session with its checks on the machine] → Going back is `"runner": {"parallel": 2}` in the file or `--parallel 2`; load-aware launching is DOT-248's.

## Migration Plan

Ships as a `feat(autonomous)` minor release. A loop picks up the new default when it is restarted on the new version. A user who set `runner.parallel` keeps their value. Rollback: set `runner.parallel` to 2, or revert the release.
