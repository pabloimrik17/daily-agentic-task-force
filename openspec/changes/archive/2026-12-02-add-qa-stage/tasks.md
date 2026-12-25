# Tasks

## 1. Before any code

- [x] 1.1 Rebase on `main` once the archive of `add-external-review-stage` is there (pull request #129), dropping this branch's own archive commit, and copy again every MODIFIED block of this change from the main specs as they then stand. `add-ready-to-merge-stage` (DOT-186) modifies the same requirements of `autonomous-run`, `label-contract`, `work-selection` and `stage-sessions`: whichever change reaches `main` second rewrites its blocks over the first's text before it is archived. Verify with `openspec validate add-qa-stage --strict`.
- [x] 1.2 Confirm `bun run test`, `bun run typecheck` and `bun run lint:fallow` pass before any code change, and that the branch holds the grill's documents (glossary terms End user, QA, QA plan, QA evidence, QA skip, Verdict check, Reproduction; ADR 0011; the amended consequence of ADR 0007). Verify by running the three commands and `bun run lint:markdownlint`.

## 2. Transitions

- [x] 2.1 Change the row `code-review → qa` and add `qa → external-review` to the transition table, with the approval question's text for a QA and `--from qa` (design D1). Verify with `transition.test.ts`, one test per new or changed scenario of the autonomous-run deltas "Transition by stage", "Expected stage", "Task the transition cannot act on", "Transition answers", "Valid transition answers", "Approval question" and "Approval options" and of the label-contract deltas, every other transition test unchanged.
- [x] 2.2 Keep the marking of the pull request and the check guard on the transition into `external-review`, now reached from `qa`, and make `code-review → qa` mark nothing. Verify with `transition.test.ts` and `guards.test.ts` on fakes, one test per scenario of the modified requirements on entering `external-review` and of the code-review-stage delta.
- [x] 2.3 Guard leaving `qa`: the guards of leaving `code-review`, plus a `qa-published.json` whose digest is that of the attempt's current `qa.json` (design D6). Verify with `guards.test.ts`, one test per scenario of the requirement on leaving `qa`.

## 3. Selection and the registry

- [x] 3.1 Support `qa` in `select/stage.ts`, ordered between `code-review` and `external-review`. Verify with `stage.test.ts`, `step-stage.test.ts` and `candidates.test.ts`, one test per changed scenario of the work-selection deltas.
- [x] 3.2 Move the "declared with no implementation" examples from `qa` to `wrap-up` where tests and reports use them. Verify with the stage-sessions delta's scenarios and that no test still expects "stage qa has no implementation".

## 4. The pull-request port

- [x] 4.1 Add a comment with attachments to the pull-request port and its GitHub adapter: `gh pr comment --body-file … --attach …`, the `gh` version check (2.99.0), the read-back of the comment by its marker, and a failed upload reported with its label (design D6, D7). Verify with `github.test.ts` on a fake `Exec`: the exact command, a version below the minimum, a comment found and not found, and a failure.

## 5. The QA comment

- [x] 5.1 Implement the record `qa.json` and its validation in `qa-comment/`: the commit, the scenarios with steps, expected result, verdict (`passed`, `failed`, `not run`, `skipped`, `pre-existing`), evidence paths with captions, mocks used, and a skip with its reason. Pure functions. Verify with unit tests, one per scenario of the qa-evidence requirements on the record.
- [x] 5.2 Implement the body: the hidden marker, the commit, the summary table, each scenario, before and after side by side, the mock and pre-existing marks, and the short body of a QA skip. Verify with `format.test.ts`, one test per scenario of the qa-evidence requirements on the comment's body.
- [x] 5.3 Implement the limits and the refusals before upload (a missing file, an image or GIF over 10 MB, a video over the repository's limit). Verify with one test per scenario of the qa-evidence requirements on limits.
- [x] 5.4 Implement the mode `--qa-comment`: preconditions, upload, read-back, the receipt `qa-published.json` with the record's digest, and idempotence. Verify with `run.test.ts` and `receipt.test.ts` on fakes, one test per scenario of the autonomous-run deltas "QA comment mode" and "QA comment preconditions" and of the qa-evidence requirements on publishing.

## 6. Persist, publish and log modes

- [x] 6.1 Accept `qa` attempts in persist mode, with the header `autonomous · qa · <attempt-id> · stage summary saved`. Verify with `persist.test.ts`, every existing test unchanged plus one per new scenario.
- [x] 6.2 Accept `qa` attempts in publish mode: a QA's own findings and resolutions, the threads addressed to QA, and the refusal of a record that passes a finding on. Verify with `publish.test.ts` and `record.test.ts`, one test per scenario of the finding-threads deltas.
- [x] 6.3 Accept `qa` attempts in log mode, requiring the published QA comment and a link to it in the entry. Verify with the log mode tests, one per scenario of the autonomous-run delta "Log mode".

## 7. The qa skill

- [x] 7.1 Write `plugins/autonomous/skills/qa/SKILL.md` (design D4, D5, D8, D9, D10): the playbooks per kind of target as open examples, the check of the tools present and what each absence means, the evidence directory, annotations and comparisons, the rules on ports, profiles, mocks and agent scenarios, the rule that a verdict without evidence counts as not run, and the three checks. Follow the `writing-for-agents` skill. Verify with `bun run lint:markdownlint` and the plugin's skill tests.

## 8. The QA stage

- [x] 8.1 Implement the prerequisites in `stages/qa/`: the shared checks, the change check, the bodies of the adversarial review and of the qa skill, a draft pull request, the open threads addressed to QA, and the refusal of `codex`. Verify with `qa.test.ts` in temporary repositories with a fake pull-request port, one test per scenario of "QA prerequisites" and of what the prerequisites read.
- [x] 8.2 Implement the prompt, `agentArgs`, the completion check, and register the stage. Verify with `qa.test.ts`, one test per scenario of every other requirement of the qa-stage spec, and that `bun run lint:fallow` reports no new duplication against `stages/code-review/prompt.ts`.

## 9. The update hold

- [x] 9.1 Declare the hold `qa-stage` in `update-holds.json` with its reason (design D12). Verify with the update-holds tests that the file validates and the hold is pending on a fresh state directory.

## 10. Documentation

- [x] 10.1 Document in the README and `commands/run.md`: the QA stage (prerequisites, the plan and its check, where it runs, the QA skip and the missing-tool rule, the verdict check, findings, `HITL`, the blocked attempt, the re-attempt), the QA comment and `--qa-comment`, the eight transitions with the guard on leaving `qa`, Requirements (`gh` 2.99.0, the optional QA tools), and the upgrade notes (design Migration Plan). Update the glossary's current-state wording: the opening paragraph, QA ("It does not exist yet"), Stage label's transitions, Transition and Orchestrator. Update ADR 0007's "Until QA exists" consequence and widen ADR 0004 to leaving QA. Verify with `bun run lint:markdownlint`.

## 11. Integration checks

- [x] 11.1 Run the full toolchain and the strict validation: `bun run test`, `bun run typecheck`, `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:marketplace`, `openspec validate add-qa-stage` and the same with `--strict`. Verify that every command passes, except that `--strict` may report only the length warning of the MODIFIED requirements whose text was already over 500 characters in the main specs, and that `bun.lock` is not modified.

## 12. End-to-end verification

Results go to `openspec/changes/add-qa-stage/evidence/qa-verification.md`. Every tracker, pull request or repository write here needs the user's go-ahead first.

- [x] 12.1 On this change's own pull request, publish a QA comment by hand with `--qa-comment`: a PNG, a GIF and an MP4. Record that the image shows inline, the GIF plays, the video shows a player, the before and after sit side by side, and that it works from a session the runner launched.
- [x] 12.2 Real task: take a task from `code-review` to `external-review` through `qa` from this branch. Record the plan, the plan check, the evidence, the verdict check, the QA comment, the labels, and that the pull request was marked ready only on leaving `qa`.
- [x] 12.3 Sandbox cases, each recorded with its tracker and pull request state:
    1. a refactor, run on the base and on the head with "the same" as the result;
    2. a change that cannot reach the end user, ended as a QA skip with its comment;
    3. a target whose tool is out of scope (an Android app), ended as a QA skip naming what is missing, announced in the run's report;
    4. a declared tool that is missing, blocking an `AFK` attempt, retained and listed by the next run (run once, not provoked: the session took an equivalent route; the evidence says why it cannot be forced and which tests cover it);
    5. a failing scenario fixed in the stage, with before and after of the fix;
    6. a failure present on the base, shown as pre-existing with a proposed follow-up task, not blocking;
    7. a passing verdict refuted by the verdict check (run once, not provoked: the runner caught the defect first; the evidence says why it cannot be forced and which tests cover it);
    8. a Claude Code plugin scenario run from a temporary directory;
    9. `--qa-comment` run twice, with no second comment.

## 13. Hardening found by the end-to-end verification

- [x] 13.1 Declare in `qa.json` the commits each scenario ran on (`ranOn`), refuse in QA comment mode a base run with no `before`, a head-side run with no `after` and a capture on an undeclared commit, name the base in the comment's head from the declaration, and tell the prompt and the qa skill that one capture shows one commit. Verify with `record.test.ts`, `format.test.ts`, `mode.test.ts` and `qa.test.ts`, one test per scenario of "A scenario's captures match the commits it ran on", "Base named from the declaration" and "Composed capture".
- [x] 13.2 Refuse leaving `qa` while the open attempt's current `qa.json` holds a `failed` scenario or cannot be read, refuse a QA's doubt about a failed scenario in publish mode, and close the prompt's routes for a failed scenario. Verify with `guards.test.ts`, `transition.test.ts`, the publish `record.test.ts` and `publish.test.ts`, and `qa.test.ts`, one test per scenario of "Leaving qa needs no failed scenario", "Doubt about a failed scenario" and "A failed scenario ends fixed, refuted, pre-existing or blocked".
- [x] 13.3 Give a failure whose reproduction's repeats all pass the verdict `flaky` in place of `passed`: refuse in QA comment mode a flaky scenario with no capture of its failing run, no `repeats` of at least one run with none failed, or no `finding.followUp`, and `repeats` or a `failing` capture on any other verdict; count it apart and mark it in the QA comment; let it leave `qa`; and tell the prompt, the qa skill and the README how a scenario ends `flaky`. Verify with `record.test.ts`, `format.test.ts`, `guards.test.ts`, `transition.test.ts` and `qa.test.ts`, one test per scenario of "A flaky scenario's record holds its failing run and its repeats", "Flaky scenarios are marked", "Flaky scenario declares its commits", the autonomous-run "Flaky scenario", and "Failure not reproduced" and "Flaky follow-up task".
- [x] 13.4 Let a QA defer a surviving finding below the floor to a proposed follow-up task only when the scenario that tried it ended `passed`, `flaky` or `pre-existing`: refuse in publish mode a `qa` attempt's deferred finding that names no scenario or whose scenario ended otherwise, naming the entry, the scenario and its verdict, and tell the prompt, the qa skill and the README where such a finding goes. Verify with the publish `record.test.ts` and `publish.test.ts`, and `qa.test.ts`, one test per scenario of "Deferred with a passed scenario", "Deferred with a failed scenario", "Deferred with no scenario", "Below the floor, scenario passed" and "Below the floor, scenario failed".
- [x] 13.5 Let a flaky scenario defer a surviving finding as well (`flaky` in `DEFERRABLE_VERDICTS`), and leave open the thread of a finding passed on to QA whose scenario ended `flaky`: carry the proposed follow-up task's title in the findings record's `scenario.followUp`, refuse it on any other verdict and refuse in publish mode an entry linked to a thread carrying `for=qa` whose flaky scenario lacks it, reply naming the scenario, `flaky` and that task, and tell the prompt, the qa skill, the README and design D9. Verify with the publish `record.test.ts` and `publish.test.ts`, and `qa.test.ts`, one test per scenario of "Deferred with a flaky scenario", "Passed-on finding whose scenario is flaky" and "Below the floor, scenario flaky".
