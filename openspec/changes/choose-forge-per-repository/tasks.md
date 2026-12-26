# Tasks

Paths are relative to `plugins/autonomous/` unless they start with `openspec/`. "Tests" are Vitest files beside the code; run them with `bun run test`. No task here needs the throwaway repository or a `twg` login: see "Workflow follow-up".

## 1. Before the code

- [x] 1.1 Merge `main`. Check that the glossary has **Forge** and that ADR 0019 exists (#232); if not, say so in the stage summary and add neither. For each of #200, #224 and #230 that has landed, bring the current text of every requirement this change modifies into its delta, keeping this change's edits. Verify with `openspec validate choose-forge-per-repository --strict` and by comparing each MODIFIED block with `openspec/specs/`: only this change's edits differ.
- [x] 1.2 Settle the JSON that the adapter reads (design D5). Where `twg` 1.6.2 or newer is installed, take the fields and the largest `--limit` of the commands of D5 from `twg help describe`, with no login and no repository, and three facts more: whether `--state OPEN` lists drafts, what marks the last page or a cut list, and whether `create` adds the default reviewers; otherwise use the names listed in D5. Write the fixtures in `src/pull-request/fixtures/bitbucket/`, with a README that says for each one whether it is recorded, described or synthetic, and which of the three facts are still assumed. Verify that each fixture parses as JSON and holds only invented names.
- [x] 1.3 Add a test that fails when a file under `src/pull-request/fixtures/` added by this change holds a workspace, account, e-mail address or URL outside the list of invented names. Verify that it fails with a made-up offender and passes without it.

## 2. The forge of a repository (design D1)

- [x] 2.1 Write `src/pull-request/forge.ts`: list the remotes, read `origin`, parse the URL, and resolve an unknown SSH host with `ssh -G`. Verify in `forge.test.ts` with a table of URLs: HTTPS, `ssh://` and `user@host:path` for both hosts, with and without a user name, a password, a port and `.git`; the SSH names on port 443; an alias of each forge; another host; no owner; no repository name; a local path. No SSH command runs for a known host or an HTTPS URL.
- [x] 2.2 Tell a missing `origin` from a failed `git`, without reading Git's text. Verify with a real temporary repository and a worktree of it: both give the same answer; without `origin` the reason says so with `LC_ALL` set to another language; a directory that is not a repository is a failed local read. The temporary repositories drop the `GIT_*` variables of a hook.
- [x] 2.3 Remove the user information of URLs from the reasons of 2.1 and from the errors of the `git`, `gh` and `twg` commands of the port. Verify that a URL with a user name, a password or a token leaves none of them in the text, and that the host and the path stay.

## 3. The contract and the GitHub adapter (design D2, D4, D5)

- [x] 3.1 Move `ahead`, `commitsSince`, `emptyCommit` and `push` from `github.ts` to `git-operations.ts`, and add `fetchBase`. Split `PullRequests` in `port.ts` into Git operations, core, and review and merge. Verify that `github.test.ts` passes with only its imports and set-up changed.
- [x] 3.2 Add `summary` to the core, and read it in `src/obsolescence/lagging.ts` instead of `state`; use `fetchBase` there. Verify in the tests of the lagging label: a draft, one ready for review, a merged and a closed pull request give today's answers, and the other `git` failures stay unreadable.
- [x] 3.3 Give `Exec` the facts of a failure: CLI missing, timed out, exit code and output. Verify in `src/exec.test.ts` that the text of every error stays as it is.
- [x] 3.4 Write the registry and the classification of D4, and record the failed reads of the GitHub adapter. Verify with one test per row of the table for `gh`; that a failed write, an unsupported operation and a merge state that stays `UNKNOWN` record nothing; that a failure met through a worktree stops the reads made from the repository; and that `gh --version` runs once, and only after a failure that no other row explains.
- [x] 3.5 Read every page in GitHub's two lookups: `--limit 100`, and a full list with none of the repository's own is a failed read. Verify with a list of 100 pull requests from forks, and with one of the repository's own at position 60.
- [x] 3.6 Write the contract suite (`src/pull-request/contract.ts` and its test) and run it against the GitHub adapter: the default branch; the lookups with none, open, draft, merged, closed, a fork, a similar branch name and a second page; `summary`; `open`, `edit`, `ready`, `comment` and `comments`; a failed command, unreadable JSON and a missing list in each read. Verify that each case checks that the read failed or answered empty, never only that it returned nothing.

## 4. The Bitbucket adapter (design D5, D6)

- [x] 4.1 Write the core reads in `src/pull-request/bitbucket.ts`. Verify with the contract suite, and with tests of its own: every command names `--workspace` and `--repo`, asks for JSON with no summary and runs outside the checkout; `find` and `findAny` find a draft; `findAny` asks for `OPEN` first and for the four states; a page shorter than the limit, with more after it, does not end the listing; declined and superseded read as closed; a partial mark, `ok: false` and exit code 3 are failed reads, with an empty list as well.
- [x] 4.2 Check the version of `twg` once per run, before its first command. Verify: 1.5.0, 1.6.2, 1.10.0 and an answer with no version; and that a run with no Bitbucket repository runs no `twg` command.
- [x] 4.3 Classify the failures of `twg` by D4. Verify with one test per row, and that a missing login says to run `twg setup bitbucket`.
- [x] 4.4 Write the core writes. Verify with the contract suite: the draft is opened against the base with the title and the description file, with no reviewer and nothing said about closing the branch; its number and URL come from the answer; an edit without a title leaves the title out.
- [x] 4.5 Read and write comments. Verify: oldest first; deleted ones and those on a line of the diff left out; a list with no sign that it is whole and as long as the limit, and one that `twg` cut below the limit asked for, are failed reads, and log mode then publishes nothing.
- [x] 4.6 Translate the markers on write and on read (D6). Verify for the logbook, QA, finding, doubt, resolution, review and decision markers, with task ids that hold `/`, `#`, `(`, `)`, `\` and `%`: what is read back equals what was written, the existing parsers recognise it, and a marker quoted inside a line of text is left as it is.
- [x] 4.7 Make every operation of the review and merge part fail as unsupported on Bitbucket. Verify with a test that goes over the whole contract type, so an operation added later cannot be forgotten: each one names itself and runs no command.

## 5. Wiring and stages (design D1, D3, D9)

- [x] 5.1 Write the facade of D1 and wire it in `run.ts` and `runner.ts` with one registry per run of the pipeline. Verify in `run.test.ts`: with a GitHub and a Bitbucket repository in one run, every `gh` command runs in the first and every `twg` command names the second; and a second iteration of the loop reads again what failed in the first.
- [x] 5.2 Add the forge check to the repository prerequisites of every stage but `test`, in selection and in `launch`, before the stage waits of a task loop (D3). Verify in `candidates.test.ts` and `launch.test.ts`: unknown host, missing `origin` and an unreadable URL set aside only the tasks of that repository; `code-review` and each later stage is refused on Bitbucket with its reason, before any forge read, with and without `--task`; in a task loop, a Bitbucket task in `external-review`, `wrap-up` and `ready-to-merge`, and an unknown remote in each, wait with that reason and not as a wait of the stage; a failed `git remote` is left in selection to the stage's own prerequisites, and makes `launch` wait as an unreadable read; no stage changes on GitHub.
- [x] 5.3 Report the missing `bug` label in pull-request mode. Verify in `pull-request.test.ts` that a bug task on Bitbucket opens its draft, reports no label and the reason, and exits with code 0.
- [x] 5.4 Give the review team's subject the base from the facade (D9). Verify in `subject.test.ts`: GitHub runs today's command; Bitbucket runs no `gh`; no known forge falls through to the default branch.
- [x] 5.5 Take a task of a Bitbucket repository from `grill-me` to the end of `verify` in one test, with recorded answers and real temporary repositories: prerequisites, pull-request mode, log mode, transition and a discard. Verify that it ends with `code-review`, one pull request, one logbook entry per attempt, and no `gh` command.
- [x] 5.6 Document in the README the requirements of `twg` with `twg setup bitbucket` and the login profile it uses, what each forge supports and lacks, and the sentences that say that a repository's remote must be on GitHub. Verify by reading every hit of `grep -n "on GitHub" README.md` against the spec.

## 6. Selection and launch (design D4, D7)

- [x] 6.1 Add the `forge-failure` exclusion and set aside by reach, for the chosen task, the remembered tasks, the lookup of a merge by hand and the waits of the review stages. Verify in `src/select/`: the kc2.2 case (an empty lookup on Bitbucket selects the grill, and the tasks of other repositories stay candidates); a failure of the whole forge excludes all its tasks after one read; a failure of one repository excludes only its own; five failing repositories do not use up the four choices; four or more tasks set aside do not end the step; a closed task whose lookup fails is left out.
- [x] 6.2 Keep today's rule for the other failed reads. Verify that the existing tests of unreadable prerequisites pass with a cause that is not the forge, limit of three included, and that such a task beside ten set aside for the forge still counts alone.
- [x] 6.3 Remember the task whose read failed, and check it before the comparison in the next iteration. Verify: one read and no comparison while the failure lasts, and all of its tasks are candidates once it ends.
- [x] 6.4 Make `launch` wait with `waited: "forge-failure"` and the reason. Verify with `--task` for a failure of the whole forge and of one repository.
- [x] 6.5 Give each failure once in the text and the JSON report. Verify with 22 tasks and one failure, and that a run without failures prints nothing new.
- [x] 6.6 Update "The `select` step", "Stuck tasks", "The `launch` step" and the exit codes in the README. Verify by reading every hit of `grep -n "unreadable\|not-evaluable" README.md` in those sections against the spec.

## 7. The loop and the task loop (design D8)

- [x] 7.1 Record the notice of a forge failure once per loop and cause, and its count in the summary line. Verify in `notices.test.ts` and `loop.test.ts`: the exact lines of the spec; the same cause with another text is not told again; another cause is; a new loop tells it again; a failure that reaches only tasks of a scope not accepted is not told.
- [x] 7.2 Keep a task loop going through a forge failure. Verify in `task-loop-end.test.ts`: three in a row do not end it; two other unreadable reads in a row still do; an unsupported stage and an unknown remote end it with their reason.
- [x] 7.3 Document the notice, the count and the task loop in the README, and the notice in `commands/loop.md` where it lists what the relay shows. Verify that `src/loop/relay-text.test.ts` passes.

## 8. The forge check (design D10)

- [x] 8.1 Write `src/pull-request/check-forges.ts`: the read-only check, and `--writes` for the throwaway repository. Verify with fakes: passed, failed and not run for each reason; no write without `--writes`; nothing written when the name differs from `origin`; the draft is looked up by its branch, open and in any state, before it is marked ready, and a lookup that misses it fails the check; and that `bun run test` starts none of it.
- [x] 8.2 Run the read-only check for each forge that has credentials on the machine, and write `openspec/changes/choose-forge-per-repository/evidence/forge-check.md` with its result and, for the writes and for each forge without credentials, "not run" and why. Verify that the file names no real workspace, account or repository of Bitbucket, and marks nothing as passed that did not run.
- [x] 8.3 Document the check in the README, with what a person has to look at on Bitbucket. Verify that the documented command runs as written.

## 9. Whole change

- [x] 9.1 Run `bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow` and `bun run lint:marketplace`, and `openspec validate choose-forge-per-repository --strict`. All pass.
- [x] 9.2 Run one dry iteration against the real trackers with a temporary state directory, and compare its exclusions with those of `main` at the same moment. Verify that they differ only for tasks of repositories that are not on GitHub and for tasks that changed in between, and that nothing was written to a tracker.

## Workflow follow-up

These need the owner, so they are not tracked tasks: an open checkbox would stop an AFK task in `implement`. Each stage repeats in its summary that they are pending.

- **Before the merge, blocking.** Once this is the only thing left, ask the owner for the name of the throwaway repository and for `twg` signed in with their personal account on the machine that runs the check. Then run the forge check with `--writes`, have a person look at the pull request to confirm that the marker does not show, and update `evidence/forge-check.md`. The pull request is not merged until this has run.
- **In `wrap-up`, if that check has not run**, add it to this file as an unchecked task. `wrap-up` accepts it, the change stays unarchived, and the merge question lists it.
- If the marker shows or is lost, take the next form of design D6 and run the check again.
- If the fields differ from the fixtures, correct the parser, record the answers with invented names, and run the check again.
- After the release: the owner updates `twg` on the machines that run Bitbucket tasks, and the first iteration there shows no forge failure of Bitbucket.
- Tell `agentic-task-1647w.2` and `agentic-task-1647w.3` what the check showed of Bitbucket.
