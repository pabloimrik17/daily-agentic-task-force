# Design

## Context

See `proposal.md` for the motivation and `specs/repository-forges/spec.md` for the behaviour. What shapes the approach:

- `PullRequestsFactory` is `(directory) => PullRequests`, synchronous, and `run.ts` wires `ghPullRequests` to it once per process. Every caller, from selection to the merge, goes through it.
- `src/pull-request/github.ts` holds the `gh` commands and also four Git operations that no forge owns: `ahead`, `commitsSince`, `emptyCommit` and `push`.
- The callers flatten a port error into text (`cannot look up the open pull request of …: ${error}`), in about ten places. The cause is lost there.
- `ExecResult` keeps a timeout and a missing CLI as text only, and drops the exit code and the output of a failed command unless `keepOutputOnExit` is set.
- Four paths can end or starve a selection on a failed read: `judgePrerequisites` (not evaluable the first time, and from the fourth task on), `MAX_CHOICES` (four choices a run), `mergeExclusion` (an error ends the step), and the waits of external review and wrap-up, which report a failed read as a wait and go on reading.
- The lagging label check needs only whether an open pull request is a draft, but reads the whole `PullRequestState`, most of which has no equivalent on Bitbucket.

What is known of `twg` comes from the grill of `agentic-task-1647w` (the help of 1.6.2), its public changelog and the skills published in `atlassian/twg-cli`. It is not installed on the machine that wrote this proposal, and no command was run. Known: the commands and flags of D5; an envelope with `data` on success, and `ok: false` with `error.code`, `error.message` and `error.repair` on failure; exit code 77 for a missing or refused login, with `AUTH_REQUIRED` or `AUTH_INVALID`; exit code 3 for some partial results. Not known: the field names inside `data`.

Paths below are relative to `plugins/autonomous/`.

## Goals / Non-Goals

**Goals:**

- No caller of the port learns which forge it talks to, except where the forge lacks something.
- The structure of the failures lives in one place, so subtasks 2 and 3 add operations and not error handling.
- Nothing changes on GitHub beyond how a failed read is handled.

**Non-Goals:** see `proposal.md`. Also:

- How `gh` picks its repository does not change: it still reads it from its working directory. A fork whose `upstream` remote is on GitHub keeps today's behaviour.
- The readers of tracker issues keep calling `gh` with the repository they name. They are tracker calls, and a failure of one keeps its rule.

## Decisions

### D1. A resolving facade behind the same factory

`src/pull-request/forge.ts` exports `resolveForge(git, directory)`, and `src/pull-request/forges.ts` the factory that `run.ts` wires instead of `ghPullRequests`. The object it returns resolves `origin` at its first call, picks the adapter and delegates. The factory stays synchronous, so no caller changes its shape.

The resolution is local. It lists the remotes with `git remote`, so a missing `origin` is told from a failed command without reading text: Git's messages are translated. Then `git remote get-url origin`, which applies `insteadOf`. Its exit status 2 also means a missing `origin`, since the list holds a remote that only the global configuration mentions. A host of an SSH URL that is not known is resolved once with `ssh -G <host>`, as `gh` does today, so an alias keeps working. Known hosts: `github.com` and `ssh.github.com`; `bitbucket.org`, `altssh.bitbucket.org` and `ssh.bitbucket.org`.

*Alternative:* resolve in each caller and pass the adapter down. Rejected: about 25 call sites would change for a question none of them has.

### D2. One core contract, and named operations a forge lacks

`port.ts` splits `PullRequests` in three parts, and the type stays their sum:

| Part | Operations | GitHub | Bitbucket |
| --- | --- | --- | --- |
| Git operations | `ahead`, `commitsSince`, `emptyCommit`, `push`, `fetchBase` | shared, in `git-operations.ts` | shared |
| Core | `defaultBranch`, `find`, `findAny`, `summary`, `open`, `edit`, `ready`, `comment`, `comments` | yes | yes |
| Review and merge | the rest, with `state` and `addLabels` | yes | fail as unsupported, with no command |

`summary(number)` is new: lifecycle, draft, base branch and head commit, which both forges have. The lagging label check and the review team's subject read it. `state` stays as it is, for the stages that need the merge state, the queue and the ready time. Filling those with invented values on Bitbucket would let a guard pass on something nobody read.

The adapter also says which stages it supports, whether it has labels, and its name for messages. Pull-request mode asks for the labels before `addLabels`, and otherwise reports `no bug label: Bitbucket pull requests have no labels` as a reason.

### D3. The support of a stage is a repository prerequisite

Whether the forge is known and supports the stage depends only on the stage and the repository, which is what repository prerequisites are. The check goes in `checkRepository` for selection. In `launch` it goes in `readUnit`, where the task passes through selection's exclusions, before the stage waits: a task loop runs the waits of `external-review`, `wrap-up` and `ready-to-merge` there, before any precondition, and an unsupported operation would otherwise read as a wait that never ends. The wait is reported as `prerequisites` with the detail as its reason, not as a plain exclusion, so the row of `task-loop-end.ts` for a stuck task ends the task loop. That gives, with no new exclusion: one check per stage and repository, before any forge read; a stuck task told once by the loop; a task loop that ends with the reason; and the same answer with `--task`. The `test` stage reads no forge and is left out.

A failed `git` read of the remotes is not an unreadable repository prerequisite in selection. It is left to the stage's own prerequisites, under the limit of three, as today: the definition leaves local reads alone (D13). `launch` waits with it as unreadable prerequisites.

*Alternative:* reuse "unsupported stage". Rejected: it is checked before the repository is known, and it is not stuck, so nobody would be told that a Bitbucket task waits in `code-review`.

### D4. Forge failures are recorded where they happen

The adapters record each failed read in a registry that lives as long as one run of the pipeline, with its reach (forge or repository), its cause, its command and its text. A caller keeps flattening the error into text. After a prerequisite, a lookup or a wait comes back unreadable, selection and `launch` ask the registry whether the repository of that task has a failure, and only then treat it as one.

- **By identity.** The key is the forge, the owner or workspace, and the repository name, never a directory: the prerequisites read from the repository, the waits from a worktree, and the lookup of a merge from the attempt's record.
- **Per iteration.** `runPipeline` makes a new registry each time, so the next iteration of the loop reads again. A registry for the life of the process would never read again.
- **No further read.** Inside `select`, a read of a forge or repository with a recorded failure returns that failure at once. Outside it nothing is cut short: log mode reads its comments back several times and must be able to.
- **Recorded by the command and parse layer**, not by any failed port method. A merge state that stays `UNKNOWN`, an unsupported operation and a failed write are not failures of the forge's reads.

*Alternative:* carry a typed cause through every `Result`, `ReadResult` and `StagePrerequisites`. Rejected: it touches each wrapper that flattens today, and one forgotten wrapper would silently turn a forge failure into an unreadable prerequisite.

How a failure is classified, first match wins:

| Sign | Reach | Cause |
| --- | --- | --- |
| The CLI is not on `PATH` | forge | `cli-missing` |
| `twg` older than 1.6.2, or its version cannot be read | forge | `cli-version` |
| Exit code 4 of `gh`; exit code 77 or `AUTH_*` of `twg`; HTTP 401 | forge | `login` |
| The command timed out | forge | `timeout` |
| A connection or name resolution error | forge | `network` |
| HTTP 429, or a rate limit in the message | forge | `rate-limit` |
| HTTP 5xx | forge | `server` |
| Anything else: 403, 404, unreadable, partial or cut answers | repository | `repository` |

Repository is the safe default. A failure of the whole forge that is not recognised costs one more read per repository; a failure of one repository taken for the whole forge would stop work that could go on.

`gh` has no version check before its reads today, and gets none: when a `gh` failure falls to the last row, `gh --version` runs once in that run, and a version under the plugin's minimum makes it `cli-version`. A run without failures makes no new `gh` call. `Exec` gains, on failure, whether the CLI was missing or timed out and its exit code with its output, so nothing is read from our own messages.

The fetch of the base branch in `lagging.ts` moves to `fetchBase`. It is a `git` command, but it talks to `origin`, so its failure is one of that repository. The other `git` commands of the check stay unreadable prerequisites.

### D5. The Bitbucket adapter

Every command runs with `--workspace <ws> --repo <repo> -o json --output-summary none`, from the temporary directory, so there is no checkout to infer a repository from. The flags beat the environment's agent defaults.

| Operation | `twg bitbucket …` |
| --- | --- |
| `defaultBranch` | `repo get` |
| `find` | `pull-requests query --source <branch> --state OPEN --limit --page` |
| `findAny` | the same for `OPEN`, `MERGED`, `DECLINED` and `SUPERSEDED`, one call per state and page |
| `summary` | `pull-requests get <id>` |
| `open` | `pull-requests create --draft --source --dest --title --description-file` |
| `edit`, `ready` | `pull-requests update --pull-request <id>` with `--title`, `--description-file` or `--ready` |
| `comment`, `comments` | `pull-requests comment create --pull-request <id> --text-file`, `pull-requests get <id> --comments` |

- **States in that order.** A pull request only moves from `OPEN` to another state, so one that moves during the lookup is found in a later call, and never missed.
- **Exact match.** The adapter compares the source branch and the source repository of each entry itself, whatever the filter does.
- **Drafts.** Every pull request of the loop is opened as a draft, so the lookup has to list them. If `--state OPEN` leaves drafts out, the lookup also asks for them by the way task 1.2 finds.
- **Pages** end at the marker of the last page, or at an empty page when the answer has no such marker. A page shorter than asked for proves nothing: `twg` or Bitbucket may lower the limit without saying so. The newest pull request is the one with the highest id.
- **Comments** come with the pull request, which also counts them. A list that does not match its count is a failed read: publishing over a list with one missing would repeat a logbook entry. `pull-requests comment query` is not used: it cuts its list at `--limit` with no sign of it.
- **Complete answers only.** `ok: false`, exit code 3, a partial mark or a missing list is a failed read. The parser is strict and reads the fields it needs by path, as the GitHub one does.

GitHub's lookup has the same hole today: `gh pr list` stops at 30. Both of its lookups get `--limit 100`, and a full list with no pull request of the repository itself is a failed read.

**The field names are the first thing to settle** (task 1.2). `twg help describe "<command>"` gives them with no login and no repository. Where it cannot be run, the fixtures follow the names of Bitbucket's REST schema (`id`, `title`, `state`, `draft`, `source.branch.name`, `source.repository.full_name`, `source.commit.hash`, `destination.branch.name`, `links.html.href`, `content.raw`, `mainbranch.name`) and are marked as synthetic. A wrong field name then shows as a failed read, never as an empty one. A wrong guess about a filter does not: a list without drafts would be complete and empty, and a second pull request would be opened. So task 1.2 settles the filters too, and the check of the writes looks the draft up by its branch before it marks it ready.

*Alternative:* call Bitbucket's REST API with a token. Rejected by the definition, which chose `twg`, and it would make the plugin hold a credential.

### D6. The adapter translates the markers

The runner keeps writing and reading `<!-- autonomous:… -->`. On Bitbucket the adapter rewrites each line that is one of these markers into a link reference definition, with blank lines around it, and rewrites it back when it reads:

```markdown
[//]: # (autonomous:logbook beads:x-12:proposal:1)
```

Parentheses, backslashes and `%` in a marker are percent-encoded. No caller and no marker parser changes, so it holds for every kind, those of subtasks 2 and 3 included.

This form comes first, and not the HTML comment, because public reports say that Bitbucket Cloud escapes HTML in Markdown, which would show the marker. That is not confirmed. Finding the marker again rests on the raw text of a comment, which Bitbucket's schema describes as the text the user typed. The throwaway repository settles both. If this form shows or is dropped, the next one is an empty link whose target holds the marker, and the last a plain final line, `autonomous:logbook …`, which shows but always survives; taking the last one changes the spec's "SHALL NOT show" and needs the owner. Only one function pair changes.

### D7. Selection sets aside by reach

A new exclusion, `forge-failure`, after the repository prerequisites and not stuck. When the registry has a failure for the repository of a judged task, `select` removes every candidate that the failure reaches, except those that dispatch will send to another host (D14), in one step and chooses again. That choice does not count towards `MAX_CHOICES`; the number of rounds is bounded because each one removes at least the tasks of one repository that this machine would launch.

`mergeExclusion` and `judgeClosed` turn a forge failure into an exclusion or a silent skip instead of an error. The waits ask the registry too, so a failed read of a review stage reads `forge failure` and not "waiting for your replies". Candidates found before the failure are filtered after the candidate list is built.

The loop remembers the one task whose read failed, in `loop.stuck` as `unreadable-once` does, and the next iteration checks it before the comparison, unless dispatch will send it to another host. While the failure lasts, an iteration then costs one read and no comparison for the tasks set aside. One probe per remembered task was preferred to a probe of the default branch, which would not repeat a failure of another command.

The step's data gains `forgeFailures`: forge, repository or null, cause, reason and count.

### D8. Told once per loop, counted in every summary line

A forge failure is one line, never one per task. Its key is the forge, the repository and the cause, because the text of a server error changes on every call. It is recorded in `loop.stuck` beside the stuck tasks and, like them, told once in the life of the loop. A failure that ends and comes back is not told again, but every summary line counts the tasks of an accepted scope that it sets aside. Telling it again on each return would write a line for every drop of a laptop's network. One that sets aside no such task, even when the lookup of a closed or `no-loop` task met it, gets no detail line and is not counted there, though the report gives it. It is told when it first sets one aside.

In a task loop, `launch` waits with `waited: "forge-failure"`, and no row of `task-loop-end.ts` matches it. The task loop goes on through an outage, where two unreadable reads in a row end it today. Its summary line gives the reason each time.

### D9. The review team asks the facade

`subject.ts` takes a function for the base of the branch's open pull request instead of a `gh` runner. For GitHub it is today's `gh pr view --json baseRefName,state`. For Bitbucket it is `find` and `summary`. With no known forge, or on any failure, it falls through to the default branch, as today.

### D10. Tests and the forge check

The test on fixtures covers those this change adds. The older GitHub ones quote public pull requests of this repository and stay.

One contract suite runs against both adapters, each with a fake `Exec` that answers from recorded fixtures: the default branch, the lookups of every state and page, none found, and the writes of the core. A test fails when a fixture holds a workspace, an account, an address or a URL outside a short list of invented names.

The forge check is `src/pull-request/check-forges.ts`, run by hand with the directories of the clones to read. It is not a test file, so neither `bun run test` nor the pre-push hook reaches the network. `--writes <workspace>/<repository>` names the throwaway one.

### D11. What each open pull request needs

- **#232** (glossary entry Forge, ADR 0019): must be merged first, or its two files taken from `main`. This change adds only "Forge failure" and ADR 0020; 0018 is taken by #207.
- **#230** (branches that are only on the remote): changes `changeCheck` and the workspace preparation with `git`. Whichever lands second checks that the new reads of `origin` go through the shared Git operations and count as failures of the repository.
- **#224** (launches on other hosts): moves parts of `select`, `launch` and the loop's notices, and changes "Detail lines" and other requirements modified here. A host that launches runs its own checks, so its machine needs `twg` for Bitbucket tasks.
- **#200** (reconcile and notices): touches `notices.ts`, `task-loop-end.ts` and "Detail lines".

### D12. What the implementation changed

Decided while implementing, with no human asked:

- **The number of the pull request** goes to `update` and `comment create` as `--pull-request <id>`, as two public tools that call `twg` do. A wrong guess is a failed command, never an empty answer.
- **The answer of a success is the resource itself.** `twg` 1.6.2, run read-only on public repositories, prints no `ok` and no `data` around it, so this replaces the envelope that the Context gives as known. Only a failure has `ok: false`. That, or `partial: true`, is a failed read at any exit code, and so is an answer without the list or a field that the adapter needs.
- **The end of a listing.** With `--page`, `twg` 1.6.2 prints `values` with `page`, `pagelen`, `size` and `hasNextPage`, and lowers a `--limit` above 50 to 50 without a word. Without `--page` it prints a bare list with no sign of a cut, which is a failed read here. A page is the last one when `hasNextPage` is not `true` and `size` is reached or, with no `size`, when it is empty. A page that repeats a pull request, an empty page before the last one, and more than 50 pages are failed reads.
- **A source whose repository is gone** has neither `repository` nor `commit`: both are `null`. A lookup passes over that pull request, which is not of the repository itself, and a summary of it is a failed read.
- **Comments are whole** when `comment_count` equals the number of those in `_comments` that are not deleted, the ones on a line of the diff included. That held on every pull request read with `twg` 1.6.2, up to 225 comments. A mismatch, no count and no list are failed reads. `twg` leaves a section that it could not read empty, with exit code 0, and names it in `_failures`. It was seen for the commits only, so how the comments would be named is unknown, and an empty list beside any `_failures` is a failed read. Unknown too: whether a pending comment is listed or counted. If only one of the two holds, every read of that pull request's comments fails until it is published or removed.
- **A count that lags a write** would make the read-back of a comment a failed read, which is not tried again. The comment is there, log mode reports the error and writes no receipt, and its next run finds the entry and writes it, with no second comment.
- **What the writes print is unknown** until the check of the writes has run. `create` has to print the `id`, the `title` and `links.html.href` of the pull request, which the runner needs. `update` and `comment create` are done when they exit with 0, whatever they print, unless it says `ok: false` or `partial: true`: a write that was done is not told as failed for its shape alone.
- **Markers in a fenced block** are translated too. They read back as written.
- **Other fetches from `origin`.** D4 moved only the one of the lagging label check. The prerequisites of `wrap-up` and `ready-to-merge` fetch the default branch and the task's branch in one command. When it fails, the default branch is asked again through `fetchBase`, which records a failure of the repository. If that works and the task's branch then fails, only that task is unreadable: a branch missing on `origin` must not set aside the other tasks.
- **Failed reads of a settled round** were reported as a missing prerequisite, which made the task stuck during an outage. They are unreadable now.
- **A closed task in a task loop** whose merge cannot be looked up waits as a forge failure. "Not open" would end the loop.
- **The contract suite** answers from pull requests held in memory, in the shape of the fixtures. The fixtures themselves are read by the adapter's own tests.
- **A failed read met with a `gh` older than the minimum** counts against all of GitHub, a 404 included, as D4 says.
- **The forge check** also reads the new pull request back as a draft, so a forge that ignores `--draft` does not pass. It cannot read a description, so it verifies the edited title alone.
- **A task loop** gives a forge failure in its summary line only, with no detail line and no count, because its failure comes from `launch`.
- **The minimum `gh`** of a `cli-version` failure is 2.99.0, the one in the code. The README asks for 2.100.0, which other steps need.
- **Origins over `http://` or `git://`, and `www.github.com`,** have no known forge. The definition names HTTPS and SSH.
- **From a worktree,** a reason about an unknown forge names the worktree's directory. Selection and launch read the repository itself, so theirs name the repository.

### D13. What the verification changed

Decided while verifying, with no human asked:

- **Remotes that Git cannot read** no longer end the selection step. D3 made them an unreadable repository prerequisite and said that this was today's behaviour, but no stage ran `git` for a repository prerequisite before this change. One broken clone would have ended every iteration of the loop, with no task named, so the stage's own prerequisites meet the failed read instead, and the loop sets that task aside under the limit of three. The lookup of a merge by hand for a `ready-to-merge` task still ends the step, as before this change.
- **The main spec of ready-to-merge** needed a delta. It said that the stage declares no repository prerequisites, which the forge check of D3 would contradict once the change is archived. The delta excepts that check, shared by every stage but `test`. The stage itself still declares none.
- **A forge failure that sets no accepted task aside** gets no detail line and no `· <n> forge failure` count in the summary line, though the report gives it. The reason of a `nothing to launch` line counts tasks of every scope, so it can still name the failure. So a merge that only a closed or `no-loop` task needs can stay unfinished with no notice. A line with 0 tasks would tell a `personal` machine of a failure that only a `work` task met, and would use up the single telling before the failure holds work back. The owner confirmed this behaviour after the verification.

### D14. What the owner decided about other hosts

Decided by the owner, after the verification:

- **A forge failure on another host can make a task stuck.** A host that answers a launch with a forge failure counts as one whose prerequisites could not be read. After two in a row that host cannot take the task at that stage until the next inventory, outside the limit of three. When no other host can take it either, the task is stuck and named with its host. The rule that a forge failure never makes a task stuck is about the loop's own machine.
- **A forge failure on the loop's machine holds back only the tasks that this machine would launch.** The others go to their host, which checks them itself. A task goes to another host when dispatch would choose one for it, as for the prerequisites: a task whose host is another machine that can take it, or one with no host whose dispatch order chooses another machine. One with no host that dispatch would keep here is set aside, even when another host could run it too.

What follows from the code and stays so:

- **A task whose own merge lookup or review wait met the failure here** is set aside wherever dispatch would send it, since nothing told whether it can be launched. It is rare: that check needs the record of an attempt here, which makes this machine the task's host unless no session started.
- **A forge failure while a host answers `status`** leaves the task excluded as its host is out, with the host and the reason. It is not stuck, and it does not count towards the two launches. A draft that the host marked ready just before is told as waiting for review bots, with the failure as the reason.
- **The `⚠ forge failure` line and its count** are about the loop's own machine. A failure on another host shows as the reason of the launch that waited, of the host that is out, or of the stuck task.
- **A host needs `twg` signed in** to run Bitbucket tasks. The inventory does not check it.
- **The loop and its hosts need this change together.** `forge-failure` is a new answer to a launch. A loop without this change cannot read it and puts the host out as `launch failed`; a host without it asks `gh` about a Bitbucket repository. The inventory brings the installed hosts to the target version, or leaves them out. With `AUTONOMOUS_HOST_RUNNER` it installs nothing, so the person updates the copy on each host.

## Risks / Trade-offs

- [The JSON of `twg` differs from the fixtures] → Strict parsing makes it a failed read that sets aside Bitbucket tasks only. The forge check runs before the merge.
- [`twg` changes its output in a later version] → Same effect, and the reason names the command. A minimum version is checked; no maximum is.
- [An outage of GitHub now ends in `wait`, exit code 2, where a script expected 3] → The README's exit code table says so.
- [Every candidate of a scope is set aside, so a lower scope tier or a less advanced stage is chosen] → Intended: it is what a failed prerequisite does today.
- [A failure of one repository is met only after a comparison chose its task] → One comparison per failing repository, once per loop, because the task is remembered, unless dispatch would then send it to another host.
- [A Bitbucket task stops in `code-review` until subtask 2] → Told once as stuck, and the next grill can use what this subtask shows of Bitbucket.
- [A failure of the whole forge that is not recognised counts as one of each repository] → It can cost one read and one comparison per repository in that iteration. The classification gains a row when one is seen.
- [The check of the writes is still pending when the task reaches the merge] → It is no checkbox until `wrap-up`, and one from then on, so the change stays unarchived and the merge question lists it.
- [Text of `gh` is matched for network and server errors] → `gh` is not translated, and what is not recognised falls to the repository, which is safe.

## Migration Plan

A minor release. No state file changes shape: `loop.stuck` gains entries that an earlier version ignores, so a rollback needs no change to it. Machines without Bitbucket repositories need nothing new. A loop with hosts needs the same version on each of them, after a rollback too (D14).

## Assumptions

No human was asked during this proposal. Each of these can be changed in review:

1. A stage that Bitbucket does not support yet makes its task stuck, so the loop tells it once and counts it among the tasks that need you.
2. A failed fetch of the default branch from `origin` is a failure of that repository, although it is a `git` command. The definition keeps today's rule for local Git.
3. A forge failure is told once per loop and cause, not each time it returns.
4. A task loop waits through a forge failure instead of ending.
5. A forge failure uses none of the four choices.
6. A selection that sets every candidate aside ends in `wait`.
7. The SSH names on port 443 and the aliases of the SSH configuration count as github.com and bitbucket.org.
8. The minimum version of `twg` is 1.6.2, the one whose help was read.
9. The marker starts as a link reference definition on Bitbucket, not as an HTML comment.
10. The check of the writes is a plain bullet of `tasks.md` until `wrap-up`, which adds it as an unchecked task if it has not run. This departs from ADR 0012, which wants a checkbox from the start: that would stop an AFK task in `implement`, long before the owner wants to be asked.
11. The rule of no real names covers the recorded answers this change adds, not the older GitHub fixtures.
12. The decisions of D12, taken while implementing.
13. `create` adds the repository's default reviewers, which the runner cannot prevent, and prints the pull request it opened; what the other writes print is unknown. Observed on `twg` 1.6.2, and assumed no more: `values` at the top level holds a listing, a page holds 50 at most, and `--state OPEN` lists drafts. The README of the fixtures lists what is still assumed.
14. In the text of a command's error, an SSH address `user@host:path` loses its user name too.
15. The decisions of D13, taken while verifying.
