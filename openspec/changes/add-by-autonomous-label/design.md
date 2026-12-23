# Design

## Context

See proposal.md for the motivation; the glossary (By-autonomous label) and the task's definition hold the decisions of the grill.

- The contract lives in `label-contract/contract.ts`: `UNGROUPED_LABELS` feeds `LABELS`, and `COLOURS` and `MEANINGS` are exhaustive records. The bootstrap iterates `LABELS`, `config.ts` rejects aliases for every ungrouped label and alias values that are contract labels, and `workspace/infer.ts` ignores contract labels as Beads signals. All of that follows from adding the label to `UNGROUPED_LABELS`.
- `attempts/launch.ts` runs `SEQUENCE`, whose last action starts the session and marks the record `started`. Any failing action makes the step `not-evaluable`.
- `attempts/taken.ts` writes `taken` and reads it back, waiting out the tracker's lag for up to 30 s.
- `loop/notices.ts` builds the launch line from the step's data, and `loop/task-loop-end.ts` reads only the step's first reason. The full report of each iteration goes to `loop.log`.
- `select/compare.ts` and `label-triage/step.ts` each filter `bug` out of the labels they give their judge.

## Goals / Non-Goals

**Goals:**

- A mark that can never stop, delay or undo a launch that already started its session.
- No new configuration, report field or record field.

**Non-Goals:**

- Guaranteeing the label after a crash in the middle of a launch (D4).
- Code for the past tasks (D6).

## Decisions

### D1. An ungrouped contract label

`by-autonomous` joins `UNGROUPED_LABELS` with colour `#7c3aed` and a `MEANINGS` entry that says the runner has launched at least one attempt of the task. No other code names it except the launch and the two prompts. No removal path changes: each one removes labels it names, and none names this one.

### D2. The mark runs after the sequence, not in it

The launch marks the task once `SEQUENCE` has finished, in a separate call whose result is a warning or nothing. It never returns a failure, and an exception becomes a warning too. Making it a sixth action with an "optional" flag was rejected: the sequence's rule, that any failure stops the launch, would stop being true for every reader.

The write reuses the add with read-back of `taken.ts`, made general over the label, so a write the tracker accepted and dropped is reported. The cost is up to about 30 s more under the run lock, only when the tracker lags; the session is already working. The write is skipped when the task the launch read again already carries the label, so in the common case a launch pays no tracker call.

### D3. The warning is the step's second reason

The step's reasons become the launch line, then `warning: by-autonomous: <error>`. Text and JSON both print reasons, so no field is added, and the first reason, which the task loop reads, does not change. The loop's notices do not show the warning: they tell what needs a person, and this does not. It is in `loop.log`.

To tell a missing label from another failure, the launch lists the tracker's labels after a failed write, on trackers that create labels, and looks for the exact name where the bootstrap would: the task's repository on GitHub, the workspace or any team on Linear. If it is not there, the warning ends with `; run /autonomous:run --bootstrap-labels to create it`. Label triage's own check of where a label must exist answers this, so there is no second lookup. Matching the CLIs' error texts was rejected: they differ per tracker and version. If the list cannot be read, or reading it throws, the warning gives the write's error alone.

### D4. A launch finished by reconcile is not marked

A launch killed after its session was created is adopted or started by `reconcile`, which does not add the label. The next launch of the task does. The gap remains only when that launch was the task's last. Adding the write to `reconcile` was rejected: it would need the same warning in a second report, and would still miss a launch killed between marking `started` and the write. Closing that would need a record field, too much for a filter mark.

### D5. Both judges' prompts, and only those

`compare.ts` and `label-triage/step.ts` leave out `bug` and `by-autonomous` through one shared helper beside the contract, so the two lists cannot drift. The session's naming and session advice also receive the task's labels; they stay as they are, as they do for `bug`, because neither decides whether or when a task is worked on.

### D6. The past tasks: a list, an approval, a write

A session does this after the merge, once the release is installed and the bootstrap has run. It commits no script.

1. **List, read-only.** A task is evidenced when at least one of these names an attempt of that same task: a comment whose header is `autonomous · <stage> · <attempt id> · <outcome>` (a stage summary or a closing comment), a logbook marker `<!-- autonomous:logbook <attempt id> -->` on a pull request, or an attempt record with a session id. The attempt id is parsed and its task compared with the holder, since a loose text search also finds tasks that only quote the wording. Sources: Linear comments through its API, archived issues included; Beads comments through `bd sql`; the issues and pull requests of the configured GitHub repositories, and the pull requests of every other repository under the workspace root that the runner has worked in; the attempt records of each machine that runs the loop. Open, closed and cancelled tasks count, in both scopes.
2. **Tasks with only past `taken` use**, from the trackers' label history, go in a separate group with no recommendation, for the person to decide.
3. **Approval.** The list goes to the person's Inbox, grouped by tracker and evidence, with one decision per group. Nothing is written before the answer.
4. **Write.** Only approved tasks that lack the label get it, with the tracker's additive command (`linear issue update <id> --add-label`, `bd label add`, `gh issue edit --add-label`), and each is read back. An archived Linear issue is tried without unarchiving it. Every task that could not be written is reported with its error.

This repository is public and the list covers work tasks, so the list itself is never committed. The change's `evidence/past-tasks.md` holds only counts: per tracker, how many were listed, approved, written and failed. The full list and the failures go to the person's Inbox.

### D7. The tasks for after the merge stay checkboxes

ADR 0012 makes them ordinary checkboxes, and rejects moving them to `## Workflow follow-up`. Its consequence applies here: the task is `AFK`, so the guard on leaving `implement` refuses it while they are unchecked, and the stage ends blocked and says why. A person then changes the task to `HITL`, whose approval question lists those checkboxes, and the later stages go on with a person's approval. Checking them early, or hiding them from the guard, would lose the only thing that keeps the last acceptance criterion in view. The change is archived by hand once they are done.

## Assumptions

The task is `AFK`, so these were decided without a person:

- The gap of D4 is acceptable.
- The loop's notices do not show the warning (D3).
- Naming and session advice keep seeing the label (D5).
- The list of past tasks is not committed, because the repository is public (D6).
- The checkboxes for after the merge stay, although they stop the `AFK` flow at `implement` (D7).
- The `work-selection` delta also states that `bug` is left out of the comparison, which the code already does and the spec did not say.

Decided while implementing, also without a person:

- The warning names the label, as `taken`'s failure does, since the write's own error may not (D3).
- Task 1.1 needed no rebase: the branch already held all of `main`, and #222 and #224 were still open, so a launch still runs on one host only.

Decided in the verification, with a person:

- A `label-triage` delta was added, which the change did not have: the main spec said the judge is given all the existing labels, which contradicts the `label-contract` delta. The code already left both `bug` and `by-autonomous` out, `bug` since before this change.

## Risks / Trade-offs

- [Every launch on Linear and GitHub warns until the bootstrap runs, and in the loop only `loop.log` shows it] → the upgrade notes put the bootstrap first; launches are unaffected, and each task's next launch adds the label.
- [A Beads subtask created with `bd create --parent` inherits its parent's labels, this one included, and would look worked on] → accepted: it is a filter mark; `bd label remove` fixes a case that matters, and the README says so.
- [The session changes the task's labels while the launch adds this one] → the write only adds, and a session's first label write comes at the end of its stage.
- [Open pull requests #222 and #224 also change `launch.ts` and the `stage-sessions` spec] → task 1.1 rebases and copies the MODIFIED blocks again. If launches can then be dispatched to other hosts, the machine that starts the session is the one that must mark the task; 1.1 checks it.

## Migration Plan

Release as a minor. A person installs it, runs `/autonomous:run --bootstrap-labels`, and then the past tasks are labelled (D6). Rollback is a revert; the label left on the tasks is harmless, except that on Beads the earlier version reads it as a repository signal, which matters only if a repository of that name exists.
