# Tasks

Paths are relative to `plugins/autonomous/` unless they start with `openspec/`. Write each test first (`mattpocock-skills:tdd`).

## 1. Beads sync port

- [x] 1.1 Add an `env` option to `ExecOptions` in `src/exec.ts`, merged over `process.env` and passed to `execFile`. Verify with a test in `src/exec.test.ts` that a child sees the variable.
- [x] 1.2 Add the Beads sync module (design D1 to D3, D7, D8): `remotes()`, `pull()` with its conflict check, and `push()` returning ok, `behind` or an error. All three run with `cwd` set to the Beads directory, use the time limits of D7, and set `BEADS_FSCK_TIMEOUT` for the push (A4). Verify with unit tests on a fake `Exec` and fixtures for each case: `[]` remotes, one remote, pull exit 1, `conflicts` 0, `conflicts` above 0, unparseable conflicts output, push rejected (A6), push timeout.
- [x] 1.3 Wire the module into `MainDeps` beside `trackers` in `src/run.ts`, built from the Beads config. Verify that `bun run typecheck` passes and that `knip` reports no unused export.
- [x] 1.4 Check A3, A5 and A6 against two copies of a throwaway Beads database with a shared file remote, in a scratch directory outside the repository. A label written by bd must show up in `dolt_log` without `bd dolt commit`, and a push behind the remote must fail with the matched text. Record the result in the change's `design.md`, under its assumptions, and adjust 1.2 if a fact differs.

## 2. Record of unpushed answers

- [x] 2.1 Add the record of D5 (`triage-unpushed.json` in the state directory): set it, clear it, and read it, with an atomic write. Verify with unit tests on a temporary state directory.
- [x] 2.2 Make answer mode set the record when at least one label-triage answer on a Beads task ends `applied`, and never for transition answers or other sources. Verify with tests in `src/answer-mode.test.ts` or `src/label-triage/answer.test.ts`, covering the scenarios of "Record of unpushed answers" in `specs/triage-sync/spec.md`.

## 3. Pull at the start of the phase

- [x] 3.1 In `src/label-triage/questions-mode.ts`, clear the record, then pull when Beads is among the sources read. When the sync fails, read without Beads and add `skipped: [{ source, reason }]` to the report, in JSON and as a `skipped:` line in text. Update the file's header comment. Verify with tests in `src/label-triage/questions-mode.test.ts` for each scenario of "Pull at the start of the triage phase", "Beads database with no remote" and "Failed pull skips the Beads questions", and for the modified "Triage questions mode" and "Triage questions flags and exit code". With `--task linear:…` and with Beads disabled, the fake must see no `bd` sync call.
- [x] 3.2 In `src/label-triage/step.ts`, clear the record and pull only when `apply && !noHandoff` (design D4). When the sync fails, drop the Beads questions and add the reason to the step's reasons. Verify with tests in `src/label-triage/step.test.ts`: a failed pull leaves only the other sources' questions; no sync call with `--no-handoff` or without `--apply`; the loop iteration path (`noHandoff` true) makes no call.

## 4. Triage push mode

- [ ] 4.1 Parse `--triage-push` in `src/args.ts`: it requires `--apply` and combines only with `--json`. Add it to the usage text. Verify with tests in `src/args.test.ts` for the scenarios of "Triage push report and flags".
- [ ] 4.2 Add the mode (design D6, D8): read the record, check for a remote, push, retry once after a pull when the push is behind, clear the record, and render the text and `autonomous.triage-push.v1` reports with exit 0 or 3. Dispatch it from `src/run.ts` with no lock and no quota. Verify with tests for every row of D6's table, a retry that succeeds, a retry rejected again (no third push), and a retry pull that leaves a conflict.

## 5. Commands and docs

- [x] 5.1 Update `commands/loop.md` step 2 and its constraints (design D6): show the `skipped:` line before the first round, run `--apply --triage-push` once when the asking ends, including after a `Later` round, show its output, and go to step 3 whatever the exit code. Add the one-line message for a push stopped at the timeout. Verify by reading the steps against "Where the triage push runs" in `specs/triage-sync/spec.md`.
- [x] 5.2 Update `commands/loop-restart.md` step 3 the same way, never with `--no-handoff`. Verify against the same requirement.
- [x] 5.3 Update `commands/run.md` steps 3 to 6: relay the `skipped:` line, and run the triage push once after answer mode for a run's or a `--triage-questions` handoff only. Add `--apply --triage-push` to the argument hint. Verify against "Where the triage push runs".
- [x] 5.4 Update `README.md`: the modes list, the flags table (`--triage-push`, the `--json` schema list, the `--triage-questions` row that no longer "writes nothing"), the Triage questions mode section, and a short section on the Beads sync with its failure cases and the risk of two phases at once. Verify with `bun run lint:markdownlint` and the README order test (`src/config-readme-order.test.ts`).
- [x] 5.5 Add a glossary entry for the triage push to `GLOSSARY.md`, next to **Triage phase**, with an _Avoid_ line (`mattpocock-skills:domain-modeling`). Verify with `bun run lint:markdownlint`.

## 6. Integration

- [ ] 6.1 Run `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck` and `bun run test` from the repository root, and verify that all pass.
- [ ] 6.2 Walk through the 9 acceptance criteria of linear:DOT-263 with two copies of a throwaway tracker (shared file remote, `AUTONOMOUS_STATE` and the Beads directory pointed at scratch paths): run the questions mode, answer mode and the triage push by hand on each copy. Record each criterion's result in `openspec/changes/sync-beads-around-triage-phase/evidence/acceptance.md`.

## Workflow follow-up

- Archive the change once the pull request is merged and the stage flow reaches wrap-up.
