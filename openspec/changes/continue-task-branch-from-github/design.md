# Design

## Context

See proposal.md for the motivation. The code was read on `main` at `82a07b3`, after [#224](https://github.com/pabloimrik17/daily-agentic-task-force/pull/224) merged. This branch forks earlier, at `e0632f1`, so its own `launch.ts`, `prerequisites.ts` and specs are older than the ones described here.

What shapes the approach, in `plugins/autonomous/src/`:

- `select/prerequisites.ts` (`check`) and `attempts/launch.ts` (`preconditions`) each build a `StageEnv` and call `stage.prerequisites(env)`. `env.branch` comes from `branchOf` (`attempts/stage-env.ts`): the latest record's branch, or the one derived from the title. `plan` in `launch.ts` computes it a second time.
- The first check that uses the branch is the pull request lookup, which runs before `changeCheck`.
- `launch` never tries another task. A failed `prepare` is `not-evaluable`, and on another host it puts that host out; a failed prerequisite only sets the task aside.
- `io.git` returns success or an error text. It gives no exit code, and Git's messages follow the user's language.
- `select/wait.ts` finds the pull request of a task in `external-review` or `wrap-up` through `workspaceOf`, which needs an attempt record and an existing worktree. It runs before any prerequisite.

Measured with Git 2.56.1 and `wt` 0.83.0 in throwaway clones, besides what the grill's stage summary lists:

| Case | Result |
| --- | --- |
| `origin/main` older than the point the branch starts from | `changeCheck`'s diff lists the changes `main` gained too, so the branch seems to add more than one |
| `git fetch --prune --no-tags origin '+refs/heads/*:refs/remotes/origin/*'` | Works in a single-branch clone, removes the ref of a branch deleted on GitHub, keeps `origin/HEAD`; exits 128 on a bad remote and leaves the refs |
| `git branch --track` from `origin/<branch>` in a single-branch clone | Exits 128, because the clone's refspec does not cover the ref, even after the explicit fetch |
| `git branch --track` from `origin/<branch>`, then `wt switch <branch>` | A worktree at the right commit, reported as `created` |
| `git merge --ff-only` with an ignored file at a path it adds | Overwrites the file. With `--no-overwrite-ignore` it refuses. `git status` shows nothing either way |
| `git fetch . origin/<b>:refs/heads/<b>` | Fast-forwards a branch no worktree holds; refuses a diverged one, and one held by a worktree, by a deleted worktree or by a rebase |
| Worktree whose directory is gone | `wt switch` exits 1 and asks for `git worktree prune` |
| Worktree in the middle of a rebase | Listed as detached, but `wt switch` still reports it as `existing` |

## Goals / Non-Goals

**Goals:**

- One place decides what a branch's state means. Selection, launch, the readers and the preparation all follow it.
- Everything that can be known before the launch is refused before it, except the limits of A14.

**Non-Goals:**

- Changing `readBranchChange`, which transitions, the merge, publish mode, `wrap-up` and `ready-to-merge` use. It already fetches and reads GitHub's branch. These stages get the reading's branch name, and their missing branch is refused before it runs.
- Refreshing the local default branch from which `wt` creates a new branch.

## Decisions

### D1. One reading, before the stage's own checks

A new module, `workspace/branch.ts`, reads the branch and returns a name and a plan, or a refusal:

```ts
type BranchPlan =
    | { action: "create" } // from the default branch; no expected commit
    | { action: "track" | "use"; commit: string }
    | { action: "fast-forward"; commit: string; by: number; worktree: string | null };
```

One function in `attempts/` reads the branch, builds the `StageEnv` with the name found and the commit, and then calls `stage.prerequisites`. `select/prerequisites.ts` and `launch.ts` both call it. `launch` keeps the plan in its `Plan` and passes it to `prepare`, so `branchOf` is no longer computed twice.

The reading is a precondition of the launch, beside the stage's prerequisites, and is reported as one. No stage has to remember to add it, and a stage with no prerequisites, `test`, keeps none of its own.

Which stages may start a branch (`test`, `grill-me`, `proposal`) is one set in that function, not a new field of the stage contract.

One refusal waits for the stage: when a `ready-to-merge` branch exists nowhere, the merge guards run first and their reason is the one given. A branch is often deleted with its merge, and `ready-to-merge-stage` promises a reason that says the pull request was merged or closed.

*Alternative:* a check inside each stage's list, after the cheap ones. A missing skill would then cost no fetch, but the name must be settled before the pull request lookup, and each new stage could forget it.

### D2. The commands of the reading

1. `git fetch --prune --no-tags origin '+refs/heads/*:refs/remotes/origin/*'`. A failure that is not a timeout is tried once more, because the sessions of other worktrees fetch and push at the same time and a held ref fails the whole command. A second failure is unreadable.
2. `git for-each-ref` over `refs/heads/` and `refs/remotes/origin/`, with the commit of each. Names are matched in code: exactly, or by `feature/<id>-` for the lookup by id, with the same cleaning of the id as `branchFor`.
3. `git rev-list --left-right --count <local>...<remote>` when both exist and differ.
4. `git worktree list --porcelain -z` for the worktree that holds the branch, whether its directory is gone (`prunable`), and, for each detached worktree, whether `rebase-merge/head-name` or `rebase-apply/head-name` in its Git directory names the branch. The parser moves here from `obsolescence/lagging.ts`.
5. Only when behind: `git status` with every untracked file, then the paths the missing commits add (`git diff --no-renames --diff-filter=A`, since a detected rename would hide its destination), each looked for on disk. With a clean status, a path that exists there is an ignored file in the way. A parent of the path that is a file counts too.

After a fetch that succeeded, a branch absent from the list is missing on GitHub. No exit code and no message has to be interpreted.

*Alternative:* `git ls-remote` and then a fetch of the one branch. It touches fewer refs, but takes two network calls that can disagree, needs a third for the default branch, and leaves stale refs for other readers.

### D3. Readers take the commit

`StageEnv` gains `commit: string | null`, the commit the workspace will be at, null when the branch will be created from the default branch. `changeCheck`, the branch part of the lagging check and the advice's figures read that commit instead of a branch name. Their messages still name the branch, so `findBranchChange` takes the name to show apart from the ref to read; `publish/prepare.ts` and the transition guards keep passing `HEAD`.

The reading refreshed `origin/<default branch>`, so the lagging check drops its own fetch. A null commit means there is no branch, and nothing lags in it.

### D4. Preparation applies the plan

`prepare(repository, branch, plan)` no longer probes the branch:

| Plan | Before `wt switch <branch>` |
| --- | --- |
| `create` | Nothing; `wt switch` gets `--create`, the only case that does |
| `track` | `branch.<branch>.remote` and `branch.<branch>.merge` set with `git config`, then `git branch --no-track <branch> <commit>` |
| `use` | Nothing |
| `fast-forward`, held by a worktree | `git -C <worktree> merge --ff-only --no-autostash --no-overwrite-ignore <commit>` |
| `fast-forward`, not held | `git fetch --no-prune . <commit>:refs/heads/<branch>` |

The fast-forward comes before the worktree is made, so `wt`'s hooks, such as a dependency install, run on the right commit. Each command refuses by itself what would lose work, which covers a change made after the reading, with the exceptions of A14. Then `HEAD` of the workspace is compared with the expected commit, before the attempt record is written, and the worktree must be on the branch, for `create` too.

The commands take the commit and not the remote-tracking ref, which another session's fetch may move after the reading. `track` sets the upstream first: a failure half way then leaves no local branch, and the next reading plans `track` again.

*Alternative:* let `wt switch` create the local branch. It does, but it guesses the remote when there are several, and creating it with Git lets the tests use real Git with only `wt` faked: `wt` is not among the tools CI installs.

### D5. Refusals are written for the person

| Case | What the reason says to do |
| --- | --- |
| Diverged | Merge or rebase the two by hand, then push; gives both counts |
| Behind with uncommitted work | Remove the files it names, or commit them and rebase onto GitHub's branch; at most five, then a count |
| Behind, with an unfinished merge or cherry-pick, or a locked index | Finish or abort it; wait for the other Git command, or remove the lock |
| Nowhere, after `proposal` | Push it from the machine that has it, or move the task back; `ready-to-merge` gives the merge guards' reason (D1) |
| Several matches | Delete or rename the branches that are not the task's |
| Worktree gone | `git worktree prune` |
| Worktree gone and locked | Bring it back, or unlock and prune it |
| Rebase in progress, also one that `--update-refs` will move the branch with | Finish or abort it in that worktree |
| Bisect that has taken the worktree off the branch | `git bisect reset` in that worktree |
| Worktree on the branch, whose local ref was deleted | Switch it to a new branch, then move it, unless it is the main worktree |

### D6. External review and wrap-up without a record

`stageWaitChecks` gives the waits a function that tells a task's repository and branch: from the latest record when there is one, otherwise from `inferRepository` and the reading's name lookup. The pull request is looked up in the repository instead of the worktree, so a removed worktree no longer hides it. A task with a record costs no fetch.

The waits run for every candidate in those two stages, and twice for one in `wrap-up`, not only for the chosen task. So one `select` step fetches each repository at most once: the result, a failure included, is kept for the step, as `repositoryChecks` keeps its own, and the reading of the chosen task uses it too. `launch` always fetches again.

This is needed for the definition's second criterion ("the same holds for every stage the loop launches"), although the definition does not name `select/wait.ts`. Without it, those two stages never reach the reading of D1 on a second machine.

A task whose repository is not on the loop's machine, and which has no host yet, stays excluded as today: nothing here can look its pull request up. `ready-to-merge` needs no such change. With no record its merge check already lets the task through, and D1 finds the branch.

## Assumptions

Made without a person (AFK), for the reviewer to confirm:

- **A1.** "GitHub" in the definition is the `origin` remote of the task's repository, as everywhere in the plugin.
- **A2.** Untracked files count as uncommitted changes, and so does an ignored file that the fast-forward would overwrite.
- **A3.** `test` is read like the other stages and may start a branch. Launching it now needs the network.
- **A4.** The reading comes before the stage's cheap checks, so a task that fails for a missing skill costs a fetch.
- **A5.** A worktree that is gone or in a rebase is refused. The definition does not list either. The first always fails in `wt` today, which ends the iteration; the second would fail the commit check.
- **A6.** The lookup by id covers local branches too, for a machine whose state directory was lost.
- **A7.** The waits of `external-review` and `wrap-up` are in scope (D6). This reverses a documented limit of the README, "external review of a task starts on the machine that ran its earlier stages".
- **A8.** The implementation starts by merging `main` into this branch (task 1.1), because the code this design names is not on it yet.
- **A9.** Found while implementing: a bisect that has taken the worktree off the branch, a rebase with `--update-refs`, a locked worktree that is gone, and a worktree on a branch whose ref was deleted are refused too, and so are an unfinished merge or cherry-pick and a locked index when the branch is behind. Each would otherwise fail in the preparation, which can end the iteration. Deviation, decided by a person and not AFK: a bisect that is still on the branch (just started, only one end given, or `--no-checkout`) is not refused. The preparation succeeds in that state, and refusing it let an old bisect record in another worktree block a healthy one.
- **A10.** `track` does not use `--track` (D4), because Git refuses it in a single-branch clone. There `@{upstream}` still does not resolve, but push and pull work.
- **A11.** The remedy for uncommitted work is not only "commit": a commit on a branch that is behind makes it diverge, which is refused too.
- **A12.** Task 6.1 used its fallback: a throwaway task in a real tracker is a write that needs a person. The real `wt` 0.83.0 and Git 2.56.1 ran the reading and `prepare` on throwaway clones, one per row of the table and one single-branch clone. No session was launched, so 6.1 says nothing about sessions or labels; the launch tests cover them with fakes.
- **A13.** The launch, the waits and the transition guards share one rule for a task's latest record, by creation time. The launch used the attempt number, which counts per stage.
- **A14.** Deviation, decided by a person and not AFK: the reading keeps relying on `git status`, which hides changes to an entry marked by hand with `git update-index --assume-unchanged` or `--skip-worktree`. A hidden change to a file that the missing commits also change is planned as a fast-forward, which Git's merge refuses in the preparation: the launch fails late, not as an unmet prerequisite, and the file stays as it was; a hidden deletion is not refused, and the merge restores the file with GitHub's content. A hidden change that they do not touch is kept through the fast-forward. A marked submodule whose directory was replaced by a file or a link, when the missing commits change it, is not safe: the merge turns the file or link into an empty directory, and it is lost. Without the mark the reading stops the launch, but the merge does not protect one put there after the reading. A follow-up task is proposed for the submodule. Two attempts to detect the marks each refused launches that work today (a marked submodule at another commit; a sparse checkout with an ignored file at an excluded directory), and the marks are set by hand and rare.

## Risks / Trade-offs

- **A dispatched task that is refused costs an iteration.** Its host answers that the launch waits, and the next iteration chooses again. → These are the rules #224 set for any prerequisite on a host; they are not changed.
- **The fetch covers every branch, once per repository in `select` and once more in `launch`.** → It is incremental after the first, and the transition guards already run one like it. A clone that is months old may need more than the 120 s limit once; a fetch by hand clears it.
- **On another host, a launch request has 600 s for everything.** A slow fetch takes up to about 240 s of it (a late error, then a time-out), and past the limit that host is out until the next inventory. → Its prerequisites already made several network reads of up to 120 s each, one after another, before this change. Alone, the fetch cannot reach the limit.
- **`--prune` removes remote-tracking refs of deleted branches in the person's clone.** → Only refs under `refs/remotes/origin/`; no local branch or commit made there is touched.
- **An id followed by a hyphen could start another id**, as `x-1` and `x-1-2`. → No id of the three trackers extends another of the same repository that way. If it did, several matches refuse; a single wrong match needs the task's own branch to exist nowhere.
- **[#234](https://github.com/pabloimrik17/daily-agentic-task-force/pull/234) moves the lagging check's fetch into its shared Git operations** (`fetchBase`), so that its failure counts as one of the forge. → The fetch of D2 is one function. Whichever merges second makes it one of those operations, with `--prune`, drops `fetchBase` from the lagging check, and updates "A failed read is never a missing branch", because #234 tells a forge failure apart from an unreadable prerequisite. This change modifies no requirement that #234 modifies.
- **More tasks become candidates on a second machine**, those in `external-review` and `wrap-up`, and a draft in `external-review` can be marked ready from there. → That is the point of the change; `taken` still keeps two machines off one task.

## Migration Plan

Nothing to migrate. A release of the plugin carries it, and each host gets it with its next update. Rolling back is reverting the release: local branches created or fast-forwarded meanwhile are ordinary branches at GitHub's commits.
