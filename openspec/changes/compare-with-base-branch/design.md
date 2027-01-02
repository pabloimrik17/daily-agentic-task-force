# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- Nine places call `defaultBranch()` of the pull request port: `transition/guards.ts`, `stages/openspec-stage.ts`, `stages/wrap-up/read.ts`, `stages/ready-to-merge/read.ts`, `merge/question.ts`, `publish/prepare.ts`, `logbook/logbook.ts`, `obsolescence/lagging.ts` and `pull-request/mode.ts`. A tenth, `sessions/advice-inputs.ts`, is handed it by `attempts/launch.ts`. Each words its own error.
- The review team has its own lookup in `review-team/subject.ts`: `gh pr view`, then `origin/HEAD`.
- The port already gives the base: `find(branch)` returns the open pull request, and `state(number).base` the branch it targets.
- Fetching differs per caller. `lagging.ts` fetches the base with an explicit refspec. `readBranchChange` and the port's `ahead` run `git fetch origin <name>`. The guards and publish mode run `git fetch --prune origin`. `findBranchChange`, the advice and the port's `commitsSince` fetch nothing.
- Two readers find the change a branch adds. `findBranchChange` (the stages from `implement` to `external-review`, and the guards on leaving them) leaves archived changes out. `readBranchChange` (wrap-up, ready to merge, the merge question) counts them.

## Goals / Non-Goals

**Goals:**

- The rule lives in one function of the runner, so the flag of agentic-task-418sp has one place to change.
- A caller cannot get a base branch to compare with that was not fetched.

**Non-Goals:**

- Changing the port's interface. #234 puts it behind a choice of forge.
- Sharing one `gh` lookup between the runner and the review team (D4).

## Decisions

### D1. The rule is a function over the port

A new module, `pull-request/base.ts`, holds:

- `readBase(pullRequests, branch)`: `find`, then `state(number).base`; `defaultBranch()` only when `find` succeeds and finds nothing. It returns the branch's name and the open pull request, or null.
- `fetchBranches(git, directory, names)`: the fetch of D2.
- `fetchedBase(pullRequests, git, directory, branch)`: both, for whoever compares with git.

When `state` says that the pull request is no longer open, it was closed or merged between the two reads, and the default branch is the answer, as it would be a moment later.

*Alternative:* a method of the port. Rejected: with #234 each forge would hold a copy of the rule, and every test double would answer the rule instead of exercising it.

*Alternative:* let `find` return the base, which saves one call. Rejected for now: #234 adds a cheaper `summary` that gives it. Once both are merged, `readBase` can use that without touching a caller.

### D2. One fetch, with an explicit refspec

`git fetch origin +refs/heads/<name>:refs/remotes/origin/<name>`, as `lagging.ts` does. `git fetch origin <name>` updates `origin/<name>` only when the clone's configured refspec covers it, which a single-branch clone's does not.

`fetchedBase` fetches the base. `readBranchChange` keeps fetching the task's branch, now with the same helper, and no longer the base. The port's `ahead` and `commitsSince` fetch the base they are given through it too: `commitsSince` fetches nothing today, and log mode holds no git of its own.

The README says that the stage prerequisites' change check "fetches nothing". That stops being true: a base that is missing or old locally is one of the ways the check is wrong. The fetch updates a remote-tracking ref, also in a dry run, as the lagging label's check already does.

The guards on leaving a stage fetch twice, once everything with `--prune` and once the base. The second is cheap and covers a narrow refspec.

### D3. What each caller does with a failure

The function's error is complete, so callers stop composing their own: `cannot read the base branch of <branch>: <error>`, where `<error>` names the `gh` command, and `cannot fetch <names> from origin: <error>`. This replaces `cannot read the default branch of <repository>: …` and `reading the default branch: …`.

| Caller | On failure |
| --- | --- |
| Stage prerequisites, lagging label | unreadable, with the error |
| Guards on leaving a stage, merge question | the error is the reason; nothing is asked or written |
| Publish mode, log mode, pull-request mode | the mode stops with the error and posts nothing |
| Advice | the diff size is unknown, the error is recorded, the launch goes on |
| Review team | the plan stops, and the error says to give `--base` |

Pull-request mode replaces its steps `readBase` and `findOpen` with one call of the new `readBase`. It no longer reads the default branch when it reuses a pull request.

The advice's reads share a limit of 15 seconds, which now covers two `gh` calls and a fetch. The prerequisites fetched the same base just before, so the fetch has little to bring. Past the limit the figure is unknown, as today.

### D4. The review team keeps its own lookup

It applies the same rule but reads the pull request with `gh pr view`, which also finds the pull request of a fork checked out with `gh pr checkout`. The port's `find` leaves forks out, so such a review would silently change to the default branch.

`gh pr view` exits 1 both when there is no pull request and when it fails. Only the message `no pull requests found for branch` (checked with `gh` 2.108.0) counts as none; any other failure stops the plan. If `gh` ever changes that text, the plan stops and asks for `--base`, which is the safe side. Output that cannot be parsed is a failure too.

With a detached `HEAD` there is no branch and so no pull request: the default branch is used without asking `gh`.

The base it finds is fetched with D2's helper, and `origin/<base>` is then the only ref it compares with. A base given with `--base` may be a commit or a local ref, so it is used as today, with no fetch. `isOnDefaultBranch` keeps reading `origin/HEAD`, because it decides whether `/security-review` applies.

### D5. The tests must fail without the fix

The acceptance test of the task, an archived change on `develop` that `main` lacks, passes today at `implement`: `findBranchChange` leaves archived changes out. So:

- leaving `implement`, and the stage prerequisites that use `findBranchChange`: `develop` also holds an **active** change that `main` lacks;
- leaving `wrap-up`, its prerequisites, those of `ready-to-merge`, the merge question and a wrap-up's publish: the **archived** change is enough.

One fixture serves them all: a real bare `origin` with `main`, a `develop` ahead of it by code, an active change and an archived one, and a task branch cut from `develop`. Several tests already build such repositories (`stages/test-fixtures.ts`, `stages/openspec-change.test.ts`, `sessions/advice-inputs.test.ts`). `gh` is a double of the port.

## Assumptions

Made while preparing the proposal, with no human to ask:

- A pull request closed or merged between the two reads counts as none (D1).
- Pull-request mode stops when it finds the open pull request but cannot read its base, rather than reporting no base.
- The review team applies the rule with its own lookup, so "one shared rule" means one requirement and one function for the runner, not one `gh` call (D4).
- A base given to the review team is neither checked nor fetched.
- With a detached `HEAD`, the review team uses the default branch.
- The review team keeps reading the default branch from the local `origin/HEAD`, which can be old after a repository changes its default branch; the runner asks `gh`.
- The review team in a repository that is not on GitHub now needs `--base`: there `gh` fails for a reason other than "no pull request".
- The reason of the update hold `wrap-up-stage`, in `update-holds.json` and in the README's copy of it, stays as published.

Made while implementing it, also with no human to ask:

- The merge commit that brings `develop` into the branch counts as the branch's own in a logbook entry's header; the commits it brings do not.
- The review team's errors end with the hint to give `--base` on every failure to find a base: `gh`, its output, the fetch, and an `origin/HEAD` that cannot be read. Output that lacks a field is a failure even when its state is not `OPEN`.
- A guard that runs offline gives two reasons, one per fetch, since D2 keeps both.
- The checks that run before or after the base is read keep their own reads, so a pull request's state can be read twice in one check. Where the base is read first, a failed `state` is now reported as the base branch that cannot be read, as in the prerequisites of `qa`.

## Risks / Trade-offs

- [Before its pull request exists, a task's branch cut for `develop` is still compared with `main`] → Decided in the grill. Every stage from `proposal` on opens or has a pull request; the flag of agentic-task-418sp covers the rest.
- [Once the pull request is merged, the base is the default branch again, so a guard run late can misjudge] → Decided in the grill, and left as a known limit. Ready to merge and the merge question stop at a merged pull request before they compare. The guards on leaving the earlier stages do not: a task in `wrap-up` whose pull request a person merged into `develop` can still be refused for "more than one OpenSpec change".
- [More network per check: one more `gh` call and a fetch] → `select` reads the prerequisites of the task it chose and of those an earlier iteration named, not of every candidate. An unreadable one follows its existing rule: the step is not evaluable, and a later iteration reads the task again or leaves it out.
- [Two sessions fetch the same branch of one repository at once, and git fails to lock the ref] → The check reports the failed fetch and the next iteration reads again. The lagging label's check lives with this today.
- [A caller or a mention was missed: the list comes from text searches] → Task 5.3 searches again, and `defaultBranch()` is left with one caller, `readBase`.

## Migration Plan

None: no configuration, record or label changes. An attempt open during the update is read by the new rule from its next check on. When the pull request merges, a person closes agentic-task-itud.
