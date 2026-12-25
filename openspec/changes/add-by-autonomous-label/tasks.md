# Tasks

## 1. Before any code

- [x] 1.1 Rebase on `main` and copy every MODIFIED block of this change again from the main specs as they then stand. If the launch can by then be dispatched to another host, check that the host that starts the session is the one that adds the label, and correct the design if not. Verify with `openspec validate add-by-autonomous-label --strict`, and `bun run test` and `bun run typecheck` passing before any code change.

## 2. The label

- [x] 2.1 Add `by-autonomous` to `plugins/autonomous/src/label-contract/contract.ts`: the constant, `UNGROUPED_LABELS`, `COLOURS` (`#7c3aed`) and `MEANINGS` (design D1). Verify with one test per scenario of the label-contract requirements "The by-autonomous label", "The by-autonomous label has no aliases and is bootstrapped" and the new scenarios of "One spelling per label" and "Colour of each label", in the contract, detection, configuration and bootstrap tests, and a test in `workspace/infer.test.ts` where the label is not a Beads signal. Existing expectations change only where they count or list every contract label.
- [x] 2.2 Leave `bug` and `by-autonomous` out of both judges' prompts through one shared helper (design D5). Verify with tests in `select/compare.test.ts` and `label-triage/step.test.ts` for the scenarios of "Triage and selection ignore by-autonomous" and "Labels left out", and with the existing tests on `bug` unchanged.
- [x] 2.3 Document the label in `plugins/autonomous/README.md`: the label contract (meaning, who sets it, never removed, no aliases, the inherited label of a Beads subtask), the colour table and the bootstrap's list. Verify with a read against the label-contract delta and `GLOSSARY.md`, and with `bun run lint:markdownlint` and `bun run lint:oxfmt`.

## 3. The launch

- [x] 3.1 Make the add with read-back of `plugins/autonomous/src/attempts/taken.ts` general over the label, with `addTaken` and its messages unchanged. Verify with its existing tests unchanged and one test that adds another label.
- [x] 3.2 Mark the task after the launch sequence, skipping a task that already carries the label, and give a failure as the step's second reason, naming `--bootstrap-labels` when the label is missing where the bootstrap would create it (design D2, D3). Verify in `attempts/launch.test.ts` with one test per scenario of "Launch sequence", "The launch marks the task as worked on" and "A failure to mark the task is a warning", in text and with `--json`; tests for a thrown error, a read-back that never shows the label, Beads (no hint) and a dry run (no write); and a check that a loop iteration with the warning records the same launch line.
- [x] 3.3 Cover the paths that must leave the label alone: one test per scenario of "Who sets the by-autonomous label" and "Reconcile does not mark the task", in the transition, discard, merge and reconcile tests. Verify that they pass with no change to that code.
- [x] 3.4 Document in the README the launch's last step, its warning and where the loop shows it, and add an "Upgrading to the by-autonomous label" note: install, then run `/autonomous:run --bootstrap-labels`; launches warn until then; a configuration that uses the name as an alias, or as an alias value, is rejected. Verify with a read against the stage-sessions delta, `bun run lint:markdownlint` and `bun run lint:oxfmt`.

## 4. Integration

- [x] 4.1 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:marketplace`, `bun run typecheck`, `bun run test`, and `openspec validate add-by-autonomous-label --strict`.

## 5. The past tasks, after the merge

- [ ] 5.1 With the release installed, run `/autonomous:run --bootstrap-labels`. Verify that its report shows `by-autonomous` created or present on Linear and on each configured GitHub repository, and that the next launch of a task without the label leaves it carrying the label, with no warning.
- [ ] 5.2 List, read-only, the tasks the runner already worked on and, apart, those with only past `taken` use, and send the list to the person's Inbox with one decision per group (design D6). Verify that each evidenced entry names an attempt of that same task, and that all three trackers, both scopes, and closed, cancelled and archived tasks were searched.
- [ ] 5.3 Add the label to the approved tasks only, and read each one back (design D6). Verify by comparing the tasks that carry it with the approved list, report to the person each task that could not be written with its error, and record the counts, with no task title or id, in `openspec/changes/add-by-autonomous-label/evidence/past-tasks.md`.

## Workflow follow-up

- Archive the change by hand once group 5 is done, and check that the archived `label-contract`, `label-triage`, `stage-sessions` and `work-selection` specs read as the deltas say.
