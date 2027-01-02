# Design

## Context

See proposal.md for the motivation; the task's definition and the glossary (Pull request labels) hold the decisions of the grill. Paths are under `plugins/autonomous/src/`.

- `pull-request/mode.ts` adds `bug` in `labelBug`, on the opening path only, through `addLabels`, the port's one label operation. Nothing reads, removes or creates a label of a pull request.
- A task's stage changes in four places: `transition/apply.ts` (transition mode and answer mode), `transition/return.ts`, `merge/apply.ts` (the merge answer) and `merge/wait.ts` (a merge by hand). The last two share `merge/finish.ts`.
- All four read the task through `Tracker.readTask`, which does not say whether it is a bug task. The work readers do, but they list every open task and, on GitHub, need a second read for the issue type.
- `launch` ends with `markTask`, a step after the sequence whose failure is a warning.
- GitHub compares label names without case. `gh` 2.106.1 does too when it resolves `--add-label` and `--remove-label`, and it fails the whole addition when one name is not in the repository. It adds and removes in separate requests.

## Goals / Non-Goals

**Goals:**

- One operation that all the moments call, with one rule for what a pull request shows.
- No failure of it reaches the outcome, the exit code or the task.
- No new configuration, record field or tracker call.

**Non-Goals:**

- Labels exact at every instant. They may lag until the next launch or stage change.
- A read-back of a label write that succeeded, or a retry of one that failed, on a pull request (D4).

## Decisions

### D1. The wanted labels are computed from the task, never from the change

A new module, `pull-request/labels.ts`, holds two parts:

- A pure function from the task (its labels and whether it is a bug task) and its source's aliases to the wanted labels.
- One operation that takes the port, a pull request number and the wanted labels, brings the pull request in line, and returns the labels it ends with and the warnings. A thin wrapper first finds the open pull request of a branch, and returns nothing when there is none.

The difference is taken against what the pull request has now, within a fixed set: both autonomy labels, every stage label, `by-autonomous` and `bug`. Swapping only "stage left" for "stage reached" was rejected: it would miss an autonomy changed in a grill, a change by hand, an earlier failure and `bug` in both directions.

`by-autonomous` is always wanted. Every caller has an attempt of the task, so it is true of the task even when the tracker's own label could not be written.

### D2. A group shows one label or none

| Labels of the group on the task | Shown |
| --- | --- |
| Exactly one | That label |
| Several, as after a transition cut short | None |
| No stage | None |
| No autonomy, and aliases that point to exactly one autonomy label | That contract label |
| No autonomy, and no such alias | None |

A missing label misleads nobody, and a wrong one does. The alias row meets the criterion that a Beads task with `human` gives `HITL`. It holds in `grill-me` too, where the contract calls the autonomy deferred: the label only says what the tracker says today. Aliases of a stage are not read, because every caller needs the exact stage label, and after a merge an alias would bring a stage back.

### D3. The callers pass the task they already read

No moment reads the tracker again. A fresh read right after a write could lag behind it.

| Moment | Labels | Bug |
| --- | --- | --- |
| Pull-request mode | the work reader's detailed read, made in that run | the same |
| Transition, by the mode or an answer | the labels the read-back confirmed | the read made before the writes |
| Return | the labels the read-back confirmed | the read of the preconditions |
| Launch | the detailed task the launch read | the same |
| Merge, by the answer or by hand | the read-back of `finishMergedTask`, or, when only that fails, the read before the removal; without stage labels | the same |

`Tracker.readTask` therefore also returns `bug`, by the rule of ADR 0017: Beads' `issue_type`, which `bd show` prints; GitHub's `issueType`, added to the fields of `gh issue view`; Linear's label. The listings stay as they are, so the type of a read task is a listed task plus `bug`, and no listed GitHub task claims to know it. `finishMergedTask` returns the task it read back instead of nothing. When only the read-back fails, the failure carries the task as read before the removal. Asking the work readers was rejected: they list every open task, and a merged task is closed.

### D4. Four port operations replace `addLabels`

- Read the labels of a pull request: `gh pr view <n> --json labels`.
- Read the names of the repository's labels: `gh label list --json name`, with the listing cap the tracker uses. A listing over the cap is a failed read.
- Create a label: `gh label create <name> --color <hex>`. Never `--force`, which recolours an existing one, and no description, as the bootstrap does.
- Change the labels of a pull request: one `gh pr edit <n>` with `--add-label` and `--remove-label`.

They run in the pull request's repository, taken from the directory, so a repository outside `github.repos` works as any other. The tracker's `createLabel` was not reused: it belongs to the task's tracker, which may be Linear or Beads.

In order: read the pull request's labels; stop when nothing differs; when something must be added, read the repository's labels and create the missing ones; then change the pull request once. The names passed are the repository's own spelling. A label that could not be created, or any addition when the repository's labels could not be read, is left out with a warning, and the rest goes on. A stage that no longer holds is therefore removed even when the new one cannot be created: no stage is better than a wrong one.

A change that succeeded is not read back. The trackers' writes are, because the loop acts on them. Nothing acts on these, and the next moment compares again. A change that failed is followed by one more read, within the same 60 s and only for the report: `gh` adds and removes in separate requests, so the change may be half made. Nothing is tried again. A person decided this after the QA. Creating first and reading the error text of "already exists" was rejected: the text changes between versions.

### D5. Names are compared without case

On GitHub `afk` and `AFK` are one label, so a repository that has `afk` cannot also have `AFK`. The variant is used and kept, and it counts as `AFK` when it is on the pull request. The same holds for removal: `Proposal` on the pull request of a task in `verify` is removed. On trackers the contract stays exact; this rule is for pull requests only.

### D6. Where the pull request is found

- A transition finds the task's latest attempt record of any stage, as the guards and the merge by hand do, and asks from the record's **repository** and branch, not from the worktree. A worktree that was removed is then no warning. No record on this machine is a warning, as the definition says. The two existing lookups of the latest record become one shared helper.
- A return and a launch have the record at hand. The launch asks from the worktree it prepared.
- Pull-request mode and both merges already hold the number. A merged pull request is not found by the lookup of open ones, so they never look it up again.

An open pull request only: with none, nothing is said. This covers the closing order of a grill, where the transition runs before the pull request exists, and pull-request mode then reads the stage the task has reached.

### D7. Each moment calls it last

- **Transition and return:** after the read-back and the mapped state, before the `transition.json` record. The warning goes among the notes, which already reach the report's reasons and an answer's detail.
- **Launch:** after `markTask`. The warning is one more reason after the launch line, so the task loop's first reason stays, and a host's answer already carries every later reason to the loop.
- **Merge answer:** after the answer is recorded, as a note. When only the read-back of the task fails, it still runs, and the warning follows the failure.
- **Merge by hand:** after the task is finished. The warning joins the detail of the merged exclusion, without `retry`: the task is done, and trying it again would not find it, since it is closed without `ready-to-merge`. After a merge there is no later moment, so a label left there stays until a person removes it. When only the read-back of the task fails, it still runs: the warning joins the failure, which keeps `retry`, and the workspace is not removed.
- **Pull-request mode:** the last step of both paths, in place of `labelBug`.

Label triage also writes stage labels, on tasks with none. It is not one of the moments: it moves no task from one stage to another, and the task's next launch covers it.

### D8. A bounded time and one form of warning

One update has 60 s in all. When they pass, the caller goes on with a warning and the command still running ends by its own limit, as the launch's advice does. Without this, commands of 120 s each could use up the 300 s a transition has on another host, and a done transition would be told as unknown. An exception becomes a warning too.

That last command may be the change itself. If it lands after the update of a later moment, it puts an old stage back until the next launch or stage change. A person accepted this after the QA: it takes a stalled `gh`, and a stage change and launch within about a minute, and only a label for people is wrong. Ending `gh` at 60 s was rejected, because a request already sent may be applied all the same.

A warning reads `warning: pull request labels: <what failed>: <error>`, and names the pull request once it is known. In the report of pull-request mode, `labels` keeps its type, a list of names, and holds the pull request labels the pull request ends with, in the contract's spelling: those it had and those this run added. After a failed change they are read again (D4). It is empty when they could not be read. The text line becomes `labels:`. Labels created in a repository are not listed apart.

### D9. The order with the open pull requests

- **#234** splits the port and gives each forge a trait that says whether it has labels. It also changes `labelBug` and modifies the logbook requirement this change removes. It should land first. Then the four operations go with those only GitHub has, the operation asks the trait once it has a pull request and before any label command, and its note is `pull request labels: Bitbucket pull requests have no labels`. If it has not landed when the implementation starts, this change does not wait for it: the lookup fails in a Bitbucket repository, because `gh` 2.106.1 says that no remote points to a known GitHub host. No label command runs and the warning gives that reason, so the Bitbucket scenario holds and is tested either way. #234 then takes the trait check in when it merges `main`. Whichever change is archived second settles the logbook requirement: this one removes it, and `choose-forge-per-repository` modifies it.
- **#239** will choose the GitHub account per repository. Until then a repository the default account cannot write to gives a warning at each moment.
- **#254** changes the transition and stage checks. It touches the same files, not the same rule.
- `add-by-autonomous-label` is not archived yet, and its delta holds the current text of the launch sequence. This change therefore modifies no requirement of `stage-sessions`, and none of `ready-to-merge-stage`: it adds its own. It does modify one requirement of `label-contract` which that change also modifies, "One spelling per label", on top of that change's text, so `add-by-autonomous-label` must be archived first.

The first task merges `main` and copies again every requirement text this change modifies or removes.

## Assumptions

The task is `AFK`, so these were decided without a person:

- An autonomy or stage group with several labels, or none, shows none on the pull request (D2).
- An autonomy alias counts only when the task has no autonomy label, in `grill-me` too; stage aliases never count (D2).
- `by-autonomous` goes on every pull request the plugin updates, whether or not the tracker's label could be written (D1).
- A label that differs only in case is the same label, so a repository with `afk` shows `afk` (D5).
- A transition looks the pull request up from the repository, so a missing worktree is not a warning; only a machine with no attempt record warns (D6).
- A failure after the merge is never tried again (D7).
- An attempt that `reconcile` completes after a cut-short launch, and a stage label added by label triage, wait for the next launch (D7).
- The change does not wait for #234; until it lands, the reason given on Bitbucket is the error of `gh` (D9).
- A change that succeeded is not read back (D4), and one update has 60 s (D8).
- `labels` in the pull-request report changes its meaning without a new schema version, because its type stays and only a person or an agent reads it (D8).

## Risks / Trade-offs

- [A launch or stage change takes a few seconds more: two `gh` commands when nothing differs, four or more otherwise] → Accepted in the grill; D8 bounds it.
- [Each repository gains up to thirteen labels over time, client repositories included] → Decided in the grill. Only labels a pull request needs are created.
- [A workflow or bot that runs on the `labeled` event runs at each stage change] → No workflow of this repository does. In others it is theirs to filter. The head commit does not change, so no check of it is reset.
- [An account that may push but not create labels warns until a person creates them] → The warning names the label.
- [Two runs create the same label at once, and one fails] → A warning; the next moment finds it.
- [A change still running when the 60 s pass lands after that of a later moment, and an old stage shows] → Accepted (D8); the next launch or stage change corrects it.
- [A session changes the stage while the launch still writes the labels] → A session's transition comes at the end of its stage, and the next moment compares again.

## Migration Plan

Release as a minor. Nothing has to be run: each open pull request catches up at its task's next launch or stage change. Rollback is a revert; the labels left on pull requests and in repositories are harmless and can be deleted by hand.

## State of `main` at the implementation

Merged on 2026-12-31. None of #234, #239 and #254 had landed, so the port is still GitHub's alone and D9 applies in its second form: the reason given on Bitbucket is the error of `gh`. The merge changed no requirement that this change modifies or removes, and none of the code that D6 and D7 name.

## Assumptions of the implementation

Decided without a person, while implementing:

- Task 9.2 writes to an outside service, but only to this task's own draft pull request and through the mode the task delivers, so it was run without a person.
- The missing attempt record reads `warning: pull request labels: finding the pull request: no attempt record of the task on this machine`. Attempts that cannot be read, or a port that cannot be made, warn in the same form; a launch words the second as `reaching the pull requests of <branch>`.
- When the 60 s pass, the warning names the step that was running, the warnings already gathered are kept, and no further command starts.
- For a finished task, the merge answer sets the labels after its logbook entry, and the merge by hand after it removes the workspace.
- A merged pull request loses every stage label, not only `ready-to-merge`, even when the task still carries another one.
- The test that nothing else reads the labels of a pull request searches the source text, so an indirect access could escape it.
- In the pull-request report, `labels` is empty when the update ran out of time, and when the change failed and the read after it failed too.
- Nothing is changed on the pull request when every addition failed and there is nothing to remove.
- A pull request left behind by an attempt that `reconcile` completed catches up at the task's next launch or at its next stage change, whichever comes first.

## Deviations found by the verification

- The proposal had no delta for "One spelling per label" of `label-contract`, which asks for exact, case-sensitive matching without limiting it to tasks, while D5 lets a repository's `afk` serve as `AFK` on a pull request. A modified requirement was added that limits the exact matching to tasks and leaves pull requests to `pull-request-labels`, and the proposal names it, because otherwise the two specs would contradict each other once archived.
- The proposal had no delta for "Triage and selection ignore whether a task is a bug" of `label-contract`, which says triage does not read the bug mark, while the `Tracker.readTask` that triage calls now returns it (D3). A modified requirement was added that forbids using it instead of reading it, and the proposal names it, because nothing in triage uses it.
