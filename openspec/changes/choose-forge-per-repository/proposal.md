# Proposal

Task: beads:agentic-task-1647w.1

## Why

The runner asks GitHub about every repository. A task whose repository is on Bitbucket fails the first check of its grill, and that one failed read leaves the whole iteration without a launch. With more than three such tasks no iteration launches anything, whatever the repository. This is the first of three subtasks of `agentic-task-1647w`: it lets both kinds of repository live in one loop, and takes a Bitbucket task from `grill-me` to the end of `verify`.

## What Changes

- **A forge per repository.** The runner reads the forge from the `origin` remote: github.com or bitbucket.org. No `gh` command runs for a Bitbucket repository and no `twg` command for a GitHub one, the review team's own lookup included.
- **A Bitbucket adapter over `twg`.** It covers what the stages up to `verify` need: the default branch, finding a branch's pull request, its state, opening a draft, editing it, marking it ready, and comments. Git operations move out of the GitHub adapter and are shared.
- **An unknown remote sets aside only its tasks.** The reason names the remote and never a credential in it.
- **A failed forge read sets tasks aside instead of ending the selection.** A forge that cannot be used sets aside all of its tasks, a repository that cannot be read only its own, with no further read in that iteration. Tasks that the loop will send to another host are not set aside: that host checks them itself. The next iteration reads again. **This changes how GitHub failures behave today**: such a selection ends in `advance` or `wait` where it was `not-evaluable`. Other failed reads, local Git included, keep today's rule and its limit of three.
- **The loop tells each forge failure once**, in one line, and counts the tasks set aside in every summary line while it lasts:

  ```text
  16:07 ▶ launched 🔥 grill-me beads:X-12 · 22 forge failure · next 16:17
    ⚠ forge failure bitbucket: twg CLI not found on PATH · 22 tasks set aside
  ```

- **`code-review` and later stages say that they are not supported on Bitbucket yet.** The task is stuck there, told once, and the loop goes on.
- **The runner's hidden markers work on Bitbucket.** The adapter stores them in a form that Bitbucket does not show, and gives them back as the runner wrote them.
- **No `bug` label on Bitbucket.** Its pull requests have no labels, and the pull-request report says so.
- **A forge check**, run by hand: read-only against each forge that has credentials, and with writes against a throwaway repository that is named on the command line.

No flag, configuration key, exit code or report schema version changes. Not breaking: a minor release of the `autonomous` plugin.

**Non-goals:** review threads, checks, reviews, QA evidence and merging on Bitbucket (subtasks 2 and 3); other forges, and self-hosted GitHub or Bitbucket; installing `twg` or signing it in; Bitbucket or Jira as a tracker; retrying a failed forge read within an iteration.

## Capabilities

### New Capabilities

- `repository-forges`: how the runner finds the forge of a repository, what it asks of each forge, how it tells an empty answer from a failure, and what it does where a forge lacks something.

### Modified Capabilities

- `work-selection`: a forge failure sets tasks aside, apart from unreadable prerequisites, their limit of three and the four choices.
- `autonomous-loop`: the notice of a forge failure and its count in the summary line.
- `task-loop`: a task loop keeps waiting through a forge failure.
- `stage-sessions`: every stage needs a repository whose forge is known and supports it; a forge failure is told apart from an unreadable prerequisite.
- `stage-logbook`: the `bug` label only where the forge has labels.
- `obsolescence-check`: a failed forge read of the lagging label check is a forge failure.
- `ready-to-merge-stage`: it needs a repository whose forge is known and supports it.
- `host-dispatch`: a forge failure in a launch on another host counts as a prerequisite that could not be read there, outside the limit of three.

## Impact

- Code in `plugins/autonomous/src/`: `pull-request/` (contract, shared Git operations, both adapters, forge resolution), `run.ts` and `runner.ts` (wiring), `select/`, `attempts/launch.ts`, `obsolescence/lagging.ts`, `loop/notices.ts`, `loop/task-loop-end.ts` and `review-team/`, with their tests.
- Docs: `plugins/autonomous/README.md`, `GLOSSARY.md` (Forge failure) and ADR 0020. The term Forge and ADR 0019 come with #232.
- New optional requirement: `twg` 1.6.2 or newer with its Bitbucket login, only for tasks of Bitbucket repositories.
- The checks of the writes need a throwaway repository from the owner. Until they run, they are recorded as not run and the pull request is not merged.
- Overlaps with the open pull requests #200, #224, #230 and #232; `design.md` says what each needs.
