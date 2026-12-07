# Design

## Context

See proposal.md for the motivation. The grill of 2026-12-03 settled the behaviour and ADR 0014 records the two hardest decisions. This document fits that behaviour to the code.

What exists today:

- Selection takes a work unit's next stage from its one stage label (`select/stage.ts`). Nothing runs before a stage.
- The transition table (`transition/table.ts`) only moves forward. `apply.ts` adds the new stage label, reads it back and removes the old one last, so a move cut short leaves both labels.
- `Tracker.closeTask` (`label-triage/trackers/tracker.ts`) always closes as done: Linear to the team's state of type completed, GitHub with `--reason completed`, Beads with a bare `bd close`. Only the merge calls it (`merge/finish.ts`).
- Grill-me's completion check already holds for a closed task, and its prompt lets the human close a task, or tell the agent to close it in the tracker by hand (`stages/grill-me/prompt.ts`). No script closes a task for the grill.
- Proposal preparation reads the task's context at launch: comments with authors, relations and parent (`context/*`). Grill-me reads nothing from the tracker.
- Persist mode writes a grill's stage summary comment with the first line `autonomous · grill-me · <attempt-id> · definition saved`, and a proposal's with `autonomous · proposal · <attempt-id> · stage summary saved`.
- The comment readers sort by `createdAt` and then drop it: `AuthoredComment` holds only the author and the body (`label-triage/trackers/cli-json.ts`). No reader returns a task's own creation time.
- `linear issue view --json` gives no creation time and no `state.type`; the per-issue `linear api` query in `context/linear.ts` can ask for `createdAt`. Linear's comment read refuses more than one page (`label-triage/trackers/linear.ts`).
- The transition table (`TRANSITIONS`) is keyed by the stage a task leaves. Transition mode records its answer in the attempt's `transition.json`, which the logbook header reads.
- Optional configuration blocks take shipped defaults key by key (ADR 0003, `config.ts`, `config.defaults.json`).
- `add-wrap-up-stage` is archived (merged to main on 2026-12-05). Among others, it renamed "The eight transitions" in label-contract to "The nine transitions", and modified "Expected stage", "Transition answers", "Persist mode" and "Persist preconditions" in autonomous-run and "Next stage of a task" in work-selection. None of them is a requirement this change modifies.

## Goals / Non-Goals

**Goals:**

- Keep everything deterministic in code: the last definition, whether the full judgement applies, the lagging stage label, and every tracker write. The agent only judges what needs reading and reasoning.
- Leave the grill's and the proposal's normal path unchanged when the check finds a task still holding, apart from one sentence in proposal's stage summary and logbook entry.
- Touch no requirement that `add-wrap-up-stage` modified, so this change archives without a rebase of those requirements.

**Non-Goals:**

- A Jev (TypeSafe AI) tier for the judgement. The quick look and the full judgement read a repository and its history openly; no schema-sized choice can replace that reading.
- Removing labels from a closed task. A closed task is never read as a candidate, so its `grill-me` stays.
- Closing the pull request or deleting the branch of a closed task. When the grill proposes a close, it names any open pull request of the task, and the human closes it.
- Reading other trackers in the quick look. It reads the task's repository and its own tracker; a wider sweep is DOT-196.
- Reading the creation time of a task from anything other than its tracker.

## Decisions

### D1. The check is a phase of the two prompts, not a stage

The check is a phase of the grill-me and proposal prompts, before their own work. No stage id, label, slot or selection rule changes. ADR 0014 lists the alternatives (a stage with a label, a session without a label, a tag) and why each was dropped. In grill-me, the check goes in a new first section, ahead of the inlined `grill-with-docs` body. In proposal, it is the first entry of the sections list passed to `openspecPrompt`.

### D2. What the run computes at launch

A new module, `obsolescence/`, computes three things and adds them to the stage context that each stage's prerequisites already hand to its prompt:

- **The last definition:** the newest comment whose first line matches the grill-me stage summary header, otherwise the task's creation time.
- **The age in whole days**, and whether it is greater than `obsolescence.fullJudgementAfterDays`.
- **For grill-me only:** the newest proposal stage summary comment newer than the last definition, which is the return's reason.

The stage summary header is matched by its first line, as persist mode writes it. A comment written by hand that copies the header would count, which is acceptable since only the run writes it.

The comment readers keep `createdAt` on each comment instead of dropping it after sorting, and each tracker gains a read of the task's own creation time: Linear through the per-issue `linear api` query of `context/linear.ts`, GitHub through `gh issue view --json createdAt`, Beads through the `created_at` of `bd show --json`.

Grill-me gains a comment read at launch. It reuses the context readers but renders only the return section, not proposal's whole context: the grill already reads its task with the human. A failed read makes the prerequisites unreadable, like proposal's context read, so a passing tracker error does not make a task stuck at once.

Alternative: the tracker's last update time. Rejected because label triage and every comment, the check's own included, move it, and it would hide old definitions.

### D3. The quick look counts work since the last definition only when a grill set it

When a grill set the last definition, the quick look looks at what changed after it. A grill that kept a task has already weighed what came before. Without that window, proposal preparation would find the same pull request again after the grill kept the task, and send it back again. The window settles that loop without any marker on the task.

When the task was never grilled, its last definition is its creation time and nothing has weighed earlier work, so any work counts, including work done before the task was created.

**Deviation (implementation, 2026-12-05):** D3 first applied the window to every task. The 9.2 trial showed the gap: tasks filed after their work had shipped (PR #131, PR #146) were not found obsolete, because that work predated their creation. The justification above holds only when a grill set the last definition, so the window now applies only then.

### D4. Return mode is a new mode, not `--transition --to`

`--apply --return <attempt-id>` sits beside transition mode, not inside it:

- Transition mode means "leave forward, after the answer or guards that stage needs".
- `add-wrap-up-stage` changed transition mode's "Expected stage" and answer rules.

Return mode:

- takes the attempt, not the task, so it can require that attempt's persistence receipt (the reason must be on the task before the task moves);
- adds `grill-me`, reads it back, then removes `proposal`, like `apply.ts`;
- finishes a cut-short return when run again (a task with both labels and a receipt).

It never asks and needs no guard beyond its preconditions, since it adds nothing a later stage relies on. The table gains no row, because `TRANSITIONS` is keyed by the stage left and `proposal` already has its forward row. The return is applied by its own small function on the same tracker port. It writes the attempt's `transition.json` with the answer `return`, so a logbook entry on a draft pull request says how the attempt ended.

When persist mode or return mode fails twice, the session ends without a marker (the obsolescence-check requirement "A failed return ends blocked"). The agent never runs transition mode then: a task cut short with both `grill-me` and `proposal` would read as a task in `grill-me` to transition mode. The retained attempt makes the task stuck, and a person reruns return mode or discards the attempt.

### D5. Close mode is a script, and the comment goes first

`--apply --close <attempt-id> --as done|cancelled --reason <text> [--link <ref>]` replaces the grill's "close it in the tracker by hand":

- **Comment first.** It posts the comment, then closes. A failed close leaves the reason visible, and a rerun finds the comment by its first line, posts nothing twice and retries the close.
- **The link.** `--link` is required for done, because closing as done without saying where the work was done loses it. For a cancellation it is optional, for the covering task.
- **The tracker port** gains `cancelTask(id, reason)` beside `closeTask`. Linear moves the issue to the team's state of type canceled, read with the same team-state query as completed. GitHub uses `gh issue close --reason "not planned"`. Beads uses `bd close --reason <reason>`.
- **Reruns.** A close comment for the attempt with the other outcome stops the mode with exit 3, so one attempt never records two outcomes. A task someone already closed gets the comment if it lacks it, and is not closed again.

The grill-me prompt calls close mode only after the human confirms. If close mode exits 3, the agent tells the human and writes no marker, so the attempt is retained rather than falsely completed.

### D6. The lagging stage label is a path allowlist plus the pull request's state

A task's stage label lags when either of these holds:

- **The branch or the workspace.** The branch, from where it leaves the default branch, or the workspace's uncommitted and untracked changes, touch a file outside this allowlist:
    - `GLOSSARY.md`, `GLOSSARY-MAP.md`, `CONTEXT.md` and `CONTEXT-MAP.md` at any depth;
    - any file under a `docs/adr/` directory;
    - any file under `openspec/`.
- **The pull request.** A pull request from the branch is ready for review or merged.

Which branch and workspace:

- The branch is the one the run already infers for the task's workspace (`StageEnv.branch`, named by `branchFor`), read locally. A prefix glob was rejected: GitHub task ids collide as prefixes (`owner/name#1` and `owner/name-1#2`).
- The workspace is the one the task's attempts record, when it still exists. Its uncommitted changes include untracked files that git does not ignore.
- The pull request's state comes from the pull-request port, so a pull request pushed from another machine is seen even when its commits were never fetched here.

Why an allowlist and not "any commit or pull request", as said in the grill: a grill commits glossary and ADR files and pull-request mode opens a draft pull request for them, and an earlier proposal attempt can leave a partial change. Either would have made a re-grilled or resumed task stuck by mistake.

The check runs in the prerequisites of both stages, so a task launched by hand is checked too, and selection reports a failed one as stuck, as it already does for any failed prerequisite. A git or `gh` read that fails gives `unreadable`, the existing path for prerequisites that cannot be read.

### D7. The threshold lives in a new optional `obsolescence` block

`obsolescence.fullJudgementAfterDays` is an integer of at least 1, with a shipped default of 30. The grill chose 30 against the backlog of 2026-12-03, on which it sends 72 % of tasks to the full judgement, counted by creation date. It is a block of its own, not part of `runner`, because it shapes what two stages do, not how the runner runs. It follows ADR 0003 like every block.

### D8. Drift is not the blocked path

Proposal's existing blocked path stays for a definition that contradicts itself, or a proposal the agent cannot write soundly: the task keeps `proposal` and a person reads why. Drift is a definition that contradicts where the repository has gone since, with evidence from after its last definition, and it returns the task to the grill. After a drift return and a new grill, the next proposal attempt finds the earlier change in the workspace and continues it, updating it to the new definition, as "A new attempt continues the work" already says.

### D9. Spec placement leaves the modified requirements alone

- **The return.** It is an ADDED requirement in label-contract, worded as "besides the transitions that move a task forward". "The nine transitions" stays as it is, so this change needs no rebase of a requirement `add-wrap-up-stage` renamed. The glossary already calls the return a transition, and a later cleanup can fold the count.
- **The lagging check in proposal.** It is an ADDED requirement. "Proposal prerequisites" is 476 characters long, so adding the check would push it past the 500-character limit, and a MODIFIED block must not be trimmed to make room.
- **The lagging check in grill-me.** "Grill-me prerequisites" has room, so it is MODIFIED there.

## Risks / Trade-offs

- **A false "obsolete" closes real work.** Mitigation: only the grill closes, only on the human's confirmation in the session, and every obsolete outcome must name its evidence or count as holding.
- **A false return in an `AFK` proposal costs a grill.** Mitigation: evidence is required, and the D3 window keeps the same evidence from returning the task twice.
- **The full judgement costs reading time on about 72 % of today's backlog,** counted by creation date; counted by last definition it is fewer. It runs inside the existing session, not a new one, and the threshold is configurable. The quick look is bounded by the window since the last definition.
- **A task with more than one page of Linear comments cannot be read,** so its grill becomes unreadable, as its proposal already is. Paging the comment read is a separate fix.
- **A stray untracked file in a workspace makes the task lag.** The reason names the file, and a person removes it.
- **The main spec keeps "There SHALL be nine transitions"** next to the return after archive. A follow-up in tasks.md folds the return into that requirement once this change is archived.
- **A grill that commits a file outside the allowlist** would make its own task lag later. The grill-me spec already limits its commits to glossary and ADR files, so such a commit is already a violation.
- **A Linear team without a canceled state** cannot cancel. Close mode exits 3 and names the team, nothing is closed, and the attempt is retained for a person.
- **Merge conflicts with the already merged `add-wrap-up-stage`** in the README, `commands/run.md` and the glossary's Stage label and Transition entries. These are text-only, and the branch rebases them by hand.

## Migration Plan

Nothing to migrate. The `obsolescence` block is optional with a shipped default, and stage sessions load the installed plugin, so the next launch after the update uses the new prompts. The loop picks up the new runner after its usual loop restart. No update hold is needed: nothing an older loop does becomes wrong. Rollback is a plain revert.
