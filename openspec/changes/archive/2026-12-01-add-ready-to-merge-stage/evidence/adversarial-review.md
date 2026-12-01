# Adversarial review of the verification findings

The record of the adversarial review of `add-ready-to-merge-stage`, asked by the user on 2026-11-30.

- **Subject:** the implementation and artifacts of the change, at `b568068`.
- **References:** the change's proposal, design, tasks and delta specs.
- **Report:** the `openspec-verify-change` report of 2026-11-29, by the orchestrator's session. No
  reviewer reported again.
- **Severities:** CRITICAL, WARNING, SUGGESTION. **Floor:** WARNING (the user's answer).
- **Later reviews:** none.
- **A human follows the review:** yes. The user saw the triage and approved it unchanged ("ok")
  before the refutation.
- **Teammates:** two refuters (F1, F2 and F5; F3), one fixer and one checker for each fix, each
  started fresh. The orchestrator made every commit.

## Summary

| Id  | Severity   | Destination | Refutation | Outcome                                |
| --- | ---------- | ----------- | ---------- | -------------------------------------- |
| F1  | WARNING    | fix         | survives   | fixed in `1784ae8`, fix check accepted |
| F2  | SUGGESTION | fix         | survives   | fixed in `b731428`, fix check accepted |
| F3  | SUGGESTION | fix         | refuted    | left as it is                          |
| F4  | SUGGESTION | dismiss     | not run    | dismissed                              |
| F5  | SUGGESTION | defer       | refuted    | no new follow-up: `tasks.md` tracks it |

Each finding comes from the reported finding of the same number; none was merged or split.

## F1. Design D12 does not describe how `read.ts` reads the change (WARNING)

- **Reported:** D12 says `read.ts` reads the branch's change through `findBranchChange` and its
  unchecked tasks from `openspec list --json`; the code lists the added files with `git diff` and
  parses `tasks.md` from `git show`.
- **Destination:** fix. It is at the floor.
- **Refutation:** survives. Reproduction: `design.md:109`, "`read.ts` (the branch's change through
  `findBranchChange`, archived when it sits under `changes/archive/`, unchecked tasks from
  `openspec list --json`; ...)", beside `plugins/autonomous/src/stages/ready-to-merge/read.ts:7`,
  whose only link to `openspec-change.ts` is a type import, `read.ts:111-116` (`git diff
  --name-only --no-renames --diff-filter=A`) and `read.ts:92` (`git show <ref>:<dir>/tasks.md`).
  `findBranchChange` is called only in `transition/guards.ts`, `stages/openspec-stage.ts` and
  `publish/prepare.ts`.
- **Fix:** `1784ae8`. The description of `read.ts` in D12 now states what the code does.
- **Fix check:** accepted. Each statement of the new text was checked against `read.ts`, and only
  that description changed. The checker noted one omission that is not a false statement: a change
  whose added files hold no `tasks.md` has no unchecked task (`read.ts:89-91`).

## F2. A branch that adds more than one change is not specified (SUGGESTION)

- **Reported:** such a branch fails the prerequisites, so its task is stuck; no requirement defines
  the case.
- **Destination:** fix. The behaviour is tested and the user keeps it; the spec must state it.
- **Refutation:** survives. Reproduction: `read.ts:130-135` returns "adds more than one OpenSpec
  change compared with `origin/<base>`" as a plain failure, pinned by `ready-to-merge.test.ts:333`,
  beside the delta spec's "The stage's prerequisites SHALL be the merge guards. A branch whose pull
  request was closed without being merged, or that has none, SHALL fail them with that reason.",
  which names no such failure. The main spec `implementation-stage` defines "more than one" for its
  own prerequisites only, and this stage inherits none of it.
- **Fix:** `b731428`. The requirement "Ready to merge prerequisites" states the rule, archived
  changes included, and gains the scenario "Branch adding more than one change".
- **Fix check:** accepted. The order, the archived changes, the reason, the plain failure, no
  session and the stuck task were each checked against the code; `openspec validate` exits 0.

## F3. The time of the answer is read after the merge (SUGGESTION)

- **Reported:** `merge/apply.ts:79` reads the clock after the merge and the close, so the record and
  the logbook entry carry a time later than the answer.
- **Destination:** fix.
- **Refutation:** refuted, with no reproduction. The facts hold: the clock is live in production
  (`run.ts:777`) and is read after the merge. But no artifact fixes the instant: the spec says "who
  answered, when" and "the time of the answer", and the design "the answer's time". Every other
  transition stamps its record after it is applied (`transition/answer.ts:155-162`), and the main
  spec words that record the same way. A test with an advancing clock would assert a reading no
  artifact states. No test was written.

## F4. The branch is behind `origin/main` (SUGGESTION)

- **Reported:** two commits behind; rebase before the archive.
- **Destination:** dismiss. It is no defect of the subject: it is a step of the workflow that
  `tasks.md` lists under "Workflow follow-up". Not refuted.

## F5. The Purpose of `slot-limits` says "two kinds" (SUGGESTION)

- **Reported:** `openspec/specs/slot-limits/spec.md:4` will be wrong once the change is archived.
- **Destination:** defer to a follow-up after the archive.
- **Refutation:** refuted as a new follow-up. The fact holds: `openspec archive` run on a copy left
  the Purpose saying "two kinds" beside a requirement saying "three kinds", and the delta carries no
  Purpose. But `tasks.md:59` already holds that follow-up, so nothing is proposed.

## Observed outside the findings

The checker of F2 noted, as no reason to reject: `specs/autonomous-run/spec.md`, "Transition mode",
says that for `ready-to-merge` the mode "either emits a handoff with the merge question ... or
reports the guard that failed". For a branch that adds more than one change the guards hold, and
the mode reports the change reading's reason with no handoff (`merge/question.ts:75-78`,
`transition/mode.ts:244-247`). No round followed the fixes, so it was not triaged. The user asked for
its correction afterwards: the sentence now says the mode checks the ready to merge prerequisites
again and reports the one that failed. The orchestrator wrote it, with no refutation or fix check.
