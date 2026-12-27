# Proposal

Task: beads:agentic-task-e33l

## Why

A stage launched on a machine that does not hold the task's branch cannot continue the task, even when the work is on GitHub. On 2026-12-21 a `verify` task whose branch existed only as `origin/<branch>` ended the whole `select` step `not-evaluable` ([pabloimrik17/dotfiles#325](https://github.com/pabloimrik17/dotfiles/pull/325)). Fixing only that lookup would make things worse: workspace preparation would then create a branch of the same name from the default branch, without a warning.

## What Changes

- **One reading of the task's branch.** `select` and `launch` fetch from GitHub and read the branch before the stage's own prerequisites, for every stage that can be launched. That reading decides what the launch does:

  | Local branch | Branch on GitHub | What the launch does |
  | --- | --- | --- |
  | None | Exists | Creates the local branch from GitHub's latest commit |
  | Same commit | Exists | Launches, as today |
  | Only behind, nothing uncommitted | Exists | Fast-forwards the local branch, then launches |
  | Only behind, something uncommitted | Exists | Skips the task, with the reason |
  | Only ahead | Exists | Launches on the local branch, as today |
  | Diverged | Exists | Skips the task, with the reason |
  | Exists | None | Launches on the local branch, as today |
  | None | None | `grill-me`, `proposal` and `test` create it from the default branch, as today; a later stage skips the task, with the reason |

- **A skipped task is a failed prerequisite.** `select` leaves out only that task and chooses again in the same iteration. The reason names the branch, what is wrong and what to do.
- **Preparation follows the reading.** It creates or fast-forwards the branch, never forces anything, and the launch goes on only when the workspace is at the expected commit.
- **The branch is also found by the task's id** when this machine has no record of the task and its title was edited.
- **A missing branch is told apart from a failed read.** A Git or network failure stays unreadable, with its error.
- **Everything the launch reads of the branch comes from that commit:** the OpenSpec change, the lagging stage label and the figures of the model advice. The default branch is refreshed by the same fetch.
- **`external-review` and `wrap-up` tasks continue here too.** Today a task in those stages with no attempt record on the machine is excluded before any prerequisite is read. Its pull request is now found through its branch.

**Non-goals:** choosing the machine or moving a task between hosts (DOT-269); the machine's load (DOT-248); attempts open on another machine (DOT-264); attempt ids repeated across machines (`agentic-task-jgml`); work never pushed from another machine; the limit of three tasks with unreadable prerequisites; finishing a merge made by hand for a task with no attempt record here.

Not breaking: no flag, configuration key, exit code, record field or report schema changes. It ships as a fix of the `autonomous` plugin.

## Capabilities

### New Capabilities

- `task-branch`: how the runner finds the branch of a task on this machine and on GitHub, what each state of it means for a launch, and how the workspace is brought to the right commit.

### Modified Capabilities

- `stage-sessions`: "Workspace preparation" creates a branch from the default branch only when it exists nowhere.
- `review-bots`: the pull request of a task in `external-review` or `wrap-up` is found without an attempt record on this machine.

## Impact

- **Code**, in `plugins/autonomous/src/`: a new module in `workspace/` that reads the branch; `workspace/worktrunk.ts` and `manager.ts`; `attempts/stage-env.ts` and `launch.ts`; `select/prerequisites.ts`, `step.ts` and `wait.ts`; `stages/openspec-stage.ts` and `openspec-change.ts`; `obsolescence/lagging.ts`; `sessions/advice-inputs.ts`.
- **Docs:** `plugins/autonomous/README.md`. No ADR and no glossary term, as the definition decided.
- **Behaviour to know about:** each check of a chosen task fetches every branch of its repository from `origin`, also in a dry run and for the `test` stage. The fetch changes only remote-tracking refs.
- **Overlap:** [#234](https://github.com/pabloimrik17/daily-agentic-task-force/pull/234) is open and touches `lagging.ts`, `launch.ts` and `prerequisites.ts`. `design.md` says what the second of the two to merge must do.
