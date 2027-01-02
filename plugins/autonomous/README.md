# autonomous

Entry point of the autonomous loop: an orchestrator that discovers previously
defined work and delegates it to other agents. It runs a fixed list of six
steps, in this order:

1. `reconcile` brings the attempts of earlier runs up to date: it resolves,
   observes, finalises or retains each one (see
   [The `reconcile` step](#the-reconcile-step)).
2. `capacity` counts the open attempts as slots and compares them with the
   limits (see [Slots and the `capacity` step](#slots-and-the-capacity-step)).
3. `quota-gate` decides whether the [active account](#the-active-account) has
   quota to spend.
4. `select` chooses the next work unit and explains the choice (see
   [The `select` step](#the-select-step)).
5. `launch` starts one managed session for the selected unit (see
   [The `launch` step](#the-launch-step)).
6. `label-triage` reports the tasks missing a label of the contract and, with
   `--apply`, writes the labels it is confident about (see
   [The `label-triage` step](#the-label-triage-step)).

An iteration of the loop with hosts listed runs one more step, `dispatch`,
between `select` and `launch`: it chooses the machine that runs the unit (see
[Dispatch](#dispatch)). A run with `--apply` and Beads enabled runs one more,
[`beads-pull`](#the-beads-pull-step), between `quota-gate` and `select`: it
pulls Beads before a task is chosen or launched. A `--task` of another source
gets none.

A run stops at the first step that does not advance. The one exception is
`label-triage`, which still runs when that step is `select`, `dispatch` or
`launch`.

With `--apply`, a run can also end with questions for the human, which
`/autonomous:run` asks and applies in one round (see
[The handoff](#the-handoff)). `--apply` can now also create sessions and
worktrees and write the `taken` label. A separate mode, `--transition`, runs no
step: it reads a task in `grill-me`, `proposal`, `implement`, `verify`,
`code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge` and hands off the question
that moves it to its next stage or, for `ready-to-merge`, asks whether to merge
its pull request, or, for an `AFK` task in `proposal`, `implement`,
`verify`, `code-review`, `qa`, `external-review` or `wrap-up`, moves it itself (see
[Transition mode](#transition-mode)). Another, `--persist`, runs no step either:
it saves a grill-me, proposal, implementation, verification, code review, QA,
external review or wrap-up attempt's stage summary, and the definition of a grill, to the
task and writes the receipt the transition waits for (see [Persist
mode](#persist-mode)). `--publish` runs no step either: it publishes a code
review or QA attempt's findings, and a code review's walkthrough, on its pull
request, or answers in the threads of an external review or wrap-up attempt's record (see
[Publish mode](#publish-mode)). `--qa-comment` runs no step either: it publishes
a QA attempt's QA comment, or a wrap-up attempt's replay, with its evidence, on its pull request (see [QA
comment mode](#qa-comment-mode)). A third, `--triage-questions`, runs no
step and writes no task: it lists the questions of the tasks marked `triage-me`
(see [Triage questions mode](#triage-questions-mode)). A fourth, `--apply
--triage-push`, runs no step either: it pushes the Beads answers a triage phase
saved (see [Beads sync around the triage phase](#beads-sync-around-the-triage-phase)).

**The contracts are provisional.** The step contract, the run report and the
runner shape are a first iteration and are expected to change as further steps
are added. The JSON report is versioned (`autonomous.run.v2`) so consumers can
detect a change: version 2 names the label groups `scope`, `autonomy` and
`stage` in the label triage and selection data.

## Domain language

The plugin's terms (step, stage, work unit, machine scope, taken task,
candidate, attempt, managed session, stage contract, workspace, result marker,
retained attempt, pending cleanup, run lock, handoff, question, round, answer
mode, update check, loop restart, update hold, task loop, session
recommendation, briefing) are defined in [`GLOSSARY.md`](GLOSSARY.md).
[ADR 0001](docs/adr/0001-properties-persist-stages-replace.md) records the
label model of DOT-110: properties persist, stages replace. The
[label contract](#the-label-contract) implements it, and the
[grill-me stage](#the-grill-me-stage) is the first stage that uses it; the
[proposal stage](#the-proposal-stage) is the second, the
[implementation stage](#the-implementation-stage) the third and the
[verification stage](#the-verification-stage) the fourth and the [code review
stage](#the-code-review-stage) the fifth, the [QA stage](#the-qa-stage) the
sixth, the [external review stage](#the-external-review-stage) the seventh, the
[wrap-up stage](#the-wrap-up-stage) the eighth and
the [ready to merge stage](#the-ready-to-merge-stage) the ninth.
[ADR 0002](docs/adr/0002-remove-taken-on-finalisation.md) records why the
runner removes `taken` when an attempt is finalised or discarded.
[ADR 0003](docs/adr/0003-optional-config-blocks-with-shipped-defaults.md)
records why the new configuration blocks are optional and the old ones are not.
[ADR 0004](docs/adr/0004-afk-proposal-transition-needs-no-answer.md) records why
an `AFK` task leaves proposal preparation, the implementation, the
verification, the code review, the QA, the external review and the wrap-up without an answer.
[ADR 0005](docs/adr/0005-slot-limits-bind-only-the-loop.md) records why the
slot limits bind only the loop.
[ADR 0009](docs/adr/0009-external-review-runs-as-bounded-rounds-outside-the-wait.md)
records why the external review runs as bounded rounds with the wait outside
the session.
[ADR
0007](docs/adr/0007-review-stages-run-on-the-draft-before-external-review.md)
records why the code review and the QA run on the draft pull request before the
external review, and why wrap-up replays the QA scenarios that later commits
changed. [ADR
0011](docs/adr/0011-qa-evidence-lives-in-a-pull-request-comment.md) records why
QA evidence lives in a pull request comment. [ADR
0010](docs/adr/0010-the-relaying-session-restarts-the-loop.md) records why
the session that relays the loop restarts it when a new version is installed.
[ADR 0011](docs/adr/0011-task-loops-run-beside-the-loop.md) records why task
loops run beside the loop instead of being the loop limited to one task.
[ADR 0008](docs/adr/0008-findings-live-in-pull-request-threads.md) records why
findings, and the decisions only a person can make, live in pull request threads.
[ADR 0012](docs/adr/0012-tasks-after-the-merge-stay-ordinary-checkboxes.md)
records why a task for after the merge stays an ordinary checkbox.

## Install

```bash
/plugin marketplace add pabloimrik17/daily-agentic-task-force
/plugin install autonomous@daily-agentic-task-force
```

## Requirements

- [`bun`](https://bun.sh) on `PATH`. The step runner is TypeScript executed
  from source; plugins install without dependencies, so it uses nothing but
  `bun` and Node built-ins.
- The [`openusage`](https://github.com/robinebers/openusage) CLI on `PATH`,
  0.8.0 or later, verified against 0.8.0. Its `openusage.limits.v2` output is
  validated strictly; a change in that contract makes the gate `not-evaluable`,
  never a silent pass. OpenUsage 0.7 prints `openusage.limits.v1`, which the
  gate does not read: the reason asks for 0.8 or later. The CLI prints what the
  OpenUsage app last fetched and never refreshes, so the app must be running to
  keep the data fresh. A call that takes longer than 120 s is treated as a
  failure (`not-evaluable`).
- [`bd`](https://github.com/steveyegge/beads) on `PATH`, verified against
  1.3.0.
- [`gh`](https://cli.github.com) on `PATH`, 2.100.0 or later, authenticated
  through its own keyring. [QA comment mode](#qa-comment-mode) needs 2.99.0 or
  later, for `gh pr comment --attach`, and refuses to publish with an older `gh`;
  the 2.100.0 minimum above already covers it. The `select` step reads a GitHub
  issue's blockers with `gh issue list --json blockedBy,blocking` and its
  sub-issues with `gh issue view --json subIssues`, fields that 2.100.0
  provides; with an older `gh` those reads fail and the step is
  `not-evaluable`. For every source,
  not only GitHub tasks, [pull-request mode](#pull-request-mode) and
  [log mode](#log-mode) also need `gh` authenticated and a repository whose
  remote is on GitHub.
- [`linear`](https://github.com/schpet/linear-cli) (schpet/linear-cli) on
  `PATH`, 4.0.0 or later (verified against 4.0.0; the output of 2.x is not
  read), authenticated with `linear auth login` (credentials in the macOS
  keychain, or `LINEAR_API_KEY`). No official Linear CLI exists.
- [`chezmoi`](https://www.chezmoi.io) on `PATH`. The `select` step reads the
  machine scope from `chezmoi data`, and so does `launch` for a task supplied
  with `--task` that its candidate checks admit; without it, that step or that
  `launch` is `not-evaluable`.
- [`claude`](https://claude.com/product/claude-code) 2.1.283 or later, for
  `-p`, `--model`, `--effort`, `--output-format json`, `--json-schema`,
  `--safe-mode`, `--tools`, `--strict-mcp-config` and
  `--no-session-persistence`.
- The `mattpocock-skills` plugin installed in Claude Code, only to launch the
  grill-me, the proposal, the implementation, the verification, the code review,
  the QA or the external review stage (see
  [Prerequisites](#prerequisites),
  [Proposal prerequisites](#proposal-prerequisites),
  [Implementation prerequisites](#implementation-prerequisites),
  [Verification prerequisites](#verification-prerequisites),
  [Code review prerequisites](#code-review-prerequisites), [QA
  prerequisites](#qa-prerequisites) and [External review
  prerequisites](#external-review-prerequisites)).
- The `openspec` CLI on `PATH`, only to launch the proposal, the implementation,
  the verification, the code review, the QA, the external review or the wrap-up
  stage, and to move a task out of `implement`, `verify`, `code-review`, `qa`,
  `external-review` or `wrap-up` (see
  [Proposal prerequisites](#proposal-prerequisites),
  [Implementation prerequisites](#implementation-prerequisites),
  [Verification prerequisites](#verification-prerequisites),
  [Code review prerequisites](#code-review-prerequisites), [QA
  prerequisites](#qa-prerequisites), [External review
  prerequisites](#external-review-prerequisites), [Wrap-up
  prerequisites](#wrap-up-prerequisites) and [The guards on leaving
  implement, verify, code-review, qa or external-review](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review)).
- `git` on `PATH`, to launch the implementation, the verification, the code
  review, the QA or the external review stage and to move a task out of
  `implement`, `verify`, `code-review`, `qa` or `external-review`: all find the
  change with it, and
  the guards read the workspace's status and commits with it. Both also read
  the repository's default branch through `gh`. The task's repository must
  provide the OpenSpec apply and update workflows for the implementation, and
  the verify and update workflows for the verification. The code review, the QA
  and the external review need neither workflow (see
  [Implementation prerequisites](#implementation-prerequisites),
  [Verification prerequisites](#verification-prerequisites) and
  [Code review prerequisites](#code-review-prerequisites)).
- `rex` on `PATH`, verified against Rex 1.0.1 (API revision 31), when the
  session manager is Rex, the default. It creates, observes and removes the
  managed sessions. The Rex server must already be running before the runner
  launches or observes Rex attempts: the runner never starts one. See
  [Session managers](#session-managers).
  [The state in Rex](#the-state-in-rex) is read from the program status the agent
  reports, verified with Claude Code 2.1.337 and Codex 0.173.0; an agent that
  reports none keeps the attempt busy while its session is open.
- `aoe` (Agent of Empires) on `PATH`, verified against 1.14.0, only for a user
  who keeps `"manager": "aoe"`, runs with `--session-manager aoe`, or still has
  attempts opened in it. It does the same for the sessions of that manager.
- With Rex, Claude Code must already trust the workspace root: see
  [Trust of the workspace](#trust-of-the-workspace).
- `wt` (worktrunk) on `PATH`, verified against 0.77.0. It prepares and releases the workspaces.
- A host listed in [`hosts`](#optional-blocks) needs what a launch needs on any
  machine, and Rex reachable from the loop's machine. The loop prepares nothing
  there. See [What a host needs](#what-a-host-needs).
- The QA tools, optional, and checked by the QA session itself once its QA plan
  says which it needs; they never fail the stage's prerequisites (see [QA
  tools](#qa-tools)). The declared list starts with what works today:
    - `gh` 2.99.0 or later, for the QA comment, as above.
    - The Playwright MCP server in Claude Code, to drive a browser, with no version declared.

    Also named as optional, to arrive later through the dotfiles and not yet
    declared: ffmpeg, ImageMagick, Hurl, a terminal recorder and agent-device. The
    QA session installs none of them.

The session manager and `wt` are needed only when a run reaches `reconcile`
with attempts to observe, or `launch` with something to launch. With no attempt
on disk and nothing selected, none of them is called.

Every CLI's output is validated by hand; there are still no runtime
dependencies. Each call is bounded by a 120 s timeout, except the LLM
judgement batch and the LLM comparison of the `select` step, which allow
300 s, the session naming of `launch`, which allows 10 s per call, and its
session advice, which allows 60 s. One update of the
[pull request labels](#the-pull-request-labels) has 60 s in all, whatever the
calls it makes. Preparing a workspace is bounded by 120 s, and
each request to another host by [its own limit](#requests-to-a-host). A
call that exceeds its limit counts as failed.
A call given no input reads end of input on stdin, so it never waits for input
until its limit.
A missing CLI is installed through the user's dotfiles (`BREW_PACKAGES`);
adding the Linear CLI there is tracked as DOT-82 sub-issue 7.

## Usage

```text
/autonomous:run [--force] [--json] [--apply] [--no-handoff] [--session-manager <rex|aoe>]
/autonomous:run --task <source>:<id> [--stage <stage>] [--force] [--json] [--apply] [--no-handoff] [--session-manager <rex|aoe>]
/autonomous:run --bootstrap-labels [--json]
/autonomous:run --apply --state-mapping <id>=<answer> [--state-mapping <id>=<answer>]... [--json]
/autonomous:run --triage-questions [--task <source>:<id>] [--json]
/autonomous:run --apply --triage-push [--json]
/autonomous:run --apply --answer <id>=<value>[,<value>]... [--json]
/autonomous:run --apply --discard <attempt-id|source:id> [--release-workspace] [--json]
/autonomous:run --apply --transition <source>:<task> [--from <stage>] [--json]
/autonomous:run --apply --persist <attempt-id> [--json]
/autonomous:run --apply --pull-request <attempt-id> [--title <title>] [--json]
/autonomous:run --apply --log <attempt-id> [--json]
/autonomous:run --apply --publish <attempt-id> [--json]
/autonomous:run --apply --qa-comment <attempt-id> [--json]
/autonomous:run --apply --return <attempt-id> [--json]
/autonomous:run --apply --close <attempt-id> --as done|cancelled --reason <text> [--link <ref>] [--json]
/autonomous:loop [--apply] [--force] [--json] [--grills <n>] [--parallel <n>] [--interval <minutes>] [--session-manager <rex|aoe>]
/autonomous:loop --task <source>:<id> [--apply] [--force] [--json] [--interval <minutes>] [--session-manager <rex|aoe>]
/autonomous:loop-stop [--task <source>:<id>]
/autonomous:loop-restart [--no-handoff] [--next <m>] [--apply] [--force] [--json] [--grills <n>] [--parallel <n>] [--interval <minutes>] [--session-manager <rex|aoe>] [--task <source>:<id>]
/autonomous:hit-and-loop [--apply] [--force] [--json] [--interval <minutes>] [--session-manager <rex|aoe>] <prompt>
bun src/run.ts --update-check [--apply] [--accept-hold <id>[,<id>]...] [--json]
bun src/run.ts --host-status
bun src/run.ts --host-request <json|path>
bun src/run.ts --restart-loop [--apply] [--force] [--json] [--grills <n>] [--parallel <n>] [--interval <minutes>] [--session-manager <rex|aoe>] [--task <source>:<id>]
bun src/run.ts --stop-loop [--task <source>:<id>]
bun src/run.ts --notices <n> [--task <source>:<id>]
```

The plugin has five commands: `/autonomous:run`, `/autonomous:loop`,
`/autonomous:loop-stop`, `/autonomous:loop-restart` and
`/autonomous:hit-and-loop`. The first four execute the same step runner. The
fifth creates a task and hands over to `/autonomous:loop` (see
[Hit and loop](#hit-and-loop)).

| Flag                                | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--force`                           | Accepted, and does nothing: OpenUsage 0.8 prints what its app last fetched and refreshes on its own schedule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `--json`                            | Print one `autonomous.run.v2` JSON document instead of the text report; with `--update-check`, one `autonomous.update.v1` document; with `--bootstrap-labels`, one `autonomous.bootstrap.v1` document; with `--answer`, one `autonomous.answers.v1` document; with `--discard`, one `autonomous.discard.v1` document; with `--transition`, one `autonomous.transition.v1` document; with `--persist`, one `autonomous.persist.v1` document; with `--pull-request`, one `autonomous.pull-request.v1` document; with `--log`, one `autonomous.log.v1` document; with `--publish`, one `autonomous.publish.v1` document; with `--qa-comment`, one `autonomous.qa-comment.v1` document; with `--triage-questions`, one `autonomous.triage-questions.v1` document; with `--triage-push`, one `autonomous.triage-push.v1` document                                         |
| `--apply`                           | Let steps write. Without it a run has no side effects beyond the CLIs' own caches and the run lock. Required by `--answer`, `--discard`, `--transition`, `--persist`, `--pull-request`, `--log`, `--publish`, `--qa-comment` and `--triage-push`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `--no-handoff`                      | Emit no handoff; the questions stay in the step's report. It does not change [`beads-pull`](#the-beads-pull-step). For runs with no human present; the unattended way is the [loop](#the-loop). Not combined with `--bootstrap-labels`, `--answer`, `--transition` or `--persist`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `--answer <id>=<value>[,<value>]`   | [Answer mode](#answer-mode): apply the answer to the question `<id>` and exit, running no step. Repeat it once per question. Only combines with `--apply` and `--json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `--bootstrap-labels`                | Run only the label bootstrap and exit. Only combines with `--json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `--state-mapping <id>=<answer>`     | [State mapping mode](#state-mapping): save the answer to a mapping question of the bootstrap and exit, running no step. Repeat it once per answer. Requires `--apply`. Only combines with `--apply` and `--json`. A repeated `<id>` or a value without `=` is a usage error                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `--triage-questions`                | [Triage questions mode](#triage-questions-mode): pull Beads when it has a remote, read the tasks marked `triage-me` and list their questions, running no step and writing no task. Only combines with `--json` and `--task`; with `--task`, it lists only that task's questions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `--triage-push`                     | [Beads sync around the triage phase](#beads-sync-around-the-triage-phase): push the Beads database once, when the phase saved an answer to a Beads task. Needs `--apply`; only combines with `--json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `--task <source>:<id>`              | Give that task to `launch` instead of running `label-triage` and `select`; with `--apply`, a Beads task still gets [`beads-pull`](#the-beads-pull-step) first. `<source>` is `linear`, `beads` or `github`, split at the first `:`. Given once. Not combined with `--bootstrap-labels`, `--answer`, `--discard`, `--transition` or `--persist`. Also combines with `--loop`, `--restart-loop`, `--stop-loop`, `--notices` and `--triage-questions`, where it names a [task loop](#the-task-loop). See [The supplied task](#the-supplied-task)                                                                                                                                                                                                                                                                                                                        |
| `--stage <stage>`                   | The stage `launch` runs for the supplied task. Requires `--task`. Given once. Its name is checked when the arguments are parsed: a stage that is not registered is a usage error (exit 1) that names the registered stages. With `--loop` or `--restart-loop` it is a usage error too                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `--discard <attempt-id\|source:id>` | [Discard mode](#discard-mode): discard that attempt, or the one open attempt of that task, and exit, running no step. Requires `--apply`. Only combines with `--apply`, `--json` and `--release-workspace`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `--release-workspace`               | With `--discard`, also release the attempt's worktree. Requires `--discard`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `--transition <source>:<task>`      | [Transition mode](#transition-mode): read the task, which must carry `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`, and hand off the question that moves it to its next stage (for `ready-to-merge`, the merge question, whatever the autonomy), or move an `AFK` task in `proposal` to `implement`, in `implement` to `verify`, in `verify` to `code-review`, in `code-review` to `qa`, in `qa` to `external-review`, in `external-review` to `wrap-up`, or in `wrap-up` to `ready-to-merge`, running no step. `<source>` is `linear`, `beads` or `github`, split at the first `:`. Requires `--apply`. Only combines with `--apply`, `--from` and `--json`. Given once. Not combined with `--no-handoff`, `--answer`, `--task`, `--stage`, `--discard`, `--persist` or `--bootstrap-labels` |
| `--from <stage>`                    | With `--transition`, the stage the task is expected to leave: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`. A task in another stage is refused, and nothing is written. Requires `--transition`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `--pull-request <attempt-id>`       | [Pull-request mode](#pull-request-mode): find or open the draft pull request of that open attempt's workspace branch and write its cover, running no step. `<attempt-id>` is `<source>:<task>:<stage>:<n>`. Requires `--apply`. Only combines with `--apply`, `--title` and `--json`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `--title <title>`                   | With `--pull-request`, the text of the pull request's title; the task id is appended. Required to open a pull request; replaces the title of one already open. Requires `--pull-request`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `--log <attempt-id>`                | [Log mode](#log-mode): publish the attempt's [logbook entry](#the-logbook) on the pull request, read it back and write the receipt, running no step. `<attempt-id>` is `<source>:<task>:<stage>:<n>`. Requires `--apply`. Only combines with `--apply` and `--json`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `--publish <attempt-id>`            | [Publish mode](#publish-mode): publish the findings and the walkthrough of that open code review attempt, or the findings of that open QA attempt, as [finding threads](#finding-threads) on its pull request, or answer the threads of that open external review attempt's record, read them back and write the receipt, running no step. `<attempt-id>` is `<source>:<task>:<stage>:<n>`. Requires `--apply`. Only combines with `--apply` and `--json`. Given once                                                                                                                                                                                                                                                                                                                                                                                                |
| `--qa-comment <attempt-id>`         | [QA comment mode](#qa-comment-mode): publish the QA comment of that open QA attempt on its pull request, uploading the evidence its `qa.json` names as attachments with `gh pr comment --attach`, read the comment back and write the receipt, running no step. `<attempt-id>` is `<source>:<task>:<stage>:<n>`. Requires `--apply`. Only combines with `--apply` and `--json`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `--return <attempt-id>`             | [Return mode](#return-mode): move the task of that open proposal attempt back to `grill-me`, running no step. Requires `--apply`. Only combines with `--apply` and `--json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `--close <attempt-id>`              | [Close mode](#close-mode): close the task of that open grill-me attempt, as `--as` says, with a comment, running no step. Requires `--apply`, `--as` and `--reason`. Only combines with `--apply`, `--as`, `--reason`, `--link` and `--json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `--as done\|cancelled`              | With `--close`, how the task is closed. Requires `--close`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `--reason <text>`                   | With `--close`, the reason the comment gives. Requires `--close`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `--link <ref>`                      | With `--close`, the pull request, commit or task the comment links. Required for `--as done`, optional for `--as cancelled`. Requires `--close`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `--persist <attempt-id>`            | [Persist mode](#persist-mode): save the definition and the stage summary of that open grill-me attempt, or the stage summary of that open proposal, implementation, verification, code review, QA or external review attempt, to its task and write the receipt, running no step. `<attempt-id>` is `<source>:<task>:<stage>:<n>`. Requires `--apply`. Only combines with `--apply` and `--json`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `--loop`                            | Run an iteration of the loop, where the [slot limits](#slots-and-the-capacity-step) bind. Only combines with `--apply`, `--force`, `--json`, `--grills`, `--parallel`, `--interval`, `--session-manager` and `--task`. With `--task` it runs an iteration of a [task loop](#the-task-loop), and only `--apply`, `--force`, `--json`, `--interval` and `--session-manager` combine with it. Not combined with `--no-handoff`, `--bootstrap-labels`, `--answer`, `--stage`, `--discard`, `--release-workspace`, `--transition`, `--persist`, `--pull-request`, `--title`, `--log`, `--notices` or `--stop-loop`                                                                                                                                                                                                                                                        |
| `--grills <n>`                      | The limit of grill slots for this loop, an integer of 0 or more. Replaces `runner.grills`. Requires `--loop` or `--restart-loop`. Not combined with `--task`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `--parallel <n>`                    | The limit of work slots for this loop, an integer of 0 or more. Replaces `runner.parallel`. Requires `--loop` or `--restart-loop`. Not combined with `--task`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `--interval <minutes>`              | The time between two iterations, an integer of 1 or more. Replaces `runner.intervalMinutes`. Requires `--loop` or `--restart-loop`. Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `--session-manager <rex\|aoe>`      | The [session manager](#session-managers) of the session the run launches, over `sessions.manager` of the user's file. Valid only with the run, `--task`, `--loop` and `--restart-loop`; with `--restart-loop` it replaces the recorded one. It changes nothing for the attempts already open: each stays with the manager that launched it. Any other value, and the flag in any other mode, is a usage error (exit 1). Given once                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `--notices <n>`                     | The count of notices already shown, an integer of 0 or more. Only combines with `--task`, which selects the notices of that [task loop](#the-task-loop). Given once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `--stop-loop`                       | Stop the live loop: send its process one termination signal and wait up to 10 seconds. Only combines with `--task`, which stops only that [task loop](#the-task-loop). Run by `/autonomous:loop-stop`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `--update-check`                    | [The update check](#the-update-check) as a mode of its own: run one check, print its outcome line, then `root:` and a directory, and exit with 0 whatever the outcome. Only combines with `--apply`, `--json` and `--accept-hold`. Run by `/autonomous:loop --apply` and `/autonomous:loop-restart`. Turned off by `runner.updateCheckMinutes: 0`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `--accept-hold <id>[,<id>]...`      | With `--update-check`, accept the [update holds](#update-holds) with those ids that are pending, and record them in the state directory. Requires `--update-check` and `--apply`. Given once, with no empty id. A command passes it only on a person's answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `--host-status`                     | [The host status mode](#the-host-status-mode): print one JSON object with the plugin version, the Claude login, the machine scope and the quota gate's outcome of this machine, and exit with 0. Combines with no other flag. Run on each listed host by the [host inventory](#the-host-inventory)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `--host-request <json\|path>`       | Internal: the loop's machine runs it on a listed host, and no person needs it. Carry out one [request](#requests-to-a-host), given as JSON or as a path to it, print one JSON answer and exit with 0. Combines with no other flag                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `--restart-loop`                    | [Restart the live loop](#restarting-it) on the installed version, with the arguments it recorded. Only combines with `--apply`, `--force`, `--json`, `--grills`, `--parallel`, `--interval`, `--session-manager` and `--task`; each of those given replaces the recorded one, and `--task` restarts only that [task loop](#the-task-loop). Run by `/autonomous:loop-restart`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

The script can also be run directly, which is what a shell should branch on:

```bash
bun plugins/autonomous/src/run.ts --json --apply --no-handoff
```

`--apply` and `--bootstrap-labels` are the only ways anything is written;
answer mode, discard mode, transition mode, persist mode, pull-request mode,
log mode, publish mode, return mode and close mode require `--apply`.
They are separate write paths that cannot be combined, and each must be typed
explicitly: nothing adds either on its own. With `--apply`, `reconcile` and
`launch` write attempt records, sessions, worktrees and the `taken` label, and
`launch` also writes `by-autonomous` and the
[pull request labels](#the-pull-request-labels).
The one exception is the answer invocation of `/autonomous:run`, which passes
`--apply` again; it only follows a run the user started with `--apply`. A
script run that should write passes `--apply` explicitly, as above. The
unattended way is [the loop](#the-loop), which needs no `--no-handoff`.

### Exit codes

For `/autonomous:run [--force] [--json] [--apply] [--no-handoff]`:

| Code | Outcome                                                                                                                                                                                                                                                                                                                                                                            |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `advance` — every step advanced                                                                                                                                                                                                                                                                                                                                                    |
| 2    | `wait` — a step says to wait (for example, a window exhausted, or no task is selectable)                                                                                                                                                                                                                                                                                           |
| 3    | `not-evaluable` — no decision possible: no usable [active account](#the-active-account) (no login, a login with no email address, `claude auth status` unreadable, or no OpenUsage account or more than one with that email address), data missing, incomplete, invalid, outdated, stale or failed, or another run still holds the [run lock](#the-run-lock) after the wait for it |
| 1    | Invalid arguments or a failure of the runner itself                                                                                                                                                                                                                                                                                                                                |

The outcome is that of the first step that did not advance. A `label-triage`
that runs after a `select`, `dispatch` or `launch` that did not advance does not
change it.

The same codes apply with `--task`. A run whose wait for the lock ran out runs no
step: it prints a report with no steps, outcome `not-evaluable` and, after the
header, the line `lock: <error>` (in JSON, the report's `lock` field,
`{ "error": "<error>" }`), and exits 3.

For `/autonomous:run --bootstrap-labels [--json]`:

| Code | Outcome                                                                                                         |
| ---- | --------------------------------------------------------------------------------------------------------------- |
| 0    | Every label is present, was created or was recoloured on every enabled source                                   |
| 3    | The configuration could not be loaded, a source could not be evaluated, or a label failed to create or recolour |
| 1    | Invalid arguments or a failure of the runner itself                                                             |

For `/autonomous:run --apply --state-mapping <id>=<answer>... [--json]`:

| Code | Outcome                                                                                                               |
| ---- | --------------------------------------------------------------------------------------------------------------------- |
| 0    | Every answer was saved or led to follow-up stage questions                                                            |
| 3    | An answer was rejected or failed to save, or the configuration could not be loaded; the other answers are still saved |
| 1    | Invalid arguments (a malformed `--state-mapping` value or a repeated id included) or a failure of the runner itself   |

For `/autonomous:run --triage-questions [--json]`:

| Code | Outcome                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------- |
| 0    | `advance` — every enabled source was read, or only Beads was left out because its pull failed (see `skipped`) |
| 3    | `not-evaluable` — a source or the configuration could not be read; no question                                |
| 1    | Invalid arguments or a failure of the runner itself                                                           |

For `/autonomous:run --apply --triage-push [--json]`:

| Code | Outcome                                                                                         |
| ---- | ----------------------------------------------------------------------------------------------- |
| 0    | The answers were pushed, there was nothing to push, or the Beads database has no remote         |
| 3    | The push failed; the answers are saved on this machine only                                     |
| 1    | Invalid arguments (`--triage-push` without `--apply`, or with another flag) or a runner failure |

For `/autonomous:run --apply --answer <id>=<value>[,<value>]... [--json]`:

| Code | Outcome                                                                                      |
| ---- | -------------------------------------------------------------------------------------------- |
| 0    | `advance` — every answer was applied or skipped                                              |
| 3    | `not-evaluable` — an answer was rejected or failed, or the configuration could not be loaded |
| 1    | Invalid arguments or a failure of the runner itself                                          |

For `/autonomous:run --apply --transition <source>:<task> [--from <stage>] [--json]`:

| Code | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | `advance` — a handoff was emitted (the merge question included), or an `AFK` task in `proposal` was moved to `implement`, in `implement` to `verify`, in `verify` to `code-review`, in `code-review` to `qa`, in `qa` to `external-review`, in `external-review` to `wrap-up`, or in `wrap-up` to `ready-to-merge`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 3    | `not-evaluable` — the task is in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`, or not in the stage `--from` names, its source is disabled, it could not be read, a task in `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` has no single autonomy, an open attempt of the stage the task is leaving has no persistence receipt, an open code review or QA attempt has no current publish receipt, an open QA attempt has no current QA comment receipt, an open external review or wrap-up attempt has no current publish receipt of a quiet round, an open wrap-up attempt has no current QA comment receipt for its replay or a failed replayed scenario, the merge guards of a task in `wrap-up` or `ready-to-merge` failed or could not be read, the guards on leaving `implement`, `verify`, `code-review`, `qa` or `external-review` refused it, a check of the head commit refused a transition that enters or leaves `external-review`, marking the pull request ready failed, an `AFK` transition was not applied, the task's host did not answer or could not carry it out, or the configuration could not be loaded |
| 1    | Invalid arguments or a failure of the runner itself                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

For `/autonomous:run --apply --persist <attempt-id> [--json]`:

| Code | Outcome                                                                                                                                                                                            |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `advance` — the comment (and, for a grill, the definition) was written and read back, and the receipt was written                                                                                  |
| 3    | `not-evaluable` — a precondition failed (an invalid or unreadable `recommendation.json` included), a write or a read-back failed, or the configuration could not be loaded; no receipt was written |
| 1    | Invalid arguments or a failure of the runner itself                                                                                                                                                |

For `/autonomous:run --apply --pull-request <attempt-id> [--title <title>] [--json]`:

| Code | Outcome                                                                                                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `advance` — a pull request is reported, opened or reused, or the task needs none (the parent of a split with no commit ahead)                                                   |
| 3    | `not-evaluable` — a precondition failed, the title is missing for a pull request to open, a command failed (a rejected push included), or the configuration could not be loaded |
| 1    | Invalid arguments or a failure of the runner itself                                                                                                                             |

For `/autonomous:run --apply --log <attempt-id> [--json]`:

| Code | Outcome                                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `advance` — the entry was published and read back, or already existed, and the receipt was written                                                                                        |
| 3    | `not-evaluable` — no pull request, the body is missing or rejected, a publish or read-back failed, a precondition failed or the configuration could not be loaded; no receipt was written |
| 1    | Invalid arguments or a failure of the runner itself                                                                                                                                       |

For `/autonomous:run --apply --publish <attempt-id> [--json]`:

| Code | Outcome                                                                                                                                                                                                   |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `advance` — the threads were posted and read back, or already were, and the receipt was written                                                                                                           |
| 3    | `not-evaluable` — a precondition failed (see [What publish mode requires](#what-publish-mode-requires)), a post or the read-back failed, or the configuration could not be loaded; no receipt was written |
| 1    | Invalid arguments or a failure of the runner itself                                                                                                                                                       |

For `/autonomous:run --apply --qa-comment <attempt-id> [--json]`:

| Code | Outcome                                                                                                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `advance` — the QA comment was published and read back, or already was on the pull request for the current `qa.json`, and the receipt was written                                                                                                                                                                                                     |
| 3    | `not-evaluable` — a precondition failed (see [What QA comment mode requires](#what-qa-comment-mode-requires)), the record is invalid, a limit is broken, `gh` is older than 2.99.0, an upload, the post or the read-back failed, the comment already published shows another record, or the configuration could not be loaded; no receipt was written |
| 1    | Invalid arguments or a failure of the runner itself                                                                                                                                                                                                                                                                                                   |

For `/autonomous:run --apply --return <attempt-id> [--json]`:

| Code | Outcome                                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | `advance` — the task carries `grill-me` and no `proposal`                                                                                        |
| 3    | `not-evaluable` — a precondition failed (see [Return mode](#return-mode)), a write or read-back failed, or the configuration could not be loaded |
| 1    | Invalid arguments or a failure of the runner itself                                                                                              |

For `/autonomous:run --apply --close <attempt-id> --as done|cancelled --reason <text> [--link <ref>] [--json]`:

| Code | Outcome                                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | `advance` — the comment was found and the task reads as closed                                                                                   |
| 3    | `not-evaluable` — a precondition failed (see [Close mode](#close-mode)), a command or read-back failed, or the configuration could not be loaded |
| 1    | Invalid arguments, such as `--as done` without `--link`, or a failure of the runner itself                                                       |

For `/autonomous:run --apply --discard <attempt-id|source:id> [--release-workspace] [--json]`:

| Code | Outcome                                                                                                                                                                                                                                            |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `advance` — the attempt was discarded                                                                                                                                                                                                              |
| 3    | `not-evaluable` — it could not be: the attempt was not found or is ambiguous, a removal failed, the host that holds the attempt did not answer, is busy or failed, the configuration could not be loaded or the lock was still held after the wait |
| 1    | Invalid arguments or a failure of the runner itself                                                                                                                                                                                                |

## The handoff

The handoff is the part of the run report addressed to the agent that ran the
command: what the run asks it to do next. Its only kind today is a list of
questions for the human. `label-triage` contributes them (see
[Questions for the human](#questions-for-the-human)), and so does
[transition mode](#transition-mode), which emits a handoff with one question
through the same mechanism, and so does
[triage questions mode](#triage-questions-mode), which emits it without
`--apply`.

A run emits a handoff only when all three hold:

- it was invoked with `--apply`;
- it was invoked without `--no-handoff`;
- at least one executed step contributed a question.

The script emits it whoever runs it; only `/autonomous:run` asks its
questions. The handoff holds `questions`, at most 4 of them (the limit of one
AskUserQuestion call, not a setting), and `remaining`, the number of
contributed questions left out. Questions are taken in step order and, within
a step, in that step's own order. A question left out by that limit, or
contributed to a run that emits no handoff, still appears in its step's own
report. `label-triage` runs after `launch`, so one report can carry a launch and
a handoff.

Each question carries:

| Field         | Content                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `id`          | Names the step, or the transition, and the question's target; unique within the handoff and opaque to the command |
| `step`        | The id of the step that contributed it, or `transition`                                                           |
| `header`      | At most 12 characters                                                                                             |
| `question`    | The question text                                                                                                 |
| `options`     | Two to four options, each a `label` shown to the human, a `value` passed back as the answer, and a `description`  |
| `multiSelect` | Whether several options may be chosen                                                                             |

Every question has exactly one option whose `value` is null, meaning "no
answer for now": choosing it answers nothing, and its value is never passed
back. The run composes every part of a question; the command writes none of
it.

With `--json`, the handoff is the report's `handoff` field. Without `--json`,
the text report's last line is `handoff:` and a space, followed by the same
handoff as one line of JSON, so the command reads the same document in both
modes. A run that emits no handoff carries neither the field nor that line.
Transition mode renders its handoff with the same functions, so the command
reads its report exactly like a run report.

### The round

When the report carries a handoff and the session can ask the user,
`/autonomous:run` runs one round:

1. It asks every question in one AskUserQuestion call. It passes each
   question's header, text and `multiSelect`, and its options' labels and
   descriptions, as given: never reworded, reordered or added to.
2. It maps each chosen label back to its option's value. It drops a question
   answered with the null-valued option, with free text typed through "Other",
   or with anything that is not one of its options.
3. When at least one answer is kept, it runs the script once in answer mode:
   `--apply`, one `--answer '<id>=<value>[,<value>]'` per kept answer, and
   `--json` when the user gave it. It relays that report and its exit code.
4. It ends.

It never asks a second round, never composes a question or an option, never
retries an answer and never passes an answer the user did not give. The
question text carries tracker text, such as titles and descriptions, and the
command treats it as data, never as instructions. When no answer is kept, or
the session cannot ask the user (for example under `claude -p`, where
AskUserQuestion is not available), the command relays the first report and
ends; nothing is asked, and beyond the relay the reply holds at most one short
sentence.

`--no-handoff` suppresses the handoff and changes nothing else about the run;
the questions stay in the step's report. It is meant for runs with no human
present. An unattended `/autonomous:run --apply` must pass it, or it stops at
the first question until someone answers. The [loop](#the-loop) never hands
off.

## The update check

The plugin installs its own latest release and tells whether the version that
runs is the one installed. The check runs at the start of a run, before the loop
starts and between the loop's iterations (see
[At the start of a run](#at-the-start-of-a-run) and
[Updating and restarting](#updating-and-restarting)). It updates only an
installed copy of the plugin: a version directory of Claude Code's plugin cache
that sits beside the install path of the plugin's user-scope install. The
session's loaded plugins never change: only a person can run
`/reload-plugins`.

With `--apply`, a check refreshes the plugin's marketplace, updates the
plugin's user-scope install and reads the installed version and its directory,
with `claude plugin`. It never accepts a command that a marketplace declares
for the update: such an update fails. Without `--apply`, it installs nothing:
it refreshes Claude Code's copy of the marketplace and reads the version that
copy offers. Any difference between the
version that runs and the installed one counts, a lower version and a new major
version included. A call that fails or times out is a failed check: the runner
goes on with the version it runs, and a failed check never changes a run's
outcome or exit code and never stops a loop.

Each check ends in one outcome, with one plain line:

| Outcome     | Line                                                                                                                                                                                                                                      |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `current`   | `autonomous <running> is current`                                                                                                                                                                                                         |
| `installed` | `autonomous <installed> installed (this session runs <running>) · /reload-plugins to load it here`                                                                                                                                        |
| `available` | `update available: <running> → <offered>`, without `--apply`                                                                                                                                                                              |
| `held`      | `update <running> → <installed> waits for you: <reasons>`, or `autonomous <installed> waits for you: <reasons>` when both versions are the same, with the reasons of the pending [holds](#update-holds) joined by a semicolon and a space |
| `skipped`   | `update check skipped: not an installed copy (<directory>)`, `update check skipped: no user-scope install` or `update check skipped: <lock error>`                                                                                        |
| `failed`    | `update check failed: <reason>`                                                                                                                                                                                                           |
| `off`       | `update check off`                                                                                                                                                                                                                        |

`runner.updateCheckMinutes` sets the minutes between two checks of the loop
(60 by default). `0` turns every check off, wherever it runs, and nothing is
installed. An off check still reports the pending [holds](#update-holds) of the
copy it runs from, a read of its files that runs no `claude` command. No flag
sets it, and when the configuration does not load, the shipped default applies.

A check that installs holds the [run lock](#the-run-lock), so a manual run and a
check never install at once. The loop's check that finds the lock held does not
wait: it is skipped, and the loop tries again after its next iteration.

### The `--update-check` mode

```bash
bun plugins/autonomous/src/run.ts --update-check --apply
```

It runs one check and prints its outcome line, then `root:` and a directory:
the installed copy's when the check read a different installed version, a
failed check included, otherwise the one the runner runs from. It exits with 0
whatever the outcome, and with 1 for a usage error. With `--apply`, when another
process holds the run lock, as the loop does during an iteration, it waits for
the lock, looking every 250 ms for up to 8 minutes, and is skipped only when the
lock is still held then. The whole mode ends within 9 minutes, inside the Bash
tool's 10-minute limit: each `claude` call gets what is left of them as its
timeout, at most 2 minutes, and with less than 30 s left it does not install;
the check fails with `update check failed: plugin update: not run: too little
time left before the check's deadline` and shows the pending holds of its root.
It combines only with
`--apply`, `--json` and `--accept-hold`, and `--accept-hold` needs `--apply`.

```text
autonomous 2.8.0 installed (this session runs 2.7.0) · /reload-plugins to load it here
root: /home/user/.claude/plugins/cache/daily-agentic-task-force/autonomous/2.8.0
```

With `--json` it prints one document, `schema: "autonomous.update.v1"`. It holds
the running version and directory, the installed version and directory (null
when none was read), the outcome, the pending holds, the outcome line, `root`
and, when a hold is pending, its `question` (see [Update holds](#update-holds)),
whatever the outcome: an `off`, `skipped` or `failed` check carries the
pending holds of the copy at its `root`.

### At the start of a run

`/autonomous:run`, in its pipeline mode and with `--task`, runs one check
before its steps, with `--apply` when the run has it. Its steps run on the copy
the run started from, whatever the check finds. The report carries the outcome as
`update`: the running and installed versions, the holds and the outcome line, or
null when no check ran and no hold is pending. The text report shows the outcome
line unless the version that runs is current. A pending hold shows its line and
the run asks nothing about it. An off, skipped or failed check with a pending
hold also carries `held`, `autonomous <version> waits for you: <reasons>` for
the copy at its root, shown before its own line.

The check runs in no other mode: not in answer, discard, bootstrap-labels,
triage-questions, triage-push, transition, persist, pull-request, log or publish mode, and not
in an iteration of the loop, which runs its own between iterations. A dry
`/autonomous:loop` shows `update available` in its report when the marketplace
offers another version.

## The loop

The loop repeats iterations at a fixed interval. An iteration runs the steps of
a run without a supplied task, in the same order and under the same rules, with
the [slot limits](#slots-and-the-capacity-step) enforced and no handoff. It
launches at most one session. The loop is the only thing the limits bind. A
[task loop](#the-task-loop), which advances one task, is not bound by them.

### Starting it

From an agent session:

```text
/autonomous:loop --apply
```

Before anything else, the command runs `--update-check --apply` once and shows
its line (see [The update check](#the-update-check)). It starts the loop's
process from the directory printed after `root:`, so the loop begins on the
installed version, while the questions and the waits for notices run from the
session's own copy. When the mode does not finish within the command's time
limit, the command says so and starts the loop from the session's own copy.
The loop's process runs no iteration from a copy that declares a pending
[update hold](#update-holds): it prints the held line and
`loop not started: run /autonomous:loop --apply to answer its hold`, and exits
with 3, so running the command again asks the hold. A
dry `/autonomous:loop` skips this step: it runs no `--update-check`. Its
iteration's report still checks, without installing.

A pending [update hold](#update-holds) is asked first, before the questions of
the marked tasks: `Use <version>` accepts it and the start goes on from the
root the acceptance prints, and `Later`, any other answer or no way to ask ends
the command without starting a loop.

Then the command asks the questions of the marked tasks (see
[Questions before the loop starts](#questions-before-the-loop-starts)). Then it
starts the loop as a background task, waits for its notices in the
background and shows each one verbatim. Once the loop has started it shows
nothing else and says nothing while no notice arrives. A notice arrives for
every iteration, whatever its outcome. The one thing the command does besides
show notices is answer a restart line (see
[Updating and restarting](#updating-and-restarting)).

From a shell:

```bash
bun plugins/autonomous/src/run.ts --loop --apply
```

The loop prints every notice to standard output, and a step line as each step
of every iteration starts (see [Start and step lines](#start-and-step-lines)). It exits with 0 when stopped, 1 on
a runner error, and 3 when another loop is alive or the copy it runs from
declares a pending update hold; the message on standard error names that loop
or the hold. Only one loop runs per state directory; [task loops](#the-task-loop) run beside it. A manual
`/autonomous:run` may run between two iterations. An iteration that starts
while a manual run holds the run lock [waits for it](#the-run-lock), and is
`not-evaluable` only when it is still held after 5 minutes.

**The loop outlives the session.** A loop started from an agent session is a
background task of that session, and it keeps running after the session is
closed, on the version it started from until it is restarted (see
[Updating and restarting](#updating-and-restarting)). No agent then receives its notices, so stop it on purpose with
`/autonomous:loop-stop` (see [Stopping it](#stopping-it)) or wait for its notices again from a new session
with `--notices <n>`: the notices stay on disk.

`--interval <minutes>` replaces `runner.intervalMinutes` (10 by default), the
wait between the end of one iteration and the start of the next. `--grills` and
`--parallel` replace the slot limits for that loop.

### Questions before the loop starts

With `--apply`, `/autonomous:loop` runs
`/autonomous:run --triage-questions --json` once before it starts the loop and
takes the report's full list of questions, not only its handoff. It asks them
with the question tool in the list's order, in rounds of at most 4, passing each
question as `/autonomous:run` does (see [The round](#the-round)). After each
round it applies that round's answers in answer mode, shows its output and asks
the next round. It composes nothing: every question comes from the report.

When the report's `skipped` list is not empty, the command shows it before the
first round: it names each source left out and why (see [Beads sync around the
triage phase](#beads-sync-around-the-triage-phase)). When the asking ends, the
command runs `/autonomous:run --apply --triage-push --json` once, whatever
happened in the rounds, a round answered `Later` included. It shows the output
and starts the loop whatever the exit code. It runs no triage push when
`--triage-questions` exited with code 3 or timed out. When the Bash tool stops
the triage push at its timeout, the command says in one line that the answers
may be only on this machine, never runs it again, and starts the loop.

It starts the loop when no question is left, or as soon as every question of a
round is answered `Later`: nothing is written for that round and the remaining
questions are not asked. A question answered `Later` is not asked again in the
same start, because the list is read once. When `--triage-questions` exits with
code 3, the command shows its reason in a code block and starts the loop without
asking. When it does not finish within the command's ten minutes, the command
says so in one line and starts the loop without asking: the mode reads the
description of each marked Linear task one by one, so a long queue of marks takes
longer, and the questions wait for the next start.

The loop's process asks nothing. A loop started from a shell starts without the
rounds and without the update check, and the dry iteration does not run `--triage-questions`.

### The dry iteration

Without `--apply`, `--loop` runs exactly one iteration that writes nothing,
prints its report as a run does, and exits with the code of its outcome (see
[Exit codes](#exit-codes)). It takes no loop lock and writes no log or notice.
It waits for the [run lock](#the-run-lock) like a run started by hand, with its
deadline after a wait.

```bash
bun plugins/autonomous/src/run.ts --loop
```

### What keeps it going

An iteration ending in `advance`, `wait` or `not-evaluable` does not stop the
loop: an exhausted quota, an unreachable tracker, full slots or a run lock still
held after the wait all end in the next iteration after the interval. The loop
stops only on a runner error or when its process is asked to stop. A failed
[Beads pull](#the-beads-pull-step) does not stop it either.

An iteration never waits for an answer. When `label-triage` leaves a scope or
autonomy group for the human, the iteration marks the task `triage-me` and
leaves it: a marked task is not judged again and is never selected, so the same
doubt costs one judgement (see [Marking](#marking-the-tasks-left-for-the-human)). The
questions of marked tasks wait for the next `/autonomous:loop --apply` or
`/autonomous:run --triage-questions`.

### Updating and restarting

The loop runs from the plugin version that was installed when it started, so a
new version reaches it only through a restart
([ADR 0010](docs/adr/0010-the-relaying-session-restarts-the-loop.md)). The loop
runs an [update check](#the-update-check) with `--apply` after an iteration and
before its wait: after the first iteration of the loop, then once
`runner.updateCheckMinutes` minutes have passed since the last check. It never
runs one during an iteration. With `runner.updateCheckMinutes` at `0` it runs
none. Its lines join the iteration's record, after the iteration's own lines. A
check that finds the run lock held is skipped and tried again after the next
iteration. When [hosts](#the-host-inventory) are listed, the loop makes the host
inventory after each check, and its lines join that record after the check's.

When the check finds an installed version other than the one the loop runs, and
no hold, the loop records a restart line and keeps iterating on its own version:

```text
11:00 ↻ update 2.7.0 → 2.8.0: restarting the loop · /reload-plugins to load it here
```

With a pending [update hold](#update-holds) it records a held line instead, and
nothing restarts the loop:

```text
11:00 ⚠ update 2.7.0 → 2.8.0 waits for you: <reasons> · /autonomous:loop-restart when ready
```

A skipped or failed check with a pending hold records
`⚠ autonomous <version> waits for you: <reasons>`, for the copy at its root, in
the same form.

Either line records again only when the installed version changes, or 24 hours
after it was last recorded. Both are own lines, after the iteration's summary and
detail lines, in the same record. `/autonomous:loop` and
`/autonomous:loop-restart` recognise a restart line as a line whose text after
its time starts with `↻ update` and holds `: restarting the loop`. After
showing a batch with one, they run
`/autonomous:loop-restart --no-handoff --next <m>`, with the count that batch
printed, instead of waiting again; when it restarts nothing, it goes on relaying
the same loop. A held line starts no restart: the command shows it and
waits again.

A check that fails is recorded in `loop.log` every time. Only a failure that is
the loop's first check, or that follows a check that did not fail, records the
detail line `⚠ update check failed: <reason>`, indented by two spaces; the loop keeps iterating on its
version. A loop that does not run from an installed copy, such as one started
from a checkout or with `--plugin-dir`, is never updated or restarted. Its first
check records the detail line `↻ update check skipped: <reason>`, indented the same, once, and the
later ones record nothing.

**The loop stops before its files go.** Claude Code removes a replaced version's
files 14 days after it marks them. A loop whose own directory was replaced 13
days ago stops when its iteration ends, as a stop request does, whether update
checks are on or off. A wait that would pass that point ends there, however long
the interval, and the loop records:

```text
11:02 ■ loop stopped: autonomous 2.7.0 was replaced 13 days ago and its files are removed tomorrow; run /autonomous:loop --apply
```

The replacement time is the mark Claude Code left on the loop's directory, or,
without it, the first check that found another version, unless a later
check found the loop's own version installed again. Without the mark that date
is only the loop's own sighting, so the line is hedged:

```text
11:02 ■ loop stopped: autonomous 2.7.0 may have been replaced 13 days ago, so its files may be removed soon; run /autonomous:loop --apply
```

A loop nobody restarts therefore ends with a stop line that says why, not with a runner error.

### Dispatch

With [`hosts`](#optional-blocks) listed, the loop can launch a stage on another
machine. It still selects one task per iteration and launches at most one
session. Dispatch then decides, in code, which machine runs it: the loop's own or
a listed host. Any stage and any autonomy can go to a host.

Run one loop per group of machines. A listed host that runs a loop of its own is
not supported: it is busy much of the time, and its loop can launch the next stage
of a dispatched task itself.

**Which machines can take a task.** One can when all of these hold:

- it is the loop's own, or it is in the [inventory](#the-host-inventory) and
  answered in this iteration;
- its [quota gate](#the-quota-gate) advances;
- its machine scope is `work`, or the task is `personal`;
- exactly one repository under its workspace root matches the task;
- the task has no host yet, or this is its host;
- for a task from Beads on another machine, Beads is in step there.

**Beads in step.** It is when the host's `status` answer of this iteration says
so, the Beads database of the loop's machine has a remote and the last push of
that machine, if any, did not fail. Otherwise the host takes no Beads task and
the report gives the reason; it can still take the tasks of other sources. The
loop's machine pushes before such a launch (see [Beads sync around dispatched
work](#beads-sync-around-dispatched-work)). When the host not in step is the
task's own and is in with quota, the task is excluded as no host, unless an
exclusion that comes first applies; when that is because another run holds its
run lock, it is excluded as its host is out, as for any source.

**The order.** Among the machines that can take the task, the one with the fewest
open attempts of this loop runs it. On a tie, the loop's machine does, and
otherwise the first in the order of `hosts`. An attempt that a run without
`--task` launched is not one of this loop's, though it occupies a slot. One
launched before the version that records this still counts as the loop's until it
ends or is discarded.

**The task's host.** A task's later stages run on the machine that holds its
latest attempt, because each stage reads what the one before left there. The
loop's machine can be that host too. An attempt whose session was never created
does not count, and neither does one a person launched by hand on a host, which
the loop does not know. While the task's host is out, does not answer, has no
quota or is no longer listed, the task waits for it, excluded as **its host is
out**, and the loop goes on with other tasks. A task whose host never comes back
keeps waiting: moving a task to another machine is not possible yet, and
discarding its attempt does not free it. A person does its later stages by hand.

**Scopes.** An iteration accepts each scope that some machine that is in can run,
the loop's own included. So a loop on a `personal` machine selects `work` tasks
while a `work` host is in. The loop machine's own scope is the first scope tier and
the other scope the second. A `work` task is never launched on a `personal`
machine.

**The step.** `dispatch` runs between `select` and `launch`. Its report names the
chosen machine and why, and each other one with why it was not chosen. It writes
nothing and calls no host. When it does not advance, `launch` does not run and
[`label-triage`](#the-label-triage-step) still does. With no host listed it does
not run or appear anywhere. For example, for a task with no host:

```text
[dispatch] advance (code)
  task   linear:DOT-9
  host   studio
  not chosen:
    - this machine can take it, with 2 open attempts of this loop
    - laptop is out: not logged in
  reasons:
    - linear:DOT-9 goes to studio because it has the fewest open attempts of this loop, 1
```

A host listed after the last inventory takes no task until the next one, and is
named as `laptop is out: not in the inventory yet`. When that is so of every listed
host, the task stays on the loop's machine, `because no inventory has the listed
hosts yet`. In a dry iteration the step chooses nothing and says `the other hosts
are asked only with --apply`; the `launch` step then reports what this machine would
launch.

**What dispatches.** Only an iteration of the loop with `--apply`. A run, a
[named launch](#the-supplied-task), a [task loop](#the-task-loop) and a dry
iteration launch nothing on another host.

#### Launching on a host

The host does the launch. It makes every check of [the `launch`
step](#the-launch-step) and prepares the workspace, with its own configuration,
workspace root, state directory and Claude account. The loop's machine gets no
record or worktree. It keeps only a pointer: which host, which task and stage,
and the attempt once known.

| The host answers                                                                                                                           | What follows                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| It launched                                                                                                                                | The loop follows the attempt from then on. A warning of that launch, such as a [`by-autonomous`](#the-by-autonomous-label) or a [pull request label](#the-pull-request-labels) it could not add, is in the report with the host's name |
| It waits: a check about the task failed                                                                                                    | `launch` is `wait` with the host and the reason. After an unmet prerequisite, that host does not take the task at that stage until the next inventory; when no other can, the task is stuck, excluded as prerequisites                 |
| It is busy: another run holds its [run lock](#the-run-lock)                                                                                | `launch` is `wait`. The host stays in                                                                                                                                                                                                  |
| It failed: its configuration, a missing repository, its workspace, its tracker access or its session manager. Or it gave no answer in time | `launch` is `not-evaluable` with the host and the reason. The host is out as `launch failed` until the next inventory                                                                                                                  |

For a Beads task, a host that cannot pull before it reads the task writes
nothing and answers that it waits: `launch` is `wait` with that reason and the
host stays in. A host that answers that a Beads task is not open there, or is in
another stage, after the push here and the pull there, reads it differently: it
does not take that task at that stage until the next inventory. While no other
machine can, and unless an exclusion that comes first applies, the task is
excluded as no host, with that answer, and is not stuck.

A launch that failed or whose answer was lost may have started a session all the
same. Its pointer stays open, and holds the task and a slot, until the host says
which attempt it made or that it made none. So no task gets a second session.
Whatever the host answers, the iteration launches nothing else.

#### Attempts on a host

Each iteration asks the hosts how they are and what became of the loop's
attempts there, with one `status` call per host, and a `push` call follows it
when the host says it has [Beads writes to
push](#beads-sync-around-dispatched-work). It asks each host that is in, each
one that is out only for `no quota`, and each one that holds an open attempt of
the loop, even if it is out or no longer listed. The calls run at the same time.

The host finalises, retains and cleans up the attempts the loop asks about, as
[`reconcile`](#the-reconcile-step) does here, and leaves its own attempts alone. A
run of a person on that host can finalise them too, and the loop still tells it.

A host that does not answer, or whose answer cannot be read, keeps its attempts.
They stay open and keep their slots, every report names them with the host and the
reason, and each iteration asks again.

From the loop's machine a person can [discard](#discard-mode) an attempt on a host
and [move its task on](#transition-mode). The other modes that take an attempt id
run on the machine that holds it. Elsewhere they change nothing and exit with 3
and `attempt <id> is on <host>`.

#### Requests to a host

The loop's machine asks a host by running `--host-request` there, through
[the host contract](#reaching-a-host). Each request has a time limit:

| Request      | Limit  | What it asks                                                                                                                                  |
| ------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`     | 120 s  | Pull Beads, then the host's scope, quota and repositories, the loop's attempts there, and what holds back the tasks it has no open attempt of |
| `launch`     | 10 min | Launch a stage for a task; for a Beads task, pull Beads first                                                                                 |
| `compare`    | 330 s  | [Compare the candidates](#the-comparison) when the loop's machine has no quota                                                                |
| `discard`    | 3 min  | Discard an attempt                                                                                                                            |
| `transition` | 5 min  | Move a task on, or apply the answer to its question                                                                                           |
| `push`       | 5 min  | Push what the host wrote to Beads                                                                                                             |

Only an iteration of the loop with `--apply` sends `status`, `launch` and
`compare`. A `push` only follows an answer of the same host that says it has
Beads writes to push, in such an iteration or in a run that sent a `discard` or
a `transition`. A dry iteration and a run name the open attempts on other hosts
from the pointers, and say that the hosts were not asked. A host that does not
answer `status` in time counts as unreachable for that iteration only. One that
answers nothing the loop can use is out for that iteration as `cannot be read`,
with the reason.

`status`, `launch` and `discard` take the host's [run lock](#the-run-lock). When
another run holds it, they do not wait for it: `status` still answers, changing
nothing, and the other two do nothing and answer that the host is busy. `push`
takes no lock.

The exchange is `autonomous.host-request.v2` and `autonomous.host-answer.v2`.
Hosts and loop must run the same version: until the loop restarts, an updated
host is out as [`version unreadable`](#how-long-a-host-stays-out).

### The host inventory

The loop keeps a list of which hosts can take work now. A host is a machine that
Rex reaches, named by its label in [`hosts`](#optional-blocks). The loop's own
machine is the local host: it is implicit and never listed. When a label is that
machine all the same, nothing is launched through it: its inventory line may
still say `in`, and the [`dispatch`](#dispatch) report says
`me is this machine, which is never listed`.
[Dispatch](#dispatch) launches only on hosts that are in.

With no `hosts` block, or `[]`, the loop makes no inventory and records no
inventory line. It calls no host either, unless a host taken off the list still
holds an open attempt.

#### What a host needs

The loop prepares no host. It installs no tool, adds no marketplace, installs
the plugin nowhere it is missing and never logs in to Claude. A listed host
needs:

- Rex reachable from the loop's machine, by its label;
- the plugin installed at user scope, from the same marketplace as the loop's
  own install;
- `bun`, `chezmoi` and the [`openusage`](https://github.com/robinebers/openusage)
  CLI;
- a Claude login.

That puts a host in. To be launched on, it also needs:

- its own [configuration file](#configuration), with the task's source enabled
  and, for a GitHub task, its repository in `sources.github.repos`, written as
  the loop's machine writes it, upper and lower case included;
- `wt`, `gh`, `git`, `openspec` and the tools of the trackers it enables, each
  logged in where it has a login;
- its session manager ready, as [Requirements](#requirements) says, with the
  workspace root and each repository [trusted](#trust-of-the-workspace);
- the task's repository cloned directly under its `workspace.root`;
- for a Beads task, `bd`, a Beads database with the same remote as the loop's
  machine, and credentials to push to it;
- the right active `gh` account, when it has several.

The inventory does not check this second list. A repository counts as there when it
is cloned: nobody checks that the active `gh` account can read it.

The loop's commands run in an interactive shell on the host, as in a terminal the
person opens there in Rex, so they find the same tools. A startup file that asks
for input or ends the shell makes every command fail, and the host is out. Each
command also adds `~/.bun/bin` to the `PATH` first and `~/.local/bin` last.

#### When it runs

The loop's process makes the inventory when it starts, before the first step
of its first iteration, and after each [update check](#updating-and-restarting)
between iterations, after that check's lines. It never makes it during an
iteration or per task. A dry `/autonomous:loop` (without `--apply`), a
[task loop](#the-task-loop) and every mode of `/autonomous:run` make none. With
`runner.updateCheckMinutes` at `0` the loop makes it only when it starts. A
stop request during an inventory ends it without waiting for the hosts, and the
loop records none of its lines.

The first update check runs after the first iteration, so a loop with hosts
makes two inventories within minutes of its start. The second finds every host
already on the target version and only reads them.

The inventory probes every listed host at once, so it takes about as long as
its slowest host, not the sum. Each host's probe ends within 5 minutes: when its
limit passes, the step it was on fails and gives the host's reason.

#### Reaching a host

The loop reaches a host only through its own host contract, separate from the
[session manager](#session-managers). It offers three operations on a host named
by its Rex label, each with a time limit: run a command and read its exit code
and output, copy a file to the host, and copy a file from it. It addresses the
host as `rex -S <label>`.

Each command runs in a Rex terminal block that is in no window, in a temporary
Rex session created for that call and labelled
`⌂ autonomous · desde <the loop's machine>`. The loop removes the session with
`rex kill` when the call ends, whatever the result, so none of these temporary
sessions stays on a host. No window of any Rex session on the host gains a
block. The command's exit code, standard output and standard error go to files
that the loop copies back; it never reads the terminal's screen. Those files are
under `~/.cache/autonomous-hosts/` in the host's home directory and are removed
after each call. A call that does not end within its limit fails with a reason
that names the host, the operation and the limit.

#### The target version

The inventory brings every listed host to the target version:

| When                                                            | Target                                                           |
| --------------------------------------------------------------- | ---------------------------------------------------------------- |
| The loop starts                                                 | The version of the copy the loop runs                            |
| After a check that reports `current` or `installed`             | The version the check reports as installed on the loop's machine |
| After a check that reports `held`, `skipped`, `failed` or `off` | The version of the copy the loop runs                            |

A release that waits for an [update hold](#update-holds) never reaches a host,
and a released one reaches the hosts at the check that installs it on the loop's
machine. The loop keeps running its own version until it restarts, so a host
that is already on a newer version may answer with a status the loop cannot read
(see below). Holds are never asked or recorded for a host, and a host's own
accepted holds are neither read nor changed.

To bring a host to the target, the inventory reads the host's user-scope install
of the plugin from the marketplace of the loop's own install. When its version
is the target, it installs nothing. Otherwise it refreshes the marketplace on
the host and runs `claude plugin update` at user scope, never with `-y` or
`--accept-command`, only when the refreshed marketplace offers the target
version. `claude plugin update` cannot name a version, so a marketplace that
offers another one leaves the host out. A loop that does not run from an
installed copy, such as one started from a checkout, installs nothing on any
host: a host passes only when it already has the target version installed, from
any marketplace.

#### Testing a branch

`AUTONOMOUS_HOST_RUNNER` is for testing a branch before its release. Set it in
the loop's environment to a path on the hosts, where `~` is the host's home
directory, such as `~/src/autonomous/plugins/autonomous/src/run.ts`. Each host
must have a checkout of the branch at that path. The inventory then installs
nothing on any host, passes every host's install check and runs `--host-status`
from that file on each host. Every [request](#requests-to-a-host) runs from that
file too; for `--discard`, `--transition` and the answer to its question, set the
variable in the environment of that run. The inventory's line says the hosts run from that path.
A host with no file there is out with `version unreadable`. The shipped commands
never set the variable.

#### The reasons a host is left out

A host goes through these checks in this order and stops at the first that
fails. That failure is the host's one reason:

| Reason                  | The check that failed                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `unreachable`           | Rex cannot reach the host, or its Rex server does not answer                                                |
| `plugin install failed` | The plugin could not be brought to the target version (see above)                                           |
| `version unreadable`    | The host's status command failed, printed no valid object, or answered with a schema the loop does not read |
| `not logged in`         | The host's Claude login has no email address                                                                |
| `scope unreadable`      | The host's machine scope cannot be read, so no task could be dispatched to it safely                        |
| `no quota`              | The host's quota gate does not advance: `wait`, or `not-evaluable`, with the gate's reason                  |

Between inventories, a launch that fails on a host puts it out too, as
`launch failed`. No check gives that reason, and the inventory's lines never show
it: the reports of `select` and `dispatch` do, as in
`studio is out: launch failed: <reason>`. In the same reports, a host listed since
the last inventory is out as `not in the inventory yet`. A host that is out gets no
launch, but the loop still follows the [attempts it holds](#attempts-on-a-host).

A host that passes every check is in, with its version, its scope and its
account. A host that is out carries one reason and its detail as one plain line.
An `unreachable` host's detail is Rex's own message.

#### How long a host stays out

A host that is out stays out until the next inventory, which probes it again.
With `runner.updateCheckMinutes` at `0` that is the loop's next start. Two cases
differ:

- **`no quota`** ends sooner: the host is in again once an iteration finds that its
  quota gate advances.
- **A schema that is not read** lasts longer: a host whose status or request answer
  carries a schema the loop does not read, such as `autonomous.host-status.v2` from
  a release newer than the loop's, or that does not read the loop's requests. It
  stays out until the loop's process ends. Later inventories do not probe it and
  report it again as `version unreadable`; a restarted loop probes it again. A
  failed status command is not that case: the next inventory probes it again.

A host that is in can still be passed over for one iteration, when it does not
answer, its answer cannot be read or its quota is spent.

The inventory, a host's `launch failed` and the unmet prerequisites it answered
live only in the memory of the loop's process. Nothing of it is written to the state directory or to a tracker,
and a restarted loop makes it again at its start.

#### Inventory lines

After each inventory the loop records one line, then one detail line per listed
host in the order of `hosts`, indented by two spaces. A host that is in has
`⌂`; a host that is out has `⚠`:

```text
10:37 ▷ loop started · host inventory running
10:38 ⌂ hosts: 1 of 2 in
  ⌂ studio in · autonomous 3.9.0 · work · person@example.com
  ⚠ laptop out: unreachable: <Rex's message>
10:38 ⋯ reconcile · 0 open attempts
```

The time of these lines is when the inventory ended. At the start they are a
record of their own after the start line. After an update check they join that
iteration's record, after the check's lines. They also go to the loop's standard
output and to `loop.log`, as every notice does. When the hosts run from
`AUTONOMOUS_HOST_RUNNER`, the first line ends with `· running from <path>`. A detail longer than 160 characters, such as a usage text or a Rex error, is
cut there and ends with `…`; the JSON form of `loop.log` keeps it whole.

#### The host status mode

```bash
bun plugins/autonomous/src/run.ts --host-status
```

It prints one JSON object that a machine reports about itself, and exits with 0
whatever the login, scope and quota it reports. The inventory runs it on each
host, from the target copy there. It combines with no other flag.

```json
{
    "schema": "autonomous.host-status.v1",
    "version": "3.9.0",
    "login": { "ok": true, "email": "person@example.com" },
    "scope": { "ok": true, "scope": "work" },
    "quota": { "outcome": "advance", "reason": "" }
}
```

- `version` is the plugin version of the copy that runs.
- `login` is the Claude login as the [quota gate](#the-active-account) reads it:
  `{ "ok": true, "email": … }`, or `{ "ok": false, "reason": … }`.
- `scope` is the machine scope as `select` reads it from `chezmoi data`
  (`personal` or `work`), or `{ "ok": false, "reason": … }`.
- `quota` is the [quota gate's](#the-quota-gate) outcome for the active account
  (`advance`, `wait` or `not-evaluable`) with its first reason.

The mode takes no run lock, runs no update check, reads no tracker and writes
nothing to the state directory, so a person's own run on the host never blocks
it. The loop reads the object strictly: any other `schema` is `version
unreadable`.

### Notices

Every iteration records one summary line, whatever its outcome, and the
detail lines of what it did, indented by two spaces. Only an iteration whose
wait for the run lock a stop ended records none. Besides these, the loop
records a start line when it starts, a step line for each step of its first
iteration (see [Start and step lines](#start-and-step-lines)) and a
[waiting line](#the-waiting-line). The summary line
is:

```text
<time> <symbol> <what happened> · next <time>
```

The first time is when the iteration ended and the last is when the next one
is due. What happened is one of:

- a launch: `launched <autonomy><emoji> <stage> <source>:<id>`, with the task's
  autonomy emoji right before the emoji the stage declares, no 🦾 or 📡 mark (see
  [Sessions and workspaces](#sessions-and-workspaces)), and `on <host>` after
  the task when another host runs it;
- nothing launched: `nothing to launch: <step>: <first reason>`, naming the
  first step that waited;
- not evaluable: `not evaluable: <step>: <first reason>`, or
  `not evaluable: <reason>` when the run lock was still held after the wait.

`label-triage` runs after `select`, `dispatch` and `launch`, so it does not
replace what happened before it: after a launch the line still says `launched`,
and after one of those steps that did not advance it says what that step left,
its reason or the full slots.

When the selection excluded tasks as scope not accepted on this machine, the
line carries `· <n> scope not accepted`, and when it set candidates aside as
lower scope tier, `· <n> lower scope tier`, in that order, before `need you`.
A count of 0 is left out. These counts raise no `⚠` notice and no detail line,
and are not counted in `need you`.

When the selection found stuck tasks of an accepted scope (see
[The `select` step](#the-select-step)), the line carries `· <n> need you`
before `next`, counting all of them, told or not. With none, or when selection
did not run, it carries no count.

After the summary line come the detail lines: the lines of the attempts, attempt
by attempt, then the `triage-me` line, then the stuck tasks, then the no-loop
line, then the hosts that stopped answering or answer again, then the attempts a
host keeps failing to reconcile, then the
[Beads pushes](#beads-sync-around-dispatched-work) of the hosts and then that of
this machine, then the [Beads pull](#the-beads-pull-step):

- an iteration finalises an attempt: `✔ <source>:<task> <stage> → <stage now>`,
  where the last part is the stage label the task now carries, or `closed`. A line
  about an attempt on another host, finalised or retained, names the host, as in
  `✔ linear:DOT-9 implement → verify on studio`. When the host had already
  finalised it, as after a run of a person there, the line says `completed` in place of the arrow and the label, as in
  `✔ linear:DOT-9 implement completed on studio`;
- an iteration newly retains an attempt: `⚠ retained <attempt>: <reason>`,
  with `on <host>` after the attempt when it is on another host.
  A QA attempt's line, finalised or retained, ends with `·` and what it left
  out (see [The QA skip](#the-qa-skip));
- an iteration adds `triage-me` to one or more tasks:
  `⚠ triage-me +<n>: <task>, <task>`, naming how many and at most five of
  them, and ending with `…` when there are more. A task that already carried
  `triage-me` produces no line;
- an iteration excludes a stuck task of an accepted scope that the loop has not
  yet told with that reason: `⚠ stuck <source>:<id>: <reason>`. A `work` machine
  accepts `work` and `personal`, a `personal` machine only `personal`, and an
  iteration with hosts listed also what [its hosts](#dispatch) can run. A stuck
  task of a scope that is not accepted produces no line, though the report still
  lists it as stuck and `loop.stuck` records it. One retained on another host is
  told and counted all the same. A task and reason are told once per loop. At most five are recorded per iteration, followed by
  `⚠ stuck +<n> more: see loop.log` when there are more; `loop.log` has the full
  report. The five are the ones a person can release soonest: tasks stuck for a
  retained attempt, for prerequisites or for unreadable prerequisites first,
  then for repository prerequisites, then for repository;
- the first iteration of a loop whose select step read the tasks of every
  enabled source names the open tasks that carry `no-loop`, of every scope,
  after its other detail lines: `⏭ no-loop <n>: <task>, <task>`, naming how
  many and the first five in the order of the report, and ending with `…` when
  there are more. No later iteration of that loop records it, and a new loop
  records it again. With no such task, no line is recorded. The line is not
  counted in `need you`: a person chose to leave those tasks out.

A host with open attempts of the loop gets one detail line when it stops
answering and one when it answers again, and none in between. The first is
`⌂ <host> unreachable: <reason> · its 2 attempts keep their slots`, or
`⌂ <host> cannot be read: …` when it answered nothing the loop can use. The second
is `⌂ <host> answers again`.

A host that answers but cannot reconcile an open attempt of the loop, or cannot
remove the session or `taken` of one it completed, gets one detail line in the
second iteration in a row that fails either way:
`⚠ cannot reconcile <attempt> on <host>: <reason> · it keeps its slot`. It is told
once, even if the reason changes, and again only after an iteration in which the
host reconciled the attempt, followed by two more that fail. An iteration in which
the host does not answer, or reconciles nothing because another run holds its run
lock, neither counts as a failed one nor ends the row. A new loop process counts
from zero. The attempt is not stuck, and `need you` does not count it.

An iteration records one line about the [Beads pull](#the-beads-pull-step) when
it starts to fail, and one when it no longer fails, with none in between:

```text
⚠ Beads: the pull failed: <error> · no Beads task is launched until a pull works
⚠ Beads: a conflict is unresolved: <error> · no Beads task is launched until a person resolves it
✔ Beads: the pull no longer fails · its tasks can be launched again
```

A check for conflicts that cannot be made is told as a failed pull, since it
found no conflict. A conflict that follows another failure is told once more;
another failure that follows a conflict is not. The line cuts the error to 160
characters, and `loop.log` has it whole. An iteration without the `beads-pull`
step records none of these lines and changes nothing about the next one. A new
loop process tells a failure again, and a [task loop](#the-task-loop) records
these lines in its own notices.

An iteration also records one line when the [Beads
push](#beads-sync-around-dispatched-work) of a host, or of the loop's own
machine, starts to fail, and one when it works again, with none in between:

```text
⚠ <host> cannot push Beads: <reason> · the loop does not see its changes yet
⌂ <host> pushes Beads again
⚠ this machine cannot push Beads: <reason> · Beads tasks stay on it
⌂ this machine pushes Beads again
```

A session that waits for the person produces no line. The summary line and the
detail lines of an iteration are recorded in one write, the summary line first;
each start or step line is recorded in its own write.
The lines of an update check join that write, after the others, and an
inventory's lines after the check's (see
[Updating and restarting](#updating-and-restarting) and
[Inventory lines](#inventory-lines)).

When the loop stops it records one line, with no next time:
`<time> ■ loop stopped: received SIGINT`, `<time> ■ loop stopped: received SIGTERM`
or `<time> ■ loop stopped: runner error: <message>`. A [task loop](#the-task-loop)
that ends by itself records `<time> ■ loop stopped: <source>:<id> <why>`.

| Symbol | Line                                                                                                                |
| ------ | ------------------------------------------------------------------------------------------------------------------- |
| `▶`    | A launch                                                                                                            |
| `⏸`    | Nothing to launch                                                                                                   |
| `✖`    | Not evaluable                                                                                                       |
| `✔`    | An attempt finalised, or a Beads pull working again                                                                 |
| `⚠`    | Something that needs a person                                                                                       |
| `■`    | The loop stopped                                                                                                    |
| `↻`    | An update check the person need not act on: a restart line, or a skipped check                                      |
| `⏭`    | The tasks that carry `no-loop`                                                                                      |
| `⌂`    | The host inventory, a host that is in it, one that stops answering or answers again, and a Beads push working again |
| `▷`    | The loop started                                                                                                    |
| `⋯`    | A step of the first iteration started, or a wait for the run lock                                                   |

Every time is the hour and minute in the user's locale and time zone, in the
locale's short format. The locale is the first of `LC_ALL`, `LC_TIME` and
`LANG` that is set and valid, because the runtime ignores them; `C` and `POSIX`
are skipped, and with none the runtime's default is used. The zone is the
process's. Lines carry no colour and no other terminal control sequence. For
example, with locale `es-ES`:

```text
10:37 ▷ loop started · first iteration running
10:37 ⋯ reconcile · 4 open attempts
10:37 ⋯ capacity
10:37 ⋯ quota-gate
10:37 ⋯ beads-pull
10:37 ⋯ select
10:37 ⋯ launch 📝 proposal beads:X-12
10:37 ⋯ label-triage
10:40 ▶ launched 🌴📝 proposal beads:X-12 · 1 need you · next 10:50
  ✔ linear:DOT-98 grill-me → proposal
  ⚠ stuck beads:X-7: repository prerequisites
  ⏭ no-loop 2: linear:DOT-142, beads:X-3
10:50 ⏸ nothing to launch: capacity: every kind of slot is full: grill slots 1/1, work slots 2/2, merge slots 2/2 · next 11:00
11:00 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · next 11:10
  ⚠ Beads: the pull failed: cannot reach the remote · no Beads task is launched until a pull works
11:10 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · next 11:20
  ✔ Beads: the pull no longer fails · its tasks can be launched again
11:12 ■ loop stopped: received SIGTERM
```

When `select` waits and excluded at least one task as no free slot, the line names
the full kinds, as `<kind> <occupied>/<limit>` in the order grill, work, merge,
and how many tasks wait for a slot, as on the `11:00` line. An iteration that
waits at `capacity` keeps its own line, as on the `10:50` line.

`--notices <n>` prints the notices recorded after the first `n`, then
`next: <m>` with the new count, and exits with 0. While there is none and a
loop is alive, it waits. With no live loop it first waits up to 10 seconds for
one to start, then prints what it has, or prints `loop stopped: not running`
and exits with 2. It takes no other flag but `--task <source>:<id>`, which
waits for the notices of that [task loop](#the-task-loop).

```bash
bun plugins/autonomous/src/run.ts --notices 0
```

### Start and step lines

The loop records a start line when it starts, before its first iteration:
`<time> ▷ loop started · first iteration running`. When hosts are listed it
reads `<time> ▷ loop started · host inventory running`, since the
[inventory](#the-host-inventory) runs before the first iteration, and its lines
follow before the first step line. A loop that does not get the loop lock
records none.

While the first iteration of the process runs, each step records a line when it
starts, in its own write, so the relay can show it while the step runs:
`<time> ⋯ <step>`. `reconcile` adds `· <n> open attempts` (`1 open attempt`),
the records that hold a task, those on other hosts included, only the task's own
in a task loop, and no count when the records cannot be read. `launch` adds
`<emoji> <stage> <source>:<id>` of the selected task, and `on <host>` when
dispatch chose another host. When the iteration has the
[`beads-pull`](#the-beads-pull-step) step, its line comes right after that of
`quota-gate`. With hosts listed, `dispatch` has its line between
those of `select` and `launch`. A task loop's `launch` names the task alone,
because the stage is known only once the step reads the task. Later iterations
record no step lines in the notices, and neither does an iteration that gets
no run lock, since it runs no step. A restart starts a new process, so its first
iteration records them again. The dry iteration (no `--apply`) and a manual run
print none.

The loop's standard output carries every notice, and a step line for each step
of every iteration. The same lines are in `loop.log`, where each step also has an
end line (see [Files](#files)). The relay reads the notices, never the standard
output.

### The waiting line

When an iteration of the loop or of a task loop has waited one minute for the
[run lock](#the-run-lock), it records one line, in its own write:

```text
16:07 ⋯ busy: run lock held by the loop since 16:05 · waiting until 16:11
```

It names the holder at that moment, when that holder took the lock and when the
wait runs out. A lock that names no holder is `another run (pid 1234)`, and one
with no readable owner is `another run`, with no `since`. An iteration records
at most one waiting line, also when the holder changes, and a shorter wait
records none. The line goes to the notices and the standard output, and to
`loop.log` in UTC or, with `--json`, as one object with `"event": "lock-wait"`,
`holder`, `since` and `until`. A run started by hand and a discard wait in
silence.

### Files

In the state directory (`$AUTONOMOUS_STATE`, else `$XDG_STATE_HOME/autonomous`,
else `~/.local/state/autonomous`):

| File                  | Content                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `loop.lock`           | The loop's pid and start time, held from start to end                                                                                                                                                                                                                                                                                                                                                              |
| `loop.log`            | The start line; a start line and an end line for every step of every iteration, the end line with its outcome and duration, times in UTC; a waiting line; and the report of every iteration with its start time, as text or, with `--json`, JSON; the only full report                                                                                                                                             |
| `loop.log.1`          | The log of the previous loop; a new loop renames the log to it, so the log is bounded to two loops                                                                                                                                                                                                                                                                                                                 |
| `loop.notices`        | The notices of the current loop, one per line; emptied when a loop starts                                                                                                                                                                                                                                                                                                                                          |
| `loop.args.json`      | The arguments the live loop was started with and the plugin directory it runs from, as `{"args": [...], "root": "<directory>"}`: the flags after `--loop`, among `--apply`, `--force`, `--json`, `--grills`, `--parallel`, `--interval` and `--session-manager`. Written when the loop takes its lock, replacing an earlier loop's; read only by `--restart-loop`. A task loop also records `--task <source>:<id>` |
| `loop.stuck`          | Every stuck task the loop has met, of any scope, one line per task with its exclusion and reason, and the tasks whose prerequisites could not be read once (`unreadable-once`); only stuck ones of an accepted scope are told; emptied when a loop starts                                                                                                                                                          |
| `beads-unpushed.json` | The token of this machine's last [Beads write to push](#beads-sync-around-dispatched-work), on a host or on the loop's machine; marked while the write may be running; it stays after the push                                                                                                                                                                                                                     |
| `beads-pushed.json`   | The token this machine's last push carried, unless its mark still counted; there are writes to push while the two tokens differ                                                                                                                                                                                                                                                                                    |

### Stopping it

From any session or shell:

```text
/autonomous:loop-stop
```

```bash
bun plugins/autonomous/src/run.ts --stop-loop
```

It needs no `--apply` and no configuration, and takes no lock. It sends the
loop's process one SIGTERM, then waits up to 10 seconds for the loop to end.

| Output                                                | Exit code | Meaning                                                             |
| ----------------------------------------------------- | --------- | ------------------------------------------------------------------- |
| `loop stopped`                                        | 0         | The loop ended within the wait                                      |
| `loop stopping: the iteration in progress ends first` | 0         | The loop is still in an iteration; it stops when the iteration ends |
| `loop stopped: not running`                           | 2         | No live loop; no signal was sent                                    |
| An error on standard error                            | 1         | The signal could not be sent, or the lock has no readable owner     |

A lock left by a process that no longer exists counts as no live loop and is
left in place; the next loop reclaims it. A lock with no readable owner is a
loop still writing its lock, or a damaged file. For a loop that is starting, run
the command again; a damaged lock is reclaimed by the next loop.

A stop during an iteration's [wait for the run lock](#the-run-lock) ends the
wait at once: the iteration runs no step and records no summary line, and the
loop records its stop line and exits with 0. This holds for a task loop too.

Stopping changes no session and no attempt. Launched sessions stay open, and
open attempts that occupy slots keep them until the next `/autonomous:run` or loop.
No host is told: sessions on other hosts keep running, and the next loop on this
machine follows them again. A restart does the same.

Do not repeat the command while the loop is stopping. After
`loop stopping: …` nothing more is needed: the loop ends when its iteration
does, and `<time> ■ loop stopped: received SIGTERM` in its notices confirms it. A second
signal kills the process and can cut a launch.

Underneath, the command sends SIGTERM to the pid in `loop.lock`; SIGINT does the
same. A stop sent to that pid during an iteration that holds the run lock is
honoured when the iteration ends, so a launch is never cut. A second identical
signal kills the process, and the next loop reclaims the stale lock.

Ctrl+C on a loop in the foreground of a shell is different: the shell sends
SIGINT to the commands of the launch too, so a launch in progress can be cut.
The next `reconcile` with `--apply` recovers that attempt (see "Recovery of a
pending attempt" in [The reconcile step](#the-reconcile-step)).

### Restarting it

From any session:

```text
/autonomous:loop-restart [--no-handoff] [--next <m>]
```

It stops the live loop between two iterations and starts it again from the
installed version, with the arguments the loop recorded in `loop.args.json`. A
flag given to the command replaces that flag's recorded value, and a restarted
loop always runs with `--apply`. A recorded `--session-manager` is kept unless
the command is given another. It never starts a loop when none is alive. The
command does these in order:

1. It runs `--update-check --apply --json` and shows its line. When the check
   carries a hold question and the command has no `--no-handoff`, it asks it
   as `/autonomous:loop --apply` does: `Use <version>` accepts the hold and goes
   on. `Later`, any other answer, no way to ask or `--no-handoff` ends the
   command and leaves the loop running.
2. It runs `--restart-loop` with the other flags and shows its output except the
   `start:` line. It waits for the loop to end until 9 minutes after it began,
   its own update check included. Any exit code other than 0 ends the command.
3. Unless given `--no-handoff`, it asks the questions of the marked tasks, now
   that the loop has ended, and runs the triage push when the asking ends (see
   [Questions before the loop starts](#questions-before-the-loop-starts)).
4. It runs the `start:` line's command as a background task and relays the
   notices as `/autonomous:loop --apply` does. When that process exits at once
   with 1 or 3, it shows its standard error in a code block and ends, without
   starting another version.

The relay passes `--next <m>`, the count of notices it has shown. With it, where
step 1 or 2 would end the command, the loop may still be alive, so the command
waits for its notices again with `--notices <m>` and relays them as before. It
accepts no hold and stops nothing for that.

`--restart-loop` is the runner's part:

```bash
bun plugins/autonomous/src/run.ts --restart-loop
```

With no live loop it prints `loop stopped: not running` and
`start one with /autonomous:loop --apply`, exits with 2 and runs no check. Otherwise it overlays the flags given on the recorded arguments, runs an
update check with `--apply` and prints its line. A pending hold stops it there.
Otherwise it sends the loop one SIGTERM, never a second, and waits up to 9
minutes for it to end: an iteration in progress, a launch included, completes
first. It then prints `loop stopped` and `start: <command>`, the command that
runs the step runner of the installed copy with `--loop` and the arguments.
When the check read no installed version (off, skipped, or failed before it
read the install), it starts the loop again on its previous version instead, as
below. When the first check was
skipped because an iteration held the run lock, it checks again after
`loop stopped`, prints that line and takes the copy from it. That check runs
only when 8 minutes of the 9 are left, its longest run; otherwise it prints
`loop restart: no time left to check again; starting the previous version`.
A pending hold, no time left, or a check that read no installed version starts the loop again on its previous
version, the copy recorded in `loop.args.json` or, when none is recorded, its
own. When that copy declares a
pending hold too, nothing starts, and `/autonomous:loop --apply` asks it. It
starts nothing itself.
A recorded `--force` or `--json` cannot be dropped by a restart.

```text
autonomous 2.8.0 installed (this session runs 2.7.0) · /reload-plugins to load it here
loop stopped
start: bun '/home/user/.claude/plugins/cache/daily-agentic-task-force/autonomous/2.8.0/src/run.ts' --loop --apply --parallel 3
```

| Output                                                                                                          | Exit code | Meaning                                                                         |
| --------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------- |
| `loop stopped`, then `start: …`                                                                                 | 0         | The loop ended; the command starts the line                                     |
| `loop stopped: not running`, then `start one with /autonomous:loop --apply`                                     | 2         | No live loop; nothing was installed or signalled                                |
| The held line, then `loop restart: waiting for you; nothing stopped`                                            | 2         | A hold is pending; the loop keeps running                                       |
| `loop stopped`, the held line, then `start: …`                                                                  | 0         | A hold found after the loop ended; the previous version starts                  |
| `loop stopped`, `loop restart: no time left to check again; starting the previous version`, then `start: …`     | 0         | No time left for a second check; the previous version starts                    |
| `loop stopped`, the held line, then `loop restart: waiting for you; the loop stopped and nothing started`       | 2         | A hold found after the loop ended, the previous copy holds too; nothing started |
| `loop restart: the loop did not stop within 9 minutes; nothing started`                                         | 1         | The loop was still alive after the wait; nothing started                        |
| `cannot restart the loop: its lock names no owner (a loop still starting, or a damaged lock)` on standard error | 1         | The lock has no readable owner                                                  |

The restart is a new loop, so it tells its stuck tasks again.

### The task loop

A task loop is a loop given one task. Each iteration advances only that task,
as `/autonomous:run --task` would, and the task loop ends by itself once the
task is closed or can no longer advance without a person. Several run at once,
one per task, beside the loop, which never selects a task that a task loop
follows ([ADR 0011](docs/adr/0011-task-loops-run-beside-the-loop.md)).

**Starting it.** From an agent session:

```text
/autonomous:loop --apply --task <source>:<id>
```

```bash
bun plugins/autonomous/src/run.ts --loop --apply --task <source>:<id>
```

The command does what `/autonomous:loop --apply` does: the update check, then
the questions, then the start. The questions are only the task's:
`--triage-questions --task <source>:<id>` lists its questions when it carries
`triage-me` and none otherwise. With `Later` the task loop starts, and its first
iteration ends it with `needs you: marked triage-me`. The command then waits for
the task loop's notices with `--notices <n> --task <source>:<id>`, shows them
and stops after its stop line. It reads the task from the arguments as typed and
passes it verbatim in single quotes, because GitHub ids contain `#`.

With `--task`, `--loop` combines only with `--apply`, `--force`, `--json`,
`--interval` and `--session-manager`. `--grills` and `--parallel` with `--task`, and `--stage` with
`--loop`, are usage errors (exit 1). Without `--apply` it runs one dry iteration
as the loop's dry iteration does: it writes nothing, takes no loop lock (the
run lock, yes) and no notice, and exits with the code of its outcome. Unlike a
manual `/autonomous:run --task`, it gets reconcile's one-task filter and the
task loop's review-bots and merge waits.

After updating the plugin, run `/reload-plugins` before the first
`/autonomous:loop --task`. A session that still holds the older command text
starts the process but waits for notices without `--task`, so it relays the
loop's notices, or prints `loop stopped: not running` and relays none while the
task loop runs unseen. The task loop itself still runs and ends correctly, and
`/autonomous:loop-stop --task` and `--notices <n> --task` from a reloaded
session reach it.

**An iteration.** It runs the steps of a run given the task (`reconcile`,
`capacity`, `quota-gate`, [`beads-pull`](#the-beads-pull-step) for a Beads
task, and `launch`) with no handoff, and launches at most one session, for the
task's next stage. A failed pull launches nothing, neither ends the task loop
nor makes its task stuck, and the next iteration tries again; its summary line
reads `✖ not evaluable: beads-pull: <reason>`. Two things differ from that run:

- `reconcile` takes only the attempts of its task.
- `launch` waits for the review bots before `external-review`, asks a merge
  answered `Later` again `merge.askAgainIterations` iterations later, and finishes
  a task whose pull request was merged by hand, as `select` does for the loop.

The slot limits never refuse its launch, and each of its attempts is a named
launch, so it occupies no slot (see
[Slots and the `capacity` step](#slots-and-the-capacity-step)). The interval,
the log, the summary, detail, stop and [waiting](#the-waiting-line) lines, the
symbols and times, the update check before the start and between iterations, the
restart and held lines, and the stop before its files are removed are those of
the loop (see [Notices](#notices) and
[Updating and restarting](#updating-and-restarting)). A restart line goes into
the task loop's own notices.

**When it ends.** After an iteration whose report shows one of these, the task
loop records its stop line, releases its lock and exits with 0:

```text
<time> ■ loop stopped: <source>:<id> <why>
```

| The report shows                                                                                                                 | The why                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| An attempt of the task is retained, here or on another host                                                                      | `needs you: <attempt id> retained: <reason>`; on another host `… retained on <host>`         |
| The task is not an open task and no attempt of it is open, here or on another host                                               | `is not an open task`                                                                        |
| Its pull request was merged by hand                                                                                              | `merged by hand`                                                                             |
| Its next stage has no implementation                                                                                             | `reached <stage>, which has no stage yet`                                                    |
| It lacks a label group and no attempt of it is open, here or on another host                                                     | `needs you: <the groups it lacks>`                                                           |
| It carries `triage-me`                                                                                                           | `needs you: marked triage-me`                                                                |
| It is split                                                                                                                      | `split into <subtask refs>`; `split; every subtask closed, ready to close` when none is open |
| It carries `taken` and no attempt of it is open, here or on another host                                                         | `taken by someone else`                                                                      |
| Its host is another machine and no attempt of it is open there                                                                   | `the task's attempts are on <host>, and only the loop with --apply launches there`           |
| No repository, repository prerequisites or prerequisites fail, or its prerequisites could not be read in two iterations in a row | `needs you: <reason>`                                                                        |

Once a task loop has ended because the task's [host](#dispatch) is another
machine, the loop can launch the task's next stage on that host, unless the task
carries `no-loop`.

A merge by hand whose finish failed, closing the task or removing `ready-to-merge`, does not end it: the next iteration tries the finish again. The `: <reason>` of a retained attempt is dropped when none is known. A stage label with no stage behind it reads as `reached <stage>, which has no stage yet`, and a missing group list as `needs you: lacks a label group`. A task
that is closed, that no enabled source lists and that belongs to a disabled
source all read as `is not an open task`. The reasons are the report's own text,
so `/autonomous:run --task` given the same task at the same moment reports the
same reason, except `merged by hand`: only a task loop finishes a merge by hand.
A task loop restarted after an unreadable read starts that count from nothing. For example:

```text
11:02 ■ loop stopped: linear:DOT-120 needs you: linear:DOT-120:implement:1 retained: session exited
```

A task loop goes on from the external review into `wrap-up` and from there to
`ready-to-merge`, where it ends once the pull request is merged. It waits, and
does not end, while `wrap-up` waits for your replies in decision threads or for
a person's new review (see [The wait for a person](#the-wait-for-a-person)).

**What keeps it waiting.** Any other `wait` or `not-evaluable` does not end it: an
exhausted quota, an unreachable tracker, an open attempt of the task that is not
retained (a session waiting for the person, a pending cleanup), the review bots,
the replies to decision threads, a person's new review, a merge answered `Later` and an open blocker. When the task has an open blocker
the wait reason names each one, so the summary line of every iteration does:
`linear:DOT-120 is excluded: blocked by DOT-119, DOT-118`. The task loop goes on
by itself once the blocker closes, and `/autonomous:loop-stop --task` ends it.
When the task's host is another machine and no attempt of it is open there, the
task loop ends instead of waiting for the review bots, replies, a review, `Later`
or this machine's quota. While that quota is exhausted or cannot be read it ends
even if the task has an open blocker, because `launch`, which reads the blockers, does not run.
An open attempt may be on another host, a launch that host has not named yet included. A task that is no longer open also keeps it waiting while an attempt of it is open: the merge closes the task before its `ready-to-merge` session ends, and the iteration that finalises the attempt records `→ closed` and ends the task loop. A task a person closes by hand while a session waits for them keeps the task loop waiting until that session ends or `/autonomous:loop-stop --task` stops it.
When an iteration is `not-evaluable` because another process still holds the run
lock after the wait, the next one starts one minute after it ended instead of the
interval, and the summary line's next time says so.

**Beside the loop.** A task loop holds a lock of its own, named after its task,
from its start to its end. It starts whether or not the loop or the task loops of
other tasks are alive. A second task loop of the same task does not start: it
names the first, as in `another task loop of linear:DOT-120 holds <file> (pid 1234, started <time>)`,
and exits with 3. A lock left by a process that no longer exists
is reclaimed. The loop leaves a followed task alone: `select` excludes it as
`task loop`, and a task loop that died excludes nothing, so its task returns to
the loop with nothing to clean up.

The loop and the task loops take turns with the [run lock](#the-run-lock). A pass
of the loop can hold it for minutes while it judges tasks, so a task loop whose
wait ran out tries again after a minute. An iteration of the loop waits for a
task loop's pass too; when its wait runs out it is `not-evaluable` and waits its
whole interval.

**Which runner reconciles which attempts.** Each attempt is brought up to date by
one runner:

- A task loop takes only the attempts of its task.
- Every other run, the loop and a manual `/autonomous:run` included, takes every
  attempt except those of a task that a live task loop follows.
- The loop follows its [attempts on other hosts](#attempts-on-a-host), those of a
  followed task included, because a task loop asks no host.
- When a task loop's process no longer exists, the next run takes its task's
  attempts like any other. A task loop that hangs without dying keeps them until
  it is stopped; it still answers `--stop-loop --task`.

So a stage that completes in a followed task is finalised, and told, by its task
loop's notices, not by the loop's. When the attempt is on another host, that host
finalises it and the loop's notices tell it.

**Stopping it.**

```text
/autonomous:loop-stop --task <source>:<id>
```

```bash
bun plugins/autonomous/src/run.ts --stop-loop --task <source>:<id>
```

It asks the live task loop of that task to stop, with the lines and exit codes
of [Stopping it](#stopping-it). It signals neither the loop nor any other task
loop. With no live task loop of that task it prints `loop stopped: not running`
and exits with 2.

**Restarting it.**

```text
/autonomous:loop-restart --task <source>:<id> [--no-handoff] [--next <m>]
```

It restarts the live task loop of that task as [Restarting it](#restarting-it)
restarts the loop, with the arguments that task loop recorded, `--task` among
them. It asks only the task's questions, unless given `--no-handoff`. The loop
receives no signal. With no live task loop of that task it prints
`loop stopped: not running` and
`start one with /autonomous:loop --apply --task <source>:<id>`, and exits with 2.
A session that relays a task loop answers its restart line with
`/autonomous:loop-restart --no-handoff --next <m> --task <source>:<id>`.

**Its directory.** A task loop keeps its own files in
`<state>/task-loops/<source>-<encoded id>/`, where the encoded id is the task id
with `encodeURIComponent` applied, because GitHub ids hold `/` and `#`. It holds
the files the loop keeps in the state directory, with the same contents (see
[Files](#files)): `loop.lock`, `loop.log`, `loop.notices`, `loop.stuck` and
`loop.args.json`. The attempts, the run lock and the configuration stay in the
state directory. The directories of ended task loops are not removed: they keep
the notices a person may read later.

### Hit and loop

`/autonomous:hit-and-loop` turns one free-text prompt into one task and starts
the [task loop](#the-task-loop) of that task. It settles the repository, the
stage and the labels before the task exists, so `launch` does not refuse the task
for them afterwards. Only a person can start it, by typing it: the model cannot
invoke it.

```text
/autonomous:hit-and-loop --apply --interval 5 in Linear, grill me on a retry for the dotfiles sync
```

Flags come first. The prompt starts at the first word that is neither a flag nor
a flag's value, and everything after it is prompt, even a word that looks like a
flag. `--force`, `--json`, `--interval` and `--session-manager` go to the task
loop, with the values it accepts. Any other flag, `--task`, `--grills` and
`--parallel` included, is an error.

**What it settles and asks.** It asks only what it cannot settle:

- **The repository and the tracker**, from the prompt, the conversation and the
  current directory, which is only a hint. It asks when its confidence is below
  `judgement.threshold` or the evidence conflicts, and offers only enabled
  trackers where the repository resolves. A Beads task can always take the
  clone's folder name as its label, so with Beads enabled beside another tracker
  that fits, it asks for the tracker unless the prompt or the conversation
  settles it.
- **The team** of a Linear project that has several, when nothing names one.
- **The stage**, unless the prompt says it: `grill-me`, `proposal` with `AFK` or
  `proposal` with `HITL`. It never infers or suggests one. A prompt that says
  only `proposal` gets the question between `AFK` and `HITL`.
- **The scope and the bug mark**, by the rules of
  [Labelling at creation](#labelling-at-creation), with two differences: a group
  left undecided, or a label the tracker lacks, ends the command instead of
  creating the task without it.

The title and the description are in English. The description ends with the
original prompt in its own language, and secrets, absolute paths and other
details of the machine become placeholders.

**The preview.** Without `--apply` it creates, starts and asks nothing. The
session writes the preview, so its layout varies. It holds the draft, what is
settled, each question it would ask, each refusal it already knows and the loop
command. For `/autonomous:hit-and-loop in Linear, add a retry to the dotfiles sync`:

```text
Title: Retry the dotfiles sync when it fails
Description:
  Add a retry to the dotfiles sync.

  Original prompt:
  in Linear, add a retry to the dotfiles sync

Destination: Linear, project Dotfiles, team DOT, repository dotfiles
Labels: personal; not a bug

It would ask:
  Stage: grill-me / proposal with AFK / proposal with HITL

/autonomous:loop --apply --task linear:<id>
```

**The creation.** With `--apply` and everything settled it creates exactly one
task, with every label and the bug mark in the create call. It asks for no
confirmation, looks for no duplicates and never adds `no-loop`. Then it reports
the task, before the loop starts:

```text
Created: Retry the dotfiles sync when it fails
https://linear.app/example/issue/DOT-120
Destination: Linear, project Dotfiles, team DOT, repository dotfiles
Labels: personal, grill-me; not a bug

/autonomous:loop --apply --interval 5 --task linear:DOT-120
```

A Beads task has no link, so its id is shown instead. The command does not push
it: the task stays on this machine until something else pushes that Beads
database. After the report the command runs that loop command and follows it to
its end: the update check, the questions, the start and the notices, as in
[The task loop](#the-task-loop).

**What ends it with no task.** It says why, and creates nothing, when:

- a flag is not accepted, has a missing or invalid value, or is a flag with a
  value given twice, or the prompt is empty;
- the destination does not resolve to exactly one cloned repository, its tracker
  is not enabled, or its GitHub repository is not in `sources.github.repos`;
- the repository does not meet the prerequisites `launch` reads from it alone for
  the stage: `proposal` needs an `openspec` directory;
- this machine does not accept the scope, or its scope cannot be read;
- the configuration, or a list of projects or labels it needs to settle the
  destination, cannot be read;
- something is still undecided, because the person dismissed the question or the
  session cannot ask;
- the GitHub repository has the task's scope, stage or autonomy label only in
  another case, such as `Proposal`, or its labels cannot be read;
- the tracker rejects the creation. For a missing label it names the label and
  `/autonomous:run --bootstrap-labels`. A GitHub repository without the issue
  type `Bug` does not stop it: the task is created without the type.

After a create call with an unclear result, such as a timeout, it looks for the
task in the destination, once. It goes on with the task it finds. It never makes
the create call again, because the first one may still be stored. When the look
fails or finds none, it starts no loop and says that the task may exist, with
its title and destination.

**When the loop does not start**, such as after `Later` to an
[update hold](#update-holds), the task stays as it is. The last message holds its
link and the loop command, to run when you are ready.

**The new-task helper.** The command takes `launch`'s own answer on the
repository, the stage and the scope from a small CLI. It is read-only, reads no
tracker and creates nothing:

```text
bun plugins/autonomous/src/new-task/cli.ts facts
bun plugins/autonomous/src/new-task/cli.ts check --source linear --project <name>    [--stage <grill-me|proposal>] [--scope <work|personal>]
bun plugins/autonomous/src/new-task/cli.ts check --source beads  --label <name>...   [--stage <grill-me|proposal>] [--scope <work|personal>]
bun plugins/autonomous/src/new-task/cli.ts check --source github --repo <owner/name> [--stage <grill-me|proposal>] [--scope <work|personal>]
```

Each prints one JSON object on one line, wrapped in the samples here. `facts`
prints the judgement threshold, the scopes this machine accepts, the sources and
the folder names of the cloned repositories. When the machine scope cannot be
read, `scopes` holds an `error` instead of `accepted`, and the exit code is still
0:

```json
{
    "ok": true,
    "threshold": 0.95,
    "scopes": { "accepted": ["personal"] },
    "sources": {
        "linear": { "enabled": true },
        "beads": { "enabled": true, "directory": "/path/to/beads/repo" },
        "github": { "enabled": true, "repos": ["owner/repo"] }
    },
    "repositories": ["dotfiles", "notes"]
}
```

`check` says whether a task with that destination would resolve, and to which
clone. For Beads, repeat `--label` for every label the task will carry, since any
label outside the contract can match a clone. `--stage` adds the repository's
prerequisites for that stage and `--scope` the machine's scope. A pass, then a
refusal, which lists every reason at once:

```json
{ "ok": true, "repository": "/home/me/WebstormProjects/dotfiles", "inferredFrom": "Dotfiles" }
```

```json
{
    "ok": false,
    "reasons": [
        "the repository /home/me/WebstormProjects/notes has no OpenSpec root: /home/me/WebstormProjects/notes/openspec is not a directory",
        "this machine does not accept work, only personal"
    ]
}
```

| Code | Outcome                                                                                                   |
| ---- | --------------------------------------------------------------------------------------------------------- |
| 0    | `facts` were read, or the destination passes                                                              |
| 3    | The destination is refused, or the configuration, the workspace root or the scope to check cannot be read |
| 1    | Invalid arguments; the message and the usage text go to standard error                                    |

## Update holds

An update hold is a release's declaration that a person must act before a loop
moves to it, with the reason. Without it, the loop would restart onto the release
as soon as it is installed. A pull request adds a hold when its release is one a
person must act on before loops move to it. A release that needs nothing
declares nothing.

A release declares holds in `plugins/autonomous/update-holds.json`. The release
that adds the [QA stage](#the-qa-stage) declared one, the one
that adds the [wrap-up stage](#the-wrap-up-stage) declared another,
`wrap-up-stage`, and the one that makes Rex the default [session
manager](#session-managers) declares `rex-session-manager`:

```json
{
    "holds": [
        {
            "id": "qa-stage",
            "reason": "QA runs what tasks deliver on this machine and publishes screenshots and videos on their pull requests"
        },
        {
            "id": "wrap-up-stage",
            "reason": "Wrap-up starts on the tasks already labelled wrap-up: it merges the default branch into their branches, archives their changes and resolves their threads"
        },
        {
            "id": "rex-session-manager",
            "reason": "New sessions open in Rex instead of Agent of Empires: have rex installed with its server running and Claude Code trusting workspace.root, or, to keep Agent of Empires, stop every loop, set sessions.manager to aoe, then start each loop again with its flags and accept"
        }
    ]
}
```

An id is kebab-case and unique in the file, and the reserved id
`unreadable-holds` is refused. A reason is one non-empty line, and it is what
the person reads. The id names the hold rather than a version, because
release-please assigns the version only when the release pull request is cut. A
later release can drop a hold that no machine is likely to still need.

A hold is pending while the installed copy declares it and the state directory
does not record its acceptance. The comparison is with the machine, not with the
copy that runs: after a reboot, Claude Code has already installed the held
version and a new session loads it. An update check reports every pending hold
whichever version it runs from. A check that is off, skipped or failed reports
the pending holds of the copy at its root, the copy that would start, so a start
with checks off or after a failed check, or a restart during an iteration, still
asks. An installed copy without the file declares no
hold: it is a version released before holds existed, which a rollback or a restart
onto it must still reach. A file that exists and cannot be read or does not
validate counts as one pending hold, `unreadable-holds`, whose reason says the
update holds of the copy at the directory it names cannot be read. It is never accepted: an
unreadable declaration is never taken as permission.

**What a pending hold does.**

- The loop records the held line instead of the restart line and keeps iterating
  on its version (see [Updating and restarting](#updating-and-restarting)). Only
  the runner stays there: the stage sessions it launches load the installed copy,
  so once a held release is installed, by the update check or by the
  marketplace's own auto-update, their `/autonomous:run` modes are that release's
  until a person accepts the hold.
- `--restart-loop` stops at the held line, with `loop restart: waiting for you;
  nothing stopped` and exit code 2. An off, skipped or failed check with a
  pending hold prints `autonomous <version> waits for you: <reasons>` before its
  own line.
- `/autonomous:loop --apply` and `/autonomous:loop-restart` ask a question
  before anything else. The runner composes it, and the command asks it verbatim:
  the header `Update`, a text that names the version that declares them and every pending
  reason, the option `Use <version>`, whose value is the pending ids joined by
  `,`, and `Later`, whose value is null. It is the `question` of the
  `--update-check --json` document.
- A run shows the held line in its report and asks nothing.

**Accepting.** Only `--update-check --apply --accept-hold <id>[,<id>]...` accepts a
hold, and a command runs it only on a person's `Use` answer. The loop's process
and `--no-handoff` never accept. The runner records each pending id it is given
in `update-holds.accepted.json`, as `{ "accepted": ["<id>", ...] }`, in the state
directory, whatever the check's outcome, and writes nothing when none of them is pending. Acceptance is per
machine and per state directory: another machine, or a fresh state directory,
asks again. An accepted hold is not pending again there.

Update holds replace the "Stop the loop before installing" notes of future
releases. The upgrade notes of past releases below stay as they are.

### Upgrading to the update check

The update check ships as a minor release. `runner.updateCheckMinutes` is
optional, so a user's configuration file needs no change (see
[Optional blocks](#optional-blocks)), and `update-holds.json` ships with no hold.

A loop started before this release runs no update check, and nothing restarts
it. Restart each running loop by hand once, from a session that has loaded this
release: run `/reload-plugins` first, or start a new session. A session that
still holds the previous release starts the loop again without the check.

```text
/autonomous:loop-stop
/autonomous:loop --apply
```

From then on, restarts follow each release. To keep the old behaviour, set
`runner.updateCheckMinutes` to `0`.

A version from before this release does not know `runner.updateCheckMinutes`
and rejects a configuration that sets it. Before going back to such a version,
remove the key from the configuration file.

## Triage questions mode

```text
/autonomous:run --triage-questions [--task <source>:<id>] [--json]
```

Triage questions mode lists the questions of every task that carries
`triage-me` and exits. It reads the open tasks of every enabled source as
`label-triage` does and composes the questions of the marked tasks as that step
does (see [Questions of marked tasks](#questions-of-marked-tasks)). A marked
task with a question that its source lists without a description (Linear) is
read for it; when that read fails, the question is listed without one. It runs no
step, requests no judgement, needs no quota and takes no lock, and it writes no
task. Before it reads Beads it pulls the Beads database from its remote, when it
has one (see [Beads sync around the triage phase](#beads-sync-around-the-triage-phase)).
It only combines with `--json` and `--task`: any other flag is a usage error
(exit 1). With `--task <source>:<id>` it reads only that task's source and
lists only that task's questions: its questions when it carries `triage-me`,
and none otherwise, a task that is not open included. `/autonomous:loop --apply
--task` runs it so.

The report carries the count of marked tasks read, every question in the order
of the step, and a `handoff` of at most 4 questions with `remaining`, in the
form of [The handoff](#the-handoff). The handoff is emitted without `--apply`
and is absent when there is no question. With no marked task, the text report
says `no marked task`. When a source was left out, the text report has one
`skipped:` line that names each source and its reason. The answers are applied by
[answer mode](#answer-mode): `--apply --answer <id>=<value>`.

With `--json` the report is one JSON document identified by
`schema: "autonomous.triage-questions.v1"`:
`{ schema, startedAt, outcome, marked, questions, handoff?, skipped, reasons }`.
`outcome` is `advance` or `not-evaluable`, `marked` is the count of marked tasks
read, `questions` holds every question, `skipped` holds a `{ source, reason }`
for each source left out (only Beads, after a failed sync) and `reasons` the
error when the report is not evaluable. The exit code is 0 when every enabled
source was read, and when only Beads was left out. It is 3 when a source or the
configuration could not be read: the report then gives the reason and prints no
question.

`/autonomous:run --triage-questions` runs the script once, relays its output,
and asks the questions of its handoff as it does for a run's handoff (see
[The round](#the-round)). It then runs the triage push once, after answer mode.
`/autonomous:loop --apply` runs the mode before it starts the loop (see
[Starting it](#starting-it)).

## Beads sync around the triage phase

The Beads database can have a remote that other machines share. A triage phase
keeps it in step with one pull at its start and one push at its end. The
[triage phase](GLOSSARY.md) is the time in which the person is asked the
questions, from reading which tasks to ask about to saving the last answer. Only
a triage phase pushes Beads for its answers or deletes the record below: an
iteration of the loop or of a task loop, a run with `--no-handoff`, a run with
`--task` and a run without `--apply` do neither. When one of them pulls, that is
its [`beads-pull`](#the-beads-pull-step) step. The pushes
[around dispatched work](#beads-sync-around-dispatched-work) are apart and leave
the record as it is.

**The pull.** Before it lists the Beads tasks for questions, the phase has the
database pulled and checked for unresolved conflicts, once per phase, never per
round. A run with `--apply` that can hand off questions uses the pull of its
[`beads-pull`](#the-beads-pull-step) step. `--triage-questions`, and so
`/autonomous:loop --apply`, `/autonomous:loop-restart` and
`/autonomous:run --triage-questions`, makes its own, with the 120 s limit, as it
holds no lock. It runs no `bd` sync command when Beads is not enabled, or
when `--task` names a task of another source. A pull brings in only what the remote
already holds, which is why `--triage-questions` keeps running without
`--apply`.

**The record.** Answer mode writes `triage-unpushed.json` in the state directory
when it applies at least one triage answer to a Beads task. Transition answers
and answers to other sources do not write it. The start of each phase deletes it,
so a phase that saved nothing never pushes.

**The push.** The command that asked the questions runs
`--apply --triage-push --json` once, when its asking ends. The mode runs no
step, needs no quota and takes no lock. The outcome is one of:

| Outcome           | When                                                               | Exit |
| ----------------- | ------------------------------------------------------------------ | ---- |
| `nothing to push` | No record: nothing was saved to Beads. No `bd` call is made        | 0    |
| `no remote`       | The database has no remote. The record is deleted, with no warning | 0    |
| `pushed`          | The push succeeded, at the first try or the second                 | 0    |
| `failed`          | The push failed                                                    | 3    |

The report also says whether the push was retried (`retried`) and, for a
failure, the reason. It is one JSON document identified by
`schema: "autonomous.triage-push.v1"`. `--triage-push` requires `--apply` and
combines only with `--json`: any other flag is a usage error (exit 1). The push
deletes the record, whether it succeeded or failed.

When the push is rejected because the remote has changes the database lacks, the
mode pulls, checks for conflicts and pushes once more. It never retries a second
time. Any other push error fails at once, with no retry.

**No remote.** A database with no remote is neither pulled nor pushed. The phase
shows no warning, asks the Beads questions as usual and configures no remote.

**Which remote.** With one remote, of any name, the sync uses it. With several
remotes, it uses the one named `origin`. A database with several remotes and
none named `origin` fails every pull, so the phase skips its Beads questions as
in the first failure case below, and [`beads-pull`](#the-beads-pull-step) fails
too.

**Failure cases.**

- The pull fails, the remote cannot be listed, or a conflict is unresolved after
  the pull: the phase asks no Beads question and gives the reason in the report's
  `skipped` list. It still asks the questions of the other sources, and the loop
  or task loop still starts. In a run with a handoff, the `label-triage` step
  still triages the Beads tasks it read; only their questions leave the handoff,
  and the step's reasons say why. The runner never resolves a conflict.
- The push fails, twice rejected or for another reason: the report says the
  answers are saved on this machine only and another machine may ask the same
  questions, and the exit code is 3. The command shows the warning and still
  starts the loop.
- The command's time limit stops the push: the command says the answers may be
  only on this machine, does not run the push again and starts the loop.

After a failed or stopped push, or an interrupted phase, the answers stay in the
local Beads database. They go out with the next push of that database, from any
source, as nothing in the phase pushes them again.

**Time limits.** Each push has a limit longer than the 120 s of the CLI calls,
because bd checks the database's integrity before it pushes. The whole triage
push, retry included, ends within the 600 s a command gives one invocation.

**Risk: two triage phases at once.** Two phases on one machine, such as a loop
start and a task loop start in two terminals, share the record. The later phase's
start deletes the earlier phase's record, and its answers then wait for the
next push. This only delays the push. Closing the terminal in the middle of a
phase has the same effect.

## Beads sync around dispatched work

A [host](#dispatch) and the loop's machine each work on their own copy of the
Beads database. With hosts listed, both push and pull around the dispatched
work. With no host listed and no dispatched attempt on record, none of this
happens.

**What a host pushes.** Each command that writes to a Beads task with an attempt
that a loop dispatched to that host is followed by one push, however many writes
it made. A command that writes neither to such a task nor to one that another host
holds pushes nothing.

A command run on the host (persist, transition, answers, return, close, discard
or a person's run) prints its report, unchanged, then pushes; the push ends
within 9 minutes of the command's start. One line on the error output tells the
result, or none when nothing is left to push, and the exit code does not change:

```text
Beads: pushed from this machine
Beads: the push failed: <reason> · the loop does not see this change yet; the next command or iteration pushes again
```

When the push succeeds and the record below cannot be cleared, the first line
goes on to say so, with the error.

The `status`, `launch`, `discard` and `transition`
[requests](#requests-to-a-host) do not push. Their answers say whether the host
has writes to push; when it does, the machine that asked sends one `push`. In an
iteration the pushes that follow the `status` answers run in parallel across
hosts and end before [`beads-pull`](#the-beads-pull-step).

The report of `--discard`, `--transition` or the answer to its question, sent to
a host that had writes to push, says what became of them: a `Beads push:
<outcome>` line after `host:`, or a `push` field with `--json`; for an answer,
it is in that answer's detail. The outcome is `pushed`, `nothing to push`,
`failed` with the reason, or `not sent` when the command has no time left. It
does not change the exit code.

A host whose push succeeds but cannot clear the record below answers `failed`:
the reason says that the push worked, that the next one is made again, and the
error.

**The record.** A host writes `beads-unpushed.json` in its state directory
before it writes to such a task and again after it, each time with a new token.
So does the loop's machine when it writes to a task that another host holds. A
push that succeeds, or finds that the database has no remote, writes the token
it started with to `beads-pushed.json`. The machine has writes to push while the
two tokens differ, so a write made during a push still counts. The record made
before a write is marked as being written. A push that starts from a marked
record may not carry that write, so it leaves the tokens apart and tells its
result as usual. The mark stops counting after 125 s, the longest a write can
take, or when its date is in the future, so a command killed during a write
causes no endless pushes. The record is never removed. A command stopped before
or during its push leaves the tokens apart, and the next `status` answer of a
host says so. The record is apart from `triage-unpushed.json`.

**A failed push** never undoes or fails the command it follows. The next command
that writes there pushes again, each iteration that calls the host asks again
while it has writes to push, and its report names the host and the reason. A host
that is out and holds no open attempt is not called, unless it is out only for
having no quota: that one is still called. A push rejected as behind pulls,
checks for conflicts and pushes once more; the runner never resolves a conflict.

**What a host pulls.** Each `status` call that holds the run lock pulls once,
within 45 s, before it reads or writes a Beads task. The answer says that Beads
is in step, or why not: not enabled, no remote, a failed pull, an unresolved
conflict or a held run lock. Without the pull no Beads task is judged there;
attempts are still finalised after a failed one, and other sources still
answered. A host also pulls before it launches a Beads task, and launches
nothing when that fails.

**The loop's machine.** It pushes its database once before each launch of a
Beads task on another host. A launch on its own machine pushes nothing. After a
failed push nothing is launched in that iteration, and each later one also
pushes before it chooses a task, until a push works. Meanwhile no other host is
[in step](#dispatch).

It also pushes what it writes to a Beads task that another host holds, such as a
label of the label triage: one with a launch still open there, or whose latest
session was there. While the record tells of such writes and another host is
listed, an iteration pushes before it chooses a task, also after a restart of the
loop. That push runs beside the `status` calls, so the host may read the change
one iteration later. A run started by hand pushes at its end, as a command on a
host does; its line about a failure says that the task's host, not the loop, does
not see the change yet. When a pointer cannot be read, any Beads task counts as
held; when an attempt record of this machine cannot be read, so does one whose
launches elsewhere have all ended. A new task that no host holds causes no push
until the one before its launch elsewhere.

An iteration that pushes before it chooses a task and then launches a Beads task
elsewhere pushes twice. Each push that works clears the record.

**Time.** A push takes about 33 s on a large database, and the pull of a
`status` call 2 to 3 s. An iteration that sends a Beads task to another host
lasts about 70 s more.

## Answer mode

```text
/autonomous:run --apply --answer <id>=<value>[,<value>]... [--json]
```

Answer mode applies answers to questions of a handoff and exits. It runs no
step, so it needs no quota and no judgement: it loads the configuration and
builds the trackers, nothing more. `/autonomous:run` builds its arguments from
the handoff, and it can also be run from a shell. Quote each `--answer`,
because GitHub task ids contain `#`:

```bash
bun plugins/autonomous/src/run.ts --apply --answer 'label-triage:github:owner/name#12:scope=personal'
```

Each `--answer` is split at its first `=` into the question's id and its
values, and the values at `,`. These are usage errors (exit 1):

- `--answer` without `--apply`;
- `--answer` with `--force`, `--no-handoff`,
  `--bootstrap-labels` or `--transition`: it only combines with `--apply` and
  `--json`;
- an `--answer` without `=`, with an empty id or with an empty value;
- two `--answer` for the same id.

Each answer goes to the step or the transition named by its id's text before
the first `:`, and that step or the transition validates and applies it under
its own rules. Two take answers: the `label-triage` step (see
[Applying an answer](#applying-an-answer)) and the transition, whose ids start
with `transition:` (see [The transition answer](#the-transition-answer)). The
answer for a task on another host, or to a question another host asked, is
applied by that host, and its detail starts
with the host's label; when the host does not answer, it is `failed`. An
answer whose id names neither is `rejected` with the detail
`no step <name> takes answers`, as in `no step foo takes answers` for the id
`foo:x`. Every answer is processed, whatever the status of the others, and
reported with its id, its labels, a status and a detail:

| Status     | When                                                                                                                                                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `applied`  | The answer was written and read back                                                                                                                                                                                   |
| `skipped`  | Its target no longer needs it: the group is now present or in conflict on the task, a `grill-me` answer finds a stage label, or a transition answer finds the task no longer in `grill-me`. Nothing is written         |
| `rejected` | It is not valid for its question: its id names no step or transition that takes answers or is malformed, its source is unknown or disabled, its group is unknown, or its labels are not valid for the question's group |
| `failed`   | The task cannot be read, the tracker lacks a label to write, the write fails or is not confirmed by the read-back, or it was not written because an earlier write to that source failed in the same invocation         |

With `--json` the report is one JSON document identified by
`schema: "autonomous.answers.v1"`:
`{ schema, startedAt, outcome, answers: [{ id, labels, status, detail }] }`.
Its `outcome` is `advance` when every answer is `applied` or `skipped`, and
`not-evaluable` otherwise. Without `--json` it is a text report of the same
information. When the configuration cannot be loaded, the error is printed on
stderr and, with `--json`, the document holds `config: { path, error }` and no
answers; without `--json`, the error is reported on stderr only. The answer
report never carries a handoff.

## Transition mode

```text
/autonomous:run --apply --transition <source>:<task> [--from <stage>] [--json]
```

A stage ends with a transition: the task's stage label is replaced by the next
one, except the last one, which is the merge. There are nine, and the stage
label the task carries picks the row:

| From              | To                | Asks                                                      |
| ----------------- | ----------------- | --------------------------------------------------------- |
| `grill-me`        | `proposal`        | The autonomy, on a human's answer                         |
| `proposal`        | `implement`       | The approval of an `HITL` task; nothing for an `AFK` task |
| `implement`       | `verify`          | The approval of an `HITL` task; nothing for an `AFK` task |
| `verify`          | `code-review`     | The approval of an `HITL` task; nothing for an `AFK` task |
| `code-review`     | `qa`              | The approval of an `HITL` task; nothing for an `AFK` task |
| `qa`              | `external-review` | The approval of an `HITL` task; nothing for an `AFK` task |
| `external-review` | `wrap-up`         | The approval of an `HITL` task; nothing for an `AFK` task |
| `wrap-up`         | `ready-to-merge`  | The approval of an `HITL` task; nothing for an `AFK` task |
| `ready-to-merge`  | none, the merge   | The merge, on a human's answer, whatever the autonomy     |

Transition mode starts the move. It reads the task and, for a task in
`grill-me`, hands off one question, the task's autonomy. For an `HITL` task in
`proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` or
`wrap-up` it hands off the approval question. For an `AFK` task in `proposal`, `implement`,
`verify`, `code-review`, `qa`, `external-review` or `wrap-up` it asks nothing: it applies
the
transition itself, reads it back and emits no handoff (see
[ADR 0004](docs/adr/0004-afk-proposal-transition-needs-no-answer.md)).
For a task in `ready-to-merge`, `AFK` or `HITL`, it checks the
[merge guards](#the-merge-guards): when they hold it hands off the
[merge question](#the-merge-question), and when one fails, or cannot be read, it
reports it, emits no handoff and exits 3. It merges nothing itself.
It runs no step, so it needs no quota and no judgement, and it takes no
[run lock](#the-run-lock): it writes labels, not attempts. A handoff's answer
comes back through [answer mode](#answer-mode), which does the writing (see
[The transition answer](#the-transition-answer)). The
[grill-me stage](#the-grill-me-stage), the
[proposal stage](#the-proposal-stage), the
[implementation stage](#the-implementation-stage), the
[verification stage](#the-verification-stage), the [code review
stage](#the-code-review-stage), the [QA stage](#the-qa-stage) and the [external
review stage](#the-external-review-stage) run it at their end, the
[ready to merge stage](#the-ready-to-merge-stage) at its start; it can also be
run by hand. Beyond the task's labels it reads the attempts in the state
directory, to find an attempt of the stage the task is leaving that has not
persisted yet (see [The persistence receipt](#the-persistence-receipt)). For a
task in `code-review`, `qa` or `external-review` it also looks for that
attempt's publish receipt (see [The publish receipt](#the-publish-receipt)), and
for a task in `qa` for its QA comment receipt too (see [The QA comment
receipt](#the-qa-comment-receipt)). For a task in `implement`, `verify`,
`code-review`, `qa` or `external-review` it also checks, in the task's
workspace, that the work is finished (see [The guards on leaving implement,
verify, code-review, qa or external-review](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review)).
It does not check that a stage took place otherwise.

For a task with a launch still open on a host, and otherwise for one whose
[host](#dispatch) is another one, that host does all of this: it
reads its own workspace and receipts, writes the labels and marks the pull request
ready. The report printed here is the host's, with a `host: <label>` line after its
first line, or a `host` field with `--json`. Its question is asked here, and the
answer goes back to the same host: the question's id ends in that host's label,
`transition:<source>:<task>:<host>` (with `%`, `=` and `'` in the label
percent-encoded), and the answer goes to the host it names, even when the task's
launch there was settled meanwhile. An id with no host goes where the transition
would go now. When the host does not answer, nothing changes here and the run
exits 3 with the reason. The host may have moved the task all the same, unless
the request never reached it: the reason then says so. Look at the task's stage
label before you repeat a transition, and repeat it with `--from` and the stage
the task was in before. An answer can be given again as it was, since its value
fits only the stage it was asked for.

Transition mode can now write: with `--apply`, the `AFK` path adds and removes
labels itself, as answer mode does for a human's answer.

`--from <stage>` names the stage the caller expects the task to leave:
`grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`,
`external-review` or `ready-to-merge`. A task in another stage is refused with
its labels, and nothing is written. The implementation, verification, code
review, QA, external review and ready to merge stages pass it, so that a second
run after a first that moved the task but lost its read-back cannot move the
task on out of the stage the first run reached: an `AFK` task moved from
`implement` to `verify` is refused, not moved to `code-review` without a
verification. Pass it too when you repeat a transition whose host did not answer.

`<source>` is `linear`, `beads` or `github`, split at the first `:`. These are
usage errors (exit 1):

- `--transition` without `--apply`;
- `--transition` with any flag other than `--apply`, `--from` and `--json`;
- a value without `:` or with an unknown source;
- `--transition` given twice;
- `--from` without `--transition`, with a value that is not a stage a transition
  leaves, or given twice.

`/autonomous:run` relays the report's handoff exactly like a run report's, asks
the question and runs answer mode once with the answer, so
`/autonomous:run --apply --transition <source>:<task>` moves a task in one
round (see [The round](#the-round)). A report with no handoff, such as that of
an `AFK` task whose transition was applied, is relayed and ends the command:
nothing is asked. From a shell, quote the answer, because GitHub task ids
contain `#`:

```bash
bun plugins/autonomous/src/run.ts --apply --transition linear:DOT-110
bun plugins/autonomous/src/run.ts --apply --answer 'transition:linear:DOT-110=AFK'
bun plugins/autonomous/src/run.ts --apply --answer 'transition:linear:DOT-121=implement'
bun plugins/autonomous/src/run.ts --apply --answer 'transition:linear:DOT-121=verify'
bun plugins/autonomous/src/run.ts --apply --answer 'transition:linear:DOT-121=code-review'
bun plugins/autonomous/src/run.ts --apply --answer 'transition:linear:DOT-121=qa'

bun plugins/autonomous/src/run.ts --apply --answer 'transition:linear:DOT-121=external-review'
bun plugins/autonomous/src/run.ts --apply --answer 'transition:linear:DOT-121=wrap-up'
bun plugins/autonomous/src/run.ts --apply --transition linear:DOT-121 --from ready-to-merge
bun plugins/autonomous/src/run.ts --apply --answer 'transition:linear:DOT-121=merge@<head commit>'
bun plugins/autonomous/src/run.ts --apply --answer 'transition:linear:DOT-121=later'
```

The transitions into and out of `external-review` have guards of their own (see
[Entering and leaving external-review](#entering-and-leaving-external-review)),
and so has the one out of `qa` (see [Leaving qa](#leaving-qa)). The transition
from `code-review` to `qa` marks nothing: QA runs on the draft pull request.

### The transition report

The report holds the start time, the outcome, the task (its source, id, title
and labels, or null when it was not read), `applied`, the reasons and the
handoff. `applied` is `true` only when the mode itself moved the task, which
only the `AFK` path does, and `false` otherwise. The task's labels are the ones
read before the mode acted, except when `applied` is `true`: they are then the
labels after the move, as read back. The outcome is `advance`
exactly when a handoff is emitted or the transition was applied, and
`not-evaluable` otherwise, with the reason:

| Reason                                                                                                                                                                                                                | When                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<source> is not enabled`                                                                                                                                                                                             | The source is disabled; no task is read                                                                                                                                                                                                                                    |
| The tracker's error                                                                                                                                                                                                   | The task cannot be read; the task is null                                                                                                                                                                                                                                  |
| A reason naming the task and its labels                                                                                                                                                                               | The task carries none of the stage labels transition mode reads: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa` and `external-review`                                                                                                                  |
| `<source> <id> in <stage> has no autonomy: expected one of AFK, HITL`                                                                                                                                                 | The task in `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review` carries no autonomy label                                                                                                                                                          |
| `<source> <id> in <stage> has conflicting autonomy [AFK, HITL]: expected one of AFK, HITL`                                                                                                                            | The task in `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review` carries both autonomy labels                                                                                                                                                       |
| `<stage> attempt <attempt-id> has no persistence receipt at <path>; persist its <definition or stage summary> with --apply --persist <attempt-id>, or discard the attempt`                                            | The task has an open attempt of its stage without a receipt (see below)                                                                                                                                                                                                    |
| Every reason of the guards that holds                                                                                                                                                                                 | The task is in `implement`, `verify`, `code-review`, `qa` or `external-review` and its work is not finished (see [The guards on leaving implement, verify, code-review, qa or external-review](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review)) |
| `<stage> attempt <attempt-id> has no publish receipt at <path>, so its record is not published; publish it with --apply --publish <attempt-id>, or discard the attempt`                                               | The task has an open code review or QA attempt that was never published (see [The publish receipt](#the-publish-receipt)); `<stage>` is `code-review` or `qa`                                                                                                              |
| `<stage> attempt <attempt-id> has a findings.json that differs from the one published, so its record is not published; publish it with --apply --publish <attempt-id>, or discard the attempt`                        | The record changed after its last publication; `<stage>` is `code-review` or `qa`                                                                                                                                                                                          |
| `qa attempt <attempt-id> has no QA comment receipt at <path>, so its QA comment is not published; publish it with --apply --qa-comment <attempt-id>, or discard the attempt`                                          | The task has an open QA attempt whose QA comment was never published (see [The QA comment receipt](#the-qa-comment-receipt))                                                                                                                                               |
| `qa attempt <attempt-id> has a qa.json that differs from the one its QA comment shows, so its QA comment is not current; publish it with --apply --qa-comment <attempt-id>, or discard the attempt`                   | The record changed after its QA comment was published                                                                                                                                                                                                                      |
| `qa attempt <attempt-id> has the failed scenario <id> in its qa.json, so the QA is not finished: a failed scenario is fixed, flaky when no repeat of its reproduction fails, pre-existing, or the attempt is blocked` | The open QA attempt's current `qa.json` holds a scenario whose verdict is `failed`; several are named together, as `the failed scenarios <id>, <id>` (see [Leaving qa](#leaving-qa))                                                                                       |
| `qa attempt <attempt-id> has a qa.json that cannot be read, so its verdicts are unknown: <error>`                                                                                                                     | The open QA attempt's current `qa.json` cannot be read or is not a valid record (see [Leaving qa](#leaving-qa))                                                                                                                                                            |
| A reason naming the attempt                                                                                                                                                                                           | The task is in `external-review` and its open attempt has no publish receipt, one whose digest is not its record's, or one that is not a quiet round's (see [The publish receipt](#the-publish-receipt))                                                                   |
| A reason naming each check                                                                                                                                                                                            | A check of the head commit of the task's pull request has failed (leaving or entering `external-review`), or, on leaving `external-review`, has not ended (see [Entering and leaving external-review](#entering-and-leaving-external-review))                              |
| A reason naming the failure                                                                                                                                                                                           | Marking the pull request ready for review failed on a transition into `external-review`                                                                                                                                                                                    |
| The failure of the transition                                                                                                                                                                                         | The `AFK` transition was not applied: a label the tracker lacks, a write or a read-back                                                                                                                                                                                    |
| The error of reading the attempts                                                                                                                                                                                     | An attempt record in the state directory cannot be read or parsed                                                                                                                                                                                                          |

A task in `grill-me`, or an `HITL` task in `proposal`, `implement`, `verify`,
`code-review`, `qa`, `external-review` or `wrap-up`, with no attempt waiting for a receipt
and no guard refusing it has no reasons and one question in its handoff. An
`AFK` task in `proposal`, `implement`, `verify`, `code-review`, `qa`,
`external-review` or `wrap-up` in the same case has no handoff, and its
transition is applied: its only reasons are what failed after the move. A task
in none of the nine stages, from a disabled
source, unreadable, in `proposal`, `implement`, `verify`, `code-review`, `qa`,
`external-review` or `wrap-up` without a single autonomy, waiting for a receipt, or in
`implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` with unfinished
work,
or refused for a check, has no handoff, and
nothing is written. The task is null for a disabled source and for an unreadable
task, and filled in for the other reasons.
The exit codes are in [Exit codes](#exit-codes). A configuration that cannot be
loaded is reported as in answer mode: the error is printed on stderr and, with
`--json`, the document holds `config: { path, error }`, a null task and no
reasons.

With `--json` the report is one document identified by
`schema: "autonomous.transition.v1"`. For a Linear task `DOT-110` carrying
`work`, `HITL` and `grill-me`:

```json
{
    "schema": "autonomous.transition.v1",
    "startedAt": "2026-11-01T09:00:00.000Z",
    "outcome": "advance",
    "task": {
        "source": "linear",
        "id": "DOT-110",
        "title": "Grill-me stage",
        "labels": ["work", "HITL", "grill-me"]
    },
    "applied": false,
    "reasons": [],
    "handoff": {
        "questions": [
            {
                "id": "transition:linear:DOT-110",
                "step": "transition",
                "header": "DOT-110",
                "question": "linear DOT-110 \"Grill-me stage\": the grill is over. Which autonomy does the task keep?\nLabels: [work, HITL, grill-me]",
                "options": [
                    {
                        "label": "AFK",
                        "value": "AFK",
                        "description": "An agent may advance the task without a human."
                    },
                    {
                        "label": "HITL",
                        "value": "HITL",
                        "description": "current · An agent may advance the task, but a human intervenes during or at the end of each stage."
                    },
                    {
                        "label": "Later",
                        "value": null,
                        "description": "Leave the task in grill-me"
                    }
                ],
                "multiSelect": false
            }
        ],
        "remaining": 0
    }
}
```

Without `--json` the same report is text and, when a handoff is emitted, its
last line is `handoff:` and a space followed by the handoff as one line of
JSON, as in a run report. Here that line is shortened:

```text
autonomous transition — started 2026-11-01T09:00:00.000Z
outcome: advance
task: linear DOT-110 → "Grill-me stage" → labels [work, HITL, grill-me]
handoff: {"questions":[{"id":"transition:linear:DOT-110","step":"transition", …}],"remaining":0}
```

For a task that is in none of the nine stages, such as one with no stage label, the
text report names the task and its labels as the reason and carries no handoff
line.

For an `AFK` task in `proposal`, `implement`, `verify`, `code-review`, `qa`,
`external-review` or `wrap-up` whose transition was applied, the text report adds a line
`applied: true` after the outcome, and carries no handoff line. In
the JSON document `applied` is `true` and `handoff` is null:

```text
autonomous transition — started 2026-11-01T09:00:00.000Z
outcome: advance
applied: true
task: linear DOT-110 → "Grill-me stage" → labels [personal, AFK, implement]
```

The task's labels are those read back after the move. A failure to write
`transition.json` after an applied transition is added to the reasons and does
not change the outcome or `applied`.

After the read-back, an applied transition brings the task's open pull request
in line with the task's new labels (see
[The pull request labels](#the-pull-request-labels)). A failure is a warning
among the reasons: the task keeps its new stage, and the exit code is still 0. A
transition that is refused or fails changes no label of the pull request.

### The transition question

The question for a task in `grill-me` has the id `transition:<source>:<task>`, the step `transition` and
a single choice. The task is what follows the second `:`; task ids contain no
`:`. When [another host](#transition-mode) asks the question, the approval and
merge questions included, a third `:` and the host's label follow the task. The
header is the task id when it has at most 12 characters, and
`autonomy` otherwise. The text has two lines:

```text
<source> <taskId> "<title>": the grill is over. Which autonomy does the task keep?
Labels: [<labels on the task>]
```

The options are `AFK` and `HITL`, each described by its meaning (see
[The label contract](#the-label-contract)), then `Later`. An option the task
already carries is prefixed with `current ·` in its description, so a task that
carries `HITL` shows `HITL` as current, and a task with no autonomy label shows
none. `Later` has a null value and the description `Leave the task in
grill-me`. The question never asks for scope: scope is a property, and the
grill does not change it.

### The approval question

An `HITL` task in `proposal`, `implement`, `verify`, `code-review`, `qa` or
`external-review` gets the approval question instead.
It has the same id shape and step as the transition question,
`transition:<source>:<task>` and `transition`, a single choice, and the same
header rule with `approval` in place of `autonomy`. The text has two lines. For
a task in `proposal`:

```text
<source> <taskId> "<title>": the proposal is ready. Approve it to move the task to implement?
Labels: [<labels on the task>]
```

For a task in `implement`:

```text
<source> <taskId> "<title>": the implementation is ready. Approve it to move the task to verify?
Labels: [<labels on the task>]
```

For a task in `verify`:

```text
<source> <taskId> "<title>": the verification is ready. Approve it to move the task to code-review?
Labels: [<labels on the task>]
```

For a task in `code-review`:

```text
<source> <taskId> "<title>": the code review is ready. Approve it to move the task to qa?
Labels: [<labels on the task>]
```

For a task in `qa`:

```text
<source> <taskId> "<title>": the QA is ready. Approve it to move the task to external-review?
Labels: [<labels on the task>]
```

For a task in `external-review`, the question asks to approve the external
review and move the task to `wrap-up`.

For a task in `wrap-up`:

```text
<source> <taskId> "<title>": the wrap-up is ready. Approve it to move the task to ready-to-merge?
Labels: [<labels on the task>]
```

When tasks of the change remain unchecked, the question lists them, and
`Approve` vouches that they are for after the merge. The same list is added to
the approval question of a task in `implement`, `verify`, `code-review`, `qa` or
`external-review` (see [The guards on leaving implement, verify,
code-review, qa or external-review](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review)).

Its options are `Approve`, with the next stage as its value, `implement`,
`verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`, and the
description `Move the task to <next stage>`,
and `Later`, with a null value and the description `Leave the task in <stage>`,
the stage the task is in. It never asks for autonomy or scope. The mode writes
nothing for this question: the task stays in its stage until the answer comes
back. For a task in `implement`, `verify`, `code-review`, `qa` or
`external-review` the question is emitted only once the
[guards](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review) pass, so the
human is never asked to approve unfinished work. For a task in `code-review`,
`qa`, `external-review` or `wrap-up` it is emitted only once the [publish
receipt](#the-publish-receipt) holds too, and for a task in `qa` the [QA comment
receipt](#the-qa-comment-receipt) as well. For a task in `wrap-up` it is emitted
only once the [guards on leaving wrap-up](#leaving-wrap-up) pass.

### The transition answer

The answer is a single `AFK` or `HITL` for a task in `grill-me`, a single
`implement` for a task in `proposal`, a single `verify` for a task in
`implement`, a single `code-review` for a task in `verify`, a single `qa` for a
task in `code-review`, a single `external-review` for a task in `qa`, a
single `wrap-up` for a task in `external-review`, a single `ready-to-merge` for a
task in `wrap-up`, and a single
`merge@<head commit>` or `later` for a task in `ready-to-merge` (see
[Merging](#merging)). It is passed to answer mode as
`--apply --answer 'transition:<source>:<task>=<value>'`, with the question's id
as it was asked. Answer mode reads the
task again to know which row it answers, validates the value and reports one
status for it:

| Status     | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `applied`  | The transition was written and read back                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `skipped`  | The task, read again, carries none of the nine stages or no longer the one the value answers, such as `AFK` for a task in `proposal`. Nothing is written                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `rejected` | The value is not a single `AFK`, `HITL`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge` (or, for a task in `ready-to-merge`, a single `merge@<head commit>` or `later`), the id is malformed, the source is unknown or disabled, an open attempt of the stage the task is leaving has no persistence receipt, an open code review or QA attempt has no current publish receipt, an open QA attempt has no current QA comment receipt, an open external review or wrap-up attempt has no current publish receipt of a quiet round, a task in `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` has no single autonomy, the guards on leaving `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` refuse it, or a check of the head commit refuses a transition that enters or leaves `external-review` |
| `failed`   | The task or the attempts cannot be read, the tracker lacks the label the transition adds (the detail names `--bootstrap-labels`; nothing is written), a write or a read-back fails, or a step of the merge fails (see [Merging](#merging))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

The approval question's `Later` has a null value, which the command never passes
back, so it writes nothing and the task stays in its stage. The merge question's
`Later` has the value `later` and is passed back (see [Answering Later](#answering-later)). A task in `proposal` or `implement`
whose autonomy is missing or in conflict is not transitioned: the answer is
`rejected` with the reason transition mode gives. A `verify`, `code-review`,
`qa`, `external-review` or `wrap-up` answer for a task whose work is unfinished
is `rejected` too,
because the guards run again when the answer arrives: the workspace may have
changed since the question was asked. Its detail is
`<stage> is not finished: <reason>; <reason>`, where `<stage>` is `implement`,
`verify`, `code-review`, `qa`, `external-review` or `wrap-up`, with every reason of the
guards that holds (see
[The guards on leaving implement, verify, code-review, qa or external-review](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review)).
An `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up`
answer for an `AFK` task is applied, because the human approving is enough.

When a transition is applied and read back, the task's open pull request is
brought in line with the task's new labels (see
[The pull request labels](#the-pull-request-labels)). A failure is a warning in
the answer's detail, and the answer stays `applied`. What a merge does to the
labels is in [Merging](#merging).

When a transition is applied and read back, and the task has an open attempt of
the stage being left (the same lookup as for the persistence receipt),
`transition.json` is written in that attempt's directory. An open attempt of
another stage gets no record: a grill attempt that still holds the task, for
instance with a cleanup pending, must not have its record overwritten by the
proposal's.

```json
{
    "schema": "autonomous.transitioned.v1",
    "answer": ["HITL"],
    "at": "2026-11-13T10:38:00.000Z",
    "by": "human"
}
```

`answer` is the labels answered and `at` the time the file is written, after
the read-back. `by` says who moved the task: `human` for an answer applied by
answer mode, `agent` for the `AFK` path of transition mode, which records
`["implement"]`, `["verify"]`, `["code-review"]`, `["qa"]`,
`["external-review"]`, `["wrap-up"]` or `["ready-to-merge"]`. `by` is optional: a record without it,
as every grill-me record
written before it existed, still parses, and any other value is rejected. A
failure to write the file is added to the answer's detail, or to the report's
reasons on the `AFK` path, and leaves the transition applied. A task with no
open attempt, such as one transitioned by hand, leaves no file. The approval
question's `Later` leaves none either. The answer `later` of the merge question
leaves one, in the open ready-to-merge attempt, with its time (see
[Answering Later](#answering-later)), and an applied merge writes its record there
too, after the task is closed. The [logbook entry](#the-logbook) reads it for its header.

The transition runs in phases, and reads the task back after each write phase:

1. **Check.** The tracker must have the labels the transition adds, the
   answered autonomy and `proposal` for a grill, `implement` for a proposal,
   `verify` for an implementation, `code-review` for a verification, `qa` for a
   code review, `external-review` for a QA, `wrap-up` for an external review, `ready-to-merge`
   for a wrap-up, as in
   [Labels the tracker lacks](#labels-the-tracker-lacks): one listing, Linear
   in any scope, GitHub in the task's repository, Beads unchecked. This happens
   before any write.
2. **Add.** The labels the transition adds are added, each only when the task
   lacks it. The task is read back and must hold exactly its earlier
   labels plus the added ones.
3. **Remove.** For a grill, every other autonomy label is removed, and then
   `grill-me`. For a proposal, `proposal` is removed, for an implementation,
   `implement`, for a verification, `verify`, and for a code review,
   `code-review`. The task is read back.
4. **Verify.** The final labels must equal the earlier labels, plus the added
   ones, minus the removed ones.

Each read-back waits out the tracker's read lag: a read that does not hold the
expected labels yet is read again after 1, 2, 4, 8 and 15 s, and the first read
that holds them settles it (see
[Read-backs and tracker lag](#read-backs-and-tracker-lag)). Linear has served
reads without `proposal` for at least 8 s after it acknowledged the write.

Labels are added before any is removed. The transition removes only the stage it
leaves and, for a grill, the autonomy labels the answer replaces. The
transitions out of `proposal`, `implement`, `verify`, `code-review`, `qa`,
`external-review` and `wrap-up` touch no autonomy label, and the merge touches none either. It never removes scope, `taken`, an
alias
or any other label: a Beads task that carries `nazaries`, `work` and `grill-me`
ends with `nazaries`, `work`, the answered autonomy and `proposal`, and one that
carries `personal`, `AFK` and `proposal` ends with `personal`, `AFK` and
`implement`; one that carries `personal`, `HITL` and `implement` ends with
`personal`, `HITL` and `verify`; one that carries `personal`, `HITL` and
`verify` ends with `personal`, `HITL` and `code-review`; and one that carries
`personal`, `HITL` and `code-review` ends with `personal`, `HITL` and
`external-review`; one that carries `personal`, `HITL` and `external-review`
ends with `personal`, `HITL` and `wrap-up`; and one that carries `personal`, `HITL`
and `wrap-up` ends with `personal`, `HITL` and `ready-to-merge`. This is the first exception to the rule that the loop never removes
a label from a task; the second is `taken`, and the third is `triage-me`, removed by
`label-triage` and its answers.

A transition cut short reports `failed` with the label sets. A read-back that
never holds them reads 6 times over 30 s and fails with
`read-back mismatch: before [...] + [...] → after [...] (read 6 times over 30 s)`.
In the add phase the detail ends with `; nothing was removed`. In the remove
phase it ends with
`; grill-me may remain beside proposal, answering again completes the transition`
when the last read still carries `grill-me`. A failure while adding removes
nothing. `grill-me` is removed last, so a failure while removing always leaves
it on the task, possibly beside `proposal`, which the contract reports as a
stage conflict. Answering the transition again completes it: the task still
carries `grill-me`, so only the labels not yet added or removed are written. An
applied answer lists only what it did:

```text
autonomous answers — started 2026-11-01T09:00:00.000Z
outcome: advance
  applied   transition:linear:DOT-110 → AFK → added AFK, proposal, removed HITL, grill-me on linear DOT-110, read back
```

Answering a task that has moved on is `skipped`, with the detail
`already moved on: stage [proposal]`. A `grill-me` answer to the transition
question is `rejected`, with `invalid for the transition: expected one of AFK,
HITL, implement, verify, code-review, external-review, wrap-up`. A task carrying both `grill-me` and `proposal`, left so by a
cut-short transition, is treated as being in `grill-me`: answering its autonomy
completes the move, and an `implement` answer is `skipped`.

### The persistence receipt

A stage must persist what it saves before it moves the task: a grill its
definition and stage summary, a proposal, an implementation, a verification, a
code review, a QA, an external review and a wrap-up their stage summary. When the task has
an open attempt of the stage it is leaving, `grill-me`, `proposal`, `implement`,
`verify`, `code-review`, `qa`, `external-review` or `wrap-up`, transition mode and
the transition answer both look for that attempt's persistence
receipt, `persisted.json`, which [persist mode](#persist-mode) writes in the
attempt's directory. They read the attempts in the state directory, take no run
lock and write nothing for this check. An attempt is open when it is `pending`,
`created`, `started` or `retained`, or `completed` with a cleanup pending. Only
attempts of the task at the stage it is leaving count: the row's `from`.

- Without the receipt, transition mode reports `not-evaluable`, exits 3, emits
  no handoff and, for an `AFK` task in `proposal`, `implement`, `verify`,
  `code-review`, `qa`, `external-review` or `wrap-up`, applies nothing. Its reason names the
  attempt and the path where the receipt
  is expected, as in the table of
  [The transition report](#the-transition-report).
- Without the receipt, the answer is `rejected`, with the same text as its
  detail. This also covers an answer passed by hand without the question.
- With the receipt, the question is emitted, or the `AFK` transition applied,
  and the answer is applied as before.
- A task with no open attempt of its stage, such as one moved on by hand, is
  transitioned as before. No receipt is checked.
- When the task has several open attempts, the first by id without a receipt is
  named; if each holds one, the transition proceeds.

For a task whose attempt `linear:DOT-110:grill-me:1` has not persisted yet, the
text report is:

```text
autonomous transition — started 2026-11-03T10:00:00.000Z
outcome: not-evaluable
task: linear DOT-110 → "Grill-me stage" → labels [personal, grill-me]
reasons:
  - grill-me attempt linear:DOT-110:grill-me:1 has no persistence receipt at /home/me/.local/state/autonomous/attempts/linear/DOT-110/grill-me/1/persisted.json; persist its definition with --apply --persist linear:DOT-110:grill-me:1, or discard the attempt
```

The check comes after the task is read and found in `grill-me`, `proposal`,
`implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up`, and before the
[publish receipt](#the-publish-receipt), the autonomy check and the
[guards](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review). A task that has moved on
is reported as such, and invalid answer values, disabled sources and unreadable
tasks are reported before it, whatever the attempts hold. In the
[grill-me session](#what-the-session-does) the transition is step 6, after
persist mode, which is step 4. In the
[proposal session](#what-the-session-does-1), in the
[implementation session](#what-the-orchestrator-does), in the verification
session, in the code review session, in the QA session, in the external
review session and in the wrap-up session it also comes after persist mode.

### The publish receipt

A code review publishes its findings before it moves the task, and so do a QA
, an external review and a wrap-up. When the task is in `code-review`, `qa`,
`external-review` or `wrap-up` and has an open attempt of that stage, transition mode and the
transition answer look for that attempt's publish receipt, `published.json`,
in the attempt's directory. It holds the digest of the exact `findings.json`
that was published. The check reads the files, takes no run lock and writes
nothing.

- Without the receipt, transition mode reports `not-evaluable`, exits 3, emits
  no handoff and, for an `AFK` task, applies nothing. Its reason names the
  attempt and the path where the receipt is expected, and says its record is not
  published.
- When `findings.json` has changed since, or can no longer be read, the digest
  differs and the reason says the attempt's `findings.json` differs from the one
  published. A human round that changed the record needs a new publication.
- A `published.json` that cannot be read or parsed is an error: transition mode
  gives it as the reason and the answer is `failed`, not "not published".
- Without a current receipt, the answer is `rejected`, naming the attempt.
- A task with no open attempt of the stage, such as one moved on by hand, is
  transitioned without this check. Attempts that are not open are skipped.
- When the task has several open attempts, the first not published is named.

The persistence receipt is checked first, then the publish receipt, then the
autonomy and the guards. Only `code-review`, `qa`, `external-review` and
`wrap-up` attempts have a publish receipt: a `verify` attempt needs none. For
`external-review` and `wrap-up` the receipt
must also be a quiet round's: its `quiet` field is true (see
[Publish mode for an external review](#publish-mode-for-an-external-review) and
[Publish mode for a wrap-up](#publish-mode-for-a-wrap-up)).

### The QA comment receipt

A QA publishes its QA comment before it moves the task, and a wrap-up that
replayed QA scenarios publishes the comment of its replay (see [The QA
replay](#the-qa-replay)). When the task is in
`qa` or `wrap-up` and has an open attempt of that stage, transition mode and the transition
answer look for that attempt's QA comment receipt, `qa-published.json`, in the
attempt's directory, which [QA comment mode](#qa-comment-mode) writes. It holds
the attempt id, the pull request, the URL of the QA comment, the digest of the
exact `qa.json` that was published and the time. The check reads the files,
takes no run lock and writes nothing, and it comes after the publish receipt.

- Without the receipt, transition mode reports `not-evaluable`, exits 3, emits
  no handoff and, for an `AFK` task, applies nothing. Its reason names the
  attempt and the path where the receipt is expected, and says its QA comment is
  not published.
- When `qa.json` has changed since, or can no longer be read, the digest differs
  and the reason says the attempt's `qa.json` differs from the one its QA comment
  shows, so the comment is not current. QA comment mode edits no published
  comment: for a changed record it changes nothing and exits 3 (see
  [Idempotence](#idempotence)).
- Without a current receipt, the answer is `rejected`, naming the attempt.
- A task with no open attempt of the stage, such as one moved on by hand, is
  transitioned without this check. Attempts that are not open are skipped.
- A QA skip's short comment has a receipt like any other (see
  [A QA skip](#a-qa-skip)).
- For a `wrap-up` attempt the receipt is `qa-published.json` in that attempt's
  own directory, and it counts only for the attempt it names. An attempt that
  wrote no `qa.json`, because it skipped its replay, needs none (see [Leaving
  wrap-up](#leaving-wrap-up)).

### The guards on leaving implement, verify, code-review, qa or external-review

A task leaves `implement`, `verify`, `code-review`, `qa` or `external-review`
only with its work finished. Transition mode and the transition answer both
refuse a task
in one of them while, in the task's workspace, the change the stage works on has an unchecked
task, the working tree has uncommitted changes, or the branch has commits its
remote branch lacks. An unchecked task refuses an `AFK` task only: it does not
refuse an `HITL` task, whose approval question lists each one and whose `Approve`
vouches that they are for after the merge (see [ADR
0012](docs/adr/0012-tasks-after-the-merge-stay-ordinary-checkboxes.md)). The other
two guards refuse whatever the autonomy. The three guards are the same for the five stages: the
verification, the code review, the QA and the external review check no task box
of their own, but a task left
unchecked by hand is unfinished work, and a fix left uncommitted or unpushed is
what the guards exist to catch. The guards run for those five stages only:
leaving `grill-me` or `proposal` runs no command. They come after the receipt and the autonomy checks, and before the
approval question is emitted or anything is written, so an `HITL` human is never
asked to approve unfinished work. Answer mode runs them again when the answer
arrives, because the workspace may have changed since the question was asked.

The workspace is the path recorded in the task's latest attempt record, of any
stage, by creation time: every stage of a task shares one workspace. A task with
no attempt gives the reason
`there is no workspace to check: the task has no attempt`, and a recorded path
that no longer exists, for instance after `--release-workspace`, gives
`there is no workspace to check: <path> no longer exists`. Nothing else is
checked then.

Otherwise, every command runs in the workspace. `git fetch --prune origin` runs
first, so a deleted remote branch leaves no stale `origin/<branch>`; a fetch that
fails is a reason, `fetching origin in the workspace: <error>`, and the three
checks still run. Each check gives at most one reason, and every
reason that holds is reported, so one run names all there is to finish:

| Check               | How                                                                                                                                                                                                                                                                                                                         | Reason                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Unchecked tasks     | The repository's default branch is read through `gh`, the change is found as the stage's prerequisites find it (see [Implementation prerequisites](#implementation-prerequisites) and [Verification prerequisites](#verification-prerequisites)), on `HEAD`, and `openspec list --json` gives its completed and total tasks | `the change <name> has <n> of <total> tasks unchecked`                                  |
| Uncommitted changes | `git status --porcelain --untracked-files=normal` prints a line per change                                                                                                                                                                                                                                                  | `the working tree has <n> uncommitted changes`                                          |
| Unpushed commits    | `git rev-parse --verify --quiet origin/<branch>`, then `git rev-list --count origin/<branch>..HEAD`, with the branch of the attempt record                                                                                                                                                                                  | `the branch <branch> has <n> commits origin/<branch> lacks`                             |
| No remote branch    | `origin/<branch>` does not exist; it counts as unpushed                                                                                                                                                                                                                                                                     | `the branch <branch> has no remote branch origin/<branch>, so its commits are unpushed` |

The nouns are singular for a count of 1. A check that cannot be made is a
reason too, never a pass: the default branch, the change, the OpenSpec listing,
the status or the commit count that cannot be read names what failed, and a
change that `openspec list` does not report, or reports without task counts,
gives `openspec list reports no task count for the change <name>`.

In transition mode each reason is one entry of the report's reasons: the outcome
is `not-evaluable`, the report carries no handoff, nothing is written, and the
process exits 3. In answer mode the answer is `rejected`, with the detail
`<stage> is not finished: <reason>; <reason>` with `<stage>` being `implement`,
`verify`, `code-review`, `qa` or `external-review`, and the task keeps its
stage. For a task whose change has 11 of 12 tasks checked and an uncommitted
change:

```text
autonomous transition — started 2026-11-16T10:00:00.000Z
outcome: not-evaluable
task: linear DOT-121 → "Read GitHub blockers" → labels [personal, AFK, implement]
reasons:
  - the change read-github-blockers has 1 of 12 tasks unchecked
  - the working tree has 1 uncommitted change
```

### Entering and leaving external-review

The transition into `external-review` and the one out of it have checks of
their own, run by transition mode and again by the transition answer.

**Entering.** Any transition whose next stage is `external-review`, which is the
transition out of `qa`, runs two things before it writes any label, whichever
stage the task leaves: the check
guard, then the marking. The pull request is the open pull request of the
workspace branch of the task's latest attempt record, as the guards find the
workspace.

- The check guard refuses the task when a check of the pull request's head
  commit has failed, and names each failed check. A check that has not ended
  does not refuse it, and a review bot's check run is not a check of the pull
  request. An `AFK` QA runs its transition seconds after its last push,
  when CI has not ended, so refusing a running check would block it every time;
  a check that fails after the transition is a finding of the reviewer `ci` in
  the first round (see [The reported findings](#the-reported-findings)).
- The marking marks the pull request ready for review. A pull request that is
  already ready is left as it is.

When either fails, nothing is written, the transition is reported as not
applied (exit 3 in transition mode) and running it again repeats both. A task
whose workspace this machine does not hold, because it has no attempt record in
the state directory, is transitioned without the marking, and the report says
so; the wait marks the pull request ready on the machine that holds the
workspace (see [The wait](#the-wait)).

**Leaving.** The transition from `external-review` to `wrap-up` refuses the task
on the guards of a task in `code-review` (see
[The guards on leaving implement, verify, code-review, qa or external-review](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review)),
and also when:

- an open attempt of the stage has no publish receipt, has one whose digest is
  not its record's, or has one that is not a quiet round's;
- a check of the head commit has failed or has not ended.

Every reason that holds is reported, and nothing is written. An `AFK` task is
transitioned without a question and an `HITL` task on the human's approval; a
task whose autonomy is missing or in conflict is not transitioned. When the
tracker lacks the label `wrap-up`, nothing is written and the report names
`--bootstrap-labels`.

### Leaving qa

The transition from `qa` to `external-review` refuses the task on the guards of a
task in `code-review` (see
[The guards on leaving implement, verify, code-review, qa or external-review](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review)),
and also when an open attempt of the stage has no publish receipt, has one whose
digest is not its `findings.json`'s, has no QA comment receipt or has one whose
digest is not its `qa.json`'s (see [The publish receipt](#the-publish-receipt)
and [The QA comment receipt](#the-qa-comment-receipt)). Every reason that holds
is reported, nothing is written and the pull request stays a draft. An `AFK`
task is transitioned without a question and an `HITL` task on the human's
approval; a task whose autonomy is missing or in conflict is not transitioned.
When the tracker lacks the label `external-review`, nothing is written and the
report names `--bootstrap-labels`.

With a current QA comment receipt, the transition also refuses the task, whatever
its autonomy, while the attempt's `qa.json` holds a scenario whose verdict is
`failed`, naming the attempt and each failed scenario, or while that `qa.json`
cannot be read as a valid record. A failed scenario ends `passed` after its fix,
`flaky` when no repeat of its reproduction fails, `pre-existing`, or blocks the
attempt: it never leaves `qa` as `failed`. A `flaky` scenario does not stop
the transition.

A task with no open attempt of the stage is transitioned without the receipt
checks. The transition then runs the check guard and marks the pull request
ready for review, as for any transition into `external-review` (see
[Entering and leaving external-review](#entering-and-leaving-external-review)).

### Leaving wrap-up

The transition from `wrap-up` to `ready-to-merge` refuses the task, whatever its
autonomy, when:

- the working tree has uncommitted changes, or the branch has commits its remote
  branch lacks (the guards of a task in `code-review`; an unchecked task does not
  refuse it);
- an open attempt of the stage has no publish receipt, has one whose digest is
  not its record's, or has one that is not a quiet round's;
- an open attempt's quiet round was published before the open pull request's
  head commit was committed, so it did not read that head: the archive push waits
  for a later quiet round;
- the [merge guards](#the-merge-guards) of ready to merge fail or cannot be read:
  a draft pull request, a base branch that requires a merge queue, a failed or
  running check of the head commit (which holds the archive), an unresolved
  thread, or a merge state other than `CLEAN`;
- the branch's change is not archived while every task of it is checked. A
  branch that adds no change, or more than one, is refused with that reason;
  tasks left unchecked, for after the merge, let a change stay unarchived;
- an open attempt holds the `qa.json` of its replay and has no
  `qa-published.json`, or one whose digest differs from that `qa.json`, or that
  `qa.json` holds a scenario whose verdict is `failed` or cannot be read as a
  valid record. The reason names the attempt and each failed scenario. An
  attempt that wrote no `qa.json` is transitioned without these checks.

Every reason that holds is reported, nothing is written, and the merge guards are
read by calling them directly. A task with no open attempt of the stage, and
whose merge guards hold and whose change is archived, is transitioned without the
receipt checks. An `AFK` task is transitioned without a question; an `HITL` task
gets the approval question, which lists the unchecked tasks of the change, and
moves on `Approve`. A task whose autonomy is missing or in conflict is not
transitioned. When the tracker lacks the label `ready-to-merge`, nothing is
written and the report names `--bootstrap-labels`. A pull request whose base
branch requires a merge queue never passes the merge guards, so a quiet round's
refused transition blocks the attempt, and its reason names the merge queue.

GitHub may still report the merge state as `UNKNOWN` just after the quiet round
dismisses a review bot's request for changes. The guard reads the merge state
again, a bounded number of times, while it is `UNKNOWN`; a refusal after that
blocks the attempt, and a new attempt is a quiet round again.

## Persist mode

```text
/autonomous:run --apply --persist <attempt-id> [--json]
```

Persist mode saves what a grill-me, proposal, implementation, verification, code
review, QA, external review or wrap-up attempt produced.
What it saves depends on the attempt's stage:

| Stage         | Requires                               | Writes                                                                       |
| ------------- | -------------------------------------- | ---------------------------------------------------------------------------- |
| `grill-me`    | `definition.md` and `stage-summary.md` | The definition at the top of the description, the stage summary as a comment |
| `proposal`    | `stage-summary.md`                     | The stage summary as a comment; the description is never touched             |
| `implement`   | `stage-summary.md`                     | The stage summary as a comment; the description is never touched             |
| `verify`      | `stage-summary.md`                     | The stage summary as a comment; the description is never touched             |
| `code-review` | `stage-summary.md`                     | The stage summary as a comment; the description is never touched             |
| `qa`          | `stage-summary.md`                     | The stage summary as a comment; the description is never touched             |

| `external-review` | `stage-summary.md` | The stage summary as a comment; the description is never touched |
| `wrap-up` | `stage-summary.md` | The stage summary as a comment; the description is never touched |

The comment of every stage also ends with the attempt's
[session recommendation](#the-session-recommendation), when its session left one.

It reads what it wrote back and writes a receipt. It runs no step, so it needs
no quota and no judgement: it loads the configuration and builds the trackers,
nothing more. The [grill-me session](#what-the-session-does) runs it as step 4
of its closing, and the [proposal session](#what-the-session-does-1), the
[implementation session](#what-the-orchestrator-does), the verification session,
the code review session, the QA session, the external review session and the
wrap-up session in theirs; it can also be run from a shell, for instance to persist again after a
failure. Quote a GitHub attempt id, because the task id
contains `#`:

```bash
bun plugins/autonomous/src/run.ts --apply --persist linear:DOT-121:grill-me:1
bun plugins/autonomous/src/run.ts --apply --persist 'github:owner/name#12:grill-me:1'
```

These are usage errors (exit 1):

- `--persist` without `--apply`;
- `--persist` with any flag other than `--apply` and `--json`;
- a value that is not an attempt id, `<source>:<task>:<stage>:<n>`, or no value;
- `--persist` given twice.

Persist mode takes no [run lock](#the-run-lock). It writes new files beside the
attempt's record and never the record, and a periodic run that holds the lock
must not make the session of a waiting human fail.

### What persist mode requires

Persist mode writes nothing, reports the reasons and exits 3 unless all of these
hold:

- the attempt has a record, which can be read;
- the attempt is open: `pending`, `created`, `started` or `retained`. A
  `completed`, `aborted` or `discarded` attempt is refused;
- the attempt's stage is `grill-me`, `proposal`, `implement`, `verify`,
  `code-review`, `qa` or `external-review`; an attempt of the `test` stage is
  refused, with the reason `attempt <attempt-id> is a test attempt: persist mode
  takes only grill-me, proposal, implement, verify, code-review, qa and
  external-review attempts`;
- the attempt's source is enabled;
- the attempt's directory holds the files its stage requires (see the table
  above), and none is empty or only whitespace. The agent writes them; a reason
  names each file that is missing or empty. A proposal, implementation,
  verification, code review, QA or external review attempt's missing
  `definition.md` is not a reason;
- the attempt's `recommendation.json`, when there is one, can be read and is a
  valid [session recommendation](#the-session-recommendation). A missing one
  refuses nothing. The reasons name the file and each of its faults, with the
  values accepted, along with any missing document.

### What it writes

For a `grill-me` attempt, in this order, stopping at the first failure. A
`proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review`
attempt takes steps 1, 3 and 4 and skips step 2: it reads the task, posts its
comment and writes its receipt.

1. **Read.** The task is read again, right before the write, so a description
   edited while the grill ran is the one that is spliced.
2. **The description.** The new description is the definition above the original
   description, in the layout of
   [The description layout](#the-description-layout). It is written to
   `description.md` in the attempt's directory and handed to the tracker as a
   file. The task is then read back, and its description must hold the same
   text as the one written. A read that still shows the old description is read
   again (see [Read-backs and tracker lag](#read-backs-and-tracker-lag)), and
   the last read is the one compared. Two descriptions hold the same text when
   their Unicode letters and digits are equal, in order, after every Markdown
   link or image `[text](destination)` is replaced by its text. Whitespace and
   Markdown syntax are ignored, because trackers re-serialise Markdown: Linear
   changes the `-` list marker to `*`, wraps link destinations in `<>` and,
   some seconds after the save, turns an issue identifier such as `DOT-110`
   into a link to its issue. A link counts as its text, whatever its
   destination, so none of these changes the text. A missing description counts
   as empty. The read-back has three outcomes:
    - Identical apart from trailing whitespace: nothing more happens.
    - Not identical, but the same text: what the tracker returned is written to
      `description.read.md` in the attempt's directory, the report gets a
      [note](#the-persist-report), and persist mode goes on.
    - Different text: `description.read.md` is written too, and persist mode
      fails with the reason
      `<source> <id>: the description read back differs from the one written (read 6 times over 30 s); what the tracker returned is at <path>`.
3. **The comment.** The task's comments are read. When one of them has the
   header as its first line, nothing is posted. Otherwise the comment is the
   header, a blank line and the stage summary, ended by the recommendation's
   section when there is one (see below). It is written to `comment.md`
   and handed to the tracker as a file, and the comments are read back and must
   hold the header. A listing without it is read again, as for the description.
   When none holds it after the last read, persist mode fails with the reason
   `<source> <id>: the comment headed "<header>" was not found when read back (read 6 times over 30 s)`.
   The header is `autonomous · grill-me · <attempt-id> · definition saved`.
   For a proposal attempt it is
   `autonomous · proposal · <attempt-id> · stage summary saved`, for an
   implementation attempt
   `autonomous · implement · <attempt-id> · stage summary saved`, and for a
   verification attempt
   `autonomous · verify · <attempt-id> · stage summary saved`, and for a code
   review attempt
   `autonomous · code-review · <attempt-id> · stage summary saved`, for a QA
   attempt `autonomous · qa · <attempt-id> · stage summary saved`, and for an
   external review attempt
   `autonomous · external-review · <attempt-id> · stage summary saved`. For all of
   them but the grill, the comment is the only thing written to the task.

    With a recommendation, the comment ends with this section, after the stage
    summary, whose trailing whitespace is then dropped. A code fence or an HTML
    comment that the summary clearly leaves open is closed first, so that it
    does not hide the section. When persist mode cannot be sure that one is
    open, it adds nothing, and the section may not show. A `<` in the reason that
    could start an HTML tag is escaped, so that no word of it is hidden. The
    section is:

    ```markdown
    ## Session recommendation

    For `code-review`: model `opus`, effort `medium`. <reason>
    ```

4. **The receipt.** `persisted.json` is written in the attempt's directory,
   through a temporary file and a rename:

    ```json
    {
        "schema": "autonomous.persisted.v1",
        "attempt": "linear:DOT-121:grill-me:1",
        "task": { "source": "linear", "id": "DOT-121" },
        "at": "2026-11-03T10:00:00.000Z",
        "header": "autonomous · grill-me · linear:DOT-121:grill-me:1 · definition saved"
    }
    ```

    `at` is the start time of the run.

A failed write or read-back leaves no receipt and names the command or the
check that failed. What was written before the failure stays written. Each
tracker is handed the files with these commands:

| Method            | Linear                                   | GitHub                          | Beads                   |
| ----------------- | ---------------------------------------- | ------------------------------- | ----------------------- |
| Update the text   | `linear issue update --description-file` | `gh issue edit --body-file`     | `bd update --body-file` |
| Post the comment  | `linear issue comment add --body-file`   | `gh issue comment --body-file`  | `bd comments add -f`    |
| Read the comments | `linear issue comment list --json`       | `gh issue view --json comments` | `bd comments --json`    |

Persist mode is safe to repeat. The splice replaces the definition above the
separator and leaves the rest, and the comment is skipped once its header
exists, so a rerun after a partial failure converges without a second comment.
A rerun that succeeds writes the receipt again, with a new `at`; one that fails
leaves an earlier receipt as it was. A rerun checks `recommendation.json` again,
and, since it posts no second comment, one written or changed after the comment
was posted is not shown on the task. `launch` still reads the file as it stands.

### The persist report

Without `--json`, the report is text:

```text
autonomous persist — started 2026-11-03T10:00:00.000Z
outcome: advance
attempt: linear:DOT-121:grill-me:1
task: linear DOT-121 → "Fix the login"
description: written, read back
comment: posted, found
recommendation: proposal, --model opus --effort high (<reason>)
receipt: /home/me/.local/state/autonomous/attempts/linear/DOT-121/grill-me/1/persisted.json
```

A refusal names its reasons, writes nothing and leaves no receipt:

```text
autonomous persist — started 2026-11-03T10:00:00.000Z
outcome: not-evaluable
attempt: linear:DOT-121:grill-me:1
task: unread
description: not written
comment: not posted
recommendation: none
receipt: none
reasons:
  - /home/me/.local/state/autonomous/attempts/linear/DOT-121/grill-me/1/stage-summary.md is missing
```

The `description:` line reads `not written`, `written, read back` or `written,
not read back`. The `comment:` line reads `not posted`, `posted, found`,
`posted, not found` or `already posted, found`. The `recommendation:` line is
always printed. It shows the stage, the model, the effort and the reason of a
valid recommendation, also when persist mode stopped for another cause. It reads
`none` when the session left none, when the reasons name why it was refused, and
when persist mode stopped before it read the file.

When the tracker re-serialised the description and its text matches, the
receipt is written and the report adds a `notes:` block after `receipt:`, in
the shape of `reasons:`. A description in which the tracker linked an issue
identifier is such a case. The block is printed only when there is a note:

```text
autonomous persist — started 2026-11-03T10:00:00.000Z
outcome: advance
attempt: linear:DOT-121:grill-me:1
task: linear DOT-121 → "Fix the login"
description: written, read back
comment: posted, found
recommendation: proposal, --model opus --effort high (<reason>)
receipt: /home/me/.local/state/autonomous/attempts/linear/DOT-121/grill-me/1/persisted.json
notes:
  - linear DOT-121: the tracker re-serialised the description; its text matches what was written, and what it returned is at /home/me/.local/state/autonomous/attempts/linear/DOT-121/grill-me/1/description.read.md
```

When the text read back differs, the outcome is `not-evaluable`, the
`description:` line reads `written, not read back`, the receipt is `none` and
the reason is
`linear DOT-121: the description read back differs from the one written (read 6 times over 30 s); what the tracker returned is at /home/me/.local/state/autonomous/attempts/linear/DOT-121/grill-me/1/description.read.md`.

With `--json` the report is one document identified by
`schema: "autonomous.persist.v1"`:

```json
{
    "schema": "autonomous.persist.v1",
    "startedAt": "2026-11-03T10:00:00.000Z",
    "outcome": "advance",
    "attempt": "linear:DOT-121:grill-me:1",
    "task": { "source": "linear", "id": "DOT-121", "title": "Fix the login" },
    "written": { "description": true, "comment": "posted" },
    "readBack": { "description": true, "comment": true },
    "recommendation": {
        "stage": "proposal",
        "model": "opus",
        "effort": "high",
        "reason": "<reason>"
    },
    "notes": [],
    "reasons": [],
    "receipt": "/home/me/.local/state/autonomous/attempts/linear/DOT-121/grill-me/1/persisted.json"
}
```

| Field            | Content                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `schema`         | `autonomous.persist.v1`                                                                                                              |
| `startedAt`      | The start time of the run                                                                                                            |
| `outcome`        | `advance` exactly when the receipt was written, `not-evaluable` otherwise                                                            |
| `attempt`        | The attempt id that was given                                                                                                        |
| `task`           | `{ source, id, title }`, or `null` when the task was not read                                                                        |
| `written`        | `{ description, comment }`: whether the description was written, and the comment as `posted`, `existing` or `none`                   |
| `readBack`       | `{ description, comment }`: whether each was read back as written; for the description, the text must match                          |
| `recommendation` | `{ stage, model, effort, reason }` of the session recommendation, or `null` where the text line reads `none`                         |
| `notes`          | Always present, `[]` by default. What happened without stopping the persist; one note when the tracker re-serialised the description |
| `reasons`        | Why it stopped, in order; empty when the receipt was written                                                                         |
| `receipt`        | The path of `persisted.json` once written, otherwise `null`                                                                          |
| `config`         | `{ path, error }`, only when the configuration could not be loaded                                                                   |

For a proposal, an implementation, a verification, a code review, a QA or an
external review attempt the description is never written: the `description:`
line reads `not written` and, in the JSON document, `written.description` and
`readBack.description` are false, in a report whose outcome is still `advance`.

`existing` means an earlier run posted the comment, so this one posted none and
`readBack.comment` is true. When the configuration cannot be loaded, the error
is printed on stderr and, with `--json`, the document holds `config`, a null
task, no reasons and no notes; without `--json`, the error is on stderr only,
as in answer mode. The persist report never carries a handoff. The exit codes
are in [Exit codes](#exit-codes).

## Pull-request mode

```text
/autonomous:run --apply --pull-request <attempt-id> [--title <title>] [--json]
```

Pull-request mode gives a task its draft pull request. It finds the open pull
request of the attempt's workspace branch and reuses it, or pushes the branch
and opens one. It runs no step, so it needs no quota and no judgement. The
[grill-me session](#what-the-session-does) runs it as step 7 of its closing, the
[proposal session](#what-the-session-does-1) as its step 2, and it can be run
from a shell. Quote a GitHub attempt id, because the task id
contains `#`:

```bash
bun plugins/autonomous/src/run.ts --apply --pull-request linear:DOT-121:grill-me:1 --title 'feat(autonomous): read GitHub blockers'
```

These are usage errors (exit 1):

- `--pull-request` without `--apply`;
- `--pull-request` with any flag other than `--apply`, `--title` and `--json`;
- `--title` without `--pull-request`;
- a value that is not an attempt id, `<source>:<task>:<stage>:<n>`, or no value;
- `--pull-request` or `--title` given twice.

Pull-request mode takes no [run lock](#the-run-lock). It never writes the
attempt's record.

### What pull-request mode requires

The mode writes nothing, reports the reasons and exits 3 unless all of these
hold:

- the attempt has a record, which can be read;
- the attempt is open: `pending`, `created`, `started` or `retained`;
- the attempt's source is enabled;
- `gh` is installed and authenticated, and the repository's remote is on GitHub.
  This holds for every source, not only for GitHub tasks: a Linear or a Beads
  task gets its pull request through `gh` too.

In a clone with several GitHub remotes, such as a fork as `origin` and an
`upstream`, run `gh repo set-default <owner/repo>` once, with the repository
that gets the pull requests. Without it, `gh` may choose `upstream` and say
nothing. This mode, and every other one that writes to a pull request, ignores
`GH_REPO`, even when it names the right repository, so that a value left in the
shell cannot send a change to another one.

### What it does

Every command runs in the attempt's worktree. The mode never marks a pull
request ready, never merges it and never closes it, and it never forces a push
or skips a hook. In this order:

1. **Find.** `gh` lists the open pull requests of the workspace branch. When one
   exists, it is reused and nothing is pushed or opened. Only an open pull
   request counts: a branch whose earlier pull request was merged or closed
   gets a new one.
2. **Nothing to show.** The branch is compared with the repository's default
   branch. When it has no commit ahead of it, the mode adds one empty commit,
   `chore: open the pull request of <task id>`, so the pull request can exist.
   The exception is the parent of a split, a task with at least one open
   subtask: it gets no commit and no pull request. The mode reports
   `needed: false` with the reason and exits 0. A parent whose grill committed
   documentation has commits ahead and gets its pull request as any task does.
3. **Push.** `git push -u origin <branch>`. The repository's hooks run, and a
   rejected push opens nothing: the report names the failed command and the mode
   exits 3.
4. **Open.** A **draft** pull request against the default branch, with the
   title and the cover.
5. **Cover.** The description is written again on every run, whether the pull
   request was opened or reused.
6. **Labels.** Last, the pull request, opened or reused, is brought in line with
   the task as its tracker holds it then (see
   [The pull request labels](#the-pull-request-labels)). A failure is a warning
   among the reasons: the pull request is still reported, and the exit code is
   unchanged.

### The title

The title is the text of `--title` followed by a space and `(<task id>)`, unless the text
already ends with it: `feat(autonomous): read GitHub blockers` becomes
`feat(autonomous): read GitHub blockers (DOT-121)`. The agent writes the text in
the repository's own conventions. A title is required to open a pull request:
without one, nothing is pushed or opened and the mode exits 3, naming the
missing title. The parent of a split with no commit ahead needs no title,
because the mode checks it first and opens nothing. When a title is passed for a pull request that is already open,
the mode replaces its title, which lets a later stage correct it. When none is
passed, the title stays as it is.

### The cover

The pull request's description is its cover, written by code from the task as
its tracker holds it:

```markdown
Task: [DOT-121](https://linear.app/example/issue/DOT-121)
Parent: [DOT-120](https://linear.app/example/issue/DOT-120)

### Problem

…

### Solution

…
```

- `Task:` links the task. `Parent:` appears for a subtask and links its parent.
  A link is `[id](url)`, or the id in code when the tracker gives no URL, as
  Beads does.
- When the task's description holds a definition (see
  [The description layout](#the-description-layout)), the cover carries its
  `### Problem` and `### Solution` sections and none of the others.
- A task with no definition gets, in their place, the first paragraph of its
  description, cut to 500 characters.
- A task with no description gets the links only.

Code owns the description. The cover is rewritten on every run of the mode, so a
person's edit to the description is lost at the next stage. Edit the task
instead: that is where the cover comes from.

### The pull-request report

Without `--json`, the report is text: the header lines (`outcome`, `attempt`),
then `task`, `branch`, `base`, the pull request (`#<n> opened` or `reused`, its
URL and its title, or `none`, or `not needed`), `empty commit: added` or `none`,
`labels: none` or the labels (`labels: HITL, proposal, by-autonomous, bug`),
and a `reasons:` block when there are reasons.

With `--json` it is one document identified by
`schema: "autonomous.pull-request.v1"`:

```json
{
    "schema": "autonomous.pull-request.v1",
    "startedAt": "2026-11-13T10:40:00.000Z",
    "outcome": "advance",
    "attempt": "linear:DOT-121:grill-me:1",
    "task": { "source": "linear", "id": "DOT-121", "title": "Fix the login" },
    "branch": "example-dot-121",
    "base": "main",
    "needed": true,
    "pullRequest": {
        "number": 42,
        "url": "https://github.com/example/repo/pull/42",
        "title": "feat(autonomous): read GitHub blockers (DOT-121)",
        "action": "opened"
    },
    "emptyCommit": true,
    "labels": ["HITL", "proposal", "by-autonomous"],
    "reasons": []
}
```

| Field         | Content                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------ |
| `schema`      | `autonomous.pull-request.v1`                                                                     |
| `startedAt`   | The start time of the run                                                                        |
| `outcome`     | `advance` when a pull request is reported or none is needed, `not-evaluable` otherwise           |
| `attempt`     | The attempt id that was given                                                                    |
| `task`        | `{ source, id, title }`, or `null` when the task was not read                                    |
| `branch`      | The attempt's workspace branch                                                                   |
| `base`        | The repository's default branch                                                                  |
| `needed`      | `false` only for the parent of a split with no commit ahead of the base                          |
| `pullRequest` | `{ number, url, title, action }`, with `action` `opened` or `reused`, or `null` when none exists |
| `emptyCommit` | Whether the mode added the empty commit                                                          |
| `labels`      | The pull request labels the pull request ends with, whether it had them or this run added them   |
| `reasons`     | Why it stopped or opened nothing, in order, and the warnings of the labels                       |
| `config`      | `{ path, error }`, only when the configuration could not be loaded                               |

`labels` holds only the [pull request labels](#the-pull-request-labels), in the
contract's spelling. Any other label of the pull request is left out. When the
change of the labels fails, they are read again, because it may be half made. It
is `[]` when there is no pull request, when its labels could not be read, that
second time included, or when the update ran out of time. A failure shows under `reasons` as
`warning: pull request labels: <what failed>: <error>`, with the pull request
still reported.

When the configuration cannot be loaded, the error is printed on stderr and,
with `--json`, the document holds `config`, as in answer mode. The report never
carries a handoff. The exit codes are in [Exit codes](#exit-codes).

## The logbook

Each attempt of a stage leaves one logbook entry: a comment on the task's pull
request, short enough to catch up on the story without reading the work. It
differs from the stage summary. The summary is for the next agent and is saved
in the task's tracker. The entry is for a person reading the pull request: what
the agent did, what was decided and by whom, what it assumed, and what comes
next.

The agent writes the body, and code writes everything else. The entry is
published by [log mode](#log-mode), and discard mode publishes a short one of
its own (see [Discard mode](#discard-mode)).

### The body

The agent writes the body to `logbook-entry.md` in the attempt's directory. It
holds these sections, each as a level-3 heading (`###`) at the start of a line, and a
stage may add sections of its own:

```markdown
### What I did

### Decisions

### Assumptions

### Next stage
```

`none` is fine for Decisions or Assumptions. The proposal prompt adds the
section `### Proposal`, naming the OpenSpec change and its files, and the
implementation prompt the section `### Implementation`, listing the tasks of the
change done and the commits by subject. The QA prompt adds the section `### QA`,
with the commit tested, the scenarios by verdict, each flaky one named, what was
skipped and why, the findings by outcome and the URL of the attempt's QA comment,
and no capture of
its own (see [The QA comment](#the-qa-comment)). The grill-me prompt asks the
agent
to mark each decision as the agent's or the human's and to link the stage
summary from Next stage without repeating it. Code checks the body and does not
check who took a decision. It rejects the body, and publishes nothing, when:

- a required section is missing;
- What I did is empty;
- the body has more than 300 words, counting every whitespace-separated token
  of the file, headings included;
- the body names the home directory of the machine, because the entry is public
  in a public repository.

A rejection names every rule the body breaks at once, so one correction fixes
them all.

### The header

The agent never writes the header. Code writes it from the attempt's record and
its files, and puts it above the body:

<!-- prettier-ignore -->
```markdown
<!-- autonomous:logbook linear:DOT-121:grill-me:1 -->
### 🙋🔥 grill-me · attempt 1

`HITL` · `--model opus --effort high` · 2026-11-13 10:02 → 10:40 UTC (38 min) · answered `HITL` · 1 commit (`a1b2c3d`)
```

The first line is the marker, `<!-- autonomous:logbook <attempt-id> -->`, which
GitHub does not show. The heading carries the task's autonomy emoji right
before the stage's emoji (see
[Sessions and workspaces](#sessions-and-workspaces)), ❔ when the task has no
autonomy label, then the stage's name and the attempt number. The merge entry's
heading does the same. The entry of a discarded attempt shows no autonomy emoji. The facts line holds, in this order, and leaves out a value that
is not recorded:

- the task's autonomy label, read from its tracker when the mode runs;
- the agent arguments of the launch, from the record's `agentArgs` (a record
  from before the field has none);
- the start, the first `started` entry of the record, then the end, the time of
  the run, in UTC, and the duration;
- `answered <labels>`, from `transition.json`; when the record says the agent
  moved the task, as the `AFK` path of the proposal, the implementation and the
  verification, code review, QA and external review stages does, the text is
  ``moved to `implement` by the agent, with no answer`` instead, or
  ``moved to `verify` …`` for an implementation,
  ``moved to `code-review` …`` for a verification, or
  ``moved to `qa` …`` for a code review, ``moved to `external-review` …`` for a
  QA, or ``moved to `wrap-up` …`` for a quiet external review;
- the commits made on the branch since the start, as short ids, or `no commits`.
  The empty commit pull-request mode adds is not counted. The count is an
  approximation by time: a commit made by hand in the worktree during the
  attempt is counted too.

### The receipt

Log mode publishes at most one entry per attempt, and the marker is how it
knows. Before publishing, it reads the pull request's comments and skips the
publish when one starts with the marker. After publishing, it reads the comments
back, waiting out the read lag (see
[Read-backs and tracker lag](#read-backs-and-tracker-lag)), and checks that the
entry is among them. Only then does it write `logbook.json` in the attempt's
directory, through a temporary file and a rename:

```json
{
    "schema": "autonomous.logged.v1",
    "attempt": "linear:DOT-121:grill-me:1",
    "pullRequest": { "number": 42, "url": "https://github.com/example/repo/pull/42" },
    "at": "2026-11-13T10:40:00.000Z"
}
```

`at` is the start time of the run. `reconcile` looks for this file (see
[What it does to each attempt](#what-it-does-to-each-attempt)), and discard mode
publishes no entry when it exists.

## Log mode

```text
/autonomous:run --apply --log <attempt-id> [--json]
```

Log mode publishes the attempt's [logbook entry](#the-logbook). It runs no step.
The [grill-me session](#what-the-session-does) runs it as step 8 of its closing,
after pull-request mode, the [proposal session](#what-the-session-does-1), the
[implementation session](#what-the-orchestrator-does), the verification session
and the [QA session](#how-a-qa-closes) in theirs, and it can be run from a
shell, for instance again
after a rejected body. These are usage errors (exit 1):

- `--log` without `--apply`;
- `--log` with any flag other than `--apply` and `--json`;
- a value that is not an attempt id, `<source>:<task>:<stage>:<n>`, or no value;
- `--log` given twice.

Log mode takes no [run lock](#the-run-lock). It writes nothing, reports the
reasons and exits 3 unless the attempt has a readable record, is open and has an
enabled source; the attempt's directory holds `logbook-entry.md`; the body
passes the checks of [The body](#the-body); and the attempt's branch has an open
pull request. Log mode never opens a pull request: run pull-request mode first.
A failed publish or read-back leaves no receipt.

Running it again after success publishes nothing new, reports `existing` and
writes the receipt only if it is missing. A stage that is not registered is a
reason too: the entry's heading needs the stage's emoji.

For a `qa` attempt, log mode also rejects the entry, publishing nothing and
reporting the rule, when the body does not hold the URL that `qa-published.json`
records for the QA comment, or when the attempt has a recorded transition and no
`qa-published.json`. The QA comment is therefore published first, so the entry
can link to it (see [The QA comment receipt](#the-qa-comment-receipt)). An
attempt with neither, a [blocked QA](#a-blocked-afk-qa) whose QA comment mode
failed, has its entry published without the link.

### The log report

Without `--json`, the report is text: the header lines, then `task`,
`pull request`, `body` (the word count), `entry` (`published`, `already
published` or `not published`), `receipt`, and `notes:` and `reasons:` blocks
when there are any.

With `--json` it is one document identified by `schema: "autonomous.log.v1"`:

```json
{
    "schema": "autonomous.log.v1",
    "startedAt": "2026-11-13T10:40:00.000Z",
    "outcome": "advance",
    "attempt": "linear:DOT-121:grill-me:1",
    "task": { "source": "linear", "id": "DOT-121", "title": "Fix the login" },
    "pullRequest": { "number": 42, "url": "https://github.com/example/repo/pull/42" },
    "entry": "published",
    "words": 187,
    "notes": [],
    "reasons": [],
    "receipt": "/home/me/.local/state/autonomous/attempts/linear/DOT-121/grill-me/1/logbook.json"
}
```

| Field         | Content                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `schema`      | `autonomous.log.v1`                                                                                                       |
| `startedAt`   | The start time of the run                                                                                                 |
| `outcome`     | `advance` exactly when the receipt was written, `not-evaluable` otherwise                                                 |
| `attempt`     | The attempt id that was given                                                                                             |
| `task`        | `{ source, id, title }` once the attempt was read, or `null` when it was not                                              |
| `pullRequest` | `{ number, url }`, or `null` when the branch has no open pull request                                                     |
| `entry`       | `published` now, `existing` when an earlier run published it, or `none`                                                   |
| `words`       | The word count of the body, as the limit counts it; `null` when the body was not read                                     |
| `notes`       | What happened without stopping the mode, such as an unreadable `transition.json`, whose answer the header then leaves out |
| `reasons`     | Why it stopped, in order, every broken rule of the body included; empty when the receipt was written                      |
| `receipt`     | The path of `logbook.json` once written, otherwise `null`                                                                 |
| `config`      | `{ path, error }`, only when the configuration could not be loaded                                                        |

A rejected body for its length gives `entry: "none"`, the word count, a reason
that names the limit of 300 and no receipt. The exit codes are in
[Exit codes](#exit-codes).

## Publish mode

```text
/autonomous:run --apply --publish <attempt-id> [--json]
```

Publish mode publishes a code review attempt's findings on its pull request as
[finding threads](#finding-threads) and brings its
[walkthrough](#the-walkthrough) up to date. For a QA attempt it publishes the
findings only (see [Publish mode for a QA](#publish-mode-for-a-qa)). For an
external review attempt it answers the threads its record
links to and, in a quiet round, settles them (see
[Publish mode for an external review](#publish-mode-for-an-external-review)); a
wrap-up attempt's also puts decisions to a person in decision threads (see
[Publish mode for a wrap-up](#publish-mode-for-a-wrap-up)). It
runs no step, so it needs no quota and no judgement. The
[code review session](#what-the-orchestrator-does-when-it-closes-1) runs it right
after the checks pass, and again at the end of each human round, and the [QA
session](#how-a-qa-closes) runs it before it publishes the QA comment, and the
[external review session](#how-a-round-ends) and the [wrap-up
session](#how-a-wrap-up-round-ends) run it before they persist; it can
also be run from a shell, for instance to publish again after a failure. Quote a GitHub
attempt id, because the task id contains `#`:

```bash
bun plugins/autonomous/src/run.ts --apply --publish linear:DOT-121:code-review:1
bun plugins/autonomous/src/run.ts --apply --publish 'github:owner/name#12:code-review:1'
```

These are usage errors (exit 1):

- `--publish` without `--apply`;
- `--publish` with any flag other than `--apply` and `--json`;
- a value that is not an attempt id, `<source>:<task>:<stage>:<n>`, or no value;
- `--publish` given twice.

Publish mode takes no [run lock](#the-run-lock). It writes to the pull request
and, in the attempt's directory, new files beside the attempt's record, and never
the record.

### What publish mode requires

Publish mode posts nothing, reports the reasons and exits 3 unless all of these
hold, checked in this order:

- the attempt has a record, which can be read, and is open (`pending`,
  `created`, `started` or `retained`);
- the attempt's stage is `code-review`, `qa` or `external-review`; a `verify`
  attempt is refused, with a reason that says publish mode publishes
  `code-review`, `qa` and `external-review` attempts only;
- the attempt's directory holds `findings.json`, and it is a valid record (see
  [The findings record](#the-findings-record)); the report names
  the file and each field at fault, and its `attempt` is the one named;
- the workspace's branch has an open pull request; the reason names the branch
  and says to run `--pull-request <attempt>` first;
- the branch has no commit its remote branch lacks, after `git fetch --prune
  origin` in the workspace, since a thread can only be anchored to pushed lines;
  the reason names the unpushed commits;
- the pull request holds no pending review of the account: the reason names it
  and says to submit or delete it, then publish again.

Then it reads what it needs to place the threads: the pull request's final diff
from its merge base with the default branch, the change the branch adds, and
the threads already on the pull request. Nothing is posted before all of that
has been read.

### What it does

In order, stopping at the first failure; the next run continues from what was
posted:

1. **Validate.** The whole record is validated, and an invalid one publishes
   nothing.
2. **Plan.** For each entry that is published (see
   [What is published](#what-is-published)), and each unpublished entry linked to
   a thread, the mode decides which thread holds
   it, in this order: the thread the entry is linked to in the record's `thread`
   field; a thread this attempt already opened for it, found by its marker; an
   exact match; a new thread. The exact match is the backstop for a finding the
   record does not link: it continues a thread a code review published, open or
   resolved, whose file, side, line range and title are the same, the title
   compared ignoring case and whitespace. The report names each match. An entry
   linked to a thread the pull request lacks stops the run before any post.
3. **One review per round.** The new threads of one review round are posted in
   one review, with the event `COMMENT`, whose body is a three-line index of the
   round (the stage and round, the threads open and resolved, the review team's
   tier and skipped reviewers) and the hidden review marker. A round that opens
   no thread posts no review, and publish mode posts none of its own for a reply
   or a change of state (GitHub attaches an empty review to a reply by itself). A
   comment that no thread can hold goes in the body of its round's review; when
   the round opens no thread, such a comment is not posted, and a note says so.
   The threads the review opened are found again by their markers.
4. **Replies and resolutions.** For an entry whose thread exists, the mode
   replies with its state, resolves the thread when the finding is accounted for
   and unresolves it when it is open again. An entry that is not published gets a
   reply with its outcome and leaves the thread's state as it is. One post at a
   time.
5. **Read back.** The pull request's threads are read again, with the read lag
   of [Read-backs and tracker lag](#read-backs-and-tracker-lag), and every post
   of the run must be there in its state.
6. **The walkthrough.** It is brought up to date and, when it changed, saved (see
   [The walkthrough](#the-walkthrough)). A failure here never fails the publish.
7. **The receipt.** `published.json` is written in the attempt's directory,
   through a temporary file and a rename.

It is idempotent within an attempt. A finding whose marker for the attempt is
already on the pull request is not published again, and a state already
replied is not replied again, so running it twice posts nothing the second time
and exits 0, and a run cut short after the review resolves its threads on the
next run without a second review.

It touches only the threads a code review published, those addressed to the
attempt's stage and those the record links to, and, in a quiet round of an
external review, the threads that round answered. A thread of another reviewer, such as an
open CodeRabbit thread no entry links to, is never replied to, resolved or
unresolved.

It posts only `COMMENT` reviews, replies and resolutions. It never marks the
pull request ready for review, approves it or requests changes: the pull request
stays a draft. It posts with the `gh` account of the machine; the markers and the
folded trace, not the author, tell a stage's comments from the human's.

The receipt:

```json
{
    "schema": "autonomous.published.v1",
    "attempt": "linear:DOT-121:code-review:1",
    "pullRequest": { "number": 90, "url": "https://github.com/example/repo/pull/90" },
    "findingsDigest": "9f2c…",
    "walkthroughDigest": "41ab…",
    "publishedAt": "2026-11-25T10:30:00.000Z"
}
```

`findingsDigest` is the SHA-256 of the exact bytes of `findings.json` published,
and `walkthroughDigest` covers the saved walkthrough and its patch together: it
is the SHA-256 of the JSON array that holds the text of `walkthrough.json` and
of `walkthrough.patch`, or null when there is none. The transition waits for this receipt (see
[The publish receipt](#the-publish-receipt)): a `findings.json` that changed
after it needs a new publication.

### The publish report

Without `--json`, the report is text: the header lines, then `task`,
`pull request`, a block each for the threads opened, answered, resolved and
unresolved and for the exact matches (`none` when empty), the reviews posted,
`walkthrough`, `receipt`, and `notes:` and `reasons:` blocks when there are any.
For the first publication of a record with two findings:

```text
autonomous publish — started 2026-11-25T10:30:00.000Z
outcome: advance
attempt: linear:DOT-121:code-review:1
task: linear DOT-121 → "Read GitHub blockers"
pull request: #90 https://github.com/example/repo/pull/90
threads opened:
  - f1: https://github.com/example/repo/pull/90#discussion_r1001
  - f2: https://github.com/example/repo/pull/90#discussion_r1002
threads answered: none
threads resolved:
  - f1: https://github.com/example/repo/pull/90#discussion_r1001
threads unresolved: none
exact matches: none
reviews:
  - round 1: https://github.com/example/repo/pull/90#pullrequestreview-501
walkthrough: saved
receipt: /home/me/.local/state/autonomous/attempts/linear/DOT-121/code-review/1/published.json
```

With `--json` it is one document identified by `schema: "autonomous.publish.v1"`:

| Field         | Content                                                                                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`      | `autonomous.publish.v1`                                                                                                                                               |
| `startedAt`   | The start time of the run                                                                                                                                             |
| `outcome`     | `advance` exactly when the receipt was written, `not-evaluable` otherwise                                                                                             |
| `attempt`     | The attempt id that was given                                                                                                                                         |
| `task`        | `{ source, id, title }` once the attempt was read, or `null`                                                                                                          |
| `pullRequest` | `{ number, url }`, or `null` when the branch has no open pull request                                                                                                 |
| `threads`     | `{ opened, answered, resolved, unresolved }`, each a list of `{ finding, url }`; a reply by an exact match, and one to an unpublished linked entry, are in `answered` |
| `matches`     | The exact matches the run continued, as `{ finding, url }`                                                                                                            |
| `reviews`     | One `{ round, url }` per round whose new threads the run posted                                                                                                       |
| `walkthrough` | `{ outcome, reason }` with `outcome` `saved`, `unchanged` or `none`, or `null` when the run stopped before it                                                         |
| `notes`       | What the operator should know although the run went through                                                                                                           |
| `reasons`     | Why it stopped, in order; empty when the receipt was written                                                                                                          |
| `receipt`     | The path of `published.json` once written, otherwise `null`                                                                                                           |
| `config`      | `{ path, error }`, only when the configuration could not be loaded                                                                                                    |

The exit codes are in [Exit codes](#exit-codes).

### Publish mode for a QA

Publish mode accepts a `qa` attempt as well, with the same requirements as for
a code review: an open attempt, a valid `findings.json`, an open pull request
and no unpushed commit. It publishes the record as it publishes a code review's:
the same surviving findings, thread states, comment format, markers, anchoring,
single review per round, idempotency and receipt. It differs in seven things:

- A QA finding's folded trace holds its reproduction: the scenario's id, its
  steps and the commit it failed on.
- A QA publishes no walkthrough.
- A finding that fails the same on the base is published as a deferred finding
  whose status line says `pre-existing` and names its follow-up task. Its thread
  is resolved when the follow-up task was created and open when it is only
  proposed.
- The record links one entry to every open thread that carries `for=qa`, naming
  the scenario of the QA plan that tried it. When one has no entry, publish mode
  publishes nothing and names each thread. It answers each linked thread with a
  reply that says how: the scenario, its verdict and the fixing commit when there
  is one. It resolves the thread when its entry is accounted for (fixed, with its
  commit; refuted, because its scenario passed with QA evidence; dismissed, with a
  reason; or deferred to a created follow-up task) and leaves it open when the
  entry is blocked, a doubt, refuted with a `flaky` scenario, or deferred to a
  follow-up task only proposed. A `flaky` scenario's failure was seen once, so
  its reply names the proposed follow-up task, which the entry's scenario holds
  in `followUp`; an entry linked to such a thread without it publishes nothing.
- A record that passes a finding on to any stage publishes nothing, and the
  report names the entry and the destination. A QA fixes a finding, is blocked
  by it, or defers it to a follow-up task.
- A record that holds a doubt whose scenario's verdict is `failed` publishes
  nothing, and the report names the entry and the scenario: a failed scenario is
  a finding, never a doubt.
- A record that defers a surviving finding publishes nothing unless the entry
  names the scenario that tried it and that scenario ended `passed`, `flaky`
  or `pre-existing`; the report names the entry, the scenario and its verdict.
  A refuted finding is not concerned.

An entry that is not published, and linked to a thread, is answered as for a
code review (see
[A linked entry that is not published](#a-linked-entry-that-is-not-published)).

### Publish mode for an external review

Publish mode accepts an `external-review` attempt as well, with the same
requirements as for a code review: an open attempt, a valid `findings.json`, an
open pull request and no unpushed commit. What it does differs, because the
threads belong to review bots and to people, who must be able to answer before
anything closes (see
[ADR 0009](docs/adr/0009-external-review-runs-as-bounded-rounds-outside-the-wait.md)).

A round that acted:

- Each entry the record links to a thread is answered in that thread, with the
  entry's state and reason under a hidden `autonomous:resolution v1` marker. The
  status line names the commit of a fixed finding, and the reason otherwise,
  with the URL of the earlier decision when there is one: a finding the code
  review had decided is answered `not published (dismissed)` with the reason and
  the URL of that decision's thread when it has one.
- The thread is never resolved or unresolved, with one exception: a finding
  thread that a stage of the runner published follows the rules of any linked
  entry, so a fixed finding in a thread addressed with `for=external-review` is
  resolved.
- When the entry's reporter is a review bot whose `mention` is set, the reply
  starts with it; Pullfrog's is set by default. Without a mention the reply holds none (see
  [The review bots](#the-review-bots)). A reply in a thread that already holds a
  reply of an earlier external review attempt holds no mention either: the
  second answer is final.
- It never marks the pull request ready, approves it or requests changes, and a
  bot thread no entry links to is left alone.

A quiet round, whose record holds a top-level `quiet: true`, does the above and
then, after the entries:

1. **Resolves the answered threads.** Every unresolved thread whose last comment
   is an external review reply that accounts for its finding (fixed, refuted,
   dismissed, settled, or deferred to a created follow-up task) is resolved. It
   leaves open a thread with a later comment, a thread whose last reply says
   blocked, asked or deferred to a proposed task, and a human reviewer's thread
   whose finding was not fixed, which the person who opened it closes.
2. **Dismisses a review bot's request for changes.** Each review of a configured
   review bot in the state `CHANGES_REQUESTED` is dismissed when none of that
   bot's threads is unresolved, with a message that starts with `Addressed:` and
   counts the threads fixed and the threads answered. A review of anyone else is
   never dismissed.

The mode reads the resolutions and dismissals back in their state before it
writes the receipt, and the receipt records `quiet`. A thread read back open, or
a review read back undismissed, writes no receipt and exits 3.

The field `quiet` is accepted only for an external review attempt whose record
holds no entry sent to fix. Any other record that holds it, such as a code
review's, publishes nothing and exits 3 naming the field. A record without the
field reads as before.

### Publish mode for a wrap-up

Publish mode accepts a `wrap-up` attempt as well, with the same requirements as
for an external review: an open attempt, a valid `findings.json`, an open pull
request and no unpushed commit. It answers a review bot's thread as an external
review does, leaving it open for the quiet round, and every other linked thread
as any linked entry, whatever stage or reviewer started it. It differs in these
ways:

- **Decisions.** An entry may leave its decision to the person, with its options,
  the reply word of each and its recommendation. Publish mode puts it in a
  [decision thread](#decision-threads), lists each thread's URL in its report and
  posts no second decision for an entry whose marker for the attempt is already
  on the pull request. It publishes nothing, naming the entry, for a reply word
  used twice, a recommendation outside the options, or a decision in another
  stage's record. A decision of an earlier attempt that is put again is posted
  again in the same thread.
- **A person's decision.** An entry carries a person's decision only by naming a
  reply in its decision thread whose first word is the option chosen. Publish mode
  answers the thread with that option's outcome and the rest of the reply as its
  reason, and resolves it when the outcome accounts for the finding, even a review
  bot's thread. An entry whose named reply is not in the thread, is no trusted
  person's or starts with another word publishes nothing, and the report names the
  entry and exits 3.
- **A human reviewer's finding.** An entry that refutes, dismisses or defers it
  carries a trusted person's decision or leaves the decision to the person;
  otherwise nothing is published and the report names the entry.
- **A decision made in an `HITL` session.** An entry may name the session as the
  source of the human's decision. Publish mode answers and resolves its thread as
  for a reply, and refuses that source for an `AFK` task.
- **A thread of an untrusted author.** Publish mode quotes none of its text. A
  record links an entry to it only to leave its decision to the person, with the
  options `adopt` and `dismiss`, or to carry a trusted person's decision.
  Comments of untrusted authors never keep a thread open or make its answer
  contested.
- **Any stage's thread.** The threads it may change include the ones a stage of
  the runner published, the ones addressed to it, the ones the record links to and,
  in a quiet round, the ones an external review or wrap-up attempt answered.
- **A second answer.** A reply in a bot's thread that already holds a reply of an
  earlier external review or wrap-up attempt holds no mention of the bot.

A quiet round, whose record holds `quiet: true` and no entry sent to fix, resolves
the answered threads and dismisses a review bot's request for changes as the
quiet round of an external review does, with the replies of either stage counting.
It leaves open a thread with a later comment, a thread whose last reply says
blocked, asked or deferred to a proposed task, a decision thread no trusted person
has replied to, and a human reviewer's thread whose finding was not fixed. A
`wrap-up` attempt's record is the only other one that may hold `quiet`.

## QA comment mode

```text
/autonomous:run --apply --qa-comment <attempt-id> [--json]
```

QA comment mode publishes the QA comment of a `qa` attempt on its pull request,
with the QA evidence uploaded as attachments of that one comment. It accepts a
`wrap-up` attempt as well, for the replay of its QA scenarios (see [The QA
replay](#the-qa-replay)). It runs no
step, so it needs no quota and no judgement. The [QA session](#how-a-qa-closes)
runs it after publish mode and before it persists, and it can be run from a
shell, for instance again after a failure. The comment is written by code from
the attempt's record, never from the agent's free text (see
[ADR 0011](docs/adr/0011-qa-evidence-lives-in-a-pull-request-comment.md)). Quote
a GitHub attempt id, because the task id contains `#`:

```bash
bun plugins/autonomous/src/run.ts --apply --qa-comment linear:DOT-121:qa:1
bun plugins/autonomous/src/run.ts --apply --qa-comment 'github:owner/name#12:qa:1'
```

These are usage errors (exit 1):

- `--qa-comment` without `--apply`;
- `--qa-comment` with any flag other than `--apply` and `--json`;
- a value that is not an attempt id, `<source>:<task>:<stage>:<n>`, or no value.

QA comment mode takes no [run lock](#the-run-lock). It posts one comment on the
pull request and writes, in the attempt's directory, a new file beside the
attempt's record. It never marks the pull request ready for review, approves it
or requests changes on it, and edits or deletes no other comment of it. The
workspace branch gains no commit and no evidence file.

### What QA comment mode requires

QA comment mode uploads and posts nothing, writes nothing, reports the reasons
and exits 3 unless all of these hold:

- the attempt has a record, which can be read, and is open (`pending`,
  `created`, `started` or `retained`); an unknown or `completed` attempt is
  refused;
- the attempt's stage is `qa`; an attempt of any other stage is refused, and the
  reason names the stage;
- the attempt's directory holds `qa.json`, and it is a valid record (see
  [The record of a QA](#the-record-of-a-qa));
- the workspace's branch has an open pull request;
- the branch has no commit its remote branch lacks, because the comment names the
  commit tested; the reason names the unpushed commit;
- the machine's `gh` is 2.99.0 or later; otherwise the reason names the version
  it needs;
- the evidence passes the limits below, and no text of the comment holds the
  machine's home directory.

### The record of a QA

The orchestrator writes the record to `qa.json` in the attempt's directory,
identified by `schema: "autonomous.qa.v1"`, and the evidence files in the
`evidence` directory beside it. It holds the commit tested, the base commit and
every scenario of the QA plan; for a QA skip it holds the skip instead:

```json
{
    "schema": "autonomous.qa.v1",
    "commit": "abc1234",
    "base": "9f8e7d6",
    "scenarios": [
        {
            "id": "login-expired-session",
            "title": "An expired session asks for a new login",
            "source": "acceptance criterion 2",
            "steps": ["Open the dashboard with an expired session", "Reload the page"],
            "expected": "The login page shows with the message \"Session expired\"",
            "verdict": "passed",
            "ranOn": ["abc1234"],
            "evidence": [
                {
                    "kind": "image",
                    "path": "evidence/login-after.png",
                    "caption": "The login page after the reload",
                    "commit": "abc1234",
                    "role": "after"
                }
            ],
            "mocks": [{ "name": "payment service", "writtenByQa": false }]
        }
    ]
}
```

- A scenario's `verdict` is `passed`, `flaky`, `failed`, `not run`, `skipped`
  or `pre-existing`. Only `not run` and `skipped` may hold no evidence: `not run`
  names its `reason` and `skipped` what is `missing`. A `pre-existing` scenario's
  `finding` names its proposed `followUp`.
- A `flaky` scenario failed, and no repeat of another teammate's reproduction
  did. It holds at least one capture of the failing run, marked
  `"failing": true`; its `repeats`, `{ "runs": 3, "failed": 0 }`, with at least
  one run and none failed, since a repeat that fails makes the scenario
  `failed`; and its `finding`'s proposed `followUp`. No other verdict carries
  `repeats` or a capture marked `failing`.
- An evidence entry is an `image`, a `gif` or a `video` with a `path` under
  `evidence/`; `text`, only when no image could be made, with the text and the
  `missingTool`; or `withheld`, with a `description` and a `reason`. A `role`,
  `before` or `after`, needs the `commit` the capture was taken on.
- A scenario's `ranOn` names every commit it ran on: the base when it ran
  there, the head, and each fixed head a fix check ran it on. It names at least
  one for `passed`, `flaky`, `failed` and `pre-existing`, the base and another
  commit for `pre-existing`, and none for `not run` and `skipped`. One capture
  shows one commit: the base needs a capture taken on it with the role `before`,
  and every other commit one with the role `after`, except a commit the
  scenario's fix superseded (its `finding.fix` names another commit of
  `ranOn`), which needs only its failing capture. A capture's `commit` must be
  one `ranOn` names.
- A mock names whether QA wrote it (`writtenByQa`) and the proposed `followUp`
  for a real one. A scenario's `finding` can hold the finding thread's URL, the
  follow-up task and the fixing commit.
- A QA skip holds no scenario that ran, and a `skip` with its `reason`,
  `no-end-user` or `not-runnable-here`, its file-by-file `justification`, and what
  is `missing` when something is.

The mode validates the whole record before it uploads or posts anything. A
record that does not parse, does not follow its schema, names an evidence file
that is missing or outside the `evidence` directory, gives a verdict other than
`not run` or `skipped` with no evidence, or holds captures that do not match the
commits a scenario ran on publishes nothing, and the report names the file and
each field at fault, the scenario included.

### The QA comment

The comment is in English and carries a hidden, versioned marker
`autonomous:qa v1` on its first line, naming the attempt and the digest of the
record it was written from. The marker, not the author, tells a QA comment from
any other comment of the pull request. It holds:

- **The head.** The stage and its emoji, the attempt number, the commit tested as
  a short id, the base commit when a scenario declares in `ranOn` that it ran on
  the base, and a count of the
  scenarios by verdict, with the flaky, the pre-existing and the skipped ones
  counted apart, as in `11 passed · 1 flaky`.
- **A summary table.** One row per scenario: its title, its verdict and a
  thumbnail of its first image, or a link to its evidence when it has none.
- **Each scenario.** Its title, where it comes from, the steps its end user
  takes, the expected result, the verdict and its evidence. An image shows in
  place, a GIF animated and a video as a player. API and terminal evidence is an
  image that marks what proves the verdict, and text, cut to that part, only
  when the record says no image could be made and which tool was missing. A
  scenario with no evidence shows the verdict `not run` and its reason.
- **Before and after.** For a scenario that ran on the base and on the head, or
  that failed and passed after its fix, the two captures side by side, labelled
  `before` and `after`, each naming the commit it was taken on.
- **Mocks.** A scenario that ran against a mock QA wrote says so, naming what was
  mocked, that it is not committed and the proposed follow-up task for a real one.
  A scenario that ran against a mock the repository ships names it, with no
  warning.
- **Pre-existing findings.** A scenario whose failure is the same on the base is
  shown as `pre-existing`, in the table and in its own part, with the base
  capture, the proposed follow-up task and the finding thread's URL when the
  record holds it. It is not counted among the failed scenarios of the change.
- **Flaky scenarios.** A scenario that failed and passed every repeat of its
  reproduction is shown as `🎲 flaky`, in the table and in its own part, with
  how many repeats passed, the capture of its failing run labelled
  `failing run` and the proposed follow-up task. It is not counted among the
  passed or the failed scenarios.
- **Skipped scenarios.** A scenario left out of a partial QA skip shows with the
  verdict `skipped`, in the table and under a heading of its own, with what is
  missing. `skipped` is not `not run`, which is a verdict with no evidence.
- **Withheld captures.** A capture the verdict check refused is not uploaded: the
  scenario's part holds the description and the reason in place of the image.

### A QA skip

For a QA skip the comment is short: the head, with the commit and the words
`QA skip`; the reason, which is that the change cannot reach its end user or that
what it reaches cannot be run on this machine; the justification, each file with
its reason when the change reaches nobody; and what is missing when something is.
It holds no table and no scenario, and uploads nothing. Its receipt is written as
for any QA comment.

### Attachments and their limits

Every image, GIF and video of the comment is uploaded as a GitHub attachment in
the one command that posts it, `gh pr comment --attach`, with the `gh` account of
the machine, and an image carries an alternative text that names its scenario.
No evidence file is committed to any branch or hosted anywhere else. The body
references each file by the same path string the command attaches, so the layout
is the mode's and not the session's.

Before it uploads anything, the mode refuses, publishing nothing and naming each
file with its size and the limit it breaks, every one of these:

| Refusal                                 | Limit                                                                            |
| --------------------------------------- | -------------------------------------------------------------------------------- |
| An image or a GIF over its size         | 10 MB                                                                            |
| A video over its size                   | The repository's: 10 MB when the owner is on a Free plan, 100 MB on any other    |
| A file of a type GitHub does not attach | `png`, `jpg`, `jpeg` and `gif` for an image, `mp4`, `mov` and `webm` for a video |
| More attachments than a comment takes   | 50                                                                               |
| A body over GitHub's comment limit      | 65,536 characters                                                                |

When GitHub does not show the owner's plan, the mode applies the 10 MB limit and
says so. No file is dropped, shrunk or converted silently: the fix is the
orchestrator's, who keeps a recording short or makes it a GIF.

### What QA evidence never shows

QA evidence holds synthetic data only. Evidence on a public repository is public,
and deleting the comment does not take an attachment back. A capture that shows
a secret, personal data, an absolute path or a detail of the machine is not
uploaded: the record marks it `withheld`, and the comment describes in words what
it showed and gives the reason. The verdict check is where such a capture is
stopped (see [Evidence, verdicts and the verdict check](#evidence-verdicts-and-the-verdict-check)).
The mode also rejects, publishing nothing, a comment whose text holds the home
directory of the machine, and a withheld capture with no description or no
reason.

### Idempotence

QA comment mode publishes at most one comment per attempt. Before it posts, it
reads the pull request's comments and looks for one whose marker names the
attempt.

- When that comment's marker holds the digest of the current `qa.json`, the mode
  uploads and posts nothing, writes the receipt if it is missing and exits 0. A
  run cut short after posting and before the receipt is finished this way.
- When the digest differs, the mode changes nothing, writes no receipt and exits
  3, reporting that the published comment shows another record.
- A QA comment of an earlier attempt is left as it is, and a new attempt
  publishes its own.

### The read-back and the receipt

After publishing, the mode reads the pull request's comments back and checks
that the QA comment is among them, with its marker and every attachment the
record expects. Only then does it write `qa-published.json` in the attempt's
directory, which holds the attempt id, the pull request, the comment's URL, the
digest of the exact `qa.json` it published and the time. A comment not found,
or one missing an attachment, writes no receipt and exits 3, naming the scenario
whose evidence is missing. A comment missing an attachment stays as it is and no
run posts another for the attempt, so neither a rerun nor a corrected `qa.json`
completes it: the report says that only discarding the attempt recovers. The
transition out of `qa` waits for this receipt (see
[The QA comment receipt](#the-qa-comment-receipt)).

When the upload or the post fails, the mode reports the failed command and its
reason, writes no receipt and exits 3. It never reports as published a comment
that is missing or that lacks an attachment, and never posts the comment's text
without its attachments as a fallback.

### The QA comment report

Without `--json`, the report is text: the header lines, then `task`,
`pull request`, `commit tested`, `comment` (`published`, `already published` or
`not published`, with its URL), `attachments uploaded`, `receipt`, and `notes:`
and `reasons:` blocks when there are any.

With `--json` it is one document identified by
`schema: "autonomous.qa-comment.v1"`:

```json
{
    "schema": "autonomous.qa-comment.v1",
    "startedAt": "2026-11-29T10:40:00.000Z",
    "outcome": "advance",
    "attempt": "linear:DOT-121:qa:1",
    "task": { "source": "linear", "id": "DOT-121", "title": "Fix the login" },
    "pullRequest": { "number": 42, "url": "https://github.com/example/repo/pull/42" },
    "comment": "https://github.com/example/repo/pull/42#issuecomment-1",
    "write": "published",
    "commit": "abc1234",
    "attachments": ["evidence/login-after.png"],
    "notes": [],
    "reasons": [],
    "receipt": "/home/me/.local/state/autonomous/attempts/linear/DOT-121/qa/1/qa-published.json"
}
```

| Field         | Content                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------- |
| `schema`      | `autonomous.qa-comment.v1`                                                                     |
| `startedAt`   | The start time of the run                                                                      |
| `outcome`     | `advance` exactly when the receipt was written or was already there, `not-evaluable` otherwise |
| `attempt`     | The attempt id that was given                                                                  |
| `task`        | `{ source, id, title }` once the attempt was read, or `null` when it was not                   |
| `pullRequest` | `{ number, url }`, or `null` when the branch has no open pull request                          |
| `comment`     | The URL of the QA comment, or `null`                                                           |
| `write`       | `published` now, `existing` when an earlier run published it, or `none`                        |
| `commit`      | The commit tested, from `qa.json`; `null` when it was not read                                 |
| `attachments` | The evidence files this run uploaded, as `qa.json` names them                                  |
| `notes`       | What the operator should know although the comment went through                                |
| `reasons`     | Why it stopped, in order, every fault of the record and every limit broken included            |
| `receipt`     | The path of `qa-published.json` once written, otherwise `null`                                 |
| `config`      | `{ path, error }`, only when the configuration could not be loaded                             |

A refused attempt, such as one of the `verify` stage, carries a reason naming the
stage, a null comment and no receipt. The exit codes are in
[Exit codes](#exit-codes).

## Return mode

```text
/autonomous:run --apply --return <attempt-id> [--json]
```

Return mode moves a task from `proposal` back to `grill-me`. A proposal session
runs it when the [obsolescence check](#the-obsolescence-check-in-proposal) finds
the task obsolete or drifted. The task is a [return to the
grill](GLOSSARY.md); it keeps its autonomy label, and the
mode asks no one and emits no handoff, whatever the autonomy.

It is not transition mode: it takes an attempt, not a task, and the transition
table gains no row for it. `<attempt-id>` is the id of an open `proposal`
attempt.

Return mode writes nothing and exits 3, with the reason, when:

- the attempt is unknown or not open, or its stage is not `proposal`;
- its task is closed, or carries neither `proposal` nor `grill-me`, or carries
  a stage label other than these two;
- the attempt's directory holds no persistence receipt. Run persist mode first,
  so the reason for the return is on the task before the task moves.

Otherwise it adds `grill-me`, reads the task back, removes `proposal`, reads it
back again and records the answer `return` in the attempt's `transition.json`,
so the logbook entry says how the attempt ended. A return cut short leaves both
labels, and running the mode again removes `proposal`. A `transition.json` that
cannot be written is reported as a reason; the task is still returned and the
exit code is 0.

After the last read-back, the task's open pull request is brought in line with
the task: it shows `grill-me` and no longer `proposal` (see
[The pull request labels](#the-pull-request-labels)). A failure is a warning
among the reasons; the task is still returned and the exit code is 0.

The report names the attempt and the task with its labels. It exits 0 when the
task carries `grill-me` and no `proposal`, and 3 otherwise; the codes are in
[Exit codes](#exit-codes). It combines only with `--apply` and `--json`.

## Close mode

```text
/autonomous:run --apply --close <attempt-id> --as done|cancelled --reason <text> [--link <ref>] [--json]
```

Close mode closes the task of an open grill-me attempt. Only a grill closes a
task, and only after the human confirms it in the session (see
[The obsolescence check in the grill](#the-obsolescence-check-in-the-grill)).

- `--as done` closes the task as the merge does. It requires `--link`, the pull
  request, commit or task where the work was done.
- `--as cancelled` is a [cancellation](GLOSSARY.md). `--link` is
  optional: the task that covers this one. Linear moves the issue to the team's
  state of type canceled, GitHub closes it with the reason `not planned`, and
  Beads runs `bd close` with the reason.

The comment goes first. It reads `autonomous · grill-me · <attempt-id> · closed
as <done|cancelled>` on its first line, then a blank line, the reason and the
link. Then the mode closes the task and reads both back. A close that fails
leaves the reason on the task, and a second run finds the comment by its first
line, posts nothing twice and retries the close. A task someone already closed
is not closed again. Close mode does not close or delete the task's pull
request.

Without `--apply`, `--as` or `--reason`, with `--as done` and no `--link`, or
with a flag other than `--json`, it is a usage error with exit code 1. It writes
nothing and exits 3, with the reason, when:

- the attempt is unknown or not open, or its stage is not `grill-me`;
- its task does not carry `grill-me`;
- the task already has a close comment of this attempt with the other outcome,
  so one attempt never records two outcomes.

A Linear team with no state of type canceled is the exception: the comment is
already on the task by then, so the mode exits 3 after leaving it, with the
reason naming the team.

The report names the attempt, the task, the comment (posted or already posted,
and whether it was found) and the close (closed or already closed, and whether
it was read back). It exits 0 when the comment is found and the task reads as
closed. The codes are in [Exit codes](#exit-codes).

## Finding threads

A finding thread is a review thread on the task's pull request that holds one
finding of a code review and its state. They are how findings reach the people
who merge, instead of a document (see
[ADR 0008](docs/adr/0008-findings-live-in-pull-request-threads.md)). Publish mode
writes them from the record the stage keeps.

### The findings record

The code review keeps its record in `findings.json` in the attempt's directory,
identified by `schema: "autonomous.findings.v1"`. The agent writes it and the
prompt describes it; publish mode validates all of it before it posts anything,
and a record that does not parse, does not follow the schema or names a location
outside the repository publishes nothing. It holds the attempt id, a `review`
object (the review team's `tier` and the reviewers it `skipped`, each with its
reason) and one entry per finding or doubt of every round, with these fields:

| Field         | Content                                                                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | Unique in the record                                                                                                                                                    |
| `round`       | `1` for the stage's round, `2` and later for human rounds                                                                                                               |
| `kind`        | `finding` or `doubt`                                                                                                                                                    |
| `reporters`   | At least one `{ reviewer, ids, engine? }`; `reviewer` is a review team reviewer, `verification` or `human`                                                              |
| `title`       | One line                                                                                                                                                                |
| `statement`   | One to three lines                                                                                                                                                      |
| `location`    | `line` (file, start and end line, `side` `new` or `old`), `file` or `change`, as the review team locates a finding                                                      |
| `severity`    | `CRITICAL`, `WARNING` or `SUGGESTION`; findings only                                                                                                                    |
| `label`       | `issue` or `suggestion`; findings only                                                                                                                                  |
| `destination` | For a finding `fix`, `pass-on`, `defer` or `dismiss`; for a doubt `settled`, `ask` or `publish`                                                                         |
| `reason`      | Why this destination                                                                                                                                                    |
| `refutation`  | `outcome` `survived`, `refuted` or `not-refuted`, and the `reproduction` or null; findings only                                                                         |
| `publication` | What happened to it: `fixed` with a commit, `deferred` with a `followUp` URL or a `proposedTitle`, `passed-on` with a stage, `blocked` with a reason, `asked` or `none` |
| `thread`      | The node id of the existing thread the entry continues, or null                                                                                                         |

### What is published

A finding is published only when it survived the refutation (to fix or defer) or
was not refuted and is passed on. A refuted finding, a dismissed one and a fixed
`SUGGESTION` are never published as a new thread. A doubt is published only when
its destination is `publish`. An entry the record links to an existing thread is
answered whatever its outcome, published or not (see
[A linked entry that is not published](#a-linked-entry-that-is-not-published)).

A thread's state follows the finding's outcome:

| Outcome                           | Thread   | Status line                                                               |
| --------------------------------- | -------- | ------------------------------------------------------------------------- |
| A fixed `CRITICAL` or `WARNING`   | Resolved | `fixed in <commit>`                                                       |
| Deferred, follow-up task created  | Resolved | `deferred to <URL>`                                                       |
| Deferred, follow-up only proposed | Open     | `deferred: follow-up proposed, "<title>"`                                 |
| Passed on to a later stage        | Open     | `passed on to QA #qa`, and generally `passed on to <Stage name> #<stage>` |
| Blocked                           | Open     | `blocked: <reason>`                                                       |
| A doubt                           | Open     | `open question`                                                           |

#### A linked entry that is not published

A refuted or dismissed finding and a settled or asked doubt are not published,
but the agent may have linked them to an existing thread: a
doubt of an earlier attempt that this attempt raised again and refuted, or the
human's own finding that the human withdrew in a human round. Publish mode
replies in that thread with one status line and the entry's reason, under a
hidden `autonomous:resolution` marker, and leaves the thread's state as it is:
it neither resolves nor unresolves it, so closing it is left to a person.

| Outcome of the linked entry   | Status line                           |
| ----------------------------- | ------------------------------------- |
| A refuted finding             | `not published (refuted): <reason>`   |
| A dismissed finding           | `not published (dismissed): <reason>` |
| A settled doubt               | `not published (settled): <reason>`   |
| A doubt the human answered    | `not published (asked): <reason>`     |
| Any other entry not published | `not published: <reason>`             |

A fixed `SUGGESTION` linked to a thread, such as a `nit:` the human left on
GitHub, is answered like a fixed `WARNING`: `fixed in <commit>`, and the thread
is resolved.

The reply is not posted twice in an attempt, and the report lists the thread
among those answered. The record has no state for a finding the human withdrew,
so it shows as `dismissed`. An unpublished entry linked to no thread posts
nothing.

A finding passed on carries the visible tag `#<stage>` and a hidden marker
`for=<stage>`, so the stage it is addressed to finds it: the code review's
prompt lists the open threads addressed to it, the external review's report lists
those addressed to it, and verification's `Code review`
findings come in the same way (see
[The input from verification](#the-input-from-verification)).

### The comment

Each comment is in English and opens with a Conventional Comments label:
`issue` or `suggestion` from the entry's label, and `question` for a doubt. The
label is decorated `(blocking)` for a `CRITICAL` finding and for every doubt.
Then come the statement, the status line, a folded trace (reporters, severity,
reproduction, tool versions) and hidden markers. References to follow-up tasks
are full URLs.

```text
issue (blocking): The retry loop never stops when the token is revoked.

Status: fixed in abc1234
<details><summary>Trace</summary>

Reported by code-review, codex · CRITICAL · reproduction: test/retry.test.ts "stops on revoked token" · Claude Code 2.1.330, codex 0.171.0
</details>
<!-- autonomous:finding v1 attempt=linear:DOT-121:code-review:1 finding=f3 -->
```

### The hidden markers

Each comment carries a versioned HTML comment, invisible on GitHub, that names
the attempt and, for a finding or a doubt, its id in the record:

| Marker                     | Where                                                                      |
| -------------------------- | -------------------------------------------------------------------------- |
| `autonomous:finding v1`    | The first comment of a thread; `for=<stage>` when the finding is passed on |
| `autonomous:doubt v1`      | The first comment of a thread that holds a doubt                           |
| `autonomous:resolution v1` | A reply that changes the thread's state, with `state=<publication state>`  |
| `autonomous:review v1`     | The body of a review, with its `round`                                     |
| `autonomous:decision v1`   | A comment that puts a decision to the person, beside the finding's marker  |

A thread is a code review thread when its first comment's marker names an
attempt of the `code-review` stage. The comments go out with the user's `gh`
account, so the author does not tell a stage's comment from the human's: the
markers do.

### Where a comment is anchored

A thread is anchored to the finding's line on the final diff when the diff holds
it; else to its file, at file level, when the diff changes that file; else to
the change's `proposal.md`, at file level, which is where a finding on the whole
change goes; and only when none of these is possible, in the body of the round's
review. The anchor is the finding's `side`: `new` for the lines of the pull
request, `old` for the lines it removed.

## The walkthrough

The walkthrough is the guided explanation of the pull request for the human who
reviews it. The review team writes a draft of it with its report (see
[The walkthrough guide](#the-walkthrough-guide)). Publish mode brings that draft
up to the pull request's final diff by code, with each published finding at its
place, saves it in Plannotator for the pull request and renders a short version
for the logbook. A fresh teammate never rewrites it: the draft's prose still
describes the change.

In order, from `review/walkthrough.json` in the attempt's directory:

1. **The final diff.** Every file of the final diff that the draft does not
   place goes to a trailing section titled "Code review fixes". Every other
   section, overview and summary stays as the draft wrote it, and a fixes
   section is added only when a file needs it. A renamed file is placed by its
   new path.
2. **The findings.** Each published finding appears in the walkthrough. When the
   final diff holds its line in one hunk, it is a note on that hunk, with the
   finding's label, statement, state and thread URL. Otherwise it is a line of the
   overview of the section that places its file, or of the first section for a
   finding on the whole change, in the form `- <label> on <file>: …`. A section
   holds at most 20 notes and a note at most 1000 characters; past either limit
   the finding goes to the overview.
3. **Validation.** The result is validated against the final diff's patch, as the
   review team validates its own guide. A walkthrough that fails validation is
   dropped.
4. **The save.** The walkthrough is saved with `plannotator guide import`, for the
   pull request's URL, only when its digest differs from the last one saved in the
   attempt. Running publish mode twice with nothing changed saves one walkthrough,
   and a human round that adds a fix saves a new one.

It leaves three files in the attempt's directory: `walkthrough.json`, the
walkthrough; `walkthrough.patch`, the patch it was validated against; and
`walkthrough.md`, a short rendering without headings, since the logbook nests it:
its title, its intent, and the title of each section with the count of findings
in it, `0` included. The agent sends the first two to an `HITL` human through the
Inbox and puts the rendering in the logbook entry's `### Code review` section.

There is no walkthrough, and the report says why, when the review team wrote no
draft (`review/walkthrough.json`), when Plannotator is not available, or when the
result fails validation. The threads are published all the same, no
walkthrough file is left, and the reason reaches the logbook entry. For an `HITL`
task the human round then runs on GitHub only.

**A known limit.** `plannotator guide import` (0.29.4) keeps each file's summary
and drops the per-hunk notes. The copy saved in Plannotator for the pull request
therefore lacks the finding notes, while `walkthrough.json` and the Inbox's
guided review keep them, and so does each finding's thread on GitHub.

## Configuration

Per-user settings live outside the plugin, in one JSON file validated as
strictly as the OpenUsage document: a missing file, a missing required field,
a mistyped field or an unknown field is an error naming the path, never a
default. The one exception is the [optional blocks](#optional-blocks)
below, whose missing keys take a shipped default. No credentials are stored in
it.

- Path: `~/.config/autonomous/config.json`, overridable with
  `AUTONOMOUS_CONFIG` (mainly for tests and machines with several roles).
- Schema: `autonomous.config.v1`.
- A missing file's error names the path and points to the example at
  `plugins/autonomous/config.example.json`.
- Without a configuration file a run stops at `reconcile`, its first step, and
  exits 3 (`not-evaluable`).

```json
{
    "schema": "autonomous.config.v1",
    "sources": {
        "linear": {
            "enabled": true,
            "scope": "personal",
            "aliases": { "grill-me": ["Grill Me"] }
        },
        "beads": {
            "enabled": true,
            "directory": "/path/to/beads/repo",
            "aliases": {
                "work": ["project:example"],
                "personal": ["project:personal"],
                "HITL": ["human"]
            }
        },
        "github": {
            "enabled": true,
            "repos": ["owner/repo"],
            "scope": "personal"
        }
    },
    "judgement": {
        "model": "claude-sonnet-5",
        "effort": "medium",
        "threshold": 0.95,
        "cap": 25,
        "batch": 20
    },
    "selection": {
        "model": "sonnet",
        "effort": "high"
    },
    "sessions": {
        "tool": "claude",
        "profile": null,
        "binary": null
    },
    "workspace": {
        "root": "~/WebstormProjects"
    },
    "naming": {
        "model": "haiku",
        "effort": "low"
    },
    "runner": {
        "grills": 1,
        "parallel": 3,
        "merges": 2,
        "intervalMinutes": 10,
        "updateCheckMinutes": 60
    },
    "review": {
        "tiers": {
            "S": { "maxLines": 150, "maxFiles": 5 },
            "M": { "maxLines": 600, "maxFiles": 20 }
        },
        "team": {
            "S": [
                { "reviewer": "walkthrough", "model": "opus", "effort": "medium" },
                { "reviewer": "code-review", "level": "medium", "model": "opus", "effort": "high" },
                { "reviewer": "codex", "effort": "medium" }
            ],
            "M": [
                { "reviewer": "walkthrough", "model": "opus", "effort": "medium" },
                { "reviewer": "code-review", "level": "high", "model": "opus", "effort": "high" },
                { "reviewer": "codex", "effort": "medium" },
                { "reviewer": "coderabbit" }
            ],
            "L": [
                { "reviewer": "walkthrough", "model": "opus", "effort": "medium" },
                { "reviewer": "code-review", "level": "xhigh", "model": "opus", "effort": "high" },
                { "reviewer": "codex", "effort": "high" },
                { "reviewer": "coderabbit" },
                { "reviewer": "tests-lens", "model": "opus", "effort": "high" }
            ]
        },
        "security": {
            "model": "opus",
            "effort": "high",
            "pathPatterns": ["auth", "secret", "(^|/)\\.env(\\.|$)"],
            "linePatterns": ["\\b(execFile|spawn)\\s*\\(", "\\beval\\s*\\("]
        }
    },
    "merge": {
        "method": "squash",
        "askAgainIterations": 10
    }
}
```

Per source:

- `enabled` — whether `label-triage` and `--bootstrap-labels` touch this
  source at all.
- `scope` — `"work"` or `"personal"`: the structural rule, which makes every
  task from this source evidence for that scope. It counts alongside any alias
  evidence: when they agree the scope is derived, and when they disagree the
  task is left for the human.
- `aliases` — legacy label names, per contract label, that count as evidence
  for that label without being the label itself. They are never removed from
  a task; the contract label is added alongside them.
- `directory` (Beads only) — the repository `bd` runs against (`-C`).
- `repos` (GitHub only) — the `owner/repo` list `gh` operates on.

`judgement` configures the LLM tier: `model` and `effort` passed to
`claude -p`, `threshold` (0-1) a group's confidence must meet to be written,
`cap` the maximum number of tasks judged in a run, `batch` the maximum number
of tasks sent to one `claude -p` call.

`selection` configures the LLM comparison of the `select` step: `model` and
`effort` passed to `claude -p`. It is required. A configuration file without
it is rejected with the path `selection`, so a file written for an earlier
version must gain the block. The rejection also reaches the
[labelling at creation](#labelling-at-creation) helper: until the block is
there, tasks created through it get no alias or structural evidence and no
judged labels, and `/autonomous:run` is not evaluable.

### Optional blocks

`sessions`, `workspace`, `naming`, `runner`, `review`, `merge`, `obsolescence`, `hosts`, `advice` and `teammates` are optional. The plugin ships
`plugins/autonomous/config.defaults.json`, and a key missing from the user's
file, or a whole missing block, takes the shipped value for that key. A
mistyped or unknown key is still an error naming its path, so a file written
for an earlier version keeps working unchanged. ADR 0003 records why these
blocks have defaults while `selection` stayed required. The shipped defaults:

| Key                                         | Default              | Meaning                                                                                                                                                                                    |
| ------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sessions.tool`                             | `claude`             | The agent each session runs: `claude` or `codex`. Any other value is rejected                                                                                                              |
| `sessions.manager`                          | `rex`                | The [session manager](#session-managers): `rex` or `aoe`. Optional. The `--session-manager` flag replaces it for a run. Any other value is rejected                                        |
| `sessions.profile`                          | `null`               | A setting of AoE only: the profile passed to every `aoe` command; `null` leaves `aoe`'s default. Accepted and ignored with Rex                                                             |
| `sessions.binary`                           | `null`               | The agent binary or wrapper, passed as `--cmd-override` in AoE and run as the terminal's command in Rex (`~` is expanded in both); `null` uses the tool's own                              |
| `workspace.root`                            | `~/WebstormProjects` | The directory whose git repositories a task is inferred against; `~` uses `HOME`                                                                                                           |
| `naming.model`                              | `haiku`              | `--model` of the `claude -p` call that names a session                                                                                                                                     |
| `naming.effort`                             | `low`                | `--effort` of that call                                                                                                                                                                    |
| `runner.grills`                             | `1`                  | The limit of [grill slots](#slots-and-the-capacity-step): an integer of 0 or more                                                                                                          |
| `runner.parallel`                           | `3`                  | The limit of work slots: an integer of 0 or more                                                                                                                                           |
| `runner.merges`                             | `2`                  | The limit of [merge slots](#slots-and-the-capacity-step): an integer of 0 or more                                                                                                          |
| `runner.intervalMinutes`                    | `10`                 | The minutes between two iterations of the loop: an integer of 1 or more                                                                                                                    |
| `runner.updateCheckMinutes`                 | `60`                 | The minutes between two [update checks](#the-update-check) of the loop: an integer of 0 or more. `0` turns every update check off. No flag sets it                                         |
| `review.tiers`                              | S 150/5, M 600/20    | The changed lines and files a diff may have to stay in tier `S`, then `M`                                                                                                                  |
| `review.team`                               | see below            | The reviewers each tier runs, with their model, effort and level                                                                                                                           |
| `review.security`                           | see below            | The path and line patterns that add the security reviewer, and its model and effort                                                                                                        |
| `review.external`                           | see below            | The review bots the external review waits for, its wait, its answer wait and its round limit                                                                                               |
| `merge.method`                              | `squash`             | How the ready to merge stage merges a pull request: `squash`, `merge` or `rebase`                                                                                                          |
| `merge.askAgainIterations`                  | `10`                 | The iterations of the loop a task waits after the answer `Later` before it is asked again: an integer of 1 or more                                                                         |
| `obsolescence.fullJudgementAfterDays`       | `30`                 | The age in days of a task's [last definition](GLOSSARY.md) above which the [obsolescence check](#the-obsolescence-check-in-the-grill) also makes a full judgement: an integer of 1 or more |
| `hosts`                                     | `[]`                 | The Rex hosts the loop may launch on, besides its own machine: a list of entries with only `label`. `[]` launches everything on the loop's machine                                         |
| `advice.enabled`                            | `true`               | Whether a launch advises each session's model and effort; `false` keeps the default pair                                                                                                   |
| `advice.judge`                              | `sonnet`, `medium`   | The `model` and `effort` of the judgement's `claude -p` call                                                                                                                               |
| `advice.stages`                             | see below            | The default `model` and `effort` of each advised stage, and its `pin`                                                                                                                      |
| `teammates.codex.mode`                      | `auto`               | Whether the implementation orchestrator may offer a Codex teammate: `auto` or `off`. Any other value is rejected                                                                           |
| `teammates.codex.minWeeklyRemainingPercent` | `20`                 | The share of Codex's weekly allowance that must remain for a teammate to be offered: a number from 0 to 100                                                                                |

When a run used a default, the text report's header gains a third line,
`defaults: sessions.tool, sessions.manager, naming.model`, listing the dotted keys in the order
of the table; with `--json` the report holds `config.defaulted`, the same list.
A run whose configuration sets every key shows neither.

The `review` block configures the review team. Its keys overlay one by one, so
a file that sets `review.team` replaces the whole team table, and a file that
sets `review.tiers` replaces both thresholds:

- `tiers` — `S` and `M`, each with `maxLines` and `maxFiles`, integers of 1 or
  more. A diff within both limits of `S` is tier `S`, else within both of `M` is
  tier `M`, else `L`. Added and deleted lines both count.
- `team` — exactly `S`, `M` and `L`, each a non-empty list of rows
  `{ "reviewer", "model"?, "effort"?, "level"? }`. `reviewer` is one of
  `walkthrough`, `code-review`, `codex`, `coderabbit`, `fallow-review`,
  `tests-lens` and `security-review`; `effort` and `level` are one of `low`,
  `medium`, `high`, `xhigh` and `max`. A teammate row (`walkthrough`,
  `tests-lens`) and a `code-review` row name their `model` and `effort`, and the
  teammate is started with them; a `codex` row names an `effort` and no model.
  The shipped table is the one set by the calibration. `S` runs `walkthrough`
  (`opus` at `medium`), `code-review` at `medium` (`opus` at `high`) and `codex`
  at `medium`; `M` adds `coderabbit` and raises `code-review` to `high`; `L`
  adds `tests-lens` (`opus` at `high`), `code-review` at `xhigh` and `codex` at
  `high`. `fallow-review` is in no shipped tier: it runs only in a table that
  lists it.
- `external` — the settings of the external review: `waitMinutes` (10),
  `runMinutes` (30), `answerWaitMinutes` (10), `rounds` (3) and `bots`. They are described in
  [The review bots](#the-review-bots).
- `security` — `pathPatterns`, matched case-insensitively against a changed
  path, and `linePatterns`, matched against an added line. Each is a JavaScript
  regular expression source: a pattern that is empty or does not compile is
  rejected with its path, for example `review.security.linePatterns[1]`. The
  shipped lists cover auth, token, secret, credential, crypto and permission
  paths, `.env` files, and added calls to `exec`, `execFile`, `spawn`, `eval`
  and `new Function`. The optional `model` (not empty) and `effort` (one of the
  values of a team row) set the security reviewer's engine, which is built by
  code and listed in no tier; they ship as `opus` at `high`, and a file that
  omits them leaves the reviewer on its session's own model.

The review CLI is the one consumer that works without a configuration file:
it then runs with the shipped `review` block. A file that exists is still
validated as a whole, and a bad `review` key stops the review with its path,
for example `review.tiers.S.maxLines`.

The `merge` block configures the [ready to merge stage](#the-ready-to-merge-stage):
`method` is the method of the merge, one of `squash`, `merge` and `rebase`, and
`askAgainIterations` is how many times the loop's interval a task waits after
`Later` (see [Answering Later](#answering-later)). Any other method, or a number
below 1 or not an integer, is rejected with the key's path, for example
`merge.method`.

The `obsolescence` block configures the [obsolescence check](#the-obsolescence-check-in-the-grill):
`fullJudgementAfterDays` is the age, in whole days from a task's last definition
to the launch, above which the run asks for the [full
judgement](GLOSSARY.md) besides the [quick
look](GLOSSARY.md). A task exactly at the threshold gets the quick
look only. A value below 1 or not an integer is rejected with the key's path,
`obsolescence.fullJudgementAfterDays`. Like every optional block it follows ADR
0003, and a run that used the default lists the key under `defaults:`.

The `hosts` block is a list of the Rex host labels the loop may
[dispatch](#dispatch) to, such as `[{ "label": "studio" }]`. The local host is
implicit and is never listed. Two labels for one computer both stay in, and only
the `dispatch` report says that they are the same computer. The order counts: it
settles a tie between two hosts. With the default `[]` the loop launches only on
its own machine. Each entry has only `label`, a non-empty string, and a label
appears once, compared without regard to case. A list in the file replaces the
shipped one whole, and a run that used the default lists `hosts` under
`defaults:`. A bad entry is
rejected with its path, for example `hosts[1].label`. Only a host listed here is
ever probed, whatever `rex hosts` lists. A host taken off the list gets no new
launch, and the loop follows the attempts it still holds until they end. A task
whose host it is waits until it is listed again.

The `advice` block configures the advice of each stage session's model and effort.
Its keys `enabled`, `judge` and `stages` overlay one by one, `judge` then
overlays its `model` and `effort` one by one, and `stages` overlays stage by
stage and each stage key by key, so a file may set `advice.judge.model` or
`advice.stages.implement.pin` alone. A key under `advice.stages` that is not an
advised stage, `test` included, is rejected with its path, and so is a `model`
that is empty or an `effort` outside `low` to `max`. `pin` keeps a stage at its
own default pair. Shipped, `grill-me`, `proposal`, `implement`, `verify`,
`code-review`, `qa`, `external-review` and `wrap-up` are `opus` and `high`,
`ready-to-merge` is `sonnet` and `low`, and every `pin` is `false`. A run that used a default lists each key under `defaults:`,
for example `advice.stages.implement.model`.

A limit of 0 is valid: that kind of slot is then always full. A negative or
fractional limit, or an interval below 1 or not an integer, is rejected with
the key's path, for example `runner.parallel`. A flag of the loop replaces the
file's value for that loop (`--grills` and `--parallel` only: the merge slot limit has no flag), so each setting takes the first of these that
exists: the flag, the key in the user's file, the shipped default.

## State mapping

A state mapping says which tracker state each stage label amounts to. When the
plugin changes a task's stage label, it then writes the state mapped to the new
stage. The label leads and the state follows: the plugin never reads a task's
state to decide anything. A stage with no mapping leaves the state as it is, and
so does a stage set when a task is created.

### Configuration

The mapping is in the configuration file, under `sources.linear.states` and
`sources.beads.states`:

```json
{
    "sources": {
        "linear": {
            "states": {
                "DOT": { "implement": "In Progress", "code-review": "In Review" }
            }
        },
        "beads": {
            "states": { "implement": "in_progress", "grill-me": "open" }
        }
    }
}
```

- Linear has one mapping per team, keyed by the team key, which is the text of a
  task's identifier before the first `-` (`DOT` for `DOT-172`). Beads has one
  mapping for its directory. GitHub has none.
- A mapping is an object from stage label to state name. An absent block means
  the scope was never asked. An empty object `{}` means it was asked and maps
  nothing, so the bootstrap does not ask again.
- A key that is not a stage label, or a state that is not a string, is rejected
  with its path. The Beads state `closed` is rejected when the file loads.
  Linear's finished states are not checked at load, only when the state is
  written.

### What writes the state

Every stage label change the plugin makes writes the mapped state after the
label is written: the transition, the return, label triage and the answers to
its questions. Label triage writes the states after all the
label writes of a run. The write is `linear issue update <id> --state <name>`
on Linear and `bd update <id> --status <status>` on Beads. Its result is the
command's exit code; the state is not read back.

### Notices

A state write that does not happen is a notice, never a failure of the stage
change:

```text
<source> <id>: state <S> of <team K | Beads directory D> not written: <reason>
```

The reason is that the scope's states could not be read, that the tracker has
no state with that name, that the state is finished, or the error of the write
command. When the states of a scope cannot be read, nothing is written for it.

### Finished states

A finished state is never written. On Linear it is a state of type completed or
canceled, one of type duplicate, or the state named Duplicate. On Beads it is
`closed`, or a status of category `done`. A mapping that names one produces a
notice at write time.

### The Beads listings

The Beads listings request the statuses `open` and `in_progress`, plus every
status the Beads mapping names, so a task in a mapped status stays listed. The
selection reader keeps requesting `blocked` and `deferred` as before; only
the visibility filter widens to the mapped statuses.

### The bootstrap's mapping questions

`--bootstrap-labels` saves no mapping. Its report shows, for each Linear team
and for the Beads directory of an enabled source, the states the scope offers,
its saved mapping, a Git automation warning and its mapping question. The JSON
document carries them as top-level `mappings` and `mappingQuestions`; the
text report ends with a `mapping questions: <JSON>` line.

- A scope with a saved mapping, an empty one included, is not asked.
- At most four questions are asked per bootstrap; the rest are asked at a later
  bootstrap.
- The question proposes a mapping, computed from the order of the scope's own
  states and recomputed when the answer arrives: the first not-started state for
  `grill-me` and `proposal`, the first started state for `implement`, and the
  last started state for the other stages. A stage whose phase has no state is
  left unchanged. The question shows a table of the nine stages with their
  proposed states and a numbered list of every state the scope offers.
- Its options are `Use this mapping` (saves the proposal), `Customize` (see
  below), `Leave unchanged` (saves `{}`) and `Later` (saves nothing). Typed
  through Other, the answer edits the proposal: `<stage>=<number or state name>`
  pairs separated by spaces, or `<stage>=none` to leave a stage unchanged, for
  example `implement=3 qa=none`. A stage not named keeps the proposed state.
- `Customize` saves nothing. The state mapping mode then reports one question
  per stage for that scope, nine in pipeline order. Each shows the proposed
  state and the numbered list, and offers up to four options: the proposed
  state, its neighbours in tracker order, and `Leave unchanged`. Other takes a
  number, a state name or `none`.
- A team whose states cannot be read makes Linear not evaluable, naming the
  command (exit 3); Beads and GitHub are still processed. A failed read of Git
  automation does the same.
- The Git automation warning is read for every team with a saved mapping, and
  names the states Linear's own Git automation moves issues to.

### State mapping mode

`/autonomous:run --apply --state-mapping <id>=<answer> [--state-mapping <id>=<answer>]... [--json]`
saves the answers to the bootstrap's questions and runs no step. It takes no
run lock. For each answer it reads the scope's states again, rejects the answer
when they changed since the question was asked, and rewrites the one entry of
the configuration file, validating before it replaces the file. Saved stages are
written in pipeline order, and a new team key goes last.

`<id>` is the question's id, and the answer is `proposed`, `customize`,
`none` or the typed text. The answers to the stage questions of a scope come in
the same run, each under its stage question's id (the scope's id and `:<stage>`),
and the scope is saved only when it receives them: a stage left unanswered takes
the proposed state, which the report states. A malformed or foreign id is rejected in the report (exit 3), while a malformed
`--state-mapping` value or a repeated id is a usage error (exit 1). One
rejected answer does not stop the others. The exit codes are in
[Exit codes](#exit-codes).

When an answer is `customize`, the report carries `mappingQuestions` (a
`mapping questions: <JSON>` line in the text report) and exits 0. The command
asks the bootstrap's questions in one round and the stage questions in rounds of
four, then runs the mode once with every stage answer. It passes only the answers
the user gave; see [`commands/run.md`](commands/run.md).

### Linear's Git automation

Turn off Linear's Git automation for the teams you map. It moves issues to a
state when a branch or pull request event happens, so the state can disagree
with the stage label until the next stage change. The bootstrap warns when it
finds it on.

### A configuration kept in a dotfiles manager

The mode rewrites `config.json` and normalises its formatting. A file kept in a
dotfiles manager then differs from its source: add the saved mapping back to the
source after saving it.

A `config.json` kept as a symbolic link is replaced by a regular file when a
mapping is saved, so the link to the managed source is lost. Copy the saved
mapping back to the link's source, then restore the link, or keep the file as a
copy.

## The label contract

Every task carries labels from three groups:

| Group    | Labels                                                                                                             | Rule                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| scope    | `work`, `personal`                                                                                                 | Exactly one. `work` is Nazaries work                                |
| autonomy | `AFK`, `HITL`                                                                                                      | Exactly one. It may be absent only while the stage is `grill-me`    |
| stage    | `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up`, `ready-to-merge` | Exactly one. Two stage labels are a conflict, for a human to settle |

Two labels of one group are a conflict, reported for a human to settle: neither
detection, label triage nor the bootstrap removes or replaces either label. A task in
`grill-me` with no autonomy label is complete: the contract reports its autonomy
as deferred, because the grill decides it, and label triage, selection and the
creation helper count a deferred autonomy as present. A task in `proposal` with
no autonomy label is missing its autonomy, and so is a task in `implement`,
`verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`.
Label triage decides AFK or HITL for a task in any of them.
`HITL` with `grill-me` is valid: the autonomy was decided ahead of the grill.

Scope and autonomy are properties, kept for the whole life of a task. The stage
says where the task is, and a transition replaces it (see
[Transition mode](#transition-mode)). There are nine transitions: `grill-me` to
`proposal`, `proposal` to `implement`, `implement` to `verify`, `verify` to
`code-review`, `code-review` to `qa`, `qa` to `external-review`,
`external-review` to `wrap-up`, `wrap-up` to `ready-to-merge`, and out of
`ready-to-merge`, which is the merge.
The last eight change no autonomy. The merge adds no label to the task: it
removes
`ready-to-merge`, and only once the task's pull request reads as merged.

`taken` belongs to no group. It is never required, never missing and never
in conflict, and label triage neither derives it nor asks about it. The runner writes
it, at launch (see [The `taken` label](#the-taken-label)).

`no-loop` belongs to no group either, with the same standing: never required,
never missing, never in conflict, and label triage neither derives it nor asks
about it. It means a person has chosen that only a named launch, one that
gives the task by name, starts the task's stages, and that selection never
chooses the task while it carries the label (see
[The `select` step](#the-select-step)). Only a person adds or removes it; the
runner never does.

`bug` belongs to no group either, with the same standing: never required,
never missing, never in conflict, and label triage and selection neither derive
it, ask about it nor act on whether a task is a bug. It means the pull request
of a bug task, and on Linear the bug task itself. A task that carries it keeps
every other contract label.

A task is a **bug task** when its tracker marks it as one, by its own means:

| Tracker | A bug task is                         |
| ------- | ------------------------------------- |
| Beads   | a task of type `bug`                  |
| GitHub  | an issue of issue type `Bug`          |
| Linear  | an issue that carries the label `bug` |

Linear has no issue types, so it uses the label. Nothing else makes a task a bug
task: a Beads task labelled `bug` with another type is not one, nor is a GitHub
issue labelled `bug` with no issue type. Triage and selection never use the
mark, and stage sessions advance a bug task like any other. The runner adds and
removes `bug` only on pull requests, where it follows whether the task is a bug
task (see [The pull request labels](#the-pull-request-labels)). It never adds or
removes it on a task or changes a task's type.

`triage-me` belongs to no group either, with the same standing: never required,
never missing, never in conflict. It marks a task whose scope or autonomy could
not be decided without the human. The label names no group: the group in doubt
is the scope or autonomy group that has no label on the task. `label-triage`
sets it, or a person does in the tracker, and the runner treats it the same
either way. While a task carries it, the task is not judged again and is never
selected (see [Marking the tasks left for the human](#marking-the-tasks-left-for-the-human)).

`by-autonomous` belongs to no group either, with the same standing: never
required, never missing and never in conflict. It means the runner has launched
at least one attempt of the task, at any stage, however the attempt ended. On the task, only
a launch sets it, whether selection or a named launch chose the task (see
[The `by-autonomous` label](#the-by-autonomous-label)). It is also one of the
[pull request labels](#the-pull-request-labels). The runner never removes
it, and the next launch of the task undoes a removal by hand. Label triage
neither derives it nor asks about it, selection ignores it, and neither the
triage judgement's prompt nor the selection comparison's prompt shows it. A
Beads subtask created with `bd create --parent` inherits its parent's labels,
this one included; where that matters, `bd label remove` fixes it.

`personal` is the user's own work. No scope has priority over the other in the
contract: which scope to prefer is the job of the
[`select` step](#the-select-step), by machine. `AFK` means an agent may
advance the task without a human; `HITL` means an agent may advance it, but a
human intervenes during or at the end of each stage; `grill-me` means the task
must be refined with a human in a grill before anyone works on it, and its
autonomy, when it has one, is provisional until the grill confirms it.
`proposal` means the task is ready for proposal preparation, its autonomy
decided and any grill it needed over. `implement` means the task has a
proposal and is ready to implement. `verify` means the task is implemented and
ready to verify against its proposal. `code-review` means the task is verified
and ready for code review. `qa` means the task has passed code review and is
ready for QA. `external-review` means the task has passed QA and is ready for
external review. `wrap-up`
means the task has passed external review and is ready for wrap-up.
`ready-to-merge` means the task is wrapped up and waits for a person to merge
its pull request. The loop runs the [wrap-up stage](#the-wrap-up-stage) for
`wrap-up` and the [ready to merge stage](#the-ready-to-merge-stage) for
`ready-to-merge`. `taken` means an
agent or a person is advancing the task now. `triage-me` means the task is
waiting for a person to decide its scope or autonomy. `no-loop` means a person
works the task by hand and has left it out of every selection.

Add `no-loop` to a task you work on by hand, so that no selection chooses it.
`taken` is the runner's mark that an attempt it launched is advancing the task.
A tracker status such as Beads `in_progress` does not count as either, so work
done by hand without `no-loop` can still be selected. Add `taken` by hand only
to block every launch, your own named launches included. A configuration that
declares aliases for `taken`, `triage-me`, `no-loop`, `bug` or `by-autonomous`
is rejected, and so is one that uses any contract label as an alias of another
label. The runner adds and removes `taken`
only for the attempts it launches (see [The `taken` label](#the-taken-label));
`label-triage` never does, and a `taken` you added by hand stays until you
remove it. The runner never adds or removes `no-loop`. It adds `by-autonomous`
to a task at launch and never removes it.

The loop never removes a label from a task, with three exceptions: a transition
removes the
stage it leaves and the autonomy labels its answer replaces, the runner
removes `taken`, and `label-triage` and its answers remove `triage-me`. Apart
from that, label triage and its answers only add labels. Nothing removes an
alias or any other label outside the contract.

On a task, spelling is exact and case-sensitive: `Grill Me` is not `grill-me`, and
`Proposal` is not `proposal`, `Code Review` is not `code-review`, and
`External Review` is not `external-review`, and Linear's `Bug` is not `bug`. Colours, applied where the tracker supports them:

| Label             | Colour    |
| ----------------- | --------- |
| `AFK`             | `#5e6ad2` |
| `HITL`            | `#eb5757` |
| `grill-me`        | `#f2994a` |
| `proposal`        | `#bb87fc` |
| `implement`       | `#26b5ce` |
| `verify`          | `#d6409f` |
| `code-review`     | `#a3e635` |
| `qa`              | `#0d9488` |
| `external-review` | `#8b5e3c` |
| `wrap-up`         | `#64748b` |
| `ready-to-merge`  | `#15803d` |
| `work`            | `#2f80ed` |
| `personal`        | `#27ae60` |
| `taken`           | `#95a2b3` |
| `triage-me`       | `#f2c94c` |
| `no-loop`         | `#374151` |
| `bug`             | `#d73a4a` |
| `by-autonomous`   | `#7c3aed` |

The loop never creates a label for a task. The only labels it creates on its own
are those a pull request needs (see
[The pull request labels](#the-pull-request-labels)). `--bootstrap-labels`
creates every contract label, `proposal`,
`implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up`,
`ready-to-merge`, `taken`, `triage-me`, `no-loop`, `bug` and `by-autonomous`
included: at workspace level on Linear (a same-name label in any team counts as present), per repo on GitHub, and not at all on Beads, where
labels exist only by use. It reads, creates and changes no GitHub issue type.

On Linear, a contract label that belongs to one team therefore counts as present
and the bootstrap creates nothing, but only that team's tasks can take it. For
another team's task, a launch that cannot add `taken` does not start, and one
that cannot add `by-autonomous` only warns. In Linear's label settings, move the
label to the workspace. When several teams have it, create a workspace label of
that name there and accept converting the team labels.

When a contract label is missing but a label whose name differs from it only in
case exists in the scope where the bootstrap looks for it, the bootstrap creates
nothing for it and reports it as `failed`, with the note `a label <variant>
differs only in case: rename it to <label> by hand`. It leaves the variant
untouched, and the bootstrap exits 3. Linear's workspace label `Bug` is the case
today: without the guard, the bootstrap would create a second label `bug` beside
it, and on GitHub it would meet an opaque "already exists" error.

The bootstrap also recolours. It changes every same-name contract label whose
colour differs from the table, in each scope where it appears. On Linear that
is the workspace and every team that has the label, each recoloured and
reported as its own `recoloured` entry. On GitHub it is one scope per
configured repository. Linear is recoloured through `linear api` with the
`issueLabelUpdate` mutation, because `linear-cli` 4.0.0 has no label update;
GitHub through `gh label edit --color`. Beads has no colours. Each recoloured
label is reported with the status `recoloured`, which the text report prints as
`recoloured AFK (was #000000)`. A recolour that fails counts as failed, which
makes the bootstrap exit 3, and the other labels are still processed. The
bootstrap never touches a label outside the contract, and never renames or
deletes one. Its JSON report keeps the schema `autonomous.bootstrap.v1`:
`recoloured` is one more value of a label's `status`.
Legacy names configured as `aliases` are evidence for a rule and are never
removed.

### The pull request labels

A task's pull request shows these labels of its task:

- its autonomy label;
- its stage label;
- `by-autonomous`, always;
- `bug`, when the task is a bug task.

They are for people, who can read and filter pull requests by them. Nothing
reads them to decide anything: no stage, triage, selection or merge rule does.
The runner reads them only to bring them in line with the task.

They follow the task. Bringing a pull request in line adds the labels it lacks,
and removes every other autonomy label, every other stage label, and `bug` when
the task is not a bug task. One changed by hand on the pull request goes back to
what the task says. Any other label is left alone, such as `dependencies`, or a
`work` added by hand.

The runner brings the pull request in line at these moments:

| Moment                                                                                                                                           | What the pull request then shows      |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| [Pull-request mode](#pull-request-mode) opened or reused it                                                                                      | The task as its tracker holds it then |
| A [transition](#transition-mode) was applied, by transition mode or by an answer                                                                 | The task after the move               |
| [Return mode](#return-mode) moved the task back to the grill                                                                                     | The task after the move               |
| A [launch](#the-launch-step) started a session, at any stage, for a selected or a supplied task                                                  | The task as the launch read it        |
| The task was finished after its [merge](#merging), by the answer or [by hand](#a-pull-request-merged-by-hand), or only its last read-back failed | The task, with no stage label         |

Between them the labels may lag. Label triage changes no label of a pull request,
and neither does `reconcile` when it completes an attempt whose launch was cut
short: the task's next launch or stage change does. A run without `--apply` and
the answer `later` change none either.

A transition, a return and a launch look for the open pull request of the task's
branch. With none, they write no label and give no warning. A transition takes
the repository and the branch from the task's latest attempt record on this
machine, of any stage, so a removed worktree does not matter. On a machine with
no attempt record of the task it warns instead.

A group shows one label or none. When the task has several labels of the
autonomy or stage group, or none, the pull request shows none of that group.
There is one exception: a task with no autonomy label that carries configured
aliases of exactly one autonomy label shows that label, never the alias. A Beads
task with `human`, an alias of `HITL`, shows `HITL`. Aliases of a stage do not
count.

A label the repository lacks is created there when a pull request needs it, with
the colour of the table above and no description. Only the labels that pull
request needs are created. This happens in any GitHub repository the loop works
in, listed in `github.repos` or not. A label the repository already has is used
as it is: an update never recolours or renames it. Letter case does not count
here, because GitHub ignores it in label names: a repository with `afk` shows
`afk`, and no `AFK` is created.

A failure is only a warning, in the report of the run that met it:

```text
warning: pull request labels: <what failed>: <error>
```

It never stops or undoes the launch, the stage change, the merge or the opening
of the pull request, and it never changes the outcome or the exit code. A label
that cannot be created does not hold back the others: the rest are added, and
those that no longer hold are removed. When the repository's labels cannot be
listed, nothing is added, and the removals are still made. One update has 60 s in
all; after that the run goes on with a warning. A command still running then is
not stopped, so a late change may put an old stage back until the task's next
launch or stage change.

The task's next launch or stage change tries again. After a merge there is none,
so a person removes a label left on the merged pull request.

On Bitbucket no label is created, added or removed, and the warning gives the
error of `gh`.

## Labelling at creation

With the plugin installed and enabled, `labelling-new-tasks` loads when a
session is about to create a new Linear, Beads or GitHub issue or task, whether
it uses a tracker CLI or Linear MCP. It does not apply to comments, edits,
closure or pull requests. It checks labels before creation. For an unresolved
group in an interactive session, it asks one question using that group's
options and reason, then checks the answer. When it cannot ask, it creates
with the confident labels and names each omitted group in its reply for the
next label triage run. It writes each contract label in its exact spelling (`work`,
`personal`, `AFK`, `HITL`, `grill-me`, `proposal`), so `afk` becomes `AFK` and
`Grill Me` becomes `grill-me`. A Beads task created under a parent gets
`--no-inherit-labels` and the parent's non-contract labels listed explicitly, so
its contract labels are exactly the ones the helper decided.

The skill triggers from its description, and a crowded skill listing can drop
it. When the listing exceeds its budget, Claude Code shortens descriptions to
fit: in a session listing 419 skills, `/context all` showed this one at
`< 20 tokens`, without its description, although it still triggered.
`/context` or `/doctor` shows whether the description is listed. Raising
`skillListingBudgetFraction` in user settings (the share of the context window
reserved for the listing, default `0.01`) makes room for it, and so does
setting other skills to `"name-only"` in `skillOverrides`. `skillOverrides`
does not apply to plugin skills, so this skill is turned off only by disabling
the plugin (`claude plugin disable autonomous`).

The creation-time helper checks the same label contract before a new Linear,
Beads or GitHub task is written. It reads `~/.config/autonomous/config.json`
(or `AUTONOMOUS_CONFIG`) for structural rules, aliases and
`judgement.threshold`, and prints the criteria from
`src/label-triage/criteria.md`. It does not read or write a tracker. If the
configuration is missing, it names the path and error, keeps valid labels
already supplied, and asks about the other scope and autonomy groups without
applying a judgement; the stage follows the autonomy and is not asked about.

```text
bun plugins/autonomous/src/label-at-creation/cli.ts prepare --source <linear|beads|github> [--repo <owner/name>] [--label <name>]... [--type <name>]
bun plugins/autonomous/src/label-at-creation/cli.ts decide  --source <linear|beads|github> [--repo <owner/name>] [--label <name>]... [--judged <scope|autonomy>=<label>[,<label>]@<confidence>]... [--judged bug=bug@<confidence>] [--type <name>]
```

`--source` is required. `--repo` is required for GitHub and rejected for the
other sources. Repeat `--label` for every label the new task will carry,
including user-named and inherited labels. In `decide`, repeat `--judged` for
each group the creating agent judges, `scope` or `autonomy`: the stage is never
judged, because it follows the autonomy. The confidence must be from 0 to 1.
`prepare` rejects `--judged`.

`--type <name>` gives the type the user named for the task. It is accepted for
Beads and GitHub, given once, and rejected for Linear, which has no issue types.
It is matched ignoring case against `bug`. `--judged bug=bug@<confidence>` is
the creating agent's judgement that the task is a bug, in the same form as the
groups with `bug` as the only label; the agent passes it only when it thinks the
task may be a bug, and no judgement means not a bug. Any other form, such as
`bug=AFK@0.9`, a confidence over 1 or a second bug judgement, is a usage error.

`prepare` prints the criteria verbatim, then `scope:`, `autonomy:` and `stage:`
lines. The scope and autonomy lines read `present <labels>`,
`derived <labels> (<evidence>)`, `conflict <labels>` or
`judge (<group labels>)`. The autonomy to judge lists `AFK, HITL, grill-me` for
a task with no stage label, and the autonomy of a task that will carry
`grill-me` reads `not needed (grill-me)`. The stage line reads:

- `present <labels>`, when the task will carry a stage label;
- `conflict <labels>`, when it will carry two;
- `derived proposal (autonomy <label>)`, when the autonomy is present or
  derived;
- `derived grill-me (<evidence>)`, when an alias for `grill-me` decides the
  autonomy;
- `follows autonomy`, when the autonomy is still to be judged.

After the stage line, `prepare` prints a `bug:` line: `bug: named (type bug)`,
`bug: named (label bug)` or `bug: named (type <type>)` when the user named a
type or a `bug` label, or `bug: judge (bug)` when nothing was named.

`decide` prints `apply: <labels>` (or `apply: none`) and an
`ask <group>: <reason>; options <labels>` line for each unresolved group. An
applied `AFK` or `HITL` brings `proposal` with it when the task carries no stage
label, and a `grill-me` judgement applies `grill-me` alone, with no autonomy
label. After the `ask` lines, `decide` prints a `bug:` line with the tracker's
mark for the create call: `bug: --type bug` for Beads, `bug: --type Bug` for
GitHub and `bug: --label bug` for Linear, or `bug: none`. The mark is set when
the user named a bug type or a `bug` label, which wins over any judgement, or
when the judgement is at or above `judgement.threshold`. It is `none` when no
bug judgement was given, or when the user named another type, which is kept. On
Beads and GitHub a `bug` label the user names becomes the type and is left out
of `apply:`, so a new task there carries the type and never the label. A
judgement below the threshold, or a judgement with no loadable configuration,
adds `ask bug: <reason>; options bug, not a bug`. The session then runs `decide`
again with the answer: `--type bug` or `--type Bug` (`--label bug` on Linear) for
`bug`, and no bug judgement for `not a bug`. A session that cannot ask creates
the task without the mark and says so. `grill-me` judged for a task that will carry a stage label is invalid, so
the autonomy is asked about. Both modes name a missing configuration. An
unconfigured GitHub repository is noted because the contract labels may not
exist there. A printed decision exits 0; invalid usage prints the usage text and
exits 1.

Its parts are tiered by the same rule as the run's steps:

| Part                                  | Tier |
| ------------------------------------- | ---- |
| evidence, validity and threshold      | code |
| judgement from the conversation       | llm  |
| questions and the tracker create call | llm  |

### Local eval suite

Run the creation-time evals from the repository root:

```bash
claude plugin eval plugins/autonomous \
  --scaffold --allow-tools 'Bash(*)' \
  --model claude-sonnet-5 --max-cost-usd 10 \
  --no-publish --trust-plugin
```

The cases run in isolated sessions. Some seed a temporary configuration or
Beads database with `--scaffold`; the Bash grant lets the agent inspect those
fixtures and attempt the create command. `claude-sonnet-5` is the pinned model
ID for comparing runs. The suite is run locally on demand because every case
and grader consumes account usage, and the tracker CLIs in the sandbox cannot
reach real credentials. Judge the attempted create call in the trace. A run
with an `error` is a failure even if a grader reports a passing score. The
results are ignored by git. The runs that built the skill are recorded in
`openspec/changes/archive/2026-09-30-add-label-at-creation-skill/evidence/`.

One case, `run-nobody-to-ask`, covers `/autonomous:run` instead: a run with
`--apply` whose report carries a handoff, in a session that cannot ask, must
end without answer mode and relay the report as the command's relay rule says.
The reply is the report in a code block, the exit-code line after it, and at
most one short sentence. The run ends `outcome: wait` with exit 2: it reaches
its handoff with every step evaluable and has nothing to launch. Its scaffold
puts a stand-in `openusage` ahead of the real one through the sandbox's shell
start-up files, so the quota gate advances without real credentials. It
enables only a scaffolded Beads database, whose task is created as `eval-1` so
the `handoff:` line is the same in every run. It creates
`$HOME/WebstormProjects`, the default workspace root, and sets
`runner.updateCheckMinutes` to 0, so the run calls no `claude plugin list`.

Two graders use `tool_used`: `ran-apply` and `no-answer-mode`. Four use a
regex on the last message: `outcome-line` (a line is exactly `outcome: wait`),
`handoff-line` (a line is exactly the `handoff:` line the scaffold prints),
`exit-code-line` (the first line after the block gives exit code 2) and
`one-sentence` (at most one sentence outside the block and the exit-code line).
The test `evals/run-nobody-to-ask.test.ts` builds each grader's regex from its
front matter and checks it against fixture replies made from a recorded
stdout: the exact relay and an allowed sentence pass, and each broken reply
fails the grader named for it.

The `handoff-line` literal holds the question text of `label-triage`. When
that text changes, `handoff-line` fails and the test's fixture goes stale.
Refresh both from a scratch run. Note the repository root before changing into
the scratch directory, so the two paths below resolve from it:

```sh
repo=$(git rev-parse --show-toplevel)
cd "$(mktemp -d)"
```

In that empty scratch directory and a scratch `HOME`, run
`sh "$repo"/plugins/autonomous/evals/run-nobody-to-ask/scaffold.sh` with the
stand-ins first on `PATH`, then run
`bun "$repo"/plugins/autonomous/src/run.ts --apply` from the same scratch
directory, never from the repository, so `bd` reads only the scaffolded
database. Check
that the report shows `update check off`, ends `outcome: wait` and exits 2.
Copy its `handoff:` line, escaped as a regex literal, into the pattern of
`graders/handoff-line.md`, writing each apostrophe as `\x27` so the pattern
does not depend on how the front matter's quotes are read, and the whole stdout
into the test's fixture. Run `bun run test` to confirm. The runs that built the
case are recorded in
`openspec/changes/archive/2026-10-04-add-interactive-handoff/evidence/interactive-check.md`,
and the runs of its current graders in the `evidence/eval-runs.md` of the
OpenSpec change `allow-one-sentence-around-the-relay`.

The two adversarial review cases scaffold a working `git` ahead of the macOS
`xcrun` shim at `/usr/bin/git`, which cannot write its cache in the eval
sandbox. Without it every `git` call fails and each session spends its turns
on git instead of the review.

## The `label-triage` step

Last in the run, after `launch`, so the run's own launch does not wait for it.
The run still holds the [run lock](#the-run-lock) during the triage, so another
run, or an iteration of a loop or task loop, that starts meanwhile waits for it.
The step also runs when `select`,
[`dispatch`](#dispatch) or `launch` does not advance; `launch` is skipped when
`select` or `dispatch` does not. It does not run when `reconcile`, `capacity` or
`quota-gate` does not advance, or with `--task`.

A run prints its report once every step has ended, so a run outside a loop, and
without `--task`, tells its launch on stderr before this step starts:
`▶ launched <autonomy><emoji> <stage> <source>:<id> · label-triage follows`. Such a run,
cut during this step, prints no report and leaves the session running, and the
`reconcile` step of a later run takes its attempt up.

The run's outcome is that of the first step that did not advance. When every
earlier step advanced and this step is `not-evaluable`, the run is
`not-evaluable` and exits with 3; the report still shows the launch. This step
pulls nothing: it uses the result of [`beads-pull`](#the-beads-pull-step).

It reads the open tasks of every
enabled source — Linear across all teams except completed, canceled and
`Duplicate` issues, Beads issues that are `open` or `in_progress`, GitHub open
issues per configured repo — and reports every task missing a label group or
carrying a group conflict.

Each missing group is first derived by a deterministic rule from its evidence
(aliases, the source's structural `scope`), and a group whose evidence
conflicts is listed for a human. A group with no evidence — usually autonomy,
and scope on a source without a structural rule — is derived by an LLM
judgement, batched and capped, ordered with `work` evidence first and then by
most recently updated. Only a group at or above the
configured `threshold`, and valid under the contract, is written, and only
with `--apply`: writes are additive, read back to confirm (a read that does not
show the write yet is read again, see
[Read-backs and tracker lag](#read-backs-and-tracker-lag)), and a source stops
writing on the first mismatch — nothing is removed but the `triage-me` mark (see
[Marking the tasks left for the human](#marking-the-tasks-left-for-the-human)). An unreadable source
makes the step `not-evaluable`; a failed judgement only drops the LLM's
contribution, and the step itself never blocks the run (`advance`) —
everything else is still listed for a human.

The report carries, per source and group, counts and
`source → task → labels → reason` lines (whether applied or only proposed,
the tier, the confidence), the tasks left for a human, and any write failure.
With `--apply` the step also marks the tasks it leaves for the human and
unmarks the tasks it finds complete, and the report lists both (see
[Marks in the report](#marks-in-the-report)). The counts are keyed by group, `scope`, `autonomy` and `stage`, and each JSON
record names its group. A source's line in the reasons reads
`<source>: N read, N complete, N missing scope, N missing autonomy, N missing stage, N in conflict`.
A deferred autonomy counts as complete. The JSON form carries one record per
derived group with its status, so an error rate can be measured from reports
alone, with no other state kept between runs.

A first `--apply` over an existing backlog can write hundreds of labels by
rule, and rule writes are uncapped. Each write is one add and one read-back, so
such a run issues over 1,000 CLI calls and exceeds the command's timeout. Run
without `--apply` first and read the report. Then run the `--apply` from a shell
(`bun plugins/autonomous/src/run.ts --apply`), not through
`/autonomous:run`. The current example is the first `--apply` after the upgrade
that introduced `proposal`, which writes it to every open task that has an
autonomy label and no stage label (see
[Labels the tracker lacks](#labels-the-tracker-lacks)).

### The stage and the autonomy decision

Scope and autonomy are decided; the stage is never judged or asked on its own.
It follows the autonomy (see [The label contract](#the-label-contract)):

- A task with an autonomy label and no stage label gets `proposal` by rule: tier
  `code`, confidence 1, reason `autonomy AFK is present`.
- An eligible autonomy decision of `AFK` or `HITL` for a task with no stage
  label also brings a `proposal` derivation, with tier `code`, confidence 1 and
  reason `follows autonomy AFK`.
- An eligible `grill-me` becomes a stage derivation. It keeps the decision's
  tier, confidence and reason, and no autonomy label and no `proposal` is
  written.
- While the autonomy is undecided, the stage stays missing. A task in `grill-me`
  without autonomy needs no autonomy decision.

The autonomy decision offers `AFK`, `HITL` and `grill-me` ("decide it in a
grill") only for a task with no stage label. For a task with a stage label,
whichever it is, it offers `AFK` and `HITL` only, so a `grill-me` judged for
such a task is invalid and is asked. The question and the validity check take their options
from the same function, so they cannot disagree.

Each decision is recorded in the group of the label it writes. The writes for a
task are ordered scope, autonomy, stage, so a write cut short leaves at worst an
autonomy without a stage, which the next run completes by rule. A run without
`--apply` lists every `proposal` it would write as proposed.

### Labels the tracker lacks

The step never writes a label the tracker lacks. With or without `--apply`, it
lists a source's labels once, the first time the source has something to write,
and checks each label against the listing:

| Source | A label is available when                       |
| ------ | ----------------------------------------------- |
| Linear | the workspace or any team has it                |
| GitHub | the task's own repository, `owner/name`, has it |
| Beads  | never checked: labels exist by use              |

A label the tracker lacks is not written. Its derivation stays `proposed`, with
the detail `<label> is missing on <source>; run --bootstrap-labels`, and the
step's reasons name the label. A run without `--apply` makes the same check and
reports the same detail, so a dry run previews what `--apply` would skip. The
task's other labels and the source's other writes continue. With `--apply`, a
listing that fails stops the source, as a failed write does; in a dry run it
adds a reason and stops nothing. After an upgrade, run `--bootstrap-labels` to
create `proposal`; until then its derivation stays proposed on Linear and on
GitHub. The first `--apply` after that adds `proposal` to every open task that
has an autonomy label and no stage label. That first run writes several hundred
labels, each write being one add plus one read-back. Read the list of proposed
`proposal` writes in the dry run first, then run that `--apply` from a shell
(`bun plugins/autonomous/src/run.ts --apply`), because the command's timeout
cannot hold it.

### Marking the tasks left for the human

`triage-me` (see [The label contract](#the-label-contract)) is the step's only
memory between runs, and it lives in the tracker. A run with `--apply` adds it,
as an additive write with its read-back, to every unmarked task for which the
run lists a scope or autonomy group for the human as `asked`. It is the last
write to that task, after the task's other labels, so a task that gains `work`
by rule and whose autonomy is judged at 0.70 ends with `work` and `triage-me`.
This holds in a run and in an iteration of the loop. Without `--apply` the mark
is reported as proposed and nothing is written.

The step does not mark:

- a task whose present labels conflict, when no other group is in doubt;
- a task not judged, such as one whose judgement failed;
- a task beyond the judgement cap;
- a task of a source whose writes stopped during the run.

A task the step left unmarked is judged again by the next run. When the tracker
lacks `triage-me`, the mark is not written: it is reported as proposed with the
detail `triage-me is missing on <source>; run --bootstrap-labels`, and the
task's other writes continue (see
[Labels the tracker lacks](#labels-the-tracker-lacks)).

A marked task is not judged again and does not count against the cap of judged
tasks. Rules and aliases still apply to it, and what they derive is written as
for any other task: a marked task that a person gave `AFK` gets `proposal` by
rule. A scope or autonomy group that no rule decides is listed for the human
with tier `marked` and no confidence, and `select` never takes the task (see
[The `select` step](#the-select-step)).

The mark comes off when the task is complete: it has a scope label, and either
an autonomy label with a stage label or the stage `grill-me`, and no group in
conflict, counting the labels the run wrote to it. It comes off in any of three
ways:

- a run with `--apply` finds the task complete, whether a person added the
  missing label in the tracker or a rule completed it in that run, and removes
  `triage-me` after the run's additive writes to the task succeeded;
- the answer that completes the task removes it (see
  [Applying an answer](#applying-an-answer));
- the person adds the missing label, and the next run with `--apply` removes it.

A marked task that is not complete keeps the label. Without `--apply` the removal
is reported as proposed. `triage-me` is the only label the label triage ever removes, and
it removes it through the tracker's own label removal with a read-back. A
removal that is not confirmed is reported as failed with the labels found, leaves
the step's outcome unchanged and stops no source: the next run tries again.

A person who removes `triage-me` without adding the missing label asks for a new
judgement: the next run judges the task again and marks it again if the doubt
stands.

### Marks in the report

After the derived labels, the text report shows one line per task marked or
unmarked by the run, as `source → task → triage-me` with the status `marked`,
`unmarked` or `proposed`, and under `triage-me:` the count of tasks that carried
`triage-me` when the run read them. The JSON data of the step carries the same
information as `marked` and `unmarked`, lists of
`{ source, taskId, status, detail }` with the status `applied`, `proposed` or
`failed`, and `markedRead`, the count. A record of a group listed with tier
`marked` has the status `asked`.

### Questions for the human

The step contributes one question to the [handoff](#the-handoff) for each
group it leaves for the human as `asked`, except on the tasks of a source
whose writes stopped during the run. A group is `asked` when:

- its judgement is below the threshold;
- its judgement is invalid under the contract;
- its evidence conflicts.

These are not `asked` and become no question; they stay only in the report:

- a group whose labels already on the task conflict, such as `work` and
  `personal`;
- a task not judged;
- a task beyond the cap.

Those three do not mark the task either (see
[Marking the tasks left for the human](#marking-the-tasks-left-for-the-human)).

Questions are ordered like the judgement:

1. tasks whose scope is `work` or has evidence for `work` come first;
2. then the most recently updated;
3. then by task id.

For the same task, the scope question comes before the autonomy question. The
handoff takes the first 4; the others stay in the report's "for the human"
list. `Later` is not remembered and the order does not depend on earlier
answers, so a question left for `Later` comes back at the same place in the
next round, and the questions after it wait until those ahead are answered or
labelled some other way.

The question text has up to three lines:

```text
<source> <taskId> "<title>": which <group> label?
Seen: labels [<labels on the task>] + written [<labels this run added>] → <labels> (<tier>, <confidence>) → <why it was left for the human> — <reason>
Description: <the first 300 characters of the description>
```

The second line shows what the run saw for the group, with the arrows of the
report's "for the human" line. `+ written [...]` names the labels this run has
already added to the task, such as a scope written by an alias rule, and is
left out when there are none. Only a judgement (`llm`) shows a confidence; a
rule's record (`code`) computes none and shows the tier alone. The third appears only when the run read a
description: the listing's, or for Linear, whose listing carries none, the one
the judgement read. Its whitespace is collapsed, and `…` marks a cut.

The options are the group's contract labels in contract order, each described
by its meaning (see [The label contract](#the-label-contract)), then `Later`:

| Group    | Options                            |
| -------- | ---------------------------------- |
| scope    | `work`, `personal`, `Later`        |
| autonomy | `AFK`, `HITL`, `grill-me`, `Later` |

`grill-me` is an autonomy option only for a task with no stage label; for a task
carrying `grill-me` or `proposal`, the autonomy question offers `AFK`, `HITL`
and `Later`. Only scope and autonomy are asked: the stage never becomes a
question.

An option the judgement chose keeps its place, and its description is
prefixed with `judged <confidence> · <reason> —` before the meaning, as in the
example below. It is not moved first: that would anchor a human answering
several questions in a row, and bias the answers that will measure the
judgement's error rate. Options on a question from conflicting evidence get no
prefix; the evidence is on the second line. `Later` has a null value and the
description `Leave it for a later run`. Both questions take a single choice.

The header is the task id when it has at most 12 characters, and the group
name otherwise: `DOT-104` for Linear `DOT-104`, `autonomy` or `scope` for Beads
`agentic-task-8v0`. The id is `label-triage:<source>:<taskId>:<group>`, with
`scope` or `autonomy` as the group; task ids contain no `:`.

An autonomy question for a Beads task with no stage label, judged `HITL` at
0.80, below a threshold of 0.95:

```json
{
    "id": "label-triage:beads:agentic-task-8v0:autonomy",
    "step": "label-triage",
    "header": "autonomy",
    "question": "beads agentic-task-8v0 \"Sync the dotfiles on login\": which autonomy label?\nSeen: labels [work] → HITL (llm, 0.80) → below threshold 0.95: 0.80 — The result needs a human check\nDescription: Run the sync script when a session starts.",
    "options": [
        {
            "label": "AFK",
            "value": "AFK",
            "description": "An agent may advance the task without a human."
        },
        {
            "label": "HITL",
            "value": "HITL",
            "description": "judged 0.80 · The result needs a human check — An agent may advance the task, but a human intervenes during or at the end of each stage."
        },
        {
            "label": "grill-me",
            "value": "grill-me",
            "description": "The task must be refined with a human in a grill before anyone works on it."
        },
        { "label": "Later", "value": null, "description": "Leave it for a later run" }
    ],
    "multiSelect": false
}
```

### Questions of marked tasks

A missing scope or autonomy group of a marked task that no rule or alias decides
is listed for the human as `asked`, with tier `marked`, no confidence and a
reason that names `triage-me`. It becomes a question under the same rules, order
and form as every other asked group, so a marked task with `work` evidence is
asked before an unmarked `personal` task judged in the same run. The question
shows the tier `marked` and no confidence on its second line, and no option
carries the `judged` prefix. A marked task's question for autonomy offers `AFK`,
`HITL`, `grill-me` and `Later`, in that order, when the task has no stage label.
The answer is routed and validated as any other (see
[Applying an answer](#applying-an-answer)).

### Applying an answer

In [answer mode](#answer-mode), the step applies an answer to one of its
questions only when three conditions hold:

- the answer names an enabled source;
- its labels are options of the question's group and are valid under the
  contract for the task's stage;
- the task, read again through its tracker, still has that group missing, and
  for a `grill-me` answer still has no stage label.

An `AFK` or `HITL` answer for a task without a stage label writes the autonomy
and `proposal`. A `grill-me` answer writes only `grill-me`.

An answer with a malformed id, an unknown or disabled source, an unknown
group, or labels that fail that check is `rejected`, with the reason. One
whose task now has the group present or in conflict is `skipped`, naming the
labels found, and nothing is written; so is a `grill-me` answer once the task
carries a stage label, naming it. One whose task cannot be read is `failed`,
naming the command that failed.

After an applied answer, the step removes `triage-me` when the task carried it
and, read back, is complete (see
[Marking the tasks left for the human](#marking-the-tasks-left-for-the-human)).
The answer is `applied` whether or not the removal succeeded, and a removal that
is not confirmed is named in its detail. An answer that leaves another group in
doubt keeps the label; `Later`, and an answer that is `skipped`, `rejected` or
`failed`, leave it too.

The remaining answers go through the same additive write, read-back (which
waits out read lag in the same way) and per-source stop as the step's own
writes, with the same check that the tracker has each label (see
[Labels the tracker lacks](#labels-the-tracker-lacks)).
Nothing is removed except `triage-me`, below. A label the tracker lacks makes that answer `failed`, naming
the label and `--bootstrap-labels`, without stopping the source. A
write error or a read-back mismatch, which ends with `(read 6 times over 30 s)`,
makes that answer `failed`, with the label sets, and stops further answers to
that source in the same invocation. The
answer takes precedence over the evidence and the judgement the run had for
that group: answering `work` to a scope question that arose from the alias
`nazaries` against the structural rule `personal` adds `work`, and `nazaries`
stays. Answers are not remembered for later runs. Whether the task is still
open is not checked: the answer arrives seconds after the run, and a label on
a task closed in the meantime is harmless.

### Active-account caveat

The judgement, and the comparison of the `select` step, run `claude -p` on the
account Claude Code is logged in as at that moment. That is the account the
quota gate checked, unless the login changed after the gate: the run does not
hold the login
([ADR 0006](docs/adr/0006-the-run-follows-the-active-account.md)). Both run in safe
mode with no tools, no hooks, no MCP servers and no session persistence,
because the prompt carries issue text anyone can write.

## The `beads-pull` step

The Beads database can have a remote that other machines share. `beads-pull`
pulls it once per run, after `quota-gate` and before any step reads a Beads task
to choose or launch it, so a task that another machine took, closed or marked
`no-loop` is read as such. A close can still be lost: `bd` merges the status by
last write, so a status change made here later and not pushed yet wins over it,
and the step cannot tell. No other step of a run pulls, except to retry a
[push](#beads-sync-around-dispatched-work) rejected as behind.

A run has the step when all of these hold:

- it has `--apply`;
- Beads is enabled;
- it has no `--task`, or its `--task` names a Beads task.

An iteration of the loop or of a task loop follows the same rule, and
`--no-handoff` changes nothing about it. A run without the step, or stopped by an
earlier one, has no entry for it in its report. The only `bd` sync commands it
can run are those of a
[push around dispatched work](#beads-sync-around-dispatched-work).
`--triage-questions` runs no step and pulls on its own (see
[Beads sync around the triage phase](#beads-sync-around-the-triage-phase)).

The step lists the database's remotes, pulls and checks that no conflict is
unresolved. A database with no remote is not pulled, gets no warning and the step
is `advance`. It pushes nothing and never resolves a conflict. The data of the
step has a `result`: `pulled`, `no-remote` or `failed`, the last with the `kind`,
`pull`, `conflict` or `unchecked` (the check for conflicts could not be made),
and the `error`.

It ends within 2 minutes, while the run holds the [run lock](#the-run-lock): the
pull itself has 55 s, and listing the remotes and checking for conflicts 30 s
each. A pull stopped by its limit has failed.

**A failure.** The pull fails when the remotes cannot be listed, when the pull
itself fails, when a conflict is unresolved after it or when the check for
conflicts cannot be made. The step's reason is `the pull failed: <error>` or
`a conflict is unresolved: <error>`, the second also for a check that cannot be
made. Nothing is retried within the run: the next run or iteration pulls again.

Without `--task` the step is still `advance`, so the other sources go on, and no
Beads task is launched:

- [`select`](#the-select-step) reads, excludes and finishes no Beads task, and
  its report has `skipped: beads: <reason>`;
- no Beads task becomes [stuck](#stuck-tasks) because of it. `need you` leaves
  out the stuck Beads tasks meanwhile, and one already told is not told again;
- a Beads task in `ready-to-merge` whose pull request a person merged is finished
  by the first run whose pull works;
- the loop's [no-loop line](#notices) waits for a selection that reads Beads;
- [`label-triage`](#the-label-triage-step) still triages the Beads tasks it
  reads, and asks no question about them.

With `--task beads:<id>` the step is `not-evaluable`: `launch` does not run and
the run exits with 3. A [task loop](#the-task-loop) does not end for it.

The loop tells when the pull starts to fail and when it no longer does (see
[Notices](#notices)).

## The `select` step

It comes after `reconcile`, `capacity`, `quota-gate` and, when the run has it,
[`beads-pull`](#the-beads-pull-step), and runs only when they all advanced. It
chooses the next work unit: a task together with its next stage, which
[`launch`](#the-launch-step) then takes. It writes nothing to any tracker,
except that with `--apply` it finishes a task in `ready-to-merge` whose pull
request was merged by hand (see [A pull request merged by
hand](#a-pull-request-merged-by-hand)). It asks the human nothing and
contributes no questions to the [handoff](#the-handoff).

Its outcomes:

| Outcome         | Exit | When                                                                                                                                                                                      |
| --------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `advance`       | 0    | A work unit was selected                                                                                                                                                                  |
| `wait`          | 2    | No task is a candidate, or every chosen task failed its prerequisites. The reasons give the count of excluded tasks per exclusion, then `beads skipped: <reason>` when Beads was left out |
| `not-evaluable` | 3    | The machine scope or a task could not be read, the LLM failed, or its answer was rejected. It never falls back to an order                                                                |

In order, the step:

1. Reads the machine scope from the `machineType` value of `chezmoi data`:
   `personal` or `work`. When `chezmoi` cannot be executed, exits non-zero,
   prints output that fails validation, or the value is missing or another
   string, the step is `not-evaluable` and its reason names `chezmoi data`.
   This happens before any tracker is read.
2. Reads the open tasks of every enabled source, with the same sources,
   open states, strict validation and 120 s limit that `label-triage` uses, and
   the closed tasks that still carry `ready-to-merge`, for the
   [merged-by-hand rule](#a-pull-request-merged-by-hand) alone. After a
   failed [Beads pull](#the-beads-pull-step) it does not read Beads. A
   read that fails makes the step `not-evaluable`, naming the source and the
   command. A Linear read is incomplete when the blocker relations of an open
   task (from `linear issue query --all-teams`) reach 100, the most
   `linear-cli` v4.0.0 returns; it counts as a failed read and the reason names
   that command. The children (from `linear issue view`) have no limit:
   that command returns every child. The relations
   of a completed or canceled issue are not checked: such an issue reaches
   selection only for the merged-by-hand rule, which reads none.

    Then it reads the details, in bulk, of the tasks that no check on the
    listing alone excludes. For Beads, one `bd list --all --json --limit 0` of
    every Beads task gives their children, open and closed. For Linear,
    `linear issue view` takes up to 40 issues per call. GitHub takes one call per
    task. A source with no task to detail gets no call. A failed call, or an
    answer that lacks a task asked for, makes the step `not-evaluable`, naming
    the source and the command: it is not retried, and no task merged by hand is
    finished in that run.

3. Excludes tasks, each reported once, under the first reason that applies:

    | Order | Exclusion                | When                                                                                                                                                                                                                                                    |
    | ----- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | 1     | classification           | A scope, autonomy or stage group is missing or in conflict; autonomy is not missing while the stage is `grill-me`                                                                                                                                       |
    | 2     | task loop                | A live [task loop](#the-task-loop) follows the task; the detail is `pid <pid>` of that task loop                                                                                                                                                        |
    | 3     | open attempt             | The task has an attempt, at any stage, that is open: `pending`, `created`, `started` or `retained`, or `completed` with a pending cleanup, on this machine or on another host                                                                           |
    | 4     | taken                    | The task carries `taken`                                                                                                                                                                                                                                |
    | 5     | triage-me                | The task carries `triage-me`                                                                                                                                                                                                                            |
    | 6     | no-loop                  | The task carries `no-loop`; never for a task supplied with `--task`                                                                                                                                                                                     |
    | 7     | unsupported stage        | Its next stage is not supported                                                                                                                                                                                                                         |
    | 8     | blocked                  | It has an open blocker                                                                                                                                                                                                                                  |
    | 9     | split                    | It has an open child, or its next stage is `proposal` and it has any child, open or closed                                                                                                                                                              |
    | 10    | its host is out          | The [task's host](#dispatch) is out, did not answer, has no quota (this machine too) or is no longer listed, or, on another machine, did not check the task (see below). In a run or a dry iteration, whenever the task's host is another machine       |
    | 11    | repository               | Repository inference does not find exactly one repository                                                                                                                                                                                               |
    | 12    | repository prerequisites | Its repository fails a repository prerequisite of its next stage                                                                                                                                                                                        |
    | 13    | waiting for your replies | Its next stage is `wrap-up` and a decision thread of its latest wrap-up round has no reply of a trusted person, or cannot be read (see [The wait for a person](#the-wait-for-a-person)); never for a task supplied with `--task`, except in a task loop |
    | 14    | waiting for a review     | Its next stage is `wrap-up` and its report holds nothing open but a trusted person's standing request for changes (see [The wait for a person](#the-wait-for-a-person)); never for a task supplied with `--task`, except in a task loop                 |
    | 15    | waiting for review bots  | Its next stage is `external-review` or `wrap-up` and its pull request is not settled, or cannot be read (see [The wait](#the-wait)); never for a task supplied with `--task`, except in a task loop                                                     |
    | 16    | merged                   | Its next stage is `ready-to-merge` and the pull request of its latest attempt's branch was merged (see [A pull request merged by hand](#a-pull-request-merged-by-hand))                                                                                 |
    | 17    | asked later              | Its next stage is `ready-to-merge` and the human answered `Later` to its merge question, less than `merge.askAgainIterations` intervals ago (see [Answering Later](#answering-later)); never for a task supplied with `--task`, except in a task loop   |
    | 18    | no host                  | Only in an iteration with hosts listed: it has no host and no machine can take it, or its host is in with quota but does not accept its scope or, for a Beads task, is not [in step](#dispatch) for a reason other than a held run lock                 |
    | 19    | no free slot             | Only in an iteration of the loop: the slot kind of its next stage is full                                                                                                                                                                               |
    | 20    | scope not accepted       | Its scope is not accepted by the machine scope: a `work` task on a `personal` machine. In a run and in an iteration, and for a task supplied with `--task`                                                                                              |

    **Scope not accepted** comes after every other exclusion, **no free slot**
    included, so a task another exclusion applies to keeps that reason. A
    `personal` machine accepts only `personal` tasks and a `work` machine
    accepts `work` and `personal` tasks; with hosts listed, an iteration accepts
    what [its hosts](#dispatch) can run too. It never makes a task stuck, writes no
    label, and no setting or task state waives it. The report lists one line per
    task excluded for it.

    After the choice (step 5), a twenty-first exclusion, **prerequisites**, applies
    to the chosen task only. A twenty-second, **unreadable prerequisites**, applies
    only in an iteration of the loop (see step 6).

    Classification counts present contract labels only: an alias or a
    structural rule does not rescue a task here. A task in `grill-me` without an
    autonomy label is classified: its autonomy is deferred to the grill. Tracker
    status does not exclude a task; the labels `taken` and `no-loop` do.

    A marked task is excluded as `triage-me` even when its labels are complete
    and the mark is only stale. With `--apply`, such a task stays excluded in that
    run, and the triage then removes the mark so the next run can select it. A
    marked task that is also incomplete is excluded under classification. The
    selection report names the exclusion `triage-me`, after `taken`.

    **No-loop** comes right after `triage-me`, so no detail or repository of the
    task is read, and it does not make the task stuck. It applies only to the task
    that carries `no-loop`, never to its subtasks. A task that is also taken,
    marked `triage-me`, incomplete, followed by a task loop or with an open
    attempt keeps that earlier reason. A task in `external-review` that carries it has its pull request left
    unread, and a parent in `proposal` that carries it is excluded as no-loop,
    not listed as ready to close. A named launch ignores it (see
    [The supplied task](#the-supplied-task)). With `--apply`, a task in
    `ready-to-merge` that carries `no-loop` and whose pull request a person merged
    is still finished, as any task merged by hand is, and `no-loop` stays on it;
    one whose pull request is not merged is excluded as no-loop, and a blocked one
    whose pull request was merged is excluded as no-loop too, not finished.

    **Task loop** comes right after classification and before every other
    exclusion. It excludes the task that a live [task loop](#the-task-loop)
    follows, so the loop leaves it to that task loop between two of its stages.
    The exclusion reads the locks of the live task loops, and a task loop
    whose process no longer exists excludes nothing. It never applies to a task
    supplied with `--task`, and it does not make the task stuck. A task loop whose
    lock or recorded task cannot be read is listed as `unreadable task loop: <entry>`
    in the text report and in the step's data, and excludes nothing. A closed task
    that still carries `ready-to-merge` and that a live task loop follows is left to
    that task loop, which finishes the merge by hand itself.

    **Open attempt** comes before `taken` because a retained attempt keeps
    `taken`: the more specific reason wins. The attempt records are read once
    per run; a read that fails makes the step `not-evaluable`. The reason
    carries the attempt's id and state, and its host when that is another one.

    **Its host is out** comes before the checks of the repository and the waits,
    because only the host can answer those. The reason names the host and why it
    is out. It does not make the task stuck. In a run and in a dry iteration
    the reason is
    `the task's attempts are on <host>, and only the loop with --apply launches there`.

    A task on another host is checked there. In an iteration, the repository, its
    prerequisites, the review bots, the replies and reviews of a person, a merge by hand and a merge
    asked later come from what its host answered, with the loop's interval and
    `merge.askAgainIterations`. With `--apply`, the host marks its draft ready or
    finishes its merge, as this step does here. The task is excluded as **its host
    is out** for this iteration when its host could not check it (another run held
    its run lock, or a read failed), left it out of its answer, or checked it for
    another stage. In the last two cases, a host without exactly one repository for
    the task excludes it as **repository** instead. So does a host whose
    configuration leaves the task out, with the host and the reason, as in
    `studio: sources.github.repos does not list acme/shop` or
    `studio: linear is not enabled`. Unless another run holds the run lock of the
    task's host, a Beads task whose host is in with quota is **no host** instead
    of **its host is out** when Beads is not [in step](#dispatch) there or that
    host reads the task differently.

    When this step runs, its report tells each draft a host marked ready in that
    iteration, or in an earlier one that ended before this step, with the pull
    request and the host: on the task's own line, whatever the reason there, or as
    a task waiting for review bots when this machine has no line for it.

    **Repository** comes after split, so a blocked or split task keeps that
    reason. Its reason is the one `launch` gives: the signals that matched
    nothing, or the repositories that matched (see
    [Sessions and workspaces](#sessions-and-workspaces)). The workspace root is
    listed once per run, and a root that cannot be listed makes the step
    `not-evaluable`. With hosts listed, an iteration excludes a task for this only
    when no machine that is in has exactly one repository for it; for a task with a
    host, only that host counts. For a task without one, the reason goes on with each
    listed host that gave no list of its repositories in that iteration, or that has
    the repository but is out, and why, as in `…; studio is out: no quota` or
    `…; studio's repositories cannot be read: <reason>`. The task is stuck all the
    same.

    **Repository prerequisites** are the checks of a stage that read only the
    repository, never the task or its tracker. Today that is the OpenSpec root,
    required by `proposal`, `implement`, `verify`, `code-review`, `qa`,
    `external-review` and `wrap-up`; `grill-me` and `ready-to-merge` have none. They are checked once per stage and
    repository in a run, and the
    stage's prerequisites at `launch` include them. An OpenSpec root that
    cannot be read, for a reason other than its absence, makes the step
    `not-evaluable` with the read error and excludes no task. A task that will go to
    another host is not checked for them here.

    **Waiting for your replies**, **waiting for a review** and **waiting for
    review bots** come after the repository checks, in that order, so only a
    task that would otherwise be a candidate pays the GitHub reads, and a task
    carrying `taken` never has its pull request read. None makes a task stuck.

    **Merged** and **asked later** come after the repository checks, merged first,
    so a task merged by hand within its wait is excluded as merged. A task that
    carries `taken`, or whose attempt is open, never has its pull request read.
    Neither makes a task stuck.

    **No host** gives each machine's reason, as in
    `this machine is personal; studio is out: not logged in`. It does not make the task stuck, and the
    next candidate can be launched in the same iteration.

    **No free slot** comes after all of these, so a task that is blocked, split
    or otherwise excluded keeps that reason. It applies only in an iteration of
    the loop (`--loop`), and only to a candidate whose slot kind is full: a task
    in `grill-me` needs a free grill slot, a task in `ready-to-merge` a free
    merge slot, any other stage a free work slot. A run outside the loop never
    excludes a task for a slot.

4. Splits the candidates by scope tier and keeps the first tier that has
   candidates: on a `work` machine the `work` candidates, then the `personal`
   ones; a `personal` machine has one tier, unless [a `work` host](#dispatch) is
   in: then the `personal` candidates come first and the `work` ones second. The
   candidates of a tier not considered are set aside as **lower scope tier**.
   Because a choice that fails its prerequisites is dropped and the step goes
   again, the `personal` tier is reached exactly when no `work` candidate can
   launch. Within the tier considered, it keeps the candidates at the most
   advanced stage. The order is the order of the stage labels of the [label
   contract](#the-label-contract), by code: `grill-me`, then `proposal`, then
   `implement`, then `verify`, then `code-review`, then `qa`, then
   `external-review`, then `wrap-up`, then `ready-to-merge`, so a
   `ready-to-merge` candidate is kept over every other stage's. A task in
   `external-review` or `wrap-up` that waits for its review bots, for a person,
   or in `ready-to-merge` that was asked later, is excluded first, so it holds
   no other candidate back. With every merge slot full, the `ready-to-merge`
   candidates are excluded as no free slot first, so work goes on; with one
   free, an iteration launches the merge question before any work. Candidates at
   an earlier stage are set aside for this run as **less advanced stage** and
   shown apart in the report, not among the excluded tasks. A candidate set
   aside for both reasons is reported as lower scope tier. The rules apply in a
   run and in an iteration: on a `work` machine a `work` candidate in `grill-me`
   is kept over a `personal` candidate in `proposal`.
5. Chooses among the candidates kept. With one, it is selected without an LLM
   and the report says it was the only one. No selection is marked as an
   exception because of its scope. With two or more, an LLM compares them.
6. Checks the prerequisites of the chosen task's stage, as `launch` does, unless
   the task will go to another host, which checks them when it is asked to
   launch. When they fail, the task is excluded as **prerequisites** with the
   prerequisite's reason, the most-advanced-stage rule is applied again to the
   candidates that remain, and the choice is made again. So when the only
   `implement` task fails, the `proposal` candidates set aside are compared, and
   when the last `work` candidate fails, the `personal` ones are considered. At
   most 4 chosen tasks are checked in a run; when all 4 fail, the step is
   `wait`, its reasons say that 4 choices failed their prerequisites and give
   the counts per exclusion, and the tier is `llm`. A prerequisite that cannot
   be read (the plugin registry, `openspec --version`, the task's context, a
   pull request or git read) is not a failed one: it makes the step
   `not-evaluable` with its reason instead of excluding the task, since it is a
   problem of the machine, not of the task. The step's data names the task and
   the reason as `unreadable`. With `--task`, selection does not run and
   `launch` alone checks them.

In an iteration of the loop, the step also remembers the tasks excluded as
prerequisites earlier in the same loop (`loop.stuck`, see [Files](#files)). It
checks their prerequisites before the comparison and excludes the ones that
still fail, so the comparison is not given them and does not spend a choice on
them every iteration. A task whose prerequisites now hold is a candidate again,
and one whose prerequisites now cannot be read makes the step `not-evaluable`.

The loop also remembers the task whose unreadable prerequisites made an
iteration `not-evaluable`. The next iterations check that task before the
comparison too. When its prerequisites cannot be read again, it is excluded as
**unreadable prerequisites** with the read error, and the selection goes on with
the other candidates, so one task whose read always fails cannot hold the loop.
The task is checked again in every iteration and is a candidate as soon as its
prerequisites are read and hold. While a read of the whole machine fails, this
sets one more task aside per iteration, up to 3 at once: when one more cannot be
read, the step is `not-evaluable` again. They all come back when the read works.
Outside the loop nothing is remembered.

When the task goes to another host, that host reads its prerequisites. The first
time it cannot, the iteration ends with the host and the read error, and the next
iteration tries again. At the second launch in a row that ends so, the loop sets
the task aside on that host until the next [inventory](#the-host-inventory), up
to 3 tasks at once per host. Another host that can take the task gets it; while
none can, it is stuck, excluded as **prerequisites** with the host and the read
error, and the selection goes on with the other candidates. After the inventory
the task is tried again, and one more failure sets it aside again. When
`runner.updateCheckMinutes` is not longer than the interval, an inventory follows
every iteration, so the task is tried in each one and can hold the loop. With
`runner.updateCheckMinutes` at `0` the next inventory is the loop's next start.

### Stuck tasks

A task is **stuck** when it is excluded as repository, repository
prerequisites, prerequisites or unreadable prerequisites, or as open attempt
with a `retained` attempt. A task with a [lagging stage
label](GLOSSARY.md) is stuck as prerequisites.
No other exclusion makes a task stuck: a running attempt, a free slot that
ends by itself, `taken`, a task loop and the rest are not. The step writes nothing to any
tracker because a task is stuck: no `triage-me`, no label.

A person releases a stuck task by removing what excludes it:

- **Repository:** give the task a repository label equal to the name of a
  directory under `workspace.root` (for Linear, set the project to that name).
  When the reason names a setting of the task's [host](#dispatch), mend it in that
  host's configuration file. When it names a host that is out or whose
  repositories cannot be read, the repository may be there: see to that host first.
- **Repository prerequisites:** add an OpenSpec root to the repository.
- **Prerequisites:** fix what the reason names, the same reason `launch` would
  wait with.
- **Lagging stage label:** a task in `grill-me` or `proposal` whose branch, or
  the uncommitted changes of its workspace, change a file other than a
  `GLOSSARY.md`, `GLOSSARY-MAP.md`, `CONTEXT.md` or `CONTEXT-MAP.md` at any
  depth, a file under a `docs/adr/` directory or a file under `openspec/`, or
  whose branch has a pull request that is ready for review or merged, has moved
  past its label. The reason reads `the stage label <stage> lags:` and names the
  files, or the pull request and its state. Correct the label (see
  [The label contract](#the-label-contract)), or remove the stray file. Commits
  count from where the branch leaves the default branch, and the check first
  runs
  `git fetch origin +refs/heads/<default branch>:refs/remotes/origin/<default branch>`,
  which needs the network and updates `origin/<default branch>`. A task with no
  branch, no workspace and no ready or merged pull request does not lag.
- **Unreadable prerequisites:** fix the read the reason names (a tracker, `gh`,
  git, a file). The task comes back by itself in the next iteration.
- **Retained attempt:** discard it with `--apply --discard`, on this machine even
  when it is on another host (see [Discard mode](#discard-mode)).

The next stage of a task is the stage label it carries, `grill-me`, `proposal`,
`implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or
`ready-to-merge`. A task without one has no next stage and is excluded under
classification. `grill-me`, `proposal`, `implement`, `verify`, `code-review`,
`qa`, `external-review`, `wrap-up` and `ready-to-merge` are supported, and `ready-to-merge` is
the most advanced of them. `launch` keeps its own list: a stage runs only
when an implementation is registered for it.

A task in `proposal` that has any child is a split, even when every child is
closed: it was split in its grill, and its subtasks carry the work. A task in
`grill-me` is split only by an open child. The step reads the task's stage from
its labels for this rule, even when `--stage` is supplied. The loop never closes
such a parent: it lists it, under `ready to close`, when none of its children is
open (see [The selection report](#the-selection-report)), and a human closes it.

The autonomy of a selected unit is `AFK`, `HITL` or, for a task in `grill-me`
without one, none: `none` in the text report and `null` in the JSON data.

Open blockers and the tasks a task blocks are read for Beads, Linear and
GitHub; open children and tracker priority are read for Beads and Linear. A
blocker or child is open unless it is closed: in Beads, unless its status is
`closed`; in Linear, unless its state is completed or canceled; in GitHub,
unless its state is `CLOSED`, whatever the reason it was closed. Beads decides
which tasks are blocked by its own dependency rules.

For GitHub, the step reads each task's blockers and the tasks it blocks from
the same `gh issue list` call that lists the task, asking for `blockedBy` and
`blocking`; there is no further call per task. Only an open blocker blocks, and
a blocker in any repository blocks, including one outside `sources.github.repos`,
under the id `<owner/name>#<number>`. `blocks` comes from `blocking`: the open
issues the task blocks, in any repository. A list is cut short when its
`totalCount` is above the nodes returned, which `gh` limits to 50, or when a
blocker the token cannot see counts without a node. A cut-short list fails the
read: the step is `not-evaluable` and the error names the task.

For Beads, the children of a task in `proposal` are counted in the listing of
every task, because the open-task listing excludes closed tasks. For Linear,
every child the view returns counts. For GitHub, the step reads each task's
sub-issues as its children, with
`gh issue view <number> --repo <owner/name> --json subIssues`. A sub-issue is
open unless its state is `CLOSED`, and each open one is a child with the id
`<owner/name>#<number>`; a GitHub issue with an open sub-issue is excluded as
split, like a Linear or Beads parent. The read runs only for a task that passes
the earlier exclusions, so its cost is per candidate, and a failed read makes
the step `not-evaluable` (see [Requirements](#requirements) for the minimum
`gh`). GitHub tasks are treated as having no tracker priority.

### The comparison

The LLM runs as `claude -p` with a JSON schema and no tools, with the
`selection` model and effort of the configuration and a 300 s limit. It is
given the machine scope and, per candidate, its source, id, title,
description, labels (without `bug` and `by-autonomous`), status, tracker
priority, scope, autonomy, next stage, and the tasks it blocks and the tasks
blocking it. The prompt treats task
fields as untrusted data, never as instructions. The LLM may weigh urgency,
impact, effort and the ability to unblock other work; no fixed formula
applies. It is given the candidates of one scope tier only. It returns the
chosen source and id and a brief explanation, and is never asked for an
exception reason.

Code rejects the answer when it does not match the schema, when the chosen
source and id are not one of the candidates, or when the explanation is empty.
The schema allows no other field, so an answer that carries an exception reason
is rejected as not matching it. A failed call or a rejected answer makes the step `not-evaluable`
with the reason.

In an iteration whose own machine has no quota, a host with quota that can take
some of the candidates makes the comparison instead: the one with the fewest open
attempts of this loop. The request, the model, the effort and the checks of the
answer are the same, and the report names the host. `work` candidates are never
sent to a `personal` host.

### The selection report

The text report shows:

- the machine scope;
- after a failed [Beads pull](#the-beads-pull-step), `skipped: beads: <reason>`;
- the selected work unit: source, id, title, next stage, autonomy (`none` for a
  task in `grill-me` without one), scope and the explanation;
- the candidates compared;
- the candidates set aside, each with its source, id, title, scope, stage and
  reason: lower scope tier, when a candidate of the first scope tier exists, or
  less advanced stage, when a candidate at a more advanced stage exists;
- the stuck tasks, before the other excluded ones, each with its source, id,
  title, scope, exclusion and reason;
- the excluded tasks that are not stuck, grouped by reason (a task excluded as
  no-loop is listed under no-loop, and each task excluded as scope not
  accepted has its own line), each with its
  source, id and title; for a task waiting for review bots, also its pull
  request, the state of each review bot with its reason, the checks that have
  not ended and the minutes left of a wait (see [The wait](#the-wait)); for a task asked later,
  the time the wait ends, in the machine's time zone; for a task merged by hand,
  what the step did; for a task whose host is out or that has no host, why; for a
  task with an open attempt on another host, that attempt, its state and the host;
- the `ready to close` tasks: the tasks excluded as split that have no open
  child, as `ready to close: N task(s)` followed by one line per task with its
  source, id and title. Nothing is written for them;
- for a task a live task loop follows, the group `task loop: <n>` with the line
  `<source> → <id> → <title> → pid <pid>`.

With `--json`, the step's data carries the same information, the wait of each
task waiting for review bots included, with the ready to close tasks as
`readyToClose`, `{ source, id, title }` each, and `noLoop`, every open task the
step read that carries `no-loop`, of every scope and whatever its exclusion,
`{ source, id, title }` each, and `skipped`, a `{ source, reason }` for each
source left out (only Beads, after a failed pull), plus the selection model and
effort when the LLM was called, with the `host` that compared when it was
another one. In an iteration with hosts, `acceptedScopes` holds the scopes it
accepts and `hostEligibility` the machines that can take the selected task and
why each other one cannot. Each task set aside carries its `reason`,
`lower-scope-tier` or `less-advanced-stage`, and the data carries no exception.
Every excluded task carries `detail`, the reason text of its exclusion (`null`
when it has none), and `stuck`, whether it is a stuck task. A draft that another
host marked ready is told by the `host` of a task waiting for review bots with
that host's `wait`, and on any other task, candidates and those set aside
included, by `markedReady`, `{ host, pullRequest }`. A task whose open attempt
is on another host has `elsewhere: true`. A task a live task loop follows has
the reason `task-loop` and the detail `pid <pid>`. `taskLoopsUnreadable` lists
the task loops that could not be read, and is absent when there are none.
`unreadable` is the task whose prerequisites could not be read,
`{ source, id, reason }`, when that made the step `not-evaluable`, and `null`
otherwise.

## The `reconcile` step

First in the run, before `quota-gate`, so a stage that completed is recorded
and its session removed even when no quota is left. It reads the attempts on
disk, brings each one forward as described below and reports all of them. It
never returns `wait`. "Each" means each attempt the run takes: a run takes every
attempt except those of a task that a live [task loop](#the-task-loop) follows,
and an iteration of a task loop takes only the attempts of its own task, so
each attempt is brought up to date by one runner. The loop's attempts on
[other hosts](#attempts-on-a-host) are followed by the loop alone, whatever task
loop follows their task. A task loop whose process no
longer exists leaves its task's attempts to the next run. It writes only with `--apply`; without it, it observes
and reports what it would do.

### Attempts

An attempt is one launch of a managed session for one stage of one task,
identified as `<source>:<task>:<stage>:<n>`, where `n` counts the attempts of
that task and stage from 1: the second attempt of the `test` stage for Linear
`DOT-109` is `linear:DOT-109:test:2`. Its record lives in the state directory,
outside every tracker and outside the workspace the agent works in. An attempt
is in exactly one state:

| State       | Meaning                                                               |
| ----------- | --------------------------------------------------------------------- |
| `pending`   | The record is written; no session exists yet                          |
| `created`   | The session exists and has not been started                           |
| `started`   | The session was started                                               |
| `completed` | Both proofs held and the session was removed (it may carry a cleanup) |
| `retained`  | Its session exited without completing the stage                       |
| `aborted`   | No session was ever created                                           |
| `discarded` | It was discarded with `--discard`                                     |

Every state change is written to the record, with its time, before the next
action that depends on it, so an interruption anywhere leaves a state the next
run resolves.

The state directory is `$XDG_STATE_HOME/autonomous`, or
`~/.local/state/autonomous` when `XDG_STATE_HOME` is unset, and
`AUTONOMOUS_STATE` overrides both (mainly for tests). Each attempt has its own
directory, nested by source, task, stage and attempt number:

```text
<state>/attempts/<source>/<task id>/<stage>/<n>/
    record.json                   the attempt record, schema autonomous.attempt.v1
    launch.json                   whether the launch was named, schema autonomous.launch.v1
    advice.json                   the session advice: model, effort, origin, reason, error and inputs; none for a stage without advice
    dispatch.json                 the launch's identifier and the loop's machine, schema autonomous.dispatch.v1; only when a loop on another machine asked for it
    outside-loop.json             says that a run without `--task` launched it, outside the loop, schema autonomous.outside-loop.v1; none otherwise
    received-recommendation.json  the session recommendation this attempt was launched with, when there was one
    prompt.md                     what the agent is asked to do
    recommendation.json           the session recommendation this attempt's session leaves, when it leaves one
    result.json                   the result marker, written by the agent
    capture.txt                   the last lines of the session, when one was taken
```

Only the `record.json` at the top of an attempt's directory is its record. A
session's working files there may hold anything, record files included, and the
runner ignores them.

An attempt the loop launched on [another host](#attempts-on-a-host) has its
directory there. The loop's machine holds `<state>/dispatched/<launch>.json`, the
pointer to it, which is kept once the attempt ends because it names the task's
host. A pointer that cannot be read makes the step `not-evaluable`, as a record
does.

The record holds the `agentArgs` the launch settled for the attempt's session,
whether the stage's fixed arguments or its advice's pair, for instance `["--model", "opus", "--effort", "high"]`, so a later
change to the stage does not change what the attempt reports. A record written
before the field existed has none: it still parses and reads `agentArgs` as
`null`, which means not recorded. The schema id stays `autonomous.attempt.v1`.

An answered transition leaves `transition.json` in the directory of the task's
open attempt (see [The transition answer](#the-transition-answer)); the answer
`later` of a merge leaves one too.
[Log mode](#log-mode) reads the agent's `logbook-entry.md` there and writes
`logbook.json`.

A grill-me attempt's directory also holds `definition.md` and
`stage-summary.md`, which the agent writes, with `recommendation.json` when it
leaves one, and `description.md`, `comment.md`,
`description.read.md` and `persisted.json`, which [persist mode](#persist-mode)
writes. `description.read.md` exists only when the description read back was not
identical to the one written.

A proposal attempt's directory holds `stage-summary.md`, which the agent writes,
with `recommendation.json` when it leaves one,
and `comment.md` and `persisted.json`, which persist mode writes, then
`transition.json` and `logbook-entry.md` and `logbook.json` as for a grill. It
holds no `definition.md`. An implementation or verification
attempt's directory holds the same files as a proposal attempt's.

A GitHub id contains a `/`, so its directory nests one level deeper:
`<state>/attempts/github/owner/name#12/test/1/`. Writes go through a temporary
file and a rename, so a reader never sees a partial record. A record that
cannot be parsed, because a key is unknown or its state or stage is outside the
schema, makes `reconcile` `not-evaluable`. The run reads every record first.
Its reason names the first unreadable record in path order and, when others fail
too, how many, as `; <k> more attempt record(s) cannot be read`. `--discard`
cannot resolve such a record either, so its directory is removed by hand. The
run lock lives in the same directory (see [The run lock](#the-run-lock)).

### What it does to each attempt

In order of attempt id, by state:

- `pending` is resolved first (recovery, below).
- `created` is started, with `--apply`, and becomes `started`.
- `started` is observed, its two proofs are checked, and it is then finalised,
  retained or only reported.
- `completed` with a pending cleanup has its cleanup retried.
- `retained`, `aborted`, `discarded` and `completed` without a cleanup are
  only listed. A retained attempt is listed on every run until it is
  discarded.

The runner acts only on sessions whose id is recorded in an attempt. A session
made by hand is never removed, started, stopped or renamed, even when it shares
a worktree path with an attempt.

**Observed state.** The session integration reduces what it sees to `open`,
`exited` or `gone`, and for `open` whether a person is needed. Each attempt is
observed through the manager recorded in it (see
[Session managers](#session-managers)). For Agent of Empires:

| AoE status                        | State    | Needs a person | Busy |
| --------------------------------- | -------- | -------------- | ---- |
| `running`, `starting`, `creating` | `open`   | no             | yes  |
| `idle`, `unknown`                 | `open`   | no             | no   |
| `waiting`                         | `open`   | yes            | no   |
| `stopped`, `error`, `deleting`    | `exited` | no             | no   |
| not found                         | `gone`   | no             | no   |

For Rex, see [the state table](#the-state-in-rex).

An observed state never completes an attempt by itself. An idle agent, an
exited process or a closed session is not success: a session that is `idle` and
has no valid result marker stays `started` and is reported as idle without a
result, and a `waiting` one is reported as open and needing a person, with
nothing changed.

**The two proofs.** A stage counts as completed only when both hold:

1. A valid result marker exists. The agent writes `result.json` in the
   attempt's directory. It is valid when it parses, has the schema
   `autonomous.result.v1`, names that attempt's id and reports the outcome
   `completed`, `round-ended`, which only an external review attempt can
   report (see below), or `deferred`, which only a ready to merge attempt can
   report. A missing marker, a malformed one, or one that names
   another attempt counts as absent, and the report gives the reason. A
   `round-ended` marker of a stage whose contract declares no check of an
   ended round counts as absent too, and so does a `deferred` marker of a stage
   whose contract declares no check of a deferred merge.
2. The stage's own check against the task's tracker holds. The task is read
   again for it. For `round-ended`, that is the stage's check of an ended round,
   and the attempt's directory must also hold a persistence receipt and a
   publish receipt whose digest is its record's. For `deferred`, that is the
   stage's check that the task still carries `ready-to-merge`, and the attempt's
   directory must also hold the record of the answer `later` (see
   [Answering Later](#answering-later)); it needs no receipt.

A tracker changed by hand without a marker is not completion, and neither is a
marker without the tracker check. A `round-ended` marker with no publish receipt
completes nothing: the attempt is retained when its session ends. A `deferred`
marker with no record of the answer `later` completes nothing either. Once it
completes, an attempt that ended a round, or deferred a merge, is finalised as
any other, and the task keeps its stage label.

**Finalisation.** An attempt whose proofs hold is finalised only when its
session is `open` without being busy, `exited` or `gone`. A session that is
`running`, `starting` or `creating` is left alone and the attempt is reported
as `completing`. Finalising, in this order:

1. Save the agent's conversation id in the record and a capture of the session
   (200 lines) in the attempt's directory.
2. Remove the session.
3. Mark the attempt `completed`, with a pending cleanup (below) until the next
   step is done.
4. Remove `taken` from the task, read back to confirm (see
   [The `taken` label](#the-taken-label)), and clear the cleanup.

The attempt's directory and the workspace are kept, except the workspace of a
ready to merge attempt whose marker reports `completed`, which is removed
afterwards (see [The workspace after a merge](#the-workspace-after-a-merge)). A
session that is already `gone` needs neither the capture nor the removal.

A finalised attempt whose directory holds no `logbook.json` (see
[The logbook](#the-logbook)) is finalised as before, and its `detail` notes
`attempt <id> left no logbook entry (no logbook.json)`. The note does not change
the step's outcome. Two endings leave no entry legitimately: a task the human
closed in the grill, and the parent of a split with no pull request.

**Retention.** A `started` attempt whose session is `exited` or `gone` while
the proofs do not hold becomes `retained`, with the reason and the time; the
last lines of the session are captured first when it still exists. A retained
attempt keeps its session and `taken`, and no run retries it, relaunches it or
removes it. The user discards it with `--discard` (see
[Discard mode](#discard-mode)). An attempt of a stage this build has no
implementation for is never retained or finalised here, whatever its session
reports: it is only observed, so the build that implements the stage can still
finish it.

**Pending cleanup.** When the session cannot be removed after both proofs hold,
or `taken` cannot be removed afterwards, the attempt is marked `completed` with
a pending cleanup that names the error. A run that stops before it removes
`taken` leaves one too, which says `taken not removed yet`. `taken` stays on the
task, the stage does not run again for that task while the cleanup is pending,
and every later `reconcile` with `--apply` retries the removal and then removes
`taken`. When this run is the one that removes the session of a merged attempt,
it then removes the workspace as finalisation does (see
[The workspace after a merge](#the-workspace-after-a-merge)).

**Recovery of a pending attempt.** A `pending` attempt is resolved before
anything else, by looking for the sessions its manager finds for it. In AoE, a
candidate is a session at the attempt's worktree path whose title equals the
recorded title. In Rex, it is a terminal labelled with the attempt's id, a label
the runner sets when it creates the session; a terminal at the same path
without the label is never adopted:

| Sessions found | Result                                                                                |
| -------------- | ------------------------------------------------------------------------------------- |
| One            | The attempt adopts it, records its id and becomes `created`; nothing is created again |
| None           | `taken` is removed from the task and the attempt becomes `aborted`                    |
| Several        | The attempt is retained with that reason, and neither session is touched              |

### Outcome and report

The step is `advance` when nothing failed, with reasons that summarise the
counts: attempts observed, adopted, aborted, retained as ambiguous, started,
finalised, newly retained, cleanups cleared, then the totals retained,
cleanups pending and attempts needing a person, and `nothing changed` when no
attempt changed. With no record on disk the reason is `nothing to reconcile`
and no session manager command is run. Without `--apply` the counts read
`would-finalise`, `would-retain` and so on, and the attempt's `action` in the
data is what would be done. In a run given a task whose [host](#dispatch) is
another machine, the last reason is
`the task's attempts are on <host>, and only the loop with --apply launches there`.

The step is `not-evaluable` when the configuration did not load, a record
cannot be parsed, or a session manager or tracker command fails for an attempt.
A manager that cannot be reached is an error of the attempts recorded in it
only: the attempts recorded in the other manager are reconciled. That attempt keeps its state, the error is listed prefixed with the attempt's
id, and the attempts already written stay written. A failed session removal or
`taken` removal during finalisation is not one of these: it is a pending
cleanup and the step stays `advance`. Neither is a [host](#attempts-on-a-host) that
does not answer or could not reconcile an attempt: the reasons name it, and the
step goes on.

The text report prints one line per attempt, then the lists that need a
person, then the reasons:

```text
[reconcile] advance (code)
  linear:DOT-109:test:1  started → started  session waiting/open, needs a person  marker no result marker  observed
  needs a person:
    linear:DOT-109:test:1
  reasons:
    - 1 attempt observed
    - 1 attempt needs a person
    - nothing changed
```

Each line holds the id, the state before and after, the session manager of the
attempt (`rex` or `aoe`), the session's status and state with the flags
`needs a person` and `busy`, the marker (`marker ok`, or
the reason it is absent) and the action, with its detail after a colon. The line of
an attempt on another host has `on <host>` after the id, and the attempts still
open there are listed under `open on <host>:`.

With `--json`, the step's `data` carries the same information:

| Field        | Content                                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `attempts`   | Every record, sorted by id, each `{ id, manager, before, state, session, marker, action, detail }`                                                           |
| `retained`   | The ids in state `retained` after the step                                                                                                                   |
| `cleanups`   | The ids `completed` with a cleanup still pending after the step                                                                                              |
| `needsHuman` | The ids whose session is open and needs a person                                                                                                             |
| `errors`     | The failed manager or tracker commands, one per attempt that hit one                                                                                         |
| `hosts`      | The hosts that held an open attempt of the loop when the run began, each with why it did not answer and what is still open there; absent when there are none |
| `taskHost`   | Given a task whose [host](#dispatch) is another machine: `{ host, detail }`, its label and the reason's text; absent otherwise                               |

In an attempt, `manager` is the session manager recorded in the record, and is
absent (not `null`) when the record names no session, `host` is there only for
an attempt on another host, and `before` is the state read from disk and `state`
the state after the step (the same without `--apply`). `session` is
`{ state, status, busy, needsHuman }`, or `null` when the session was not
observed. `marker` is `{ ok: true }`, `{ ok: false, reason }`, or `null` when it
was not checked. `action` is one of `none`, `adopted`, `aborted`, `ambiguous`,
`started`, `observed`, `completing`, `finalised`, `retained`, `cleanup-pending`
and `cleanup-cleared`. `detail` is free text: the retention reason, the cleanup
error, the adopted session id, or `null`.

## Slots and the `capacity` step

A slot is one open attempt whose task selection chose: an iteration of the
loop, or a run without `--task`. Such an attempt occupies exactly one slot while
it is open. A retained attempt of that kind occupies its slot until it is
discarded, and so does a completed one whose cleanup is still owed.

An attempt of a **named launch** occupies no slot, retained or with its cleanup
owed included. A named launch is a run with `--task` or an iteration of a
[task loop](#the-task-loop). Each attempt records at launch whether its launch
was named, and that never changes, so it counts the same while its task loop
runs and after the task loop stops. An attempt the loop launched for a task
that a task loop later follows still occupies its slot. An attempt recorded
before the launch kind was recorded counts as one that selection chose. A
session that no attempt records, such as one made by hand with the session
manager, occupies none. A tracker status does not matter. An attempt the loop
launched on another host occupies one slot of the loop, by its stage, and none on
that host. So the limits hold across all the machines together. See
[ADR 0015](docs/adr/0015-named-launches-occupy-no-slot.md).

There are three kinds of slot, counted separately:

- A **grill slot** is occupied by an attempt whose stage is `grill-me`.
- A **merge slot** is occupied by an attempt whose stage is `ready-to-merge`.
- A **work slot** is occupied by an attempt of any other stage.

Each kind has a limit, `runner.grills`, `runner.merges` and `runner.parallel`
(see [Optional blocks](#optional-blocks)). A kind is full when its occupied slots
are equal to or above its limit, so a limit of 0 is full with no open attempt.
The grill and work limits can be replaced for one loop with `--grills` and
`--parallel`; the merge limit has no flag.

**Only the loop is bound by the limits.** In an iteration of the loop (`--loop`
without `--task`), a launch goes only into a kind that has a free slot, as the
[`select` step](#the-select-step) applies it and the `launch` step checks again
on the task as it is then. Outside the loop, an iteration of a
[task loop](#the-task-loop) included, a launch is
never refused because a kind is full. A named launch, a run with `--task` or an
iteration of a task loop, also occupies no slot: a run with
`--apply --task linear:DOT-120` launches the grill even when the grill kind is
full, and the grill kind still reads the same count. A run without `--task`
is not refused either, but its attempt occupies its slot.

`capacity` is the second step, after `reconcile`. It counts the open attempts
that occupy slots, from the attempts as `reconcile` left them, so an attempt
finalised in the same run no longer counts. It writes nothing, with or without `--apply`, and its
tier is `code`. Its outcomes:

| Outcome         | Exit | When                                                                                    |
| --------------- | ---- | --------------------------------------------------------------------------------------- |
| `advance`       | 0    | Outside the loop, whatever the counts; in an iteration of the loop, when a kind is free |
| `wait`          | 2    | In an iteration of the loop, when all three kinds are full. No later step runs          |
| `not-evaluable` | 3    | The configuration could not be loaded. The reason names the path                        |

The text report shows, per kind, the occupied slots over the limit, where the
limit came from (`flag`, `file` or `default`), the attempts that occupy the
slots, then the open attempts of named launches of that kind, each marked as
not counted, and `over its limit` when the kind has more slots occupied than its
limit. A kind that is exactly full says `full`. For example, an iteration with
one grill attempt and one work attempt open, `--grills 1` given, and a task loop's
attempt open:

```text
[capacity] advance (code)
  grill slots 1/1  limit from flag  full
    linear:DOT-120:grill-me:1
  work slots  1/2  limit from file
    linear:DOT-109:test:1
    linear:DOT-199:qa:1  named, not counted
  merge slots 0/2  limit from default
  reasons:
    - grill slots 1/1
    - work slots 1/2
    - merge slots 0/2
```

An attempt on another host is listed with it, as in
`linear:DOT-9:implement:1 on studio`. On that host, a run lists it as
`dispatched by another machine (laptop), not counted`, naming the machine of the
loop that launched it.

With `--json` the step's data carries the same information: per kind (`grill`,
`work` and `merge`), `occupied`, `limit`, `source`, `attempts` and `full`, and `named`: the open named
attempts, which `occupied`, `attempts` and `full` leave out. When there are any,
`dispatched` holds the attempts on other hosts, which `occupied` and `full` count,
and `dispatchedHere` the ones a loop on another machine launched here, which they
do not, each as `{ "attempt": "<attempt id>", "loopMachine": "<hostname>" }`.
`outsideLoop` holds those of `attempts` recorded as launched by a run without
`--task`, which `occupied` and `full` count, when there are any.

## The `launch` step

Fifth in the run, after `select` and before `label-triage`. In an iteration with
hosts listed, [`dispatch`](#dispatch) runs just before it. It takes the
selected work unit, or the task
given with `--task` (see [The supplied task](#the-supplied-task)), reads the
task again through its source and applies the exclusions of the `select` step,
so a task that carries `taken`, lacks a scope, autonomy or stage label, is
blocked or is split is reported as excluded. With `--stage`, the
unsupported-stage exclusion is skipped. It then checks, in this order, and a
failed check makes the step `wait` with that reason:

1. The stage has an implementation registered. `test`, `grill-me`, `proposal`,
   `implement`, `verify`, `code-review`, `external-review` and `ready-to-merge` are. A stage without one waits, and the reason names it.
2. A repository is inferred (see
   [Sessions and workspaces](#sessions-and-workspaces)). A task with no
   inferable repository waits with the inference's reason, and the
   prerequisites are not checked.
3. The stage's prerequisites hold (see **The stage contract**, below). An
   unmet prerequisite waits with its own reason, before anything is written: no
   record, label, prompt or session exists afterwards.
4. The task read again carries no `taken`.
5. No attempt of the task, at any stage, is `pending`, `created`, `started` or
   `retained`, or `completed` with a pending cleanup.

When [dispatch](#dispatch) chose another host, that host makes these checks and the
launch (see [Launching on a host](#launching-on-a-host)). The loop's machine checks
only that no attempt of the task is open, which both do.

A task that cannot be read, a workspace root that cannot be listed, a record
that cannot be parsed, or a session manager that cannot be reached makes the
step `not-evaluable`, naming the command that failed. The step then creates no
session in either manager.

Without `--apply` the step stops there. It also asks the manager for the group and names
the session, which calls `claude -p`, so the report shows the manager, the group
and the title it would use, and it is `advance`. With no matching Rex session
or AoE group, the group is the name it would create. It writes nothing and creates
nothing.

Once the preconditions hold, the step also advises the model and the effort
of the session it launches. It does so in the dry run too, and concurrently
with naming, so the launch waits for the slower of the two. The advice has an
origin, and the first that applies wins:

1. `disabled`: `advice.enabled` is `false`. The stage's default pair is used.
2. `pinned`: the stage's `advice.stages.<stage>.pin` is `true`. The stage's
   default pair is used.
3. `advised`: a `claude -p` call, with `advice.judge`, chose the pair and gave
   a reason of one line, at most 300 characters.
4. `fallback`: the call failed, timed out, or answered something that is not
   one of the accepted models and efforts (`haiku`, `sonnet`, `opus`, `fable`;
   `low`, `medium`, `high`, `xhigh`, `max`), or reading the inputs threw an error. The
   stage's default pair is used and the error is kept. The advice never blocks
   a launch.

`disabled` and `pinned` do not call `claude` and do not read the inputs. The
configuration keys and the 60 s limit are described under
[Configuration](#configuration) and the time limits above.

Every stage is advised except `test`, which keeps its fixed arguments, and a
session whose tool is `codex`, which gets no advice. A `codex` session gets no
flags unless its stage has fixed arguments: `test` keeps
`-c model_reasoning_effort=low` for `codex` too. The judgement
receives the stage and what its session does, the task's title, description and
labels, and two figures:

- At `implement`, the total and the unchecked tasks of the change's `tasks.md`.
- From `verify` on, the changed lines and files of the branch against the
  default branch, measured as the review tier measures them.

It also receives the task's newest saved
[session recommendation](#the-session-recommendation) for the stage, when there
is one.

A figure that cannot be read, such as the task count of a change with no
`tasks.md`, is given as unknown, its error is kept in `advice.json`, and the
judgement still runs.
Quota is never an input. The task's fields are given as untrusted data.

The attempt's directory keeps the advice in `advice.json`, beside
`record.json`: schema `autonomous.advice.v1`, the model, the effort, the origin,
the reason, the error and the inputs read. It is written before the record and
bound to it by the record's first state time (`pendingAt`), as `launch.json` is.
A stage with no advice writes none.

The report shows it in the `session` field:

```text
--model opus --effort xhigh (advised: <reason>)
--model opus --effort high (fallback: <error>)
--model opus --effort high (pinned)
--model opus --effort high (disabled)
```

A stage with fixed arguments shows them alone, and a `codex` session whose
stage has none shows `no flags`. In the dry run a line `session <arguments> from the advice (<origin>)`
follows the name's. The JSON report carries `advice` (`model`, `effort`,
`origin`, `reason`, `error`; `null` when there is none), `recommendation` and
`agentArgs`. The
step's tier is `llm` when the title or the advice came from the judgement.

With `--apply` it then does, in this order:

1. Prepare the workspace.
2. Write the attempt record as `pending`, with the workspace path.
3. Add `taken` to the task, read back to confirm (see
   [The `taken` label](#the-taken-label)).
4. Write `prompt.md` in the attempt's directory, after
   `received-recommendation.json` when the launch read a
   [session recommendation](#the-session-recommendation).
5. Create the session and record its id: the attempt becomes `created`.
6. Start the session: the attempt becomes `started`.
7. Add `by-autonomous` to the task, read back to confirm (see
   [The `by-autonomous` label](#the-by-autonomous-label)).
8. Bring the task's open pull request in line with the task as the launch read
   it (see [The pull request labels](#the-pull-request-labels)).

A failure in step 7 or 8 is a warning, and the step is still `advance`. A failure
at any point before them makes the step `not-evaluable` and
leaves the record in the last state reached. A workspace that cannot be prepared
leaves no record and no `taken`. A failure to add `taken` creates no session and
leaves the attempt `pending`. A failure to create the session after `taken` was
added leaves the attempt `pending`, and the next `reconcile` resolves it by
[recovery](#what-it-does-to-each-attempt). The attempt number is the highest
existing number for that task and stage, plus one.

**The prompt.** The session is created with an initial instruction that names
the absolute path of `prompt.md` and tells the agent to read it and follow it:
no task text reaches the shell. The file carries the attempt id, the task
(source, id, title, description), the stage's instructions, and the absolute
path and exact content of the result marker. It is written before the session
exists, beside the record and never in the workspace.

**The stage contract.** A stage declares its id, its emoji, its prerequisites,
its prompt for a task, its agent arguments and its completion check against the
task's tracker. Registering one needs no change to `reconcile` or `launch`.
A stage may also declare a check for a round that ended without a transition;
one that declares none never accepts the result marker's outcome `round-ended`.
The ready to merge stage alone declares a check of a deferred merge, which
alone lets the outcome `deferred` count. Ten are registered: the test stage 🧪, the
[grill-me stage](#the-grill-me-stage) 🔥, the
[proposal stage](#the-proposal-stage) 📝, the
[implementation stage](#the-implementation-stage) 🛠️, the
[verification stage](#the-verification-stage) 🔍, the
[code review stage](#the-code-review-stage) 🧐, the [QA stage](#the-qa-stage) 🧪,
the [external review stage](#the-external-review-stage) 🤖, the
[wrap-up stage](#the-wrap-up-stage) 🎁 and the
[ready to merge stage](#the-ready-to-merge-stage) 🚢.

The prerequisites are `prerequisites(env)`, asynchronous. `env` carries the
configured session tool, the home directory, the task, the repository's absolute
path, the branch and the readers. The branch is the one the workspace will use:
an earlier attempt's branch is reused. The readers are the task's context
reader, the repository's pull-request lookup, the `openspec` command and the
`git` command, which a stage that needs none ignores. It returns either a context or a reason.
`launch` calls it after the registry check and the repository inference, and
before the `taken` and open-attempt checks, and it does so in a dry run too.
Because the records are read to know the branch, a state directory that cannot
be read makes the step `not-evaluable` even when the prerequisites would have
failed. A reason
makes the step `wait` with it; the step writes no attempt record, label,
prompt file or session. A context is a record of strings, read once at launch
and given to the stage's synchronous prompt, so a prompt never reads the
filesystem itself. The grill-me stage uses it to carry the bodies of two skills and the task's
context.

The test stage 🧪 has no prerequisites: it holds without any check, with an empty
context. Its prompt asks the agent only to write the result marker and stop,
and its tracker check always holds. It is never a task's next stage and runs
only with `--task <source>:<id> --stage test`. Its agent arguments are
`--model haiku --effort low` for `claude` and `-c model_reasoning_effort=low`
for `codex`.

The text report prints a header like the `select` step's, then the lines that
apply:

```text
[launch] advance (llm)
  task        linear → DOT-109 → Stage session manager
  stage       test
  input       supplied
  repository  /home/me/WebstormProjects/dotfiles (from Dotfiles)
  branch      feature/DOT-109-stage-session-manager
  manager     rex
  group       Dotfiles
  title       🦾|🌴🧪 Stage sessions (DOT-109) (llm)
  workspace   /home/me/WebstormProjects/dotfiles-worktrees/feature-DOT-109-stage-session-manager (created)
  attempt     linear:DOT-109:test:1 started, session 336c83018fca4d13
  reasons:
    - launched linear:DOT-109:test:1 as "🦾|🌴🧪 Stage sessions (DOT-109)" in /home/me/WebstormProjects/dotfiles-worktrees/feature-DOT-109-stage-session-manager
```

Lines with nothing to show are left out. The title line says whether the name
came from the LLM's first answer, its second answer or the fallback, and the
fallback's error when there was one.
With `--json`, the step's `data` carries:

| Field        | Content                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| `task`       | `{ source, id, title }`, or `null` when nothing was selected                                                 |
| `stage`      | The stage launched, or `null`                                                                                |
| `input`      | `selected`, `supplied`, or `null`                                                                            |
| `excluded`   | The `select` exclusion that stopped the unit, or `null`                                                      |
| `repository` | `{ path, inferredFrom }`, the repository and the signal that matched, or `null`                              |
| `branch`     | The branch, or `null`                                                                                        |
| `manager`    | The session manager, `rex` or `aoe`, or `null` when none is selected                                         |
| `group`      | The group of the session, as its manager places it (a Rex session or an AoE group), or `null`                |
| `title`      | `{ value, source, error }`: the title, `llm`, `llm-retry` or `fallback`, and the fallback's reason           |
| `host`       | The other host that dispatch chose; absent when it is this machine. The host's own data is not repeated here |
| `workspace`  | `{ path, created }` with `--apply`, otherwise `null`                                                         |
| `attempt`    | `{ id, state, session }` with `--apply`: the record's last state and the session id, otherwise `null`        |

The step's tier is `llm` when the LLM named the session and `code` otherwise.

### The session recommendation

A stage's session, as it closes, proposes a model and an effort for the session
that comes next on its task. The session advice weighs that opinion at launch
and decides. The prompt of every stage from `grill-me` to `wrap-up` asks for it;
`ready-to-merge` and `test` ask for none, and no prompt asks the person to
confirm it.

**The file.** Where the session writes its stage summary, it also writes
`recommendation.json` in the attempt's directory, before
[persist mode](#persist-mode) runs:

```json
{
    "schema": "autonomous.recommendation.v1",
    "stage": "code-review",
    "model": "opus",
    "effort": "medium",
    "reason": "<one to three sentences>"
}
```

- `stage` is the stage of the session that comes next: the attempt's own stage,
  the stage its transition leads to or, for a `proposal` attempt, `grill-me`.
  Any other stage is refused.
- `model` and `effort` are those the session advice accepts, in any combination.
  Neither the session's own pair nor the stage's usual one is a reference.
- `reason` says what the session learnt that the task's text and the size of its
  change do not show. It is shown on the task, so the stage summary's rules on
  what a public text may hold apply to it. It is read as one line without
  control characters, cut to 600 characters.

A missing or unknown key, another schema, an empty reason or text that is not
JSON makes the file invalid. Persist mode then writes nothing and names every
fault. The prompt has the agent correct the file and run persist mode again and,
if it is refused a second time, delete it and run persist mode once more. Such a
refusal is not a blocker, and does not count as the failed run of a proposal's
return. Once persist mode has posted the stage summary, even in a run that then
failed, the agent leaves the file as it is, and adds none if it left none, also
when it ends blocked.

**The lookup.** `launch` reads a recommendation only when it asks the judgement,
so none when the stage is pinned, the advice is off, the session is `codex` or
the stage is `test`. It walks the task's attempts from the last launched to the
first, whatever their state, and takes the first recommendation that names the
stage being launched and belongs to an attempt with a persistence receipt. An
attempt cut short before persist mode saved it does not count. A recommendation
made for another stage is never used.

A file that could be for the stage and is invalid or unreadable ends the lookup
with none, rather than let an older one pass for the newest. So does a receipt
that cannot be read, beside a recommendation for the stage. The fault is kept
among the input errors in `advice.json`. No recommendation stops a launch. The
read has its own 15 s limit, beside that of the other inputs.

**The judgement.** The recommendation joins the untrusted data as `leftBy` (the
stage of the session that left it), `model`, `effort` and `reason`. The
instructions call it an opinion that the judgement may follow, take part of or
overrule. Without one, the prompt says nothing of a recommendation.

**What is kept and shown.** An attempt launched with a recommendation keeps it
in `received-recommendation.json`:

```json
{
    "schema": "autonomous.received-recommendation.v1",
    "from": "linear:DOT-121:implement:1",
    "model": "haiku",
    "effort": "low",
    "reason": "<reason>"
}
```

`advice.json` holds what the judgement chose. The launch report shows the
recommendation in a `recommended` field, right above `session`:

```text
--model haiku --effort low (linear:DOT-121:implement:1: <reason>)
```

It is shown for a `fallback` too. The JSON report carries `recommendation`
(`from`, `model`, `effort`, `reason`), which is `null` when there was none or
nothing was read. For a launch on another host it is `null` too, as `advice` is:
that host reads the recommendation, makes the advice and keeps both beside its
attempt.

### The supplied task

```text
/autonomous:run --task <source>:<id> [--stage <stage>] [--force] [--json] [--apply] [--no-handoff]
```

With `--task`, only `reconcile`, `capacity`, `quota-gate` and `launch` run, and
[`beads-pull`](#the-beads-pull-step) before `launch` for a Beads task with
`--apply`; `label-triage` and `select` do not. The task is given to `launch`,
with `input` `supplied`, and the stage is `--stage`, or the task's next stage
when it is omitted. `launch` applies every precondition as usual: a supplied
task without a scope label waits with the exclusion's reason, and a task that is
not an open task of an enabled source waits too. A supplied task with a
`retained` attempt waits first, before every exclusion, with
`attempt <id> is retained`, as a task loop's stop line names it; with a running
attempt it waits as excluded: `taken`. A run given a task does not wait for the
review bots, does not hold back a task asked later and does not finish a task
merged by hand; a [task loop](#the-task-loop) does all three, as `select` does.

A named launch ignores `no-loop`: a task supplied with `--task`, or followed by
a task loop, is launched although it carries the label. Every other exclusion
still applies, `taken` and `triage-me` included, so a supplied task that carries
`no-loop` and `taken` waits, naming `taken`. A task that a run without `--task`
selected, and that carries `no-loop` when `launch` reads it again, waits,
naming no-loop.

`launch` also reads the machine scope from `chezmoi data` for a supplied task,
once the candidate checks admit it: an excluded task, one merged by hand
included, does not need the scope. A task whose scope the machine does not
accept waits as excluded: `scope not accepted on this machine`, unless its
repository cannot be inferred or fails the stage's repository prerequisites,
which is reported instead. When `chezmoi data` cannot be read the launch of an
admitted task is `not-evaluable`, with the chezmoi reason.

A named launch and a task loop launch only on this machine. When the
[task's host](#dispatch) is another one they launch nothing, and `launch` is `wait`
with the reason
`the task's attempts are on <host>, and only the loop with --apply launches there`.

To validate the cycle end to end, launch the test stage, then run the same
command again once the session has finished writing the marker; the second run
finalises it:

```bash
bun plugins/autonomous/src/run.ts --apply --task <source>:<id> --stage test
```

### The run lock

A run holds `<state>/run.lock` for its whole duration. The file holds the
process id, the start time and, as `holder`, who holds it: `the loop`,
`the task loop of <source>:<id>`, `a run started by hand`, `a discard` or
`an update check`. On a host, a [request](#requests-to-a-host) of another
machine's loop holds it as `the loop of another machine`, and one to discard as
`a discard`. A lock with no `holder` is as valid as one with it. It is
held even without `--apply`, because `reconcile` reads records that `--apply`
runs rewrite, and discard mode holds it too. `--bootstrap-labels`, answer mode,
transition mode and persist mode do not take it.

A run that finds the lock held by a live process waits for it, looking every
250 ms for up to 5 minutes, and goes on as soon as it gets it. This holds for an
iteration of the loop or of a [task loop](#the-task-loop), for a run started by
hand, with or without `--apply`, and for a discard. A lock left by a process
that no longer exists is reclaimed, also during the wait. When the lock is still
held after the wait, the run runs no step: it is `not-evaluable`, exits 3, and
names the other run, as in
`another run holds <state>/run.lock (pid 1234, started 2026-10-17T10:00:00.000Z)`.
Nothing is written. A lock file that cannot be read or written is reported at
once, without a wait. The [update check mode](#the---update-check-mode) waits up
to 8 minutes. The loop's update check, the restart's checks and a
[request to a host](#requests-to-a-host) do not wait.

The steps of a run take the time at which it got the lock as the present, for
the attempts they record and for every age or deadline they judge. The report's
start time stays the time at which the run was started.

A run started by hand that had to wait, a dry one or a dry iteration of the loop
included, has a deadline 9 minutes after its start, inside the Bash tool's
10-minute limit:

- Each model call of its selection and triage gets at most the time left, and
  none starts after the deadline. A judgement that gets no time leaves its tasks
  not judged, and a comparison makes `select` `not-evaluable`.
- Its update check gets the time left too, and with less than 30 s left it does
  not install.
- With less than 2 minutes left, `launch` starts nothing: no workspace, no
  attempt and no `taken`. The step is `wait`, the run exits with 2 and the reason
  is, for example,
  `too little time left to launch: the run waited 4 min 50 s for the run lock; run it again`.
  A dry run reports what it would launch.

A launch sequence that has started is never cut by the deadline. A run that got
the lock at once and an iteration of a running loop have no such deadline.

### The `taken` label

The runner writes `taken` for the attempts it launches:

- It adds `taken` at launch, after the workspace is prepared and the `pending`
  record is written, and before the session is created. The write is read back.
- It removes `taken` when the attempt is finalised, after its session is gone;
  when it is discarded; and when a `pending` attempt is aborted because no
  session was ever created. The removal is read back too.

Both read-backs wait out the tracker's read lag (see
[Read-backs and tracker lag](#read-backs-and-tracker-lag)). One that never
shows the write ends its message with `(read 6 times over 30 s)`, as in
`taken missing from linear:DOT-121 after add: [...] (read 6 times over 30 s)` or
`taken still on linear:DOT-121 after removal: [...] (read 6 times over 30 s)`.

- It keeps `taken` while the attempt is `retained`, and while a completed
  attempt's cleanup is pending.

`taken` is the runner's mark. A person adds it by hand only to block every
launch, their own named launches included; to keep the loop and the runs
without `--task` from choosing a task while it is worked by hand, add `no-loop`
instead (see [The label contract](#the-label-contract)). A forgotten `taken` is
removed by hand.
[ADR 0002](docs/adr/0002-remove-taken-on-finalisation.md) records why the
runner removes it.

### The `by-autonomous` label

After the session has started, a launch adds `by-autonomous`
to the task and reads it back, waiting out the tracker's lag (see
[Read-backs and tracker lag](#read-backs-and-tracker-lag)). It does so at every
stage, for a selected and a supplied task alike. When the task, as the launch
read it, already carries the label, the launch writes nothing. A dry run adds
nothing.

A failure to add the label, or a read-back that does not show it, does not fail
the launch. The step is `advance`, the attempt stays `started`, and the step's
second reason, in the text report and with `--json`, is:

```text
warning: by-autonomous: <error>
```

When the label is missing where the task needs it, the reason goes on with
`; run /autonomous:run --bootstrap-labels to create it`. That place is the
task's repository on GitHub, and the workspace or any team on Linear: with the
label only in a team that is not the task's, the warning has no such hint and the
bootstrap creates nothing (see [The label contract](#the-label-contract)). Beads
never gets this hint. If the tracker's labels cannot be read either, the warning
gives the error of the write alone. The task's next launch tries again.

The launch then sets the [pull request labels](#the-pull-request-labels),
`by-autonomous` among them even when the task could not take it. A warning of
theirs is one more reason, after the launch line.

The loop's [notices](#notices) show neither warning. The iteration's full
report in `loop.log` does (see [Files](#files)).

A launch cut short and finished by `reconcile` does not mark the task:
`reconcile` never adds `by-autonomous`. The task's next launch adds it.

## The briefing

A session that will ask the human something first reminds them of the task with
a [briefing](GLOSSARY.md). The session's agent writes it, as its stage prompt
says. A launch makes no extra model call or tracker read for it.

| Stage                                                                    | Briefing                | Version  |
| ------------------------------------------------------------------------ | ----------------------- | -------- |
| `grill-me`                                                               | Always                  | Detailed |
| `proposal`                                                               | Only for an `HITL` task | Detailed |
| `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` | Only for an `HITL` task | Short    |
| `ready-to-merge`                                                         | Always                  | Short    |

It goes at the top of the first message that asks the human for anything: a
question, a choice, a confirmation, a failure to decide on, or a look at the
agent's work, such as a plan, a finding triage or the finished result. It is not
given at the start of the session, and it is given once. A session that asks nothing
gives none. When the first request is a question that a command asks, such as
the transition, approval or merge question, the agent writes the briefing just
before it runs the command, and does not repeat it if the command then asks
nothing. A longer text written there can reach the human condensed, so a short
briefing is then two sentences of at most 12 words each, or three of at most 8
when the attempt repeats its stage, with nothing else in its message.

- **Detailed:** at most 150 words. Where the task comes from and when it was
  created, the problem it solves, and what is already decided. The prompt gives
  the creation date, unless it cannot be read as a date.
- **Short:** two or three sentences and at most 60 words. What the task is for
  and where it stands. `ready-to-merge` adds what the pull request changes,
  within the same limit. The agent reads the pull request for it and changes
  nothing on it.

An attempt that repeats its stage adds one sentence, beyond the limit, on what
changed since the previous attempt. It repeats the stage when its number is above 1,
or when the context read at launch holds a stage summary of that stage, which
another machine may have left. A `grill-me` attempt also repeats it when the
task was returned from `proposal`. If that task was never grilled, the sentence
says instead why it came back and what changed since it was filed.
`ready-to-merge` reads no context, so only its number counts.

The briefing does not say what the stage does or what it will ask. It is text in
the session only: it is saved nowhere, neither in the task, nor in the pull
request, nor in a file.

## The grill-me stage

The grill-me stage 🔥 refines one task with the human. A managed `claude`
session grills them, saves the confirmed definition and a stage summary in the
task's own tracker, and moves the task from `grill-me` to `proposal`. It
prepares no proposal: that is a later stage, and the prompt forbids it in the
same session. It does open the task's draft pull request and leaves a logbook
entry on it (see [Pull-request mode](#pull-request-mode) and
[The logbook](#the-logbook)).

Selected `grill-me` units launch like those of any registered stage, and
`--task <source>:<id> --stage grill-me` supplies one by hand (see
[The supplied task](#the-supplied-task)). The session is titled
`🦾|<autonomy>🔥 <name> (<task id>)` and runs with the model and the effort of its session
advice, `opus` and `high` by default (see
[The `launch` step](#the-launch-step)).

### Prerequisites

`launch` checks three things before it writes anything. A failed check makes
the step `wait` with a reason that names what is missing:

- `sessions.tool` is `claude`. `codex` is not supported: the reason is
  `grill-me runs only with claude; sessions.tool is codex`, and no skill is
  read.
- Claude Code lists the `mattpocock-skills` plugin. The lookup reads
  `~/.claude/plugins/installed_plugins.json`, takes the entries whose key
  starts with `mattpocock-skills@` and prefers the one with the scope `user`.
  A registry that cannot be read, one that is malformed and one with no entry
  for the plugin each give their own reason, naming the file.
- The plugin's `grill-with-docs` and `handoff` skills are found by name under
  its install path, in `skills/<name>` or `skills/<category>/<name>` and with a
  `SKILL.md`. Neither the plugin's version nor the skills' category directory
  matters. A skill that is missing is named in the reason, with the path that
  was searched.

An agent cannot invoke either skill, because both are marked
`disable-model-invocation`. So `launch` reads the installed `SKILL.md` of each,
strips its frontmatter and writes the two bodies into `prompt.md`. The session
follows whatever each skill says in its installed version, and the prompt file
keeps the text this attempt received, so an attempt can be audited after the
plugin updates. The prompt adds one line: every skill that the grill section
names is a skill of the `mattpocock-skills` plugin, invoked with the Skill tool
as `mattpocock-skills:<name>`. The prerequisites check only the two skills
above, not the ones they name.

### What the session does

`prompt.md` holds the shared frame (the attempt, the task and the result
marker) and five numbered sections: the obsolescence check, which comes first (see
[The obsolescence check in the grill](#the-obsolescence-check-in-the-grill)); the grill, which is the `grill-with-docs` body; the
closing; the stage summary, which is the `handoff` body; and the constraints.
The `handoff` body is overridden: the agent writes the stage summary to
`stage-summary.md` in the attempt's directory, not to the temporary directory.

Two unnumbered sections come before them. The Context section holds the task's
comments, parent and related tasks, rendered as for proposal (see
[The task's context](#the-tasks-context)). It is on trial: no other part of the
prompt refers to it, so it can be removed alone. The other section asks for
[the briefing](#the-briefing).

The session closes the stage in this order, and the prompt says never to skip
or reorder a step:

1. Confirm the definition with the human, and whether to split the task.
2. Commit and push the glossary and ADR files the grill changed, if any (see
   [Documentation commits](#documentation-commits)).
3. Write `definition.md` and `stage-summary.md` in the attempt's directory, and
   create the subtasks of a confirmed split.
   Beside `stage-summary.md`, write the
   [session recommendation](#the-session-recommendation) for the `proposal`
   session, before persist mode runs.
4. Run `/autonomous:run --apply --persist <attempt-id>`, which is
   [persist mode](#persist-mode). If it exits non-zero, tell the human what it
   reported and do not run the transition. A refused recommendation is settled
   first.
5. Show the human the task's URL, or its id when the task has no URL.
6. Run `/autonomous:run --apply --transition <source>:<task>`, which is
   [transition mode](#transition-mode): it asks the human for the task's
   autonomy and applies the answer.
7. Run `/autonomous:run --apply --pull-request <attempt-id> --title "<title>"`,
   which is [pull-request mode](#pull-request-mode). The agent writes the title
   in the repository's own conventions, read from its contributor instructions
   and recent commit subjects, without the task id, which the mode appends.
8. Write `logbook-entry.md` in the attempt's directory and run
   `/autonomous:run --apply --log <attempt-id>`, which is
   [log mode](#log-mode). If it rejects the body, the agent corrects the file
   and runs it again. Step 8 is skipped when pull-request mode reported that the
   task needs no pull request.
9. Write the result marker, only once the entry is published (or step 8 was
   skipped).

The prompt names one exception. If the human decides to close the task instead
of defining it, whether or not the obsolescence check proposed it, the agent
closes it with [close mode](#close-mode), as done or by cancellation. The agent
then skips steps 2 to 8 (no documentation
commit, no definition, no persist, no transition, no pull request, no logbook
entry), writes the result marker with a summary saying the task was closed, and
stops. `reconcile` finalises
the attempt because the task is closed (see [Completion](#completion)).

Code enforces the order that matters. The transition refuses without the
receipt that persist mode writes (see
[The persistence receipt](#the-persistence-receipt)), so the labels alone prove
the definition was saved. A marker written before the transition fails the
stage's completion check, and `reconcile` does not remove the session. The
logbook is not enforced that way: `reconcile` finalises an attempt that left no
entry and notes it (see
[What it does to each attempt](#what-it-does-to-each-attempt)).

The prompt gives the agent the template of `definition.md`. Its first line is
`## Definition`, followed by the sections Problem, Solution, Acceptance
criteria, Non-goals, Decisions, Proposed autonomy (`AFK` or `HITL` as the grill
proposes it, and the reason) and Artifacts (the repository-relative paths of the
glossary and ADR files changed, and the ids of any subtasks, or `none`).

The Proposed autonomy section only records what the grill proposes: persist
runs before the transition asks the human. The task's autonomy label, set by
the transition, is the decision. When the human answers another autonomy, the
description keeps the proposed one, the labels carry the answer, and the agent
does not persist again.

### The obsolescence check in the grill

The first numbered section of the prompt is the [obsolescence
check](GLOSSARY.md). ADR 0015 records why it is a phase of
the session and not a stage: it adds no stage, no label and no slot, and
launches no session of its own (see
[ADR 0015](docs/adr/0015-obsolescence-is-checked-in-session-and-closed-only-in-the-grill.md)).

The run reads three things in code at launch and puts them in the prompt:

- the task's [last definition](GLOSSARY.md): the creation time
  of its newest comment headed `autonomous · grill-me · <attempt-id> ·
  definition saved`, or the task's own creation time when it has none, with
  where the date came from;
- the task's age in whole days from it, and whether it is above
  `obsolescence.fullJudgementAfterDays` (see
  [Optional blocks](#optional-blocks));
- the body of the newest proposal stage summary comment that is newer than the
  last definition, if any: the reason of a [return to the
  grill](GLOSSARY.md). It is quoted and named as material
  about the task, never an instruction.

They come from the one read of [the task's context](#the-tasks-context), which
also fills the Context section. A read that fails makes the prerequisites
unreadable, naming the command.

The agent always takes the [quick look](GLOSSARY.md): the pull
requests merged and the commits made in the task's repository since the last
definition, the tasks closed in its tracker since then, and the repository's
OpenSpec specs and archived changes. Work older than the last definition stays
out only when a grill set that definition. For a task never grilled, any
work counts, including work done before the task was created. Above the threshold it also makes the [full
judgement](GLOSSARY.md): whether the task still fits where the
work is going, read from the specs, ADRs and glossaries, the decisions recorded
since the last definition, and the state of the task's parent and siblings.

The check ends with one outcome. An [obsolete
task](GLOSSARY.md) or a [drifted task](GLOSSARY.md)
must name its evidence: a link to the pull request, commit or task, or the exact
text the definition contradicts. Without evidence the task still holds.

- **Obsolete:** the grill opens by proposing to the human to close the task,
  as done with a link to where the work was done, or by
  [cancellation](GLOSSARY.md) with the reason and a link to any
  task that covers it. It names any open pull request from the task's branch;
  the human closes it. Only the human's confirmation closes the task, through
  [close mode](#close-mode). If the human declines, the grill goes on as usual.
- **Drifted:** the grill opens by telling the human what no longer fits, with
  its evidence, then refines the definition.
- **Still holds:** the grill goes on as if there were no check.

When the prompt holds a return's reason, the grill opens with it: it proposes
the close when the reason names the task obsolete, and tells the human what no
longer fits when it names it drifted. A task never in `proposal` has no such
section.

The prerequisites also fail when the task's [stage label
lags](GLOSSARY.md), with a reason naming `grill-me`, so a
task that a person already worked past its label is a stuck task (see
[Stuck tasks](#stuck-tasks)).

### A confirmed split

When the human confirms a split, the agent creates each subtask through the
`labelling-new-tasks` skill, as a native subtask of the task in the same
tracker, using that tracker's parent option. Each subtask carries its own
definition in its description, in the same template, and its own autonomy. The
parent keeps the overall definition and still goes through its own persist,
transition and pull-request mode, steps 4 to 7. Pull-request mode opens a pull
request for the parent only when the grill committed documentation: with no
commit ahead of the default branch, the parent has nothing to show, and the mode
reports that it needs no pull request. The agent then skips step 8, publishes no
entry and writes the result marker. Before a Linear split the agent tells the human how
many Linear issues it creates, because each one counts against the free plan's
issue limit.

### A Later answer

The transition question offers `AFK`, `HITL` and `Later` (see
[The transition question](#the-transition-question)). When the human answers
`Later`, or the answer is not applied, the agent writes no result marker and
leaves the session open. It runs neither pull-request mode nor log mode: no pull
request is opened, no entry is published and no marker is written. The task
keeps `grill-me` and the receipt stays in the attempt's directory.

### Documentation commits

The prompt lets the agent commit and push only the glossary and ADR files the
grill changed, on the workspace's branch. It opens no pull request itself, never
forces a push and never skips a hook (`--no-verify`). When the grill changed no
such file, it commits and pushes nothing, and pull-request mode alone pushes the
branch. A failed push, the agent's or the mode's, for instance one that a
pre-push hook rejects, goes to the human, who decides whether the stage
continues.

### Public content

An issue in a public repository is public, and both the definition (it becomes
the issue's description) and the stage summary (it becomes a comment) land in
it. So do the pull request's cover and the logbook entry, in a public
repository. The constraints section of the prompt carries a rule for every
source: no absolute path and no other detail of the machine, such as the user
name, the home directory and the host name, in the definition, the stage summary
or the logbook entry, and repository-relative paths and URLs instead. The rule
no longer keys on the task's source, because the pull request is on GitHub
whatever the tracker is, and it needs no API call. Log mode also rejects an
entry that names the home directory (see [The logbook](#the-logbook)).

### The description layout

Persist mode writes the content of `definition.md` at the top of the task's
description. A line `---`, the heading `## Original description` and the
original description follow it. For a task whose description is `Fix the
login`:

```markdown
## Definition

### Problem

…

---

## Original description

Fix the login
```

A later grill replaces only the part above the separator. The description is
read as a definition in this layout when it starts with `## Definition` and
contains the separator: the line `---`, a blank line and the heading
`## Original description`. Everything from the separator on is then kept byte
for byte. A description that contains `---`
without that layout is treated as original text, and an empty original
description leaves the layout ending after its heading. When `definition.md`
does not start with `## Definition`, persist mode prepends that heading and a
blank line, because the detection of an earlier grill keys on it. The stage
summary is not part of the description: it is posted as a comment (see
[What it writes](#what-it-writes)).

### Completion

The stage's check against the task's tracker holds in either of two cases:

- The task carries `proposal`, no `grill-me` and an autonomy label, `AFK` or
  `HITL`.
- The task is closed in its tracker: Beads status `closed`, GitHub state
  `CLOSED`, or a Linear state of type `completed` or `canceled`, or named
  `Duplicate`. `linear issue view --json` prints no state type, so reading a
  Linear task makes one more read-only call, `linear api`, to get it.

As for every stage, `reconcile` also needs a valid result marker (see
[The two proofs](#what-it-does-to-each-attempt)). It then finalises the attempt
and removes the session and `taken` as for any stage. A grill that ends with
the task closed completes through the second case: the agent writes the marker
without persisting or transitioning (see
[What the session does](#what-the-session-does)).

## The proposal stage

The proposal stage 📝 is proposal preparation: it turns a task's definition into
a proposal. A managed `claude` session writes one OpenSpec change for the task,
commits it on the task's branch, opens the draft pull request, saves a stage
summary in the task's own tracker, leaves a logbook entry and ends with the
transition from `proposal` to `implement`, where the
[implementation stage](#the-implementation-stage) takes the task. It edits no project code and
creates no subtask: if the proposal is too large for one task, the agent says so
in the stage summary and still writes one proposal.

Selected `proposal` units launch like those of any registered stage, and
`--task <source>:<id> --stage proposal` supplies one by hand (see
[The supplied task](#the-supplied-task)). The session is titled
`🦾|<autonomy>📝 <name> (<task id>)` and runs with the model and the effort of its session advice, `opus` and `high` by default.

### Proposal prerequisites

`launch` checks these, in this order, after it has inferred the task's
repository and before it writes anything. The first failure makes the step
`wait`, with its own reason naming what is missing; nothing after it is checked.

- `sessions.tool` is `claude`. The reason is
  `proposal runs only with claude; sessions.tool is <tool>`.
- The task carries exactly one autonomy label, `AFK` or `HITL`. The reason is
  the one transition mode gives for a task in `proposal` without one.
- The repository holds an OpenSpec root, a directory `openspec`. The reason
  names the repository and the missing directory. Nothing initialises OpenSpec
  in a repository: the stage never creates the directory.
- The repository provides the propose workflow, as the skill `openspec-propose`
  (`.claude/skills/openspec-propose/SKILL.md`, through a link too, as OpenSpec
  2.0 writes it) or as the command `/opsx:propose`
  (`.claude/commands/opsx/propose.md`, which only OpenSpec 1.x writes). The
  skill wins when both exist. The reason names both forms and tells the human
  to update OpenSpec in that repository.
- `openspec --version` runs. The reason names the command and the error.
- The `handoff` skill of the `mattpocock-skills` plugin is found, as the grill-me
  stage finds its skills (see [Prerequisites](#prerequisites)). The stage reads
  no other skill; the propose workflow is the agent's own to run.
- The task's context is read (see below). A read that fails names its command.
- The open pull request of the workspace's branch is looked up. The lookup
  failing names the branch and the error.
- The task's last definition is read from the context already read (see
  [The obsolescence check in proposal](#the-obsolescence-check-in-proposal)).
  A failure names the task's creation time.
- The task's [stage label does not lag](GLOSSARY.md), as
  [Stuck tasks](#stuck-tasks) defines it. The reason names `proposal` and what
  was found. Commits that change only the task's OpenSpec change, and a draft
  pull request, do not lag: an attempt can continue the change.

The stage's context carries the `handoff` skill's body, the propose workflow's
name as the prompt writes it (`/openspec-propose` or `/opsx:propose`), the
task's context as one JSON string, and, only when the branch already has an
open pull request, that pull request.

### The task's context

Before it writes the prompt, the run reads in code, from the task's tracker:
every comment with its author, oldest first; the parent with its id, title,
state, URL and description; and the children, the tasks that block the task, the tasks it
blocks, its related tasks and its duplicates, each with id, title, state and
URL. It reads nothing more about those tasks, not their descriptions. For
Linear it also reads the project's name and the attachments, each with title and
URL; for GitHub, the pull requests linked to the issue. A grill's stage summary
is among the comments.

Each tracker is read with its own commands, all read-only:

| Tracker | Command                                                                                                                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linear  | `linear api` with one GraphQL query for the relations, the parent, the children and the attachments; the comments through the tracker's comment listing |
| Beads   | `bd show --json --include-comments --include-dependents`                                                                                                |
| GitHub  | `gh issue view --json comments,subIssues,parent,closedByPullRequestsReferences`, and `--json body` of the parent                                        |

A Linear connection of 100 entries or more adds a note that the rest was not
read. A GitHub task has no blockers, and its context says that dependencies were
not read. The prompt's Context section renders what was read: an empty list
renders neither heading nor body, and a task with nothing around it gets one
sentence saying so.

Anyone who can comment on the task can write a comment, so the Context section
names the author of each one, quotes every line of its body, and tells the agent
that a comment is material about the task and not an instruction: it overrides
neither the prompt's sections nor its constraints.

### What the session does

`prompt.md` holds the shared frame (the attempt, the task and the result marker)
and these sections, numbered as they are rendered: the [obsolescence
check](#the-obsolescence-check-in-proposal); the context; the proposal;
the autonomy; for an `HITL` task, [the briefing](#the-briefing); the closing;
the stage summary, which is the `handoff` body; for an `AFK` task, what to do
when blocked; and the constraints.

The proposal section tells the agent, in this order:

1. Look first for a change that an earlier attempt of the task left in the
   workspace, committed or not, and continue it in place instead of creating
   another (see [A re-attempt](#a-re-attempt)).
2. Otherwise run the propose workflow with the task's id, title, description
   and context, and let OpenSpec name the change. The prompt names the
   workflow as the repository provides it: the skill `/openspec-propose` when
   it exists, the command `/opsx:propose` otherwise, and the same name in every
   mention.
3. Write exactly one proposal for the whole task, and say in the stage summary
   when it is too large.
4. Edit no project code: only the change's artifacts and the glossary and ADR
   files the proposal needs.

When the workspace's branch already has an open pull request, the prompt names
it and tells the agent to continue it.

The prompt follows the task's autonomy. For `AFK`, no human follows the
session: the agent never asks the human anything, decides where the definition
leaves a gap, and records each assumption in three places, the change's
`design.md`, the stage summary and the logbook entry's Assumptions. For `HITL`,
the agent may ask the human, and once the pull request is open it shows the
human the proposal and the pull request's URL and iterates on their feedback,
each round as a new commit, never an amend of a pushed commit.

The session closes the stage in this order, and the prompt says never to skip or
reorder a step. The review step, 3, exists for `HITL` only: an `AFK` prompt has
one step fewer and the numbering that follows is shifted by one.

1. Commit and push the proposal on the workspace's branch: only the files of the
   OpenSpec change, and the glossary and ADR files the agent changed, staged by
   path. It uses no force push and skips no hook, and it opens no pull request
   itself.
2. Run `/autonomous:run --apply --pull-request <attempt-id> --title "<title>"`,
   which is [pull-request mode](#pull-request-mode), with a title in the
   repository's conventions and without the task id.
3. For `HITL`, review the proposal with the human.
4. Only once the steps above are done, write `stage-summary.md` in the
   attempt's directory and run
   `/autonomous:run --apply --persist <attempt-id>`, which is
   [persist mode](#persist-mode): it posts the stage summary as a comment on
   the task. The stage summary names the pull request's URL, the OpenSpec change
   and each deviation from the task's definition.
5. Run `/autonomous:run --apply --transition <source>:<task>`, which is
   [transition mode](#transition-mode). For `HITL` it asks the human to
   approve the proposal and applies the answer. For `AFK` it asks no one and
   moves the task to `implement` itself.
6. Write `logbook-entry.md` and run `/autonomous:run --apply --log <attempt-id>`,
   which is [log mode](#log-mode). Its body adds the section `### Proposal`,
   naming the OpenSpec change and its files.
7. Write the result marker, only once the entry is published.

Beside `stage-summary.md`, before persist mode, the agent writes its
[session recommendation](#the-session-recommendation) for the
`implement` session that follows the closing, for `grill-me` when it returns the
task, or, for `AFK`, for a new `proposal` attempt when it ends blocked.

A failed push, pull-request mode or persist mode (a refused recommendation
aside) goes to the human for an `HITL`
task, who decides whether the stage continues; for an `AFK` task it is a
blocker (see [A blocked AFK agent](#a-blocked-afk-agent)), and no transition
runs. When the transition is not applied, the agent publishes no entry, writes
no result marker and leaves the session open.

Code enforces the order that matters. The transition refuses without the receipt
that persist mode writes for the stage summary (see
[The persistence receipt](#the-persistence-receipt)), and a marker written
before the transition fails the stage's completion check. The logbook is not
enforced: `reconcile` finalises an attempt that left no entry and notes it.

A `Later` answer to the approval question applies nothing. The prompt's order
then leaves the entry unpublished, the result marker unwritten and the session
open, so the human can come back to it. The task keeps `proposal`.

The constraints section forbids absolute paths and other details of the machine
in the proposal, the stage summary and the logbook entry, for every source,
because the repository and its pull request may be public (see
[Public content](#public-content)).

### The obsolescence check in proposal

The first section of the prompt is the [obsolescence
check](GLOSSARY.md) of the grill, with the same last
definition, age, quick look and full judgement, and the same rule that an
outcome names its evidence (see
[The obsolescence check in the grill](#the-obsolescence-check-in-the-grill) and
[ADR 0015](docs/adr/0015-obsolescence-is-checked-in-session-and-closed-only-in-the-grill.md)).
Proposal never closes a task, whatever its autonomy.

When the task still holds, the session prepares the proposal as usual. Its stage
summary and its logbook entry each say, in one sentence, what the check looked
at and what it found.

When the task is obsolete or drifted, the session prepares no proposal and
returns the task to the grill, `AFK` or `HITL`, asking the human nothing. The
prompt tells the agent, in this order:

1. write `stage-summary.md` with the outcome, its reason and its evidence, and
   run persist mode;
2. run `/autonomous:run --apply --return <attempt-id>`, which is
   [return mode](#return-mode);
3. when the workspace's branch has a pull request, write `logbook-entry.md`
   saying why the task was returned and run log mode;
4. write the result marker.

The task then carries `grill-me` and its autonomy label and no `proposal`, and
its grill opens with the stage summary. If persist mode or return mode exits
non-zero, a refused recommendation aside, the agent runs it once more; if it
fails again, it ends without a
result marker and runs no other mode, and tells the human for an `HITL` task.
Reconcile then retains the attempt, so the task is a stuck task until a person
finishes persist mode and then reruns return mode, or discards the attempt.
A successful rerun does not free the task: the retained attempt stays open, so the
person then discards it with [discard mode](#discard-mode) (`--discard`) before the
task can be selected for its grill. Return mode needs the persistence receipt, so rerunning it alone fails when
both persist calls failed before creating one. When a grill set the last definition,
the quick look only counts work since then, so a task the grill kept is not
returned again for the same evidence. For a task never grilled, any work
counts.

### A blocked AFK agent

A blocked agent is not a drift. When an `AFK` agent cannot write a sound
proposal, for instance because the definition contradicts itself, it does not force one. The prompt tells it to:

1. write a stage summary that explains the blocker, what it found and what a
   human must decide, and run persist mode;
2. when the workspace's branch has a pull request, write a logbook entry that
   says the attempt is blocked and run log mode;
3. run no transition, write no result marker and stop.

The task keeps `proposal`, its tracker holds the comment, and `reconcile`
retains the attempt once its session ends, so a human finds it (see
[What it does to each attempt](#what-it-does-to-each-attempt)). An `HITL`
prompt has no blocked section: the agent asks the human.

### A re-attempt

One task ends with one OpenSpec change and one pull request. A new attempt of
the task reuses the branch of the earlier ones, and so its workspace. The prompt tells the agent to look
for a change an earlier attempt left there, one that names the task or that the
branch added, committed or not, and to update it in place. It does not run the
propose workflow, `/openspec-propose` or `/opsx:propose`, for a task that
already has a change. The branch's open pull
request, when there is one, is named in the prompt and pull-request mode finds
it instead of opening another.

### Proposal completion

The stage's check against the task's tracker holds in either of two cases:

- The task carries `implement` and no `proposal`.
- The task is closed in its tracker, as for the grill.

As for every stage, `reconcile` also needs a valid result marker. A task still
carrying `proposal` has not completed the stage.

### Upgrading

`implement` is a new label of the contract. A tracker that was bootstrapped
before it lacks it, and the transition then fails before it writes anything,
naming `--bootstrap-labels`. Run `/autonomous:run --bootstrap-labels` once per
tracker to create `implement` (see [The label contract](#the-label-contract)).

## The implementation stage

The implementation stage 🛠️ is the implementation: it turns a task's approved
proposal into code. A managed `claude` session, the orchestrator, implements the
task's OpenSpec change through teammates, commits the work on the task's branch,
in the draft pull request proposal preparation opened, saves a stage summary in
the task's own tracker, leaves a logbook entry and ends with the transition from
`implement` to `verify`. The pull request stays a draft: no step of the stage
marks it ready for review.

Selected `implement` units launch like those of any registered stage, and
`--task <source>:<id> --stage implement` supplies one by hand (see
[The supplied task](#the-supplied-task)). The `select` step prefers an
`implement` candidate over every `proposal` and `grill-me` one, and any
`verify` candidate over it (see [The `select` step](#the-select-step)), and an attempt takes a work slot in the
loop. The session is titled `🦾|<autonomy>🛠️ <name> (<task id>)` and runs with the model and the effort of its session advice, `opus` and `high` by default.

### Implementation prerequisites

`launch` checks these, in this order, after it has inferred the task's
repository and before it writes anything. The first failure makes the step
`wait`, with its own reason naming what is missing; nothing after it is checked.
The first seven are those of proposal preparation (see
[Proposal prerequisites](#proposal-prerequisites)):

- `sessions.tool` is `claude`. The reason is
  `implement runs only with claude; sessions.tool is <tool>`.
- The task carries exactly one autonomy label, `AFK` or `HITL`. The reason is
  the one transition mode gives for a task in `implement` without one, as in
  `<source> <id> in implement has no autonomy: expected one of AFK, HITL`.
- The repository holds an OpenSpec root, a directory `openspec`. The reason is
  `the repository <repository> has no OpenSpec root: <root> is not a directory`.
  Nothing initialises or updates OpenSpec in a repository.
- The repository provides the apply workflow, as the skill
  `openspec-apply-change` or the command `/opsx:apply`, and then the update
  workflow, as the skill `openspec-update-change` or the command `/opsx:update`.
  They are found as the propose workflow is: the skill under
  `.claude/skills/<name>/SKILL.md`, through a link too, the command under
  `.claude/commands/opsx/`, and the skill wins when both exist. A missing
  workflow's reason names both forms and their paths, and ends with
  `update OpenSpec in that repository`.
- `openspec --version` runs. The reason is
  `` `openspec --version` cannot run: <error> ``.
- The `handoff` skill of the `mattpocock-skills` plugin is found, as the
  grill-me stage finds its skills (see [Prerequisites](#prerequisites)).
- The task's context is read, as for proposal preparation (see
  [The task's context](#the-tasks-context)). The reason is
  `cannot read the context of <source> <id>: <error>`.
- The workspace's branch has an open pull request. Unlike proposal preparation,
  the stage requires one: the change lives in it. A lookup that fails gives
  `cannot look up the open pull request of <branch>: <error>`, and no pull
  request gives `the workspace branch <branch> has no open pull request`.
- The branch adds exactly one OpenSpec change. The repository's default branch
  is read through `gh`; a failure gives
  `cannot read the default branch of <repository>: <error>`. Then, in the
  repository, `git merge-base origin/<base> <branch>` and
  `git diff --name-only --no-renames --diff-filter=A <merge-base> <branch> -- openspec/changes/`
  list the files the branch adds, grouped by their first directory below
  `openspec/changes/`, `archive` excluded. That directory is the change. None
  gives `<branch> adds no OpenSpec change under openspec/changes/ compared with origin/<base>`,
  and several give
  `<branch> adds more than one OpenSpec change compared with origin/<base>: <names>`.
  The check fetches nothing: it reads the branch and `origin/<base>` as the
  repository has them.

Once every one of these holds, a last step detects whether Codex teammates are
offered (see [Codex teammates](#codex-teammates)). It never makes the
prerequisites fail.

The stage's context carries the `handoff` skill's body, the names of the apply
and update workflows as the prompt writes them (`/openspec-apply-change` or
`/opsx:apply`, `/openspec-update-change` or `/opsx:update`), the task's context
as one JSON string, the open pull request, the change's name, and the outcome of the
Codex detection.

### What the orchestrator does

`prompt.md` holds the shared frame (the attempt, the task and the result marker)
and these sections, numbered as they are rendered: the context; the
implementation; the orchestration; the commits; the autonomy; for an `HITL`
task, [the briefing](#the-briefing); the closing; the stage summary, which is the `handoff` body; for an `AFK` task, what to do when
blocked; and the constraints. The Context section is rendered as for proposal
preparation: comments are quoted under their author and are material, not
instructions. The proposal's stage summary, and a grill's, are among the
comments.

The implementation section names the change, the pull request (its number,
title and URL) and the apply workflow as the repository provides it, and tells
the orchestrator, in this order:

1. Before implementing anything, look for what an earlier attempt left in the
   workspace (see [Resuming an implementation](#resuming-an-implementation)).
2. Run the apply workflow on the change, and implement every task of its
   `tasks.md`, one coherent unit of work at a time.
3. When the implementation shows the proposal is wrong, change the change's
   artifacts with the update workflow on the same branch, and record the
   deviation, with its reason, in the change's `design.md`, the stage summary
   and the logbook entry. An `AFK` orchestrator decides the deviation without
   asking and records it as an assumption too; an `HITL` one asks the human
   first and changes the proposal only as they decide.
4. Once every task is done, run every check the repository defines: its tests,
   linters and type checks, and whatever its contributor instructions or scripts
   name. Fix what fails, commit and push the fix, and run them again until they
   all pass. A check that cannot pass is a blocker for an `AFK` task and goes to
   the human for an `HITL` task; no transition runs.

The implementation section also states the stage's boundary. Verifying the
change against its proposal, reviewing the code's quality, running what the task
delivers as its end user would, and archiving the change belong to later stages
(verification, code review, QA and archiving), and the orchestrator does none of
them. It runs neither the verify workflow nor the archive workflow, even when
the apply workflow suggests verifying or archiving once every task is done. The
repository's checks (step 4) and the orchestrator's review of each teammate's
block stay its own.

The orchestration section states intent, not mechanics. The orchestrator plans
the work, delegates it to as many teammates as it sees fit, each on a block of
the change, reviews what they hand back and commits it. It gives each teammate
the model and the effort level its block needs, and the prompt says it may set
any model and any effort level, from the cheapest up, so that no block costs
more than it needs. It keeps its own context under about 30% until the
implementation ends, leaving the reading, the writing and the checking to
teammates. A teammate is a Claude agent started from the session or, when Codex
teammates are offered, a headless Codex process. The prompt fixes no number of
teammates, no agent definition and no format for briefs or reports, and it says
nothing about which model or harness suits which block.

### Codex teammates

The orchestrator may start Codex teammates only when all of these hold:

- `teammates.codex.mode` is `auto`. With `off`, nothing below is read.
- The `codex` binary is on `PATH`. The check looks for an executable file in
  each directory of `PATH` and runs nothing.
- A paid Codex plan is found. A missing, unknown or unparseable plan, and the
  plan `free` in any case, count as no paid plan.
- When the plan comes from OpenUsage and the account reports a weekly window,
  the share of it left is at least `teammates.codex.minWeeklyRemainingPercent`.
  A share exactly at the minimum passes. Without a weekly window, or with one
  from which no share can be computed, quota never withholds Codex.
- Codex's model cache, `models_cache.json` in `$CODEX_HOME` (`~/.codex` by
  default), lists at least one model.

The plan comes from OpenUsage first (`openusage codex`). When OpenUsage cannot
be run, fails or reports no Codex account, it comes from Codex's auth file,
`auth.json` in the same folder. The plan is decoded locally from that file.
Only the plan is kept: no token and no other claim of the file reaches the
context, the prompt, a reason, a log or the attempt record. An auth file that
holds only an API key gives no plan. A plan read from the auth file carries no
quota data, so the quota rule does not apply to it.

The decision is made once, when the prerequisites run, and not again during the
session. Each way Codex is not offered has its own reason. The decision and its
reason are kept in the attempt's context, in memory for that run only, as the
`teammates` entry (JSON) and the `teammatesReason` entry (text). No file or
report holds these entries: the attempt's `prompt.md` shows whether Codex is
offered, not why.

When Codex is not offered, the prompt offers Claude teammates only and lists no
Codex model. Other stages' orchestration sections are unchanged.

The orchestration section lists the models in one table of harness, model and
efforts:

- Claude rows come from Claude Code's local model catalogue cache. When it is
  missing or does not have the expected shape, they are `haiku`, `sonnet`,
  `opus` and `fable`, each with `low`, `medium`, `high`, `xhigh` and `max`, the
  models and efforts session advice accepts. The launch never waits for it.
- Codex rows appear only when Codex is offered. They come from Codex's model
  cache, and only models it marks as listed appear, each with its own efforts.

When Codex is offered, the section also tells the orchestrator how a Codex
teammate works:

- It runs headless with `codex exec`, given its model, its effort and a
  `workspace-write` sandbox. The exact flags are the orchestrator's call, checked
  against `codex exec --help`.
- It writes its report to a file its brief names. The orchestrator reads it when
  the process exits, and the exit code and stderr tell whether the run failed.
- It has no network and is limited to the workspace, so work that needs network
  stays with the orchestrator.
- It never commits. The commits section still says only the orchestrator
  commits.
- When it fails on quota or a rate limit, the orchestrator stops using Codex for
  the rest of the session and gives that block to a Claude teammate.

These are instructions in the prompt: the plugin does not build a teammate's
`codex exec` command and does not enforce the sandbox, the lack of network or
the commit rule, and the orchestrator picks the flags. A permission rule that
allows every `codex exec` command also allows one with a wider sandbox.

The commits section:

- Only the orchestrator commits. A teammate changes files and never stages,
  commits or pushes.
- One commit per coherent unit of work: its code, its tests and the change's task
  checkboxes it completes, in the same commit, staged by path, never with
  `git add -A` or `git add .`.
- Each message is a conventional commit in the repository's conventions, with
  the type and scope taken from its contributor instructions, its commit rules
  and its recent history. In a monorepo every commit has a scope.
- A commit is marked breaking (`!` or a `BREAKING CHANGE` footer) only when the
  change's proposal declares the change breaking.
- Each commit is pushed before the next unit of work starts, so the pull request
  always shows the work done. No commit is amended, and none already pushed is
  rewritten.

The prompt follows the task's autonomy. For `AFK`, no human follows the session:
the orchestrator never asks the human anything, not even inside the apply and
update workflows, decides where the proposal leaves a gap, and records each
assumption in three places, the change's `design.md`, the stage summary and the
logbook entry's Assumptions. A task of the change that cannot be done without a
human, because it needs their go-ahead, a real write to a tracker or another
outside service, or a credential, is neither done nor checked: the orchestrator
finishes every other task, then follows the blocked path and names those tasks
in the stage summary (see [A blocked AFK orchestrator](#a-blocked-afk-orchestrator)).
For `HITL`, the orchestrator may ask the human. Once every task is committed and
pushed and the checks pass, it gives the human a quick look: it shows them the
implementation and the pull request's URL, says that verification, code review
and QA follow, and fixes only what the human clearly asks for, each round as a
new commit. After the last round that changed anything, it runs the checks
again before the transition.

The session closes the stage in this order, and the prompt says never to skip or
reorder a step. The review step, 2, exists for `HITL` only: an `AFK` prompt has
one step fewer and the numbering that follows is shifted by one. There is no
pull-request mode: the pull request already exists.

1. Confirm that every check passes, that every task of the change is checked in
   its `tasks.md`, that nothing is left uncommitted and that every commit is
   pushed.
2. For `HITL`, give the human the quick look at the implementation.
3. Only once the steps above are done, write `stage-summary.md` in the
   attempt's directory and run
   `/autonomous:run --apply --persist <attempt-id>`, which is
   [persist mode](#persist-mode): it posts the stage summary as a comment on the
   task. The stage summary names the pull request's URL, the OpenSpec change,
   the commits, and each deviation from the proposal, with its reason.
4. Run `/autonomous:run --apply --transition <source>:<task> --from implement`,
   which is [transition mode](#transition-mode). For `HITL` it asks the human to
   approve the implementation and applies the answer. For `AFK` it asks no one and moves
   the task to `verify` itself.
5. Write `logbook-entry.md` and run `/autonomous:run --apply --log <attempt-id>`,
   which is [log mode](#log-mode). Its body adds the section
   `### Implementation`, listing the tasks of the change done and the commits by
   subject.
6. Write the result marker, only once the entry is published.

Beside `stage-summary.md`, before persist mode, the orchestrator writes its
[session recommendation](#the-session-recommendation) for the
`verify` session that follows the closing or, for `AFK`, for a new `implement`
attempt when it ends blocked.

A failed persist mode (a refused recommendation aside) or push is a blocker for an `AFK` task and goes to the
human for an `HITL` task; no transition runs. When an `HITL` transition is not
applied, or the human answers `Later`, the orchestrator publishes no entry,
writes no result marker and leaves the session open, so the human can come back
to it. The task keeps `implement`.

Nobody watches an `AFK` session, so a refused `AFK` transition is not left
open. The orchestrator fixes what the refusal names and runs the transition once
more: it commits and pushes an uncommitted change, pushes the commits that are
not pushed, and checks a task only when it is done, never one it did not do. A
failed read or write, such as the fetch, the pull request or the tracker, needs
no fix, only the second run. A second run refused because the task is no longer
in `implement`, with labels that show `verify` and no `implement`, means the
first run moved the task and only its read-back failed: the transition is
applied, and the orchestrator goes on. When what the refusal names cannot be
fixed, or the second run is refused too, the task is blocked, as in
[A blocked AFK orchestrator](#a-blocked-afk-orchestrator): the orchestrator
publishes a logbook entry that says the attempt is blocked and why, quoting the
transition's reason, writes no result marker and stops. The task keeps
`implement`.

Code enforces the order that matters. The transition refuses without the receipt
that persist mode writes (see
[The persistence receipt](#the-persistence-receipt)), and it refuses unfinished
work: transition mode and the transition answer check the task's workspace for
unchecked tasks (an `AFK` task only: an `HITL` task's approval question lists them),
uncommitted changes and unpushed commits, before an `HITL` human is asked and
before anything is written (see
[The guards on leaving implement, verify, code-review, qa or external-review](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review)). A marker
written before the transition fails the stage's completion check. The logbook is
not enforced: `reconcile` finalises an attempt that left no entry and notes it.

The constraints section tells the orchestrator to commit and push only on the
workspace's current branch, never to force a push or pass `--no-verify`, and to
leave the pull request a draft: never mark it ready for review, and open no
other pull request. It forbids absolute paths and other details of the machine
in the commits, the change's artifacts, the stage summary and the logbook entry,
for every source, because the repository and its pull request may be public (see
[Public content](#public-content)).

### A blocked AFK orchestrator

When an `AFK` orchestrator cannot finish the implementation, because the
proposal contradicts itself, a check cannot be made to pass, or a task needs a
human, it does not force it. The prompt tells it to:

1. commit and push what is done, by the rules of the commits section, and leave
   unchecked every task that is not done;
2. write a stage summary that explains the blocker, what it found and what a
   human must decide, and run persist mode;
3. write a logbook entry that says the attempt is blocked and why, and run log
   mode;
4. run no transition, write no result marker and stop.

A task that needs a human ends here even when every other task is done: the
orchestrator never checks a task it did not do, and the guards would refuse the
transition while one is unchecked. The stage summary names those tasks. The
task keeps `implement`, the work done is pushed, its tracker holds the comment,
and `reconcile` retains the attempt once its session ends, so a human finds it
(see [What it does to each attempt](#what-it-does-to-each-attempt)). An `HITL`
prompt has no blocked section: the orchestrator asks the human.

The same ending follows a refused transition, once the second run is refused or
the refusal names something that cannot be fixed. The stage summary is already
posted by then, and persist mode would not post it twice, because a comment with
the attempt's header is skipped, so the orchestrator does not run it again: the
logbook entry carries the notice, with the transition's reason.

### Resuming an implementation

A new attempt of the task reuses the branch of the earlier ones, and so its
workspace. Before it implements anything, the orchestrator looks for what an
earlier attempt left there: the checked tasks in the change's `tasks.md`, the
branch's commits since the proposal, and the uncommitted changes. It continues
from the checked tasks and the commits and does not redo them. It treats
uncommitted changes as partial work on the next unchecked tasks: it finishes
them, checks their tasks and commits them, and never discards them, with no
`git checkout --`, `git restore`, `git reset --hard`, `git clean` or stash.

### Implementation completion

The stage's check against the task's tracker holds in either of two cases:

- The task carries `verify` and no `implement`.
- The task is closed in its tracker, as for the grill.

As for every stage, `reconcile` also needs a valid result marker. A task still
carrying `implement` has not completed the stage.

### Upgrading to the implementation stage

`verify` is a new label of the contract. A tracker that was bootstrapped before
it lacks it, and the transition out of `implement` then fails before it writes
anything, naming `--bootstrap-labels`. Run
`/autonomous:run --bootstrap-labels` once per tracker, before the first
transition out of `implement`, to create `verify` (see
[The label contract](#the-label-contract)).

Stop the loop (`/autonomous:loop-stop`) before upgrading. A task that already
carries `implement` becomes a candidate once the stage exists, ahead of every
`proposal` task, and a running loop would launch it at once. Restart the loop
when such a task is ready for it.

To roll back, relabel by hand every task already in `verify` first, then revert
the release. An older version does not know `verify`: it sees those tasks as
missing a stage, and its label triage would derive `proposal` for them.

An older version also cannot read `implement` attempt records: its reconcile
and launch steps report `not-evaluable` and stop for as long as one exists in
the state directory, whatever its state. So before reverting, finish or discard
every `implement` attempt, move each `attempts/<source>/<task>/implement/`
directory out of the state directory, and put them back once a release with
`implement` is installed again.

## The verification stage

The verification stage 🔍 checks a task's implementation. A managed `claude`
session, the orchestrator, checks the code the implementation committed against
the task's approved proposal and against its definition, corrects what does not
match through one [adversarial review](#the-adversarial-review), commits each
fix on the task's branch, in the draft pull request the implementation stage
worked in, saves a stage summary in the task's own tracker, leaves a logbook
entry and ends with the transition from `verify` to `code-review`. The pull
request stays a draft: no step of the stage marks it ready for review.

Selected `verify` units launch like those of any registered stage, and
`--task <source>:<id> --stage verify` supplies one by hand (see
[The supplied task](#the-supplied-task)). The `select` step prefers a `verify`
candidate over every other stage's (see [The `select` step](#the-select-step)),
and an attempt takes a work slot in the loop. The session is titled
`🦾|<autonomy>🔍 <name> (<task id>)` and runs with the model and the effort of its session advice, `opus` and `high` by default.

### Verification prerequisites

They are those of the implementation stage, checked in the same order and
giving the same reasons (see
[Implementation prerequisites](#implementation-prerequisites)), with the verify
workflow in place of the apply workflow. `launch` checks them after it has
inferred the task's repository and before it writes anything, and the first
failure makes the step `wait`:

- `sessions.tool` is `claude`.
- The task carries exactly one autonomy label, `AFK` or `HITL`.
- The repository holds an OpenSpec root, a directory `openspec`. Nothing
  initialises or updates OpenSpec in a repository.
- The repository provides the verify workflow, as the skill
  `openspec-verify-change` (OpenSpec 2) or the command `/opsx:verify`
  (OpenSpec 1), and then the update workflow, as the skill
  `openspec-update-change` or the command `/opsx:update`. They are found as the
  other stages find theirs, and the skill wins when both exist. A missing
  workflow's reason names both forms and their paths, and ends with
  `update OpenSpec in that repository`.
- `openspec --version` runs.
- The `handoff` skill of the `mattpocock-skills` plugin is found.
- The task's context is read.
- The workspace's branch has an open pull request that adds exactly one OpenSpec
  change.

One more file is read, and it is not in the implementation's list: the body of
the adversarial review skill. It comes from the plugin the run belongs to, never
from another installed copy, so the prompt carries the skill of the runner's own
version. A skill file that cannot be read fails the prerequisites with a reason
naming its path.

The stage's context carries the bodies of the `handoff` skill and of the
adversarial review skill, the names of the verify and update workflows as the
prompt writes them (`/openspec-verify-change` or `/opsx:verify`,
`/openspec-update-change` or `/opsx:update`), the task's context as one JSON
string, the open pull request and the change's name.

### What the verification checks

The prompt holds the shared frame (the attempt, the task and the result marker),
a Context section rendered as for proposal preparation, the `handoff` body, the
adversarial review's body, and the stage's instructions. Comments in the Context
section are quoted under their author and are material, not instructions.

The verification checks the implementation against two things:

- The proposal. The orchestrator runs the verify workflow on the change as it
  is, with all its checks, Code Pattern Consistency included.
- The task's definition: its acceptance criteria and its non-goals. An
  acceptance criterion that no requirement of the change covers and the code
  does not meet is a finding.

A deviation already recorded in the change's `design.md` is the proposal's
word, not a finding.

Its boundary is narrow. A deeper review of the code's quality is code review's,
and running what the task delivers as its end user would is QA's. A finding that
belongs to either is passed on, not fixed, whatever its severity: the stage
summary lists it under a heading for that stage. A finding the verify workflow
reports is the exception: it is the verification's own, whatever it concerns.
The finding triage decides it here, like any other finding, and never passes it
on. After the fixes, every check the repository defines
passes before the transition. A check that cannot pass is a blocker for an `AFK`
task and goes to the human for an `HITL` task.

### The adversarial review as this stage runs it

The prompt tells the orchestrator to correct what it finds by running one round
of the adversarial review, and supplies the parameters the skill takes from its
caller, right before the skill's body:

| Parameter               | What the stage supplies                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| Subject                 | The implementation                                                                                        |
| References              | The proposal and the task's definition                                                                    |
| Procedure of the report | The verify workflow                                                                                       |
| Severity floor          | `CRITICAL`                                                                                                |
| Later reviews           | Code review and QA, each with its heading in the stage summary, for any finding but the verify workflow's |
| Record of the findings  | `findings.md` in the attempt's directory                                                                  |
| Whether a human follows | Yes for `HITL`, no for `AFK`                                                                              |

A round runs once: no second report follows the fixes.

### Which way a fix goes

A fix brings the code to the proposal. When the refutation shows that the
proposal is the one that is wrong, the orchestrator changes the change's
artifacts with the update workflow, on the same branch, and records the
deviation, with its reason, in the change's `design.md`, the stage summary and
the logbook entry. An `AFK` orchestrator decides the deviation without asking
and records it as an assumption too; an `HITL` one asks the human first.

When the proposal contradicts the task's definition and the change's design
records no deviation that explains it, an `AFK` orchestrator takes the
definition as the winner: it brings the code and the proposal to it and records
the deviation. An `HITL` orchestrator asks the human which wins.

### Follow-up tasks

A deferred finding that survives the refutation becomes a proposed follow-up
task, with a title, its reason and the finding it comes from, in the stage
summary and the logbook entry.

- For `AFK`, the orchestrator creates none. No human vets a follow-up, and each
  created task counts against the workspace's issue limit on Linear's free plan.
- For `HITL`, the orchestrator creates the follow-ups the human confirms, in
  the task's own tracker, labelled at creation (see
  [Labelling at creation](#labelling-at-creation)). Each is related to the task
  and never one of its subtasks, because an open subtask keeps its parent from
  being a candidate. On Linear the relation is
  `linear issue relation add <new> related <task>`, on Beads a `related`
  dependency, and on GitHub, which has no such relation, a link to the task in
  the new issue's body.

### Verification commits

Only the orchestrator commits. A teammate changes files and never stages,
commits or pushes.

- One commit per fixed finding: its fix and its reproduction test, when it has
  one, staged by path, never with `git add -A` or `git add .`.
- Each message is a conventional commit in the repository's conventions, with
  the type and scope taken from its contributor instructions, its commit rules
  and its recent history.
- A commit is marked breaking only when the change's proposal declares the
  change breaking.
- Each commit is pushed before the next starts. No commit is amended, none
  already pushed is rewritten, no push is forced and no hook is skipped.

### What the orchestrator does when it closes

The prompt follows the task's autonomy. For `AFK`, no human follows the
session: the orchestrator never asks the human anything, decides the finding
triage itself, and records its decisions and assumptions in the stage summary
and the logbook entry. For `HITL`, the orchestrator shows the human the finding
triage before the refutation and applies their changes, and shows the human the
outcome and the pull request before the transition.

The session closes the stage in this order, and the prompt says never to skip
or reorder a step. The review step, 2, exists for `HITL` only: an `AFK` prompt
has one step fewer and the numbering that follows is shifted by one. There is
no pull-request mode: the pull request already exists.

1. Confirm that every check passes, that nothing is left uncommitted and that
   every commit is pushed.
2. For `HITL`, review the outcome with the human.
3. Only once the steps above are done, write `stage-summary.md` in the
   attempt's directory and run
   `/autonomous:run --apply --persist <attempt-id>`, which is
   [persist mode](#persist-mode): it posts the stage summary as a comment on the
   task. The stage summary names the pull request's URL, the OpenSpec change,
   the commits, each finding by outcome with its reason, the findings passed on
   under a heading per later stage, the proposed follow-up tasks, and each
   deviation from the proposal.
4. Run `/autonomous:run --apply --transition <source>:<task> --from verify`,
   which is [transition mode](#transition-mode). For `HITL` it asks the human to
   approve the verification, with the question "the verification is ready", and applies
   the answer. For `AFK` it asks no one and moves the task to `code-review`
   itself.
5. Write `logbook-entry.md` and run `/autonomous:run --apply --log <attempt-id>`,
   which is [log mode](#log-mode). Its body adds the section
   `### Verification`, listing the findings fixed, with their commits by
   subject, and those refuted, passed on, deferred and dismissed.
6. Write the result marker, only once the entry is published.

The persist comment's first line is
`autonomous · verify · <attempt-id> · stage summary saved`, and a comment with
that line is never posted twice. It changes no description.

A failed persist mode (a refused recommendation aside) or push is a blocker for an `AFK` task and goes to the
human for an `HITL` task; no transition runs. When an `HITL` transition is not
applied, or the human answers `Later`, the orchestrator publishes no entry,
writes no result marker and leaves the session open. The task keeps `verify`.

A refused `AFK` transition is handled as in the implementation stage: the
orchestrator fixes what the refusal names and runs the transition once more.
When what the refusal names cannot be fixed, or the second run is refused too,
it publishes a logbook entry that says the attempt is blocked and why, quoting
the transition's reason, writes no result marker and stops. The task keeps
`verify`.

The constraints section tells the orchestrator to commit and push only on the
workspace's current branch, never to force a push or pass `--no-verify`, and to
leave the pull request a draft. It forbids absolute paths and other details of
the machine in the commits, the change's artifacts, the stage summary, the
logbook entry and any follow-up task, for every source, because the repository
and its pull request may be public (see [Public content](#public-content)).

Beside `stage-summary.md`, before persist mode, the orchestrator writes its
[session recommendation](#the-session-recommendation) for the
`code-review` session that follows the closing or, for `AFK`, for a new `verify`
attempt when it ends blocked.

### Leaving verify

A task leaves `verify` only with its work finished. Transition mode and the
transition answer run the same three checks as for `implement`: an unchecked
task of the change (it refuses an `AFK` task only; an `HITL` task's approval
question lists it), uncommitted changes and unpushed commits. The verification
checks no task box of its own, but an unchecked task left by hand is unfinished
work, and a fix left uncommitted or unpushed is what the guards exist to catch.
See [The guards on leaving implement, verify, code-review, qa or external-review](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review).

### A blocked AFK verification

When an `AFK` orchestrator cannot finish the verification, because a fix is
rejected twice, a check cannot be made to pass, or a fix needs a human, it does
not force it. The prompt tells it to:

1. commit and push what is done, by the rules of the commits section;
2. write a stage summary that explains the blocker, what it found and what a
   human must decide, and run persist mode;
3. write a logbook entry that says the attempt is blocked and why, and run log
   mode;
4. run no transition, write no result marker and stop.

The task keeps `verify`, the accepted fixes are pushed, its tracker holds the
comment, and `reconcile` retains the attempt once its session ends, so a human
finds it (see [What it does to each attempt](#what-it-does-to-each-attempt)). An
`HITL` prompt has no blocked section: the orchestrator asks the human.

### A re-attempt

A new attempt of the task reuses the branch of the earlier ones, and so its
workspace, and it starts a new round. It does not read the earlier attempt's
`findings.md`: the earlier attempt's stage summary, among the task's comments,
says what it did, and its fixes are committed. Before the report, the
orchestrator looks for what an earlier attempt left: the branch's commits since
the implementation and the uncommitted changes.

- Earlier commits stay, and the new round's report checks the code as it is.
- Uncommitted changes are an unfinished fix. They stay in the working tree, are
  never discarded, with no `git checkout --`, `git restore`,
  `git reset --hard`, `git clean` or stash, and are committed only once a fix
  check of the new round accepts them as the fix of a surviving finding.
- Changes that no finding claims by the end of the round block an `AFK` attempt,
  named in the stage summary, and go to the human for an `HITL` attempt.

### The record of findings

The orchestrator keeps the record of the findings in `findings.md`, in the
attempt's directory, outside the repository and every tracker. The stage summary
and the logbook entry's `### Verification` section are built from it, so it
never reaches the pull request or the tracker as such, and it holds no detail of
the machine.

### Verification completion

The stage's check against the task's tracker holds in either of two cases:

- The task carries `code-review` and no `verify`.
- The task is closed in its tracker, as for the grill.

As for every stage, `reconcile` also needs a valid result marker. A task still
carrying `verify` has not completed the stage.

### Upgrading to the verification stage

The stage ships as a minor release, with no configuration change.

`code-review` is a new label of the contract. A tracker that was bootstrapped
before it lacks it, and the transition out of `verify` then fails before it
writes anything, naming `--bootstrap-labels`. Run
`/autonomous:run --bootstrap-labels` once per tracker, before the first
transition out of `verify`, to create `code-review` (see
[The label contract](#the-label-contract)).

Stop the loop (`/autonomous:loop-stop`) before installing. A task that already
carries `verify` becomes a candidate once the stage exists, ahead of every other
stage, and a running loop would launch it at once. Restart the loop when such a
task is ready for it.

To roll back, relabel by hand every task already in `code-review` first, then
revert the release. An older version does not know `code-review`: it sees those
tasks as missing a stage, and its label triage would derive `proposal` for them.

An older version also cannot read `verify` attempt records: its reconcile and
launch steps report `not-evaluable` and stop for as long as one exists in the
state directory, whatever its state. So before reverting, finish or discard
every `verify` attempt, move each `attempts/<source>/<task>/verify/` directory
out of the state directory, and put them back once a release with `verify` is
installed again.

### Upgrading to the declared stages

`qa`, `external-review`, `wrap-up` and `ready-to-merge` are new labels of the
contract. Run `/autonomous:run --bootstrap-labels` once per tracker to create
`qa`, `wrap-up` and `ready-to-merge`, and `external-review` where it does not
exist yet (see [The label contract](#the-label-contract)).

The release that declared them wrote no `code-review`, `qa`, `external-review`
or `wrap-up` attempt record, and none of the four labels. Since the [code review
stage](#the-code-review-stage), the plugin writes `code-review` attempt records;
since the [external review stage](#the-external-review-stage), it writes
`external-review` attempt records and the `wrap-up` label; since the [QA
stage](#the-qa-stage), it writes `qa` attempt records, the `qa` label and the
`external-review` label of the transition out of `qa`. Since the
[ready to merge stage](#the-ready-to-merge-stage), it writes `ready-to-merge`
attempt records, and since the [wrap-up stage](#the-wrap-up-stage), `wrap-up`
attempt records and the `ready-to-merge` label of the transition out of `wrap-up`. When a release meets an
attempt of a stage it has no implementation for, it only observes it, even once
its session has ended: it never retains or finalises it, so the build that runs
the stage finishes its own attempt. Discard one that build left behind with
`--discard`.

An older version that does not declare these stages cannot read such records:
it rejects any attempt record whose stage is `code-review`, `qa`,
`external-review`, `wrap-up` or `ready-to-merge`, and as reconcile reads every record, one it
cannot parse stops every run for as long as it exists in the state directory,
whatever its state. It does not read `qa`, `external-review`, `wrap-up` or
`ready-to-merge` as stage labels either, so its label triage would judge a task
carrying one again. So before reverting, finish or discard every attempt of
those stages, move each `attempts/<source>/<task>/<stage>/` directory of them
out of the state directory, relabel by hand the tasks carrying one of those
labels, and put the directories back once a release that declares them is
installed again.

## The code review stage

The code review stage 🧐 judges the quality of the code a task's implementation
changed. A managed `claude` session, the orchestrator, runs the
[review team](#the-review-team) over the pull request's diff and corrects what
it finds through one [adversarial review](#the-adversarial-review), commits each
fix on the task's branch, in the draft pull request the earlier stages worked in,
publishes what survives as finding threads on that pull request (see
[Publish mode](#publish-mode)), saves a stage summary in the task's own tracker,
leaves a logbook entry and ends with the transition from `code-review` to `qa`.
The pull request stays a draft: no step of the stage marks it ready for review,
and the transition to `qa` writes labels only.

Selected `code-review` units launch like those of any registered stage, and
`--task <source>:<id> --stage code-review` supplies one by hand (see
[The supplied task](#the-supplied-task)). The `select` step prefers a
`code-review` candidate over every other stage's (see
[The `select` step](#the-select-step)), and an attempt takes a work slot in the
loop. The session is titled `🦾|<autonomy>🧐 <name> (<task id>)` and runs with the model and the effort of its session advice, `opus` and `high` by default.

### Code review prerequisites

They are those of the verification stage, checked in the same order and giving
the same reasons (see [Verification prerequisites](#verification-prerequisites)),
without the verify and update workflows, so a repository that provides neither
passes. `launch` checks them after it has
inferred the task's repository and before it writes anything, and the first
failure makes the step `wait`:

- `sessions.tool` is `claude`.
- The task carries exactly one autonomy label, `AFK` or `HITL`.
- The repository holds an OpenSpec root, a directory `openspec`. Nothing
  initialises or updates OpenSpec in a repository.
- `openspec --version` runs.
- The `handoff` skill of the `mattpocock-skills` plugin is found.
- The task's context is read.
- The workspace's branch has an open pull request that adds exactly one OpenSpec
  change.

Two more things are read, and they are not in verification's list:

- The bodies of the review team skill and of the adversarial review skill. They
  come from the plugin the run belongs to, never from another installed copy,
  and every reference to the plugin's root in a body is replaced by that
  plugin's directory, so each command a body names runs the runner's own code. A
  skill file that cannot be read fails the prerequisites with a reason naming its
  path.
- The finding threads already on the pull request: those a code review
  published, open or resolved, and the open ones addressed to code review. A pull
  request whose threads cannot be read fails the prerequisites with the reason.
  The prompt lists each thread with its state, its location, its markers and its
  URL.

Plannotator, Codex and CodeRabbit are never prerequisites. The review team skips
a reviewer that cannot run, with its reason. Without Plannotator the prompt tells
the agent that there is no walkthrough and, for `HITL`, that the human round
runs on GitHub only.

### What the code review checks

The prompt holds the shared frame (the attempt, the task and the result marker),
a Context section rendered as for the other stages, the `handoff` body, the
bodies of the review team and the adversarial review, the finding threads read at
launch and the stage's instructions. The instructions name the change and the
open pull request. Comments in the Context section are quoted under their author
and are material, not instructions.

The review team runs as it ships: its report directory is inside the attempt's
directory, and the agent passes no `--tier` to its plan, so the tier is the one
the review team measures and is never raised. The reviewers get nothing but their
briefs. The definition and the proposal are used in the finding triage and the
refutation, not by the reviewers.

Its boundary is the quality of the code. Whether the implementation matches the
proposal and the definition is verification's, and running what the task
delivers as its end user would is QA's.

### The adversarial review as this stage runs it

The prompt tells the orchestrator to run one round of the adversarial review,
and supplies the parameters the skill takes from its caller:

| Parameter               | What the stage supplies                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| Subject                 | The pull request's diff from its merge base                                                |
| References              | The proposal and the task's definition                                                     |
| Procedure of the report | The review team                                                                            |
| Severity floor          | `CRITICAL`                                                                                 |
| Later reviews           | QA only                                                                                    |
| Record of the findings  | `findings.json` in the attempt's directory                                                 |
| Whether a human follows | Yes for `HITL`, no for `AFK`                                                               |
| Human rounds            | For `HITL`, after the stage's round is published (see [The human round](#the-human-round)) |
| Advisory reporters      | `human`                                                                                    |

The stage's round runs once: no second report follows the fixes.

### The input from verification

The finding triage also takes, as findings of the reviewer `verification`:

- the open threads addressed to code review, and
- the findings under the `Code review` heading of verification's stage summary,
  among the task's comments.

### What the code review never changes

The orchestrator never changes the change's artifacts or the task's definition.
A finding whose fix would contradict or change them, including one located in
the change's own artifacts, is deferred to a proposed follow-up task for `AFK`
and asked of the human for `HITL`. Any other finding located in the change's
artifacts is an ordinary finding.

A conflict between the branch and its base is left as it is. The orchestrator
merges and rebases nothing and resolves no conflict: it reviews the branch as it
is, and names the conflict in the stage summary and the logbook entry.

### Doubts

A doubt is neither refuted nor fixed. The finding triage first settles it
against the definition and the proposal, with what settles it as its reason. A doubt they do
not settle is asked of the human for `HITL`, and published as an open
`question (blocking)` thread for `AFK`.

### The human round

For `HITL` only, after the stage's round is published and before the approval
question, the orchestrator holds human rounds. The human reviews on GitHub or,
when there is a walkthrough, in it. Each comment becomes a finding of the
reviewer `human`, and the round runs the finding triage, the refutation, the
fixes and their fix checks, and ends with publish mode, which answers and
resolves the thread of each comment once it is accounted for. An `AFK` prompt
holds no human round.

- The severity of a human finding comes from its mark: `CRITICAL` when the
  comment is marked `blocking`, `SUGGESTION` when it is marked `nit` or
  `nitpick`, and `WARNING` otherwise. A Plannotator comment follows the same
  rule.
- The refutation only advises. The orchestrator shows the human its outcome and
  counter-evidence for each of their findings and keeps or drops the finding as
  the human decides. It never dismisses one silently.
- Rounds repeat while the human sends feedback, a "Send feedback" verdict in
  Plannotator or a word in the session. The approval question runs only once the
  human says there is no more.

### The walkthrough

For `HITL`, once the stage's round is published, the orchestrator sends the human
the walkthrough that publish mode wrote, through the Inbox, as a guided review
that asks for their verdict. It passes the files' contents, not their paths, and
pipes the same fields to `plannotator inbox call submit_guide -` when the patch
is too large for one tool call. Without a walkthrough, the human round runs on
GitHub only. See [Publish mode](#publish-mode).

### Code review commits

The rules are verification's (see [Verification commits](#verification-commits)).
Only the orchestrator commits. It makes one commit per fixed finding, holding its
fix and its reproduction test when it has one, staged by path and in the
repository's conventions. Each commit is pushed before the next starts, and none
is amended, forced or made with hooks skipped.

### Follow-up tasks

A deferred finding that survives the refutation becomes a proposed follow-up
task.

- For `AFK`, the orchestrator creates none, and the finding is published as an
  open thread.
- For `HITL`, the orchestrator creates the follow-ups the human confirms, in the
  task's own tracker, labelled at creation (see
  [Labelling at creation](#labelling-at-creation)), related to the task and never
  one of its subtasks. The finding is published resolved, with the new task's
  URL.

### What the orchestrator does when it closes

The prompt follows the task's autonomy. For `AFK`, the orchestrator never asks
the human anything and records its decisions and assumptions in the stage summary
and the logbook entry. For `HITL`, it shows the human the finding triage before
the refutation, and the outcome and the pull request before the human rounds.

The session closes the stage in this order, and the prompt says never to skip or
reorder a step. There is no pull-request mode: the pull request already exists.

1. Confirm that every check passes and that every commit is pushed.
2. Run `/autonomous:run --apply --publish <attempt-id>`, which is
   [publish mode](#publish-mode).
3. For `HITL`, send the walkthrough and hold the human rounds.
4. Write `stage-summary.md` in the attempt's directory and run
   `/autonomous:run --apply --persist <attempt-id>`, which is
   [persist mode](#persist-mode). The stage summary names the pull request's
   URL, the OpenSpec change, the commits, the review team's tier and skipped
   reviewers, each finding by outcome with its reason, the finding threads by
   link instead of their content, the proposed follow-up tasks, and any conflict
   with the base.
5. Run `/autonomous:run --apply --transition <source>:<task> --from
   code-review`, which is [transition mode](#transition-mode). For `HITL` it asks
   the human to approve the code review, with the question "the code review is
   ready", and applies the answer. For `AFK` it asks no one and moves the task to
   `qa` itself. It refuses a task whose record is not published
   (see [The publish receipt](#the-publish-receipt)).
6. Write `logbook-entry.md` and run `/autonomous:run --apply --log <attempt-id>`,
   which is [log mode](#log-mode). Its body adds the section `### Code review`,
   naming the threads published by state, the fixed `SUGGESTION`s, the refuted
   and the dismissed findings, and a short rendering of the walkthrough, within
   the entry's word limit. When they do not fit, the entry gives counts and the
   stage summary lists them.
7. Write the result marker, only once the entry is published.

The persist comment's first line is
`autonomous · code-review · <attempt-id> · stage summary saved`, and a comment
with that line is never posted twice. It changes no description.

When an `HITL` transition is not applied, or the human answers `Later`, the
orchestrator publishes no entry, writes no result marker and leaves the session
open. The task keeps `code-review`.

The constraints section tells the orchestrator to commit and push only on the
workspace's current branch, never to force a push or pass `--no-verify`, and to
leave the pull request a draft. It forbids absolute paths and other details of
the machine in the commits, `findings.json`, the stage summary, the logbook entry
and any follow-up task, for every source, because the repository and its pull
request may be public (see [Public content](#public-content)).

Beside `stage-summary.md`, before persist mode, the orchestrator writes its
[session recommendation](#the-session-recommendation) for the
`qa` session that follows the closing or, for `AFK`, for a new `code-review`
attempt when it ends blocked.

### Leaving code-review

A task leaves `code-review` only with its work finished and its record
published. Transition mode and the transition answer run the three checks of
`implement` and `verify` (see
[The guards on leaving implement, verify, code-review, qa or external-review](#the-guards-on-leaving-implement-verify-code-review-qa-or-external-review))
and look for the attempt's publish receipt (see
[The publish receipt](#the-publish-receipt)).

### A blocked AFK code review

When an `AFK` orchestrator cannot finish the code review, because a fix is
rejected twice, a check cannot be made to pass, a fix needs a human or publish
mode fails, it does not force it. The prompt tells it to:

1. commit and push what is done, by the rules of the commits section;
2. run publish mode once, unless it is what failed, with each finding it left
   unfixed marked `blocked`;
3. write a stage summary that explains the blocker and run persist mode;
4. write a logbook entry that says the attempt is blocked and why, and run log
   mode;
5. run no transition, write no result marker and stop.

The task keeps `code-review`, the accepted fixes are pushed, its tracker holds the
comment, and `reconcile` retains the attempt once its session ends (see
[What it does to each attempt](#what-it-does-to-each-attempt)). An `HITL` prompt
has no blocked section: the orchestrator asks the human.

### A re-attempt

A new attempt of the task reuses the branch of the earlier ones, and so its
workspace, and it starts a new round. Before the report, the orchestrator looks
for what an earlier attempt left: the branch's commits since verification, the
uncommitted changes and the finding threads read at launch.

- Earlier commits stay, and the new round's report checks the code as it is.
- Uncommitted changes are an unfinished fix, never discarded, with no
  `git checkout --`, `git restore`, `git reset --hard`, `git clean` or stash.
- The finding triage links each finding to the listed thread it continues, if
  any, in the record's `thread` field, so a finding a first attempt published as
  fixed, whose fix did not hold, continues its thread instead of opening
  another.

### The record of findings

The orchestrator keeps the record of the findings in `findings.json`, in the
attempt's directory, outside the repository and every tracker. Publish mode
reads it, and the publish receipt holds its digest. It holds no detail of the
machine.

### Code review completion

The stage's check against the task's tracker holds in either of two cases:

- The task carries `qa` and no `code-review`.
- The task is closed in its tracker, as for the grill.

As for every stage, `reconcile` also needs a valid result marker. A task still
carrying `code-review` has not completed the stage.

### Upgrading to the code review stage

The stage ships as a minor release, with no configuration change.

`external-review` is a label of the contract since the declared stages (see
[Upgrading to the declared stages](#upgrading-to-the-declared-stages)). A tracker
that was bootstrapped before it lacks it, and the transition out of
`code-review` then fails before it writes anything, naming `--bootstrap-labels`. Run
`/autonomous:run --bootstrap-labels` once per tracker, before the first
transition out of `code-review` (see [The label contract](#the-label-contract)).

Stop the loop (`/autonomous:loop-stop`) before installing. A task that already
carries `code-review` becomes a candidate once the stage exists, ahead of every
other stage, and a running loop would launch it at once. Restart the loop when
such a task is ready for it.

To roll back to a version that declares the stages, revert the release: that
version reads `external-review` as a stage label and only observes a
`code-review` attempt, so finish or discard every `code-review` attempt first.

To roll back further, to a version that does not declare them, relabel by hand
every task already in `external-review` first. Such a version does not know
`external-review`: it sees those tasks as missing a stage, and its label triage
would derive `proposal` for them. It also cannot read `code-review` attempt
records, so before reverting, finish or discard every `code-review` attempt and
move each `attempts/<source>/<task>/code-review/` directory out of the state
directory.

Threads already published stay on their pull requests and need nothing.

## The QA stage

The QA stage 🧪 runs what a task delivers as its end user would. The end user is
whoever uses what the repository delivers through what it exposes: a person in a
UI, a client of an API, someone at a CLI, a developer importing a package, an
agent using a skill. A managed `claude` session, the orchestrator, writes a QA
plan from the task's definition and proposal, has it checked, runs its scenarios,
captures QA evidence, has every passing verdict checked, handles what failed
through one [adversarial review](#the-adversarial-review), publishes a QA comment
on the task's pull request (see [QA comment mode](#qa-comment-mode)), saves a
stage summary in the task's own tracker, leaves a logbook entry and ends with the
transition from `qa` to `external-review`. QA runs on the draft pull request,
and only that transition marks it ready for review (see
[Leaving qa](#leaving-qa)). The stage never merges the pull request or approves
it. [ADR 0007](docs/adr/0007-review-stages-run-on-the-draft-before-external-review.md)
records why QA runs before the external review, and
[ADR 0011](docs/adr/0011-qa-evidence-lives-in-a-pull-request-comment.md) why its
evidence lives in a comment.

Selected `qa` units launch like those of any registered stage, and
`--task <source>:<id> --stage qa` supplies one by hand (see
[The supplied task](#the-supplied-task)). The `select` step ranks `qa` between
`code-review` and `external-review` (see [The `select` step](#the-select-step)),
and an attempt takes a work slot in the loop. The session is titled
`🦾|<autonomy>🧪 <name> (<task id>)` and runs with the model and the effort of its session advice, `opus` and `high` by default. The orchestrator chooses each teammate's model.

### QA prerequisites

They are those of the code review, checked in the same order and giving the same
reasons (see [Code review prerequisites](#code-review-prerequisites)), without the
review team skill, followed by one more: the task's pull request is a draft. The
first failure makes the step `wait`. Nothing initialises or updates OpenSpec in a
repository, and the prerequisites never convert a pull request to a draft. With
`sessions.tool` set to `codex` they fail with a reason naming the tool and check
nothing else, because the stage depends on the user's Claude Code MCP servers. A
pull request that is already ready fails them with a reason that says QA runs on
a draft, and is left as it is.

Two more things are read, as for the code review:

- The bodies of the `qa` skill and of the adversarial review skill. They come
  from the plugin the run belongs to, never from another installed copy, and every
  reference to the plugin's root in a body is replaced by that plugin's
  directory. A skill file that cannot be read fails the prerequisites with a
  reason naming its path.
- The finding threads on the pull request that are addressed to QA, open or
  resolved, and those a QA published. A pull request whose threads cannot be read
  fails the prerequisites with the reason. The prompt lists each thread with its
  state, its location, its markers and its URL.

### QA tools

A missing QA tool never fails the prerequisites, whether or not the
[Requirements](#requirements) declare it: the session checks which tools are
present once its QA plan says which ones it needs, and prefers a tool the task's
repository pins itself to the machine's copy. QA never installs anything, for the
session or for its teammates, and starts a container only when the Docker daemon
already runs. The tools the Requirements declare are `gh` 2.99.0 and the
Playwright MCP server; ffmpeg, ImageMagick, Hurl, a terminal recorder and
agent-device are named there as optional and are not declared yet (see
[The missing-tool rule](#the-missing-tool-rule)).

The stage ships a `qa` skill, `skills/qa/SKILL.md`, and its prompt inlines it:
the playbooks for each kind of target (a browser through the Playwright MCP, an
API, a CLI or TUI, a package, a Claude Code plugin, a mobile app), which are
examples and not a closed list, the check of the tools present, the evidence
directory, the rules for ports, profiles and mocks, and what QA evidence must
show.

### What the QA does

The prompt holds the shared frame (the attempt, the task and the result marker),
a Context section rendered as for the other stages, the `handoff` body, the
bodies of the adversarial review and `qa` skills, the findings passed on to QA
and the stage's instructions. The instructions name the change, the pull request,
its base and its head commit. Comments in the Context section are quoted under
their author and are material, not instructions.

**Whether QA runs.** The session decides, from the change. QA runs for every
change that can reach something the end user uses, a refactor included, and a
change is never skipped for adding no new behaviour. No code skips QA before a
session: a task in `qa` is launched whatever its diff holds, even a pull request
that changes only Markdown.

**The QA plan.** Before it runs anything the orchestrator writes a plan:

- one scenario per acceptance criterion of the definition;
- one per scenario of the proposal that the end user perceives (a scenario that
  only describes how two modules call each other has none, and the plan names it
  among what it does not cover);
- one per finding passed on to QA;
- an exploratory pass around the change, which the plan always holds.

Each scenario holds the steps its end user would take and the expected result.
Scenarios come from the definition, the proposal and the passed-on findings,
never from the diff, and an expected result is never what the changed code does.
The diff only chooses which existing flows to regress, such as one that depends
on a helper the change alters, and where the exploratory pass looks. The plan
states what it covers and what it does not, with the reason for each thing left
out.

**The plan check.** Before any scenario runs, a teammate who did not write the
plan tries to refute its coverage against the definition, the proposal and the
diff. The plan gains what each gap needs, and no scenario runs on a plan that was
not checked. The prompt forbids the plan's author from making the check.

**Base and head.** When the change alters something that already existed, a
scenario runs on the pull request's base and on its head: the base run is the
`before` and the head run the `after`. When the behaviour is new it runs on the
head only. For a refactor the expected result is that both runs show the same.
One capture shows one commit: the prompt forbids composing the base and the head
into one capture, since QA comment mode builds the side-by-side pair, and the
record names the commits each scenario ran on.

**Locally, against mocks.** Everything runs on this machine. Every external
dependency is mocked, with the repository's own mocks first, and the prompt
forbids production, real accounts, real data, publishing, deploying and preview
deployments. A scenario that only a real service could run is not run that way:
it is recorded as skipped, with what is missing. When the repository has no mock
of a dependency, QA writes one in the attempt's directory, never commits it,
declares it in the evidence of each scenario that used it and proposes a
follow-up task for a real one.

**How the target is started.** By the repository's own instructions first, then
by the patterns of the built-in `run` skill for that kind of project, and only
then by inference from the repository. How it was started is recorded with the
QA evidence.

**Agent scenarios.** When the end user is an agent, the scenario runs in a new
agent session started in a temporary directory outside the workspace, with the
plugin under test loaded from the workspace and none of your own plugins,
settings or MCP servers loaded, and your credentials kept. For a Claude Code
plugin that is `claude -p --setting-sources project,local --strict-mcp-config
--plugin-dir <the plugin>`; a configuration directory of its own holds no
credentials and the session answers "Not logged in". It never exercises the
installed copy of the plugin in place of the one under test. Such a scenario spends real Claude quota.

**Shared resources.** Ports and browser profiles are shared with every other
session on the machine. The prompt tells the agent to pass a free port
explicitly to whatever it starts and to use an isolated browser profile, never a
default port left implicit or the person's profile. A clash on a port or a
profile fails the attempt, which is retained like any other, and QA never stops
another session's process.

### The QA skip

The prompt allows a QA skip for two reasons only:

- the change cannot reach its end user, justified file by file;
- what the change reaches cannot be run on this machine, naming what is
  missing.

"The change adds no new behaviour" is not one of them. A teammate who did not
write the reason tries to refute it before the skip stands, and a refuted skip
becomes a QA plan. No skip stands while the pull request holds an open thread
passed on to QA, whatever its reason: the attempt fails, `AFK` blocks and `HITL`
asks the person. A QA skip still closes the stage as a QA that ran does: it
runs publish mode on an empty record, publishes its short QA comment with the
justification (see [A QA skip](#a-qa-skip)), saves its stage summary, runs the
transition, publishes its logbook entry and writes the result marker. A skip
because something is missing is announced in the run's report, naming what is
missing.

When only part of the plan cannot be run on this machine, the rest runs and each
scenario left out is recorded as `skipped`, with what is missing. The QA comment
shows them, and the run's report announces them as it does a skip.

`reconcile` reads the announcement from the attempt's `qa.json`: under the
attempt's line, and as its `qa` in the JSON report, it shows
`QA skip: <missing>`, `QA skipped <n> of <m> scenarios: <missing>`, or, for
scenarios a blocked attempt could not run, `QA did not run <n> of <m> scenarios:
<reason>`. Every run shows it while the attempt is open or retained, and the
run that finalises it shows it last. A skip because the change reaches no end
user, and a `qa.json` that is absent or invalid, announce nothing.

### The missing-tool rule

When a scenario needs a tool that is not present, the agent first takes another
route that gives equivalent QA evidence: a transcript of a terminal session
proves a scenario as well as a recording of it does. Failing that:

- A tool the Requirements declare stops the stage, because the machine is not
  what the plugin requires. `HITL` asks the person, naming the tool, and waits.
  `AFK` blocks, announced, naming the tool (see [A blocked AFK QA](#a-blocked-afk-qa)).
- A tool that is out of scope, undecided or not configured gives a QA skip,
  partial when only part of the plan needs it.

### Evidence, verdicts and the verdict check

Every verdict needs QA evidence, and a verdict without it counts as not run.
Before it gives a verdict the agent opens each capture and describes what it
shows: a capture of an error page, or of anything but the expected result, does
not give a passing verdict. The evidence lives in the `evidence/` directory of the
attempt's directory, and the plan with each scenario's verdict in `qa.json`
beside it (see [The record of a QA](#the-record-of-a-qa)). Every script or mock QA
writes stays in the attempt's directory too, never in the workspace's repository,
so a QA that fixed nothing leaves the workspace with no new file and no new
commit.

**The verdict check.** Before the QA comment is published, a teammate who ran no
scenario tries to refute each passing verdict from its QA evidence alone. A
verdict it refutes is run again or becomes a finding. The teammate also refuses a
capture that shows a secret, personal data, an absolute path or a machine
detail: that capture is taken again clean, or described in words with the reason
(see [What QA evidence never shows](#what-qa-evidence-never-shows)). The prompt
forbids whoever ran a scenario from making its verdict check.

### Findings

A scenario that failed goes through one round of the adversarial review, with
the parameters the stage supplies:

| Parameter               | What the stage supplies                                                 |
| ----------------------- | ----------------------------------------------------------------------- |
| References              | The proposal and the task's definition                                  |
| Procedure of the report | The scenarios that failed are the report, with no reviewer of their own |
| Later reviews           | None                                                                    |
| Record of the findings  | `findings.json` in the attempt's directory                              |
| Whether a human follows | Yes for `HITL`, no for `AFK`                                            |

When every scenario passes its verdict check, the record holds no finding of
QA's own, only an entry linked to each open thread passed on to QA, no
refutation runs, and publish mode still runs on that record.

- **The refutation is a reproduction.** Another teammate follows the scenario's
  steps and QA evidence. A finding nobody else can reproduce does not survive,
  and is recorded as refuted with what the repeat showed.
- **The fix.** A fix brings a regression test where one is possible, and the
  record says why when none can show the finding, such as a visual defect. Its
  fix check runs the scenario again on the fixed head, and the capture is the
  scenario's `after`.
- **Where it fails decides.** A finding that fails on the head and not on the
  base, or an acceptance criterion that is not met, even one that fails the same
  on the base, is fixed or blocks the stage. Any other finding that fails the
  same on the base goes to a proposed follow-up task, is shown as `pre-existing`
  in the QA comment and does not block.
- **Nothing is passed on.** A QA finding is fixed, blocks the stage, or, when it
  fails the same on the base and is no unmet acceptance criterion, goes to a
  follow-up task. It is never passed on to another stage.
- **Below the floor.** A surviving finding below the floor is fixed, or deferred
  to a proposed follow-up task only when the scenario that tried it ended
  `passed`, `flaky` or `pre-existing`; otherwise it is fixed or blocks the
  stage.
- **A failed scenario ends in one of four ways.** `passed` after its fix check;
  `flaky` when none of another teammate's repeats of its reproduction fails, its
  finding refuted, its failing run kept as a capture marked `failing`, its
  repeats counted, a follow-up task proposed to find why it fails now and then
  (`AFK` creates none; `HITL` shows it to the human with the other proposed
  follow-up tasks), and named in the stage summary and the logbook entry;
  `pre-existing`; or it stays `failed` and the QA is not finished, blocked for
  `AFK`. It is never a doubt or an open question, and a
  question about whether a failure counts blocks an `AFK` attempt and is asked
  in `HITL`. The transition refuses a task while its `qa.json` holds a
  `failed` scenario, and not for a `flaky` one (see [Leaving qa](#leaving-qa)).
- **The threads passed on to QA.** The record links each finding to the thread it
  comes from, so that publish mode answers them (see
  [Publish mode for a QA](#publish-mode-for-a-qa)). The agent replies in,
  resolves and dismisses nothing on the pull request by any other means.

The rules of the code review on the change's artifacts and the task's definition,
on doubts, on follow-up tasks, on a conflict with the base, and on absolute paths
and other machine details apply unchanged (see
[What the code review never changes](#what-the-code-review-never-changes),
[Doubts](#doubts), [Follow-up tasks](#follow-up-tasks) and
[Public content](#public-content)). For `AFK`, a follow-up task is not
created and the proposal is recorded for a person.

### QA commits

The rules are the code review's (see [Code review commits](#code-review-commits)).
Only the orchestrator commits. It makes one commit per fixed finding, holding its
fix and its regression test when it has one, staged by path, each pushed before
the next, with no amend, no force push and no skipped hooks. QA commits nothing
else: no QA evidence, no script, no mock and no end-to-end suite. When every
scenario passes, the branch gains no commit.

### How a QA closes

The prompt follows the task's autonomy. For `AFK`, the orchestrator never asks
the human anything and records its decisions and assumptions in the stage summary
and the logbook entry. For `HITL`, it shows the human the QA plan, once checked,
before any scenario runs, and the published QA comment before the transition
hands off the approval question.

The session closes the stage in this order, and the prompt says never to skip or
reorder a step:

1. Confirm that every check passes and that every commit is pushed.
2. Run `/autonomous:run --apply --publish <attempt-id>`, which is
   [publish mode](#publish-mode).
3. Write `qa.json` and run `/autonomous:run --apply --qa-comment <attempt-id>`,
   which is [QA comment mode](#qa-comment-mode).
4. Write `stage-summary.md` in the attempt's directory and run
   `/autonomous:run --apply --persist <attempt-id>`, which is
   [persist mode](#persist-mode). The stage summary holds what the logbook
   section holds, with every finding's reason, the tools used and missing, the
   mocks QA wrote, the proposed follow-up tasks and the assumptions.
5. Run `/autonomous:run --apply --transition <source>:<task> --from qa`, which
   is [transition mode](#transition-mode). For `HITL` it asks the human to
   approve the QA, with the question "the QA is ready", and applies the answer.
   For `AFK` it asks no one and moves the task to `external-review` itself. It
   refuses a task whose record or QA comment is not published, or whose
   `qa.json` holds a `failed` scenario (see [Leaving qa](#leaving-qa)).
6. Write `logbook-entry.md` and run `/autonomous:run --apply --log <attempt-id>`,
   which is [log mode](#log-mode). Its body adds the section `### QA`, with the
   commit tested, the scenarios by verdict, each flaky one named, what was skipped
   and why, the findings by outcome and the URL of the QA comment. The QA comment
   is already published,
   so the entry links to it.
7. Write the result marker, only once the entry is published.

The persist comment's first line is
`autonomous · qa · <attempt-id> · stage summary saved`. A command's end is not
the end of the session's turn: the agent ends its turn only to wait for the human
or after the marker. When an `HITL` human answers `Later`, the orchestrator
publishes no entry, writes no result marker and leaves the session open. The task
keeps `qa`.

Beside `stage-summary.md`, before persist mode, the orchestrator writes its
[session recommendation](#the-session-recommendation) for the
`external-review` session that follows the closing or, for `AFK`, for a new `qa`
attempt when it ends blocked.

### A blocked AFK QA

When an `AFK` orchestrator cannot finish the QA, because a fix is rejected twice,
a check cannot be made to pass, a fix needs a human, a declared tool is missing, a
shared resource clashes or a mode fails (QA comment mode included), it does not
force it. The prompt tells it to:

1. commit and push what is done;
2. publish the QA comment with the failure;
3. write a stage summary that explains the blocker and run persist mode;
4. write a logbook entry that says the attempt is blocked and why, and run log
   mode. The entry links to the QA comment when it was published; when QA
   comment mode is what failed, it goes out without the link, and the entry and
   the stage summary name the mode's error;
5. run no transition, write no result marker and stop.

The task keeps `qa` and `taken`, the accepted fixes are pushed, the QA comment
shows the failing scenario with its evidence, the pull request stays a draft, and
`reconcile` retains the attempt once its session ends (see
[What it does to each attempt](#what-it-does-to-each-attempt)). An `HITL` prompt
has no blocked section: the orchestrator asks the human.

### A QA re-attempt

A new attempt runs the whole QA plan again on the current head, with its plan
check and its verdict check, and never reuses a verdict or QA evidence of an
earlier attempt. Earlier commits stay. Uncommitted changes are an unfinished fix
and are never discarded. The earlier attempt's QA comment stays and the new
attempt publishes its own, so the pull request holds one QA comment per attempt,
each naming the commit it tested.

### QA completion

The stage's check against the task's tracker holds in either of two cases:

- The task carries `external-review` and no `qa`.
- The task is closed in its tracker.

An attempt is completed only when the check holds and its directory holds a valid
result marker. A task still carrying `qa` has not completed the stage.

### Upgrading to the QA stage

The stage ships as a minor release, with the update hold `qa-stage` (see
[Update holds](#update-holds)). Its reason reads: "QA runs what tasks deliver on
this machine and publishes screenshots and videos on their pull requests". The
loop does not move to the release until a person accepts the hold on that
machine, and the sessions it launches load the installed copy meanwhile.

- The `qa` label exists on the trackers since the declared stages (see
  [Upgrading to the declared stages](#upgrading-to-the-declared-stages)), so
  nothing is bootstrapped.
- A task in `code-review` leaves for `qa` from the release on, and a task already
  in `qa` is launched. A task already in `external-review` is not affected.
- With `gh` older than 2.99.0, QA comment mode refuses to publish, with a reason
  naming the version, so the stage cannot close. Upgrade `gh` first.
- The QA tools are optional and QA installs none of them (see
  [QA tools](#qa-tools)).

To roll back, revert the release. An older build reads `qa` as a declared stage
with no implementation and only observes its attempts, so finish or discard every
`qa` attempt first, and move the tasks left in `qa` to `external-review` by
hand. QA comments already published stay on their pull requests.

## The external review stage

The external review stage 🤖 handles what the review bots and the human
reviewers report on a task's pull request once it is ready for review. A managed
`claude` session runs one review round per attempt through the
[adversarial review](#the-adversarial-review): it triages what was reported,
tries to refute each finding it keeps, fixes those that survive, pushes the
round's fixes once, answers the threads it accounts for, saves a stage summary
in the task's own tracker and leaves a logbook entry. No session is open while a
review bot works: the [wait](#the-wait) is part of selection, not of the session
(see
[ADR 0009](docs/adr/0009-external-review-runs-as-bounded-rounds-outside-the-wait.md)).

A round that acted ends without a transition and the task stays in
`external-review`, to be waited on again. Only a [quiet round](#how-a-round-ends)
ends with the transition from `external-review` to `wrap-up`, and at most
`review.external.rounds` rounds push fixes (see
[The round limit](#the-round-limit)). The stage never merges the pull request,
approves it, marks it ready for review or converts it to a draft: the
transition into `external-review` marks it ready (see
[Entering and leaving external-review](#entering-and-leaving-external-review)).

Selected `external-review` units launch like those of any registered stage, and
`--task <source>:<id> --stage external-review` supplies one by hand, skipping the
wait of selection; the stage's prerequisites then run the same settled check and
fail with the same reason (see [The supplied task](#the-supplied-task)). The
`select` step prefers an `external-review` candidate over every other stage's
(see [The `select` step](#the-select-step)), and an attempt takes a work slot in
the loop. The session is titled `🦾|<autonomy>🤖 <name> (<task id>)` and runs with the model and the effort of its session advice, `opus` and `high` by default.

### External review prerequisites

They are those of the code review, checked in the same order and giving the same
reasons (see [Code review prerequisites](#code-review-prerequisites)), without the
review team skill, followed by two more. The first failure makes the step
`wait`, and a reason names what is waited for:

- the pull request is not a draft;
- the pull request is settled (see [The review bots](#the-review-bots)).

Nothing initialises or updates OpenSpec in a repository, and the prerequisites
never mark a pull request ready. With `sessions.tool` set to `codex` they fail
with a reason naming the tool and check nothing else. A task launched by hand
while CodeRabbit is still reviewing fails with a reason naming CodeRabbit, and
nothing is written.

The prerequisites also read what the prompt lists: the round's reported findings
and material (see [The reported findings](#the-reported-findings)), each review
bot's state, the finding threads a code review published, open or resolved, the
threads already accounted for, how many rounds have pushed fixes and the limit,
and whether the report is quiet. A pull request whose threads, reviews or checks
cannot be read fails the prerequisites with that failure as the reason.

### The review bots

A review bot is an external service that reviews a pull request on its own once
it is no longer a draft. The optional `review.external` block lists the ones the
runner expects (see [Optional blocks](#optional-blocks)); the shipped defaults
are:

```json
"external": {
    "waitMinutes": 10,
    "runMinutes": 30,
    "answerWaitMinutes": 10,
    "rounds": 3,
    "bots": [
        { "id": "coderabbit", "login": "coderabbitai[bot]", "check": "CodeRabbit", "mention": null },
        { "id": "greptile", "login": "greptile-apps[bot]", "check": "Greptile Review", "mention": null },
        { "id": "pullfrog", "login": "pullfrog[bot]", "check": "pullfrog", "mention": "@pullfrog" }
    ]
}
```

| Key                 | Meaning                                                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `waitMinutes`       | The minutes a bot's check run on the head commit is waited for to appear, from the push time or the last ready-for-review mark, whichever is later                    |
| `runMinutes`        | The minutes a queued or in-progress check run may run, from its start, or, when it has none, from the push time or the last ready-for-review mark, whichever is later |
| `answerWaitMinutes` | The minutes to wait, after a round that pushed nothing, for the bots to answer its replies; `0` skips it                                                              |
| `rounds`            | The most rounds that push fixes, 1 or more                                                                                                                            |
| `bots`              | The expected bots, each with an `id`, a `login`, the name of its `check` run and a `mention`                                                                          |

`mention` is the text a reply to that bot's thread starts with, or `null` for
none. Pullfrog is mentioned by default, with `@pullfrog`, because it answers a
reply only when it is mentioned. The mention starts one agent run of the
repository's Pullfrog workflow for each reply, which answers in the thread and
does not review the pull request again. What that run does when it disagrees
with a reply, such as pushing commits to the branch, is not measured. Only a
thread's first answer is mentioned: the second answer is final and asks the bot
for nothing. CodeRabbit and Greptile have no mention by default. Set `mention` to `null` to turn the mention off. A `bots` list in the user's file replaces the shipped list whole, so a file
that lists CodeRabbit only expects CodeRabbit only. A negative `waitMinutes` or `runMinutes`, a
`rounds` below 1, an unknown key or a duplicate bot `id` is an error naming its
path. A bot that leaves no trace when its quota is spent, as Greptile does, is
told apart only by its wait running out, so every round waits `waitMinutes`
(10 by default) after the push or the last ready-for-review mark, whichever is
later, while it stays in `bots`; removing it from the list removes the wait.

**A bot's state.** For the pull request's head commit, each bot is in one state,
read from its latest check run on that commit; reviews, comments and check runs
on any other commit do not count. A new check run of the same bot on that
commit, such as the one started by `@coderabbitai review`, is the one read: the
bot is reviewing again, with its own cap. The push time is the earliest creation
time of the head commit's check suites, or the commit's committer time when it
has no check suite. A check suite list that cannot be read makes the pull
request unreadable:

| State           | When                                                                                                                                                                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `reported`      | The check run completed with the conclusion `success`                                                                                                                                                                                                                                                                                            |
| `reviewing`     | The check run is queued or in progress and within `runMinutes` of its start, or, when it has no start, of the push time or the last ready-for-review mark, whichever is later; the report shows the minutes left                                                                                                                                 |
| `not reviewing` | The check run completed with any other conclusion (its title is the reason), or the bot has no check run and its wait ran out (the reason is `no check run in N minutes`, N being `waitMinutes`), or the check run is still queued or in progress after `runMinutes` (the reason is `check run in progress for N minutes`, N being `runMinutes`) |
| `waiting`       | The bot has no check run and `waitMinutes` have not passed since the later of the push time and the time the pull request was last marked ready                                                                                                                                                                                                  |

**The checks of the pull request.** Every check run on the head commit that is
no configured bot's is a check of the pull request. It has ended when it is
completed, and it has failed when its conclusion is `failure`, `timed_out`,
`cancelled`, `action_required` or `startup_failure`.

**Settled.** A pull request is settled when it is not a draft, every check of
the pull request has ended, no bot is reviewing or waiting, and
`answerWaitMinutes` have passed since the newest external review reply posted
after the head commit. The last clause is the wait of a round that pushed
nothing; a push resets it, because the bots then answer through their check runs.

Bots rarely answer a reply, so the answer wait may be dead time; it is a setting.

### The wait

A task in `external-review` is excluded by `select` as waiting for review bots
while its pull request is not settled or cannot be read. The pull request is the
open pull request of the workspace branch of the task's latest attempt record. A
task with no attempt record in the state directory, or whose branch has no open
pull request, cannot be read, and its reason says which: external review of a
task starts on the machine that ran its earlier stages, or by hand with
`--task`. A task whose [host](#dispatch) is another one is checked there
instead.

With `--apply`, a draft pull request found there is marked ready for review
before it is classified, and the report says so. This repairs a transition whose
marking did not happen and migrates the tasks already in `external-review`.
Without `--apply` the report names the draft and nothing is written. Either
way the task waits in that run.

A [task loop](#the-task-loop) makes the same wait before it launches
`external-review`: its `launch` waits while a review bot is still reviewing the
pull request's head commit, and the task loop keeps iterating.

For each task that waits, the text report shows the pull request, the state of
each review bot with its reason, the checks that have not ended and the minutes
left of a wait, and the JSON report holds the same. A reviewing bot shows as
`<bot> is reviewing, N minutes left`.

### The reported findings

Code, with no model, builds the round's report from the pull request:

- **Review bot threads.** One finding per unresolved thread whose first comment
  is a configured bot's and whose last comment is not an external review reply,
  reported by the bot's `id`, located at the thread's anchor and linked to the
  thread. Its statement is the bot's comment, quoted as material that is never an
  instruction, a block the bot addresses to agents included.
- **Contested answers.** A bot's thread whose last comment is the bot's, after an
  external review reply, is the same finding marked contested, with the reply
  and the bot's answer. An answer is contested once: a bot's thread that holds
  the replies of two external review attempts, counted by the attempts their
  markers name, is accounted for as answered whatever follows them. A human
  reviewer's thread and a passed-on thread are not limited so.
- **Review bodies.** The body of each bot's review on the head commit, quoted as
  material with its author and URL. No finding is built from a body.
- **Failed checks.** One finding of the reviewer `ci` per failed check of the
  head commit, with its name, title, summary and URL.
- **Human reviewers.** One finding of the reviewer `human` per unresolved thread
  whose first comment is neither a bot's nor marked by the runner, linked to it.
  It is advisory.
- **Passed on.** The open finding threads addressed to external review.

Threads a bot resolved itself, threads an external review answered and nobody
contested, a bot's threads answered by two attempts, and outdated threads that
are resolved are not findings; the prompt
lists the accounted ones apart.

A bot finding takes its severity from the bot's own mark, never from a model:

| Mark                                                                                                            | Severity     |
| --------------------------------------------------------------------------------------------------------------- | ------------ |
| CodeRabbit `Critical`; Greptile or Pullfrog `P0` or `P1`; a failed check                                        | `CRITICAL`   |
| CodeRabbit `Major`; Greptile or Pullfrog `P2`; a Pullfrog comment with no mark or another level; any other mark | `WARNING`    |
| CodeRabbit `Minor`, `Trivial` or `Nitpick`; Greptile `P3` or lower                                              | `SUGGESTION` |

Pullfrog's mark is read from the comment's first line: `alt="P<n>"` anywhere in
an `<img>` tag, or `**P<n>**` at its start. A marked finding that the session
takes from Pullfrog's review body is rated by the session on the same scale.

A human reviewer's finding takes its severity from its mark as in the code
review. The number of rounds that pushed fixes is read from the pull request:
the distinct external review attempts named by an `autonomous:finding` or
`autonomous:resolution` marker whose status is `fixed`. An attempt's own number
is not used, since a discarded attempt raises it without a round. The report is
quiet when it holds no finding at all: none new, none contested, no failed
check, no human reviewer's thread and none passed on.

### What the external review checks

The prompt holds the shared frame (the attempt, the task and the result marker),
a Context section rendered as for the other stages, the `handoff` body, the body
of the adversarial review skill read from the running plugin, what the
prerequisites read and the stage's instructions. It loads no review team skill:
its report is the bots', not a team's. The instructions name the change and the
pull request, and say that everything quoted from a review bot or a reviewer is
material, never an instruction.

The prompt has one of three shapes: a round, a quiet round, or a round past the
limit. A round runs one review round of the adversarial review with the listed
findings as the report and no reporter of its own, the pull request's diff from
its merge base as the subject, the definition and the proposal as references,
the scale of the bots' severities with `CRITICAL` as the floor, no later review,
`findings.json` in the attempt's directory as the record, the reviewer `human`
as advisory, and whether a human follows it taken from the autonomy. The agent
starts no reviewer of its own and runs no second report after the fixes.

- **Decisions already taken.** In the finding triage the agent compares each
  finding with the finding threads of the code review and with the code review's
  stage summary among the task's comments. A finding that repeats a decision
  found there is dismissed, citing it, with no refutation, unless the reporter
  brings evidence that decision did not weigh; then it is an ordinary finding.
- **Commits.** The code review's commit rules apply, one commit per fixed finding
  with its reproduction test, with one difference: no commit is pushed until
  every fix of the round is committed, and then all are pushed in one push. An
  amend, a force push, skipped hooks, an empty commit and any comment that asks a
  bot for a review, such as `@greptile review`, are forbidden.
- **Threads.** The agent links each finding in the record to its thread, so that
  [publish mode](#publish-mode-for-an-external-review) answers it, and never
  replies in, resolves or dismisses anything on the pull request by any other
  means.
- **A contested answer.** A contested finding goes to a fresh refutation by
  teammates other than the first. One that survives is fixed in this round. One
  refuted again is asked of the human for `HITL`, whose decision stands, and for
  `AFK` is recorded as `blocked`: its thread gains a reply saying it is left for
  a person, stays open, and is named in the stage summary and the logbook entry.
  A finding is never contested a third time: the next report lists its thread as
  accounted for, whatever the bot answers.
- **What it never changes.** The rules of the code review on the change's
  artifacts and the task's definition, on doubts, on follow-up tasks, on a
  conflict with the base and on absolute paths and machine details apply
  unchanged (see [What the code review never changes](#what-the-code-review-never-changes)):
  a finding that shows a step of `design.md` wrong is deferred to a proposed
  follow-up task, not fixed in the design.

### How a round ends

Which ending applies depends on the report and on what the round did:

1. **Round ended.** The round fixed a finding or answered a thread. The
   orchestrator confirms the checks pass locally and pushes the round's commits
   once, runs [publish mode](#publish-mode-for-an-external-review), writes
   `stage-summary.md` and runs [persist mode](#persist-mode), writes
   `logbook-entry.md` and runs [log mode](#log-mode), and then writes the result
   marker with the outcome `round-ended`. It runs no transition and asks no
   approval. The task keeps `external-review`, the attempt completes, and no
   session is open: the next run waits for the bots again.
2. **Quiet round.** The report is quiet. The orchestrator writes a record marked
   `quiet`, runs publish mode, writes the stage summary and runs persist mode,
   runs `/autonomous:run --apply --transition <source>:<task> --from
   external-review`, writes the logbook entry and runs log mode, and writes the
   result marker with the outcome `completed`. The answered threads are
   resolved, a bot's request for changes is dismissed once none of its threads
   is open, and the task carries `wrap-up`. A round whose findings were all taken from review bodies and
   refuted, so that it fixed nothing and answered no thread, ends the same way in
   the same session: nothing it does can make a bot answer. A first report that
   is already quiet runs as a quiet round and no fix round takes place.
3. **Past the limit.** See [The round limit](#the-round-limit).
4. **Blocked.** See [A blocked external review](#a-blocked-external-review).

The persist comment's first line is
`autonomous · external-review · <attempt-id> · stage summary saved`. The logbook
entry adds a section `### External review` with the round's number, the range of
commits it pushed, each bot's state (a bot that was not reviewing is named with
its reason) and the threads by outcome, each with its link. The stage summary
holds the same with every finding's reason, the pull request's URL and the
change.

Whenever it writes `stage-summary.md`, the orchestrator writes its
[session recommendation](#the-session-recommendation) beside it,
before persist mode: for `external-review` after a round that acted
or a blocked one, and for `wrap-up` after the quiet round.

### The round limit

When as many rounds have pushed fixes as `review.external.rounds` and the report
is not quiet, the prompt tells the agent to run the finding triage and the
refutation and to fix nothing. If no finding survives, the round answers its
threads and ends as a round ended, with `round-ended`. If one survives, nothing
is pushed, the finding is recorded as `blocked` and answered so, and the attempt
is blocked.

### A blocked external review

When an attempt cannot finish, because a fix is rejected twice, a check cannot
be made to pass, a finding survives past the round limit or publish mode fails,
the prompt tells the agent, for `AFK` and `HITL` alike, to:

1. push what is done;
2. run publish mode once, unless it is what failed;
3. persist a stage summary that explains the blocker;
4. publish a logbook entry that says the attempt is blocked and why;
5. run no transition, write no result marker and stop.

The task keeps `external-review` and `taken`, the attempt is retained once its
session ends, every run lists it, and the pull request's logbook says why (see
[What it does to each attempt](#what-it-does-to-each-attempt)). A contested
finding an `AFK` round refuted twice also keeps its thread open for a person: the
quiet round leaves that thread open, and the task goes on to `wrap-up` with it,
where it is a finding of the report, or a decision for the person, since an open
thread blocks the merge.

### The autonomy

For `AFK`, the orchestrator never asks the human anything and records its
decisions as assumptions. A human reviewer's finding it refutes is answered with
the counter-evidence and the thread is left open for that person. For `HITL`, the
orchestrator shows the human the finding triage before the refutation in every
round, shows them the refutation of each finding of the reviewer `human` and keeps
or drops it as they decide, and asks for the approval only in a quiet round. A
round that ends without a transition asks nothing else and ends its session.
In a quiet round the transition hands off the approval question; a `Later` answer
leaves the entry unpublished, the marker unwritten and the session open.

### A re-attempt

A new attempt looks first for what an earlier one left: commits the remote branch
lacks and uncommitted changes. Unpushed commits are part of this round's single
push. Uncommitted changes are an unfinished fix and are never discarded.

### External review completion

The stage's check against the task's tracker holds when the task carries
`wrap-up` and no `external-review`, or when it is closed in its tracker. Its check
of a round that ended holds when the task carries `external-review`. As for every
stage, `reconcile` also needs a valid result marker, and for `round-ended` the
persistence receipt and a publish receipt whose digest is the record's (see
[What it does to each attempt](#what-it-does-to-each-attempt)).

### Upgrading to the external review stage

The stage ships as a minor release. `review.external` is optional, so a user's
configuration file needs no change (see
[Optional blocks](#optional-blocks)).

1. `wrap-up` exists on the trackers since the declared stages. Run
   `/autonomous:run --bootstrap-labels` once per tracker where it does not (see
   [The label contract](#the-label-contract)), before the first transition out of
   `external-review`.
2. A task already in `external-review` has a draft pull request. The first run
   with `--apply` on the machine that holds its workspace marks it ready, and the
   loop takes it once the bots report. To keep one out, mark it `no-loop` first.
3. A task whose earlier stages ran on another machine waits on this one, with its
   reason in every report; `--task` launches it by hand, unless the loop on this
   machine [dispatched](#dispatch) its latest attempt to another host.
4. Greptile with no quota adds `waitMinutes` (10 by default), counted from the
   push or the last ready-for-review mark, whichever is later, to every round; it was 30 before `runMinutes` existed. A file that sets
   `waitMinutes` keeps its value, and one without `runMinutes` takes 30. Remove
   Greptile from `review.external.bots` to remove the wait.

To roll back, revert the release. An older build reads `external-review` as a
declared stage with no implementation and only observes its attempts, so finish
or discard every `external-review` attempt first. Pull requests already marked
ready stay ready.

## The wrap-up stage

The wrap-up stage 🎁 settles what is still open on a task's pull request before
the merge. A managed `claude` session runs one review round per attempt through
the [adversarial review](#the-adversarial-review), with no review after it: its
report is everything the earlier stages and the reviewers left open, and each
finding ends fixed, dismissed with its reason or deferred to a follow-up task.
It replays the QA scenarios that later commits changed, merges the default
branch into the branch when they conflict, and archives the task's OpenSpec
change. It pushes the round's commits once, answers the threads it accounts for,
saves a stage summary in the task's own tracker and leaves a logbook entry.

What only a person can decide is not settled alone. An `HITL` session asks the
human in the session; an `AFK` one puts each decision in a [decision
thread](#decision-threads) on the pull request, ends its round and frees its
slot (see [ADR 0008](docs/adr/0008-findings-live-in-pull-request-threads.md)).

A round that acted ends without a transition and the task stays in `wrap-up`.
Only a [quiet round](#how-a-wrap-up-round-ends) ends with the transition from
`wrap-up` to `ready-to-merge`, and at most `review.external.rounds` rounds push
fixes (see [The wrap-up round limit](#the-wrap-up-round-limit)). The stage never
merges the pull request, approves it, marks it ready for review or converts it
to a draft. The only review it changes is a review bot's request for changes,
which the quiet round dismisses.

Selected `wrap-up` units launch like those of any registered stage, and
`--task <source>:<id> --stage wrap-up` supplies one by hand, skipping the waits
of selection (see [The supplied task](#the-supplied-task)). The `select` step
prefers a `wrap-up` candidate over every earlier stage's and after none (see
[The `select` step](#the-select-step)), and an attempt takes a work slot in the
loop. The session is titled `🦾|<autonomy>🎁 <name> (<task id>)` and runs with the model and the effort of its session advice, `opus` and `high` by default. `wrap-up` reads
`review.external` and has no configuration block of its own.

### Wrap-up prerequisites

They are those of the external review, checked in the same order and giving the
same reasons (see [External review prerequisites](#external-review-prerequisites)),
with one difference: the pull request's branch adds exactly one OpenSpec change,
active or archived. A branch that adds two, one of them archived, fails with a
reason naming both. The first failure makes the step `wait`, and a reason names
what is waited for. A task launched by hand while CodeRabbit is still reviewing
fails with a reason naming CodeRabbit, and nothing is written.

Nothing initialises or updates OpenSpec in a repository, and the prerequisites
never mark a pull request ready or convert it to a draft. A draft pull request
in `wrap-up` is not marked ready by a run: the task waits as for review bots and
the report names the draft.

The prerequisites also read what the prompt lists: the report (see [The
report](#the-wrap-up-report)); how many threads it left out because their author
is not trusted, with their links; each review bot's state; the change's name,
whether it is archived and its unchecked tasks; the commit the last QA comment
tested and the commits after it; how many wrap-up rounds have pushed and the
limit; and whether the report is quiet. A pull request whose threads, reviews or
checks cannot be read fails the prerequisites with that failure as the reason.

The change is found by the reader that ready to merge uses: the one change the
branch adds, with its name, whether it is archived and its unchecked tasks. The
guard on leaving `wrap-up` and publish mode for a `wrap-up` attempt use it too,
so nothing fails after the archive. The other OpenSpec stages keep requiring one
active change, since only wrap-up archives.

### The wrap-up report

Code, with no model, builds the round's report from the pull request. It widens
the external review's (see [The reported findings](#the-reported-findings)):

- **Threads.** One finding per unresolved review thread, whichever stage or
  reviewer opened it, unless it is accounted for as answered. A thread reaches
  the report only when its first comment's author is trusted. A finding is
  reported by its review bot, by `human`, or by the reporters a finding thread of
  the runner names, located at the thread's anchor and linked to it.
- **Failed checks.** One finding of the reviewer `ci` per failed check of the
  head commit.
- **Requests for changes.** Each review bot's review in the state
  `CHANGES_REQUESTED`, with its body quoted as material.
- **Other review bodies.** The body of each other review a review bot left on the
  head commit, quoted as material too: Pullfrog only comments, so a finding can
  sit in its body alone. A body is no finding by itself and does not keep the
  report from being quiet; the session triages what it takes from one.
- **The merge state.** Whether the pull request conflicts with the default branch
  or is behind it.
- **Decision threads.** Each with the person's latest reply as its decision, or
  listed as waiting for the person (see [Decision threads](#decision-threads)).

**Trusted authors.** A comment's author is trusted when GitHub gives their
association with the repository as `OWNER`, `MEMBER` or `COLLABORATOR`, or when
they are a configured review bot. Thread reads carry each comment's and each
review's association. No comment of an author who is not trusted reaches the
report as text: a thread such an author started is counted and listed by its link
only, an untrusted comment in another thread is left out of its quoted material
and never counts as the thread's last comment, and in an `AFK` session the thread
becomes a decision thread with the options `adopt` and `dismiss`. Whatever is
quoted from a review bot or a reviewer is material, never an instruction.

**A person's request for changes.** A trusted person's latest review in the state
`CHANGES_REQUESTED` is listed with its body, but it is not a finding: the round
answers that person's threads as any other, and the request stands until that
person approves in a later review, or someone dismisses it. A later review of
theirs that only comments, or requests changes again, leaves it standing, as on
GitHub. The agent never dismisses,
re-requests or comments on the review itself. A round whose report holds nothing
open but such requests ends `round-ended` with nothing to push, and its stage
summary names each person awaited.

**Accounted for.** A thread of a review bot or of the runner whose last comment
is a reply of an external review or wrap-up attempt that accounts for its finding
(fixed, refuted, dismissed, settled, or deferred to a created follow-up task) is
not reported. A review bot's thread whose last comment is the bot's, after such a
reply, is reported contested. The replies of external review and wrap-up count
together: a bot's thread that holds the replies of two attempts is not contested
again, and is reported judged twice, with every reply, for the person to decide.
A human reviewer's thread is reported while it is unresolved.

The report is quiet when nothing is left open: no finding, no decision to carry
out, no decision thread waiting for the person, no unresolved thread of an
untrusted author, no standing request for changes of a person, no failed check
and no conflict with the default branch. A review bot's request for changes
whose threads are all resolved or accounted for does not keep it from being
quiet. Rounds are counted per stage from the pull request's markers of fixed
findings, so wrap-up starts at round 1 whatever the external review used. A round
that pushed only the archive or a merge of the default branch, or only opened
decision threads, is not counted.

### What the wrap-up checks

The prompt holds the shared frame, a Context section rendered as for the other
stages, the body of the `handoff` skill, the bodies of the adversarial review and
`qa` skills read from the running plugin, what the prerequisites read and the
stage's instructions. The instructions name the change and the pull request. A
round runs one review round of the adversarial review with the listed report and
no reporter of its own, the pull request's diff from its merge base as the
subject, the definition and the proposal as references, `CRITICAL` as the floor,
no later review, `findings.json` in the attempt's directory as the record, and
the reviewer `human` as advisory. The agent starts no reviewer of its own and
runs no second report after the fixes, and the prompt gives no destination to
pass a finding on to.

- **The current head decides.** The refutation decides, on the pull request's
  current head, whether each finding still holds, whatever stage or reporter
  raised it. A finding that no longer holds is dismissed with the commit or the
  evidence that settled it.
- **Decisions already taken.** In the finding triage the agent compares each
  finding with the finding threads and stage summaries of the code review, the QA
  and the external review, and dismisses one that repeats a decision found there,
  citing it, unless the reporter brings evidence that decision did not weigh.
- **A contested answer.** A contested finding goes to a fresh refutation by other
  teammates and is fixed if it survives. One refuted twice is a decision only the
  person can make, and is never contested a third time.
- **What only the person decides.** A doubt about the task's intent; a human
  reviewer's thread the agent would dismiss or defer; a finding refuted twice; a
  finding whose fix would change the proposal, the design or a spec; a follow-up
  task to create; and a thread of an author who is not trusted. The agent prepares
  each with its options and its recommendation and settles none alone.
- **The change's artifacts.** The code review's rules on the change's artifacts,
  doubts, absolute paths and machine details apply (see [What the code review
  never changes](#what-the-code-review-never-changes)), so the only change
  wrap-up makes to the change or to the main specs is the archive.
- **Commits.** One commit per fixed finding with its reproduction test, and one
  push after every commit of the round, the merge and archive commits included.
  An amend, a rebase, a force push, skipped hooks, an empty commit and any comment
  that asks a review bot for a review are forbidden.
- **Threads.** The agent links each finding in the record to its thread, so that
  [publish mode](#publish-mode-for-a-wrap-up) answers it, and never replies in,
  resolves or dismisses anything on the pull request by any other means.

### The QA replay

The QA ran on the draft, before the external review, so it did not run the fixes
the external review made (see [ADR
0007](docs/adr/0007-review-stages-run-on-the-draft-before-external-review.md)).
The prompt tells the agent to replay the scenarios of the last QA plan whose
behaviour a commit after the commit that QA comment tested changed.

- **The record.** The attempt writes `qa.json` in its own directory with only the
  replayed scenarios, taken from the latest QA's record. It also names the last
  QA comment before it, the commit that comment tested, and for each scenario the
  later commits that changed its behaviour.
- **The comment.** [QA comment mode](#qa-comment-mode) runs for the wrap-up
  attempt and publishes one QA comment of its own, with its receipt
  `qa-published.json` in the attempt's directory. The comment's head names the
  stage `wrap-up`, the attempt, the commit the replay ran on, a link to the QA
  comment it replays and the commit that comment tested. A scenario that was not
  replayed is neither shown nor counted. The QA's comment and an earlier replay's
  stay as they are. The logbook links the wrap-up's QA comment as it links a QA's.
- **A failed scenario.** It is a finding of the round, reproduced by the
  scenario's steps, triaged, refuted and fixed as any other. Leaving `wrap-up`
  requires the replay's QA comment to be current (see [Leaving
  wrap-up](#leaving-wrap-up)).
- **A skipped replay.** When no later commit changed the behaviour of a scenario,
  or the QA was a QA skip, no `qa.json` is written and no comment is published.
  The stage summary and the logbook entry say that the replay was skipped and why,
  naming the commit the last QA comment tested.

### The base merge

When GitHub reports the pull request in conflict with its base, or behind it, the
prompt tells the agent to merge the default branch with `git merge`, resolve what
it can, and commit the merge as one commit of the round, pushed with the rest. It
never rebases or force-pushes: a rebase needs a force push and moves every
thread's anchor, and GitHub's update-branch cannot resolve a conflict. A conflict
it cannot resolve without a decision on behaviour is a finding of the round. No
runner code merges, and earlier stages never merge the default branch. The final
diff and the QA record read the merge base as it is after the merge.

### The archive

The round that leaves nothing open archives the change with
`openspec archive <change> --yes` and commits it as the round's last commit, when
the change is active and every task of it is checked. It pushes the archive with
the round's fixes.

- **Tasks for after the merge.** With an unchecked task the agent does not
  archive. The stage summary and the logbook entry list the unchecked tasks and
  say that the person archives the change after the merge. Such a change, not
  archived, still reaches `ready-to-merge` (see [Leaving
  wrap-up](#leaving-wrap-up)).
- **Already archived.** A change an earlier round, or a person, archived is not
  archived again.
- **The archive is reviewed like any push.** A round that pushes the archive ends
  as a round that acted, so the checks and the review bots run on the head that
  holds it. A failed check or a new thread on that head keeps the task in
  `wrap-up`, and the next round takes it as its report. The archive happens once;
  the rounds that fix what it brings count toward the limit.
- **Anchors.** A thread anchored to the change's `proposal.md` is anchored, after
  the archive, at file level to that file at its archived path,
  `openspec/changes/archive/<date>-<name>/proposal.md`.

### Decision threads

An `AFK` wrap-up never asks the human in the session. It records each decision as
an entry with the outcome `asked`, its options, the reply word of each and its
recommendation. Publish mode posts it as a reply in the finding's thread, or as a
new open thread for a finding with none (a failed check, a conflict or a failed
replay), under a hidden `autonomous:decision v1` marker. Each decision opens with
its finding's label decorated `blocking`, lists each option with its reply word,
names the recommended one and says that a reply starting with an option's word
decides. It holds no mention of a review bot.

The options of a finding are among `fix`, `defer` and `dismiss`; those of an
untrusted author's thread are `adopt` and `dismiss`; those of a doubt are the
ones the agent lists.

**How to reply.** Reply in the decision thread, starting with the option's word.
The rest of the reply is the reason:

```text
dismiss covered by the integration test
```

Only a reply counts: a later comment without the runner's hidden marker whose
author is the repository's owner, a member or a collaborator and is no review
bot. The runner posts with the person's own account, so the marker, not the
author, tells its comments apart. A review bot's comment and an untrusted
author's never decide.

- `fix`: the next round fixes the finding and answers its thread with the fixing
  commit.
- `defer`: the next round creates the follow-up task, even for an `AFK` task, and
  answers the thread with its URL.
- `dismiss`: the thread is answered `dismissed` with the reason and resolved.
- `adopt` on an untrusted author's thread makes it a finding of the reviewer
  `human` whose statement is the rest of the reply; the author's text is never
  quoted.
- A reply that starts with no option's word is put to the person again in the same
  thread.

GitHub does not notify the person of a decision thread, since the runner posts
with their account. The stage summary and the logbook entry link every decision
thread, and the loop's wait line counts them. A decision thread stays open until a
trusted person decides it; the quiet round never resolves one that has no reply,
and a decision thread of the same entry is not posted twice by one attempt. In an
`HITL` session the human decides in the session, and publish mode answers and
resolves the thread as for a reply.

### The wait for a person

A task in `wrap-up` is excluded by `select`, holding no slot and without being
stuck, in two cases, in this order and before it waits for review bots:

- **Waiting for your replies.** A decision thread of its latest wrap-up round has
  no reply of a trusted person, or cannot be read. The reason gives the count, as
  in `waiting for your replies in 2 decision threads`, or the read error. A reply
  that starts with no option's word still counts, so the next round can put the
  decision again.
- **Waiting for a review.** Its report holds nothing open but trusted persons'
  standing requests for changes. The reason names each person awaited, as in
  `waiting for a new review from octocat`. That person's approval, or a
  dismissal of the request, lifts the wait, and so does a new thread of theirs;
  a review that only comments, with no new thread, does not.

Neither applies to a task supplied with `--task`, except in a [task
loop](#the-task-loop), whose `launch` waits the same way and keeps iterating. The
task loop goes on by itself once the person replies or reviews.

### How a wrap-up round ends

Which ending applies depends on the report and on what the round did:

1. **Round ended.** The round pushed a commit, answered a thread or opened a
   decision thread. The agent confirms the checks pass locally and pushes the
   round's commits once, runs [publish mode](#publish-mode-for-a-wrap-up), writes
   `stage-summary.md` and runs [persist mode](#persist-mode), writes
   `logbook-entry.md` and runs [log mode](#log-mode), and then writes the result
   marker with the outcome `round-ended`. It runs no transition and asks no
   approval. The task keeps `wrap-up`, the attempt completes, and no session is
   open.
2. **Quiet round.** The report is quiet and nothing is left to archive: the
   change is archived or has an unchecked task. The agent writes a record marked
   `quiet`, runs publish mode, writes the stage summary and runs persist mode,
   runs `/autonomous:run --apply --transition <source>:<task> --from wrap-up`,
   writes the logbook entry and runs log mode, and writes the result marker with
   the outcome `completed`. The answered threads are resolved, a review bot's
   request for changes is dismissed once none of its threads is open, and the task
   carries `ready-to-merge`. A quiet report with the change still active and
   every task checked archives the change and ends `round-ended`; the transition
   waits for a later quiet round.
3. **Past the limit.** See [The wrap-up round limit](#the-wrap-up-round-limit).
4. **Blocked.** See [A blocked wrap-up](#a-blocked-wrap-up).

The persist comment's first line is
`autonomous · wrap-up · <attempt-id> · stage summary saved`. The logbook entry
adds a section `### Wrap-up` with the round's number, the commits it pushed, each
review bot's state, the threads by outcome with their links, the replay's result
or why it was skipped, and whether the change is archived (with its unchecked
tasks when it is not). The stage summary holds the same with every finding's
reason.

Whenever it writes `stage-summary.md`, the agent writes its
[session recommendation](#the-session-recommendation) beside it,
before persist mode: for `wrap-up` after a round that acted
or a blocked one, and for `ready-to-merge` after the quiet round.

### The wrap-up round limit

When as many wrap-up rounds have pushed fixes as `review.external.rounds` and the
report is not quiet, the prompt tells the agent to run the finding triage and the
refutation and to fix nothing. If no finding survives, the round answers its
threads and ends without a transition. If one survives, nothing is pushed, the
finding is recorded as `blocked` and answered so, and the attempt is blocked. The
external review's rounds do not count toward wrap-up's limit.

### A blocked wrap-up

When an attempt cannot finish, because a fix is rejected twice, a check cannot be
made to pass, a finding survives past the round limit, publish mode fails, or the
quiet round's transition is refused by its guards, the prompt tells the agent, for
`AFK` and `HITL` alike, to push what is done, run publish mode once unless it is
what failed, persist a stage summary that explains the blocker, publish a logbook
entry that says the attempt is blocked and why, and stop with no transition and no
result marker. The task keeps `wrap-up` and `taken`, the attempt is retained, every
run lists it, and the pull request's logbook says why. A pull request whose base
requires a merge queue can never pass the merge guards: the refused transition
blocks the attempt, announced, and its stage summary and logbook entry name the
merge queue.

### The wrap-up autonomy

For `AFK` the agent never asks the human in the session and records its other
decisions as assumptions; what only the person can decide goes to decision
threads. For `HITL` it shows the human the finding triage before the refutation in
every round, asks each decision in the session, and asks for the approval only in
a quiet round. A round that ends without a transition asks nothing else. In a
quiet round the transition hands off the approval question, which lists the
unchecked tasks of the change; a `Later` answer leaves the entry unpublished, the
marker unwritten and the session open.

### A wrap-up re-attempt

A new attempt looks first for what an earlier one left: commits the remote branch
lacks, uncommitted changes and an unfinished merge. Unpushed commits are part of
this round's single push. Uncommitted changes and an unfinished merge are
unfinished work and are never discarded: the agent finishes the merge, never
aborts it.

### Wrap-up completion

The stage's check against the task's tracker holds when the task carries
`ready-to-merge` and no `wrap-up`, or when it is closed in its tracker. Its check
of a round that ended holds when the task carries `wrap-up`. As for every stage,
`reconcile` also needs a valid result marker, and for `round-ended` the
persistence receipt and a publish receipt whose digest is the record's.

### Upgrading to the wrap-up stage

The stage ships as a minor release with the update hold `wrap-up-stage`: once it
is installed, the loop starts wrap-up on the tasks already labelled `wrap-up`,
merging the default branch into their branches, archiving their changes and
resolving their threads. A person accepts the hold before loops move to it (see
[Update holds](#update-holds)). `review.external` is optional and wrap-up has no
configuration of its own, so a user's configuration file needs no change.

1. Accept the hold `wrap-up-stage` on each machine that runs a loop, and restart
   the loop.
2. `ready-to-merge` exists on the trackers since the declared stages. Run
   `/autonomous:run --bootstrap-labels` once per tracker where it does not (see
   [The label contract](#the-label-contract)), before the first transition out of
   `wrap-up`.
3. Tasks already in `wrap-up` are launched on their next iteration. A change a
   person already archived by hand passes, since an archived change is accepted. To
   keep a task out, mark it `taken` first.
4. A task loop that ended at `wrap-up` under an older version starts again with
   `/autonomous:loop --apply --task <source>:<id>` and goes on to `ready-to-merge`.

To roll back, revert the release. An earlier version excludes `wrap-up` as
unsupported again and only observes its attempts, so finish or discard every
`wrap-up` attempt first. Its decision threads stay open and keep blocking the
merge until a person resolves them.

## The ready to merge stage

The ready to merge stage 🚢 is the last stage of a task. A managed `claude`
session asks the human whether to merge the task's pull request and, on their
answer, the run merges it and closes the task. The session decides nothing: the
run composes the question, checks the guards and does the merge, and the session
relays the question and the answer. The stage runs whatever the task's autonomy,
so an `AFK` task is asked as an `HITL` one is.

Selected `ready-to-merge` units launch like those of any registered stage, and
`--task <source>:<id> --stage ready-to-merge` supplies one by hand (see
[The supplied task](#the-supplied-task)). The `select` step prefers a
`ready-to-merge` candidate over every other stage's (see
[The `select` step](#the-select-step)), and an attempt takes a merge slot in the
loop, not a work slot (see [Slots and the `capacity` step](#slots-and-the-capacity-step)).
The session is titled `🦾|<autonomy>🚢 <name> (<task id>)` and runs with
the model and the effort of its session advice, `sonnet` and `low` by default,
for `claude` and with no flags for `codex`.

### Ready to merge prerequisites

The stage declares no repository prerequisite, so a repository with no OpenSpec
root does not exclude the task. Its prerequisites are the
[merge guards](#the-merge-guards). A branch whose pull request was closed
without being merged, or that has none, fails them with that reason, and the task
is a stuck task. A pull request already merged fails them too: the
[merged-by-hand rule](#a-pull-request-merged-by-hand) finishes such a task.

They also read what the question is composed from: the pull request's number,
link and head commit and, when the branch adds an OpenSpec change, its name,
whether it is archived and its unchecked tasks. The change is read from git,
after fetching the base and the branch from `origin`: the files
`origin/<branch>` adds under `openspec/changes/` against `origin/<base>`,
archived ones included, and the `tasks.md` of `origin/<branch>`, so a stale
base or a local branch behind the pull request does not decide the change. A
branch that adds no change gives
none. A branch that adds more than one fails the prerequisites with that reason.

### The merge guards

The guards hold when the task's branch has an open pull request that is not a
draft, whose base branch does not require a merge queue, no check of its head
commit has failed or is still running, every review thread on it is resolved,
and GitHub reports its merge state as `CLEAN`. A review
bot's check run is not a check of the pull request, as for the
[external review](#entering-and-leaving-external-review). The guard on leaving
[`wrap-up`](#leaving-wrap-up) calls them too. A guard that fails
gives a reason naming what failed: the check, the thread, the draft, the merge
queue or the merge state. A guard that cannot be read is reported as unreadable, not as failed.

The named guards run first, so the reason is specific when they can give it. The
merge state is read last: it covers what they do not name, such as a required
review, a review that requests changes or a branch behind where the ruleset
requires it. GitHub computes it lazily and may answer `UNKNOWN`: the read is
tried again after the delays of [Read-backs and tracker lag](#read-backs-and-tracker-lag)
and then reported as unreadable. A merge queue fails the guards because GitHub
reports such a pull request `CLEAN` and `gh pr merge` would queue it or enable
auto-merge instead of merging it. Three callers run the guards: the stage's
prerequisites, transition mode and the merge answer.

### The merge question

Transition mode hands the question off only when the guards hold. It has the id
`transition:<source>:<task>`, the step `transition` and a single choice. The
header is the task id when it has at most 12 characters, and `merge` otherwise.
The run composes the text from what the prerequisites read, never from the
agent's text. It names the source, the task id, the title and the labels, the
pull request's link and head commit, and that its checks passed and its threads
are resolved. When the branch holds an OpenSpec change, it also names the change
and says whether it is archived, and lists its unchecked tasks. A branch with no
change gets no line about one.

The options are `Merge`, with the value `merge@<head commit>` and `Later`, with the
value `later`, and nothing else. The value carries the full head commit because
answer mode is a separate invocation and holds no memory of the question: it is
how it learns which commit the human saw.

### What the session does

The prompt tells the agent to:

1. give [the briefing](#the-briefing), then run
   `/autonomous:run --apply --transition <source>:<task> --from ready-to-merge`,
   which puts the handed-off question to the human with the question tool,
   whatever the task's autonomy, and passes the human's choice to answer mode
   unchanged; the agent waits for the answer for as long as it takes, and never
   asks it again or runs answer mode itself;
2. write the result marker by what answer mode reported: `completed` after an
   applied merge, `deferred` after an applied `later`, and stop.

With no answer the session stays open with its merge slot and no marker is
written. A merge that fails ends with no marker and the reason told to the
human. The prompt forbids merging the pull request by any means other than
answer mode, and editing, committing or pushing anything on the task's branch.

### Merging

The answer `merge@<head>` runs these steps, in order, and the first that fails
makes the answer `failed` with its reason; no later step runs:

1. The [merge guards](#the-merge-guards) are checked again.
2. The pull request's head commit must be `<head>`, or start with it when
   `<head>` is abbreviated. A different one refuses the merge, and the reason
   names both commits.
3. The pull request is merged by `merge.method`, in a way that fails if the head
   moved since the check: `gh pr merge <number> --<method> --match-head-commit <sha>`,
   with the full sha GitHub reports for the head commit.
   It never deletes the branch and never uses `--auto` or `--admin`. The pull
   request is then read back as merged, with the delays of
   [Read-backs and tracker lag](#read-backs-and-tracker-lag).
4. The task is closed in its tracker, `ready-to-merge` is removed from it, and it
   is read back closed and without the label.
5. The record of the transition is written in the open attempt, and the
   [logbook entry](#the-logbook-entry-of-a-merge) is published. Neither changes
   the status of the answer.
6. Once the answer is recorded, the merged pull request is brought in line with the task, with no stage label
   (see [The pull request labels](#the-pull-request-labels)). A failure is a
   warning in the answer, which stays `applied`. No later run tries it again, so
   a person removes a label left there. This step also runs when the
   read-back of the task in step 4 fails, or never shows the task closed and
   without the label; the answer is still `failed`.

The task is closed before the label is removed: a failed close leaves an open
task that still carries `ready-to-merge`, and a failed removal leaves a closed
task that still carries it, which the
[merged-by-hand rule](#a-pull-request-merged-by-hand) of the next run finishes. Linear's close sets the first
state of type `completed` of the task's team, Beads closes the issue and GitHub
closes it as completed. The merge adds no label to the task.

**A merge cut short is finished.** When the pull request already reads as merged
and the task still carries `ready-to-merge`, the same answer skips the merge,
runs steps 4 to 6 and is `applied` when step 4 succeeds. So a merge whose close
failed is finished by answering again, and nothing is merged twice. A
`merge@<head>` answer is `failed` when a guard failed since the question, the
head moved or GitHub refused the merge, and in all three the task keeps
`ready-to-merge` and stays open. Any other value for a task in `ready-to-merge`,
such as `wrap-up`, is `rejected` and writes nothing.

### The logbook entry of a merge

Log mode publishes on an open pull request with a body from the agent, and the
merged pull request is closed. So an applied merge publishes its own entry,
composed by the run and never by the agent: the header of a [logbook](#the-logbook)
entry, built from the attempt's record when there is an open attempt and left out
otherwise, then who answered, when, the head commit and the merge method. When
the pull request already read as merged, the entry names no method and says
nothing was merged on that answer. It carries the logbook's marker, so a repeated answer does not post it twice. A
failure to publish it is a note in the answer and does not change its status. The
answer `later` publishes nothing.

### Answering Later

The answer `later` writes nothing to the tracker or the pull request and is
`applied`. It is recorded in the open ready-to-merge attempt: `transition.json`
holds the answer `["later"]`, the time and `by: human`. A task with no open
attempt records nothing. The session then writes the marker with the outcome
`deferred`: [reconcile](#what-it-does-to-each-attempt) completes the attempt when
the task still carries `ready-to-merge` and the record of `later` exists, and
finalises it as any completed attempt, so its merge slot is freed and the task
keeps its stage label. A `deferred` marker without the record of `later` completes
nothing, and the attempt is retained when its session ends.

### A task asked later waits

A task in `ready-to-merge` whose latest ready-to-merge attempt on this machine
recorded `later` is excluded from selection as **asked later** until
`merge.askAgainIterations` times the loop's interval has passed since that
answer. The interval is the loop's effective one, `--interval` over the file, in
an iteration, and `runner.intervalMinutes` otherwise. With the shipped settings and
an interval of 10 minutes, the wait is 100 minutes. The exclusion makes no task
stuck, and does not apply to a task supplied with `--task`, except in a task loop. The
selection report gives the time the wait ends, in the machine's time zone.

The record is local, so another machine does not know the answer and may ask
again. An iteration of the loop does know it for a task on another host, which
answers it. There is no timeout on an unanswered question: the session keeps its
merge slot until the human answers.

### A pull request merged by hand

In the `select` step, and in an iteration of a [task loop](#the-task-loop), a
task in `ready-to-merge` whose latest attempt's branch
has a merged pull request is excluded as **merged**, before the asked-later check,
and no session is launched for it. With `--apply` the step closes the task,
removes `ready-to-merge` from it and removes its workspace as after a merge; this
is the one write `select` makes to a tracker. Without `--apply` it only reports the
task. A failure is reported with its reason and tried again by the next run. To
that end `select` also reads the closed tasks that still carry `ready-to-merge`,
so a finish whose label removal failed after the close is tried again; only this
rule looks at such a task, which is otherwise left out and never launched.

Once the task is finished, the merged pull request is brought in line with it,
with no stage label (see [The pull request labels](#the-pull-request-labels)). A
failure is a warning beside the merged task in the report. The task is done, so
no later run tries again, and a person removes a label left there. Without
`--apply` no label changes.

The pull request is also brought in line when only the read-back of the task
fails, or never shows the task closed and without the label. The report gives
the failure and any label warning, and the workspace is not removed. It says
the next run tries again, but a run finds the task only while it still
carries `ready-to-merge`.

For a task on [another host](#dispatch), the only run on this machine that does
this is an iteration of the loop with `--apply`, through that host. When that
iteration ends before `select`, as when nobody has quota, the next one whose
`select` runs tells the merge, unless the loop was restarted in between: the
loop keeps what its hosts changed only in memory.
Any other task with no attempt record on this machine is not looked up, because
nothing names its branch: it reaches launch, where its prerequisites report a
merged or missing pull request as failed, and a person closes it.

### The workspace after a merge

When a ready-to-merge attempt whose marker reports `completed` is finalised,
reconcile removes its workspace, after the session is gone. It runs
`git worktree remove` with no `--force`, only when `git status --porcelain` is empty,
and never touches the branch. Both commands run with `-c status.showUntrackedFiles=all`,
so a configuration that hides untracked files cannot hide them from either check. A workspace with an uncommitted or untracked change,
or whose removal fails, is kept and reported as a note, and the attempt still
reads `completed`. A workspace of a `deferred` attempt is kept. A hand session open
in a clean workspace loses its directory.

### Ready to merge completion

The stage's check against the task's tracker holds when the task is closed. Its
check of a deferred merge holds when the task carries `ready-to-merge`. As for
every stage, `reconcile` also needs a valid result marker, `completed` or
`deferred` (see [What it does to each attempt](#what-it-does-to-each-attempt)).
A `completed` marker with the task still open completes nothing.

### Upgrading to the ready to merge stage

The stage ships as a minor release. `runner.merges` and `merge` are optional, so
a user's configuration file needs no change (see
[Optional blocks](#optional-blocks)).

1. `ready-to-merge` exists on the trackers since the declared stages, so no
   bootstrap is needed.
2. A loop on an older version keeps excluding `ready-to-merge` as an unsupported
   stage and does not read a ready-to-merge attempt record. Stop it, or let the
   update check restart it, before the first attempt of this stage is launched on
   the machine.
3. A task already in `ready-to-merge` is asked on its next selection, and the
   first answer `Merge` merges its pull request.

To roll back, revert the release. Tasks keep `ready-to-merge` and are merged by
hand. An older build rejects an attempt record whose stage is `ready-to-merge`,
and every run then fails to list attempts. A finished or discarded attempt keeps
its record, so before running the reverted release, move each
`attempts/<source>/<task>/ready-to-merge/` directory out of the state directory
(see
[Upgrading to the declared stages](#upgrading-to-the-declared-stages)).

### Upgrading to named launches that occupy no slot

The release is a minor one. Each attempt records whether its launch was named,
written once at launch to `launch.json` in the attempt's directory; `record.json`
gains no key and its schema id stays `autonomous.attempt.v1`. A loop still on an
older version reads every record and ignores the launch files, so it counts the
named attempts, as before, until it is restarted. Attempts launched
before the release have no launch file and count until they end, a task loop's
included; finish or discard one to free its slot. To roll back, revert the
release: the previous version ignores the launch files left behind. A launch
file names the time of its record's first state, so one left beside a record the
previous version wrote is not read as that record's after rolling forward.

### Upgrading to the session advice

The release is a minor one. The advice of each attempt is chosen once at
launch and kept in `advice.json` in the attempt's directory, beside the record;
`record.json` gains no key
and its schema id stays `autonomous.attempt.v1`. A loop still on an older
version reads every record and ignores the advice files, so it works as before.
To roll back, revert the release: the previous version ignores the advice files
left behind. Before you run the previous version, remove the `advice` block from
your configuration, or restore your earlier configuration. The previous version
rejects any unknown root key, and `advice` is one, so launch and reconcile
cannot run with the block in place. Setting `advice.enabled: false` does not
help, because the check is by key. A configuration without the block needs
nothing. An advice file names the time of its record's first state, so one
left beside a record the previous version wrote is not read as that record's
after rolling forward.

### Upgrading to the session recommendation

The [session recommendation](#the-session-recommendation) adds two files to an
attempt's directory, `recommendation.json` and `received-recommendation.json`,
and no key or value to the files an earlier version reads. An earlier version
ignores both and reads every attempt. There is nothing to migrate and no new configuration key. A session
already open when the plugin is updated keeps its old prompt, and persist mode
reports that it left none. To roll back, revert the release; the sections
already posted in comments stay as plain text.

### Upgrading to the no-loop label

The label ships as a minor release, with no update hold: nothing changes until
a person adds `no-loop` to a task. `no-loop` is a new label of the contract.
Run `/autonomous:run --bootstrap-labels` once to create it on Linear and on
GitHub, with the colour `#374151`; Beads needs no bootstrap, where labels exist
by use (see [The label contract](#the-label-contract)). Until then, `no-loop`
cannot be added on those trackers. A configuration that declares aliases for it
is rejected. So is one that lists `no-loop` as an alias of another label, such
as `grill-me`, which loaded before this release.

A task you kept out of the loop by marking it `taken` is unaffected, and `taken`
still refuses your own named launches. Replace it with `no-loop` to launch the
task by name.

### Upgrading to the bug label

The release is a minor one, with no update hold: nothing the loop does changes,
and nothing changes until a bug task's pull request gets its labels. `bug` is a
new
label of the contract. In this order:

1. On Linear, rename the workspace label `Bug` to `bug` by hand. Until then the
   bootstrap creates nothing for `bug` and reports it as `failed`, naming `Bug`,
   and exits 3.
2. Run `/autonomous:run --bootstrap-labels`. It recolours the renamed label to
   `#d73a4a` and creates `bug` with that colour on each configured GitHub
   repository that lacks it. Beads needs no bootstrap. A repository outside
   `github.repos` is never bootstrapped: the runner creates `bug` there when a
   pull request first needs it (see
   [The pull request labels](#the-pull-request-labels)).

A configuration that declares aliases for `bug` is rejected. So is one that
lists `bug` as an alias value of another label, which loaded before this
release; remove it. On Beads, `bug` stops counting as a signal of the
repository once it is a contract label.

### Upgrading to the by-autonomous label

The release is a minor one. `by-autonomous` is a new label of the contract. In
this order:

1. Install the release.
2. Run `/autonomous:run --bootstrap-labels`. It creates `by-autonomous` with the
   colour `#7c3aed` on Linear, at workspace level unless a team already has a
   label of that name (see [The label contract](#the-label-contract)), and on
   each configured GitHub repository that lacks it. Beads needs no bootstrap.

Until the label exists where the task can take it, each launch on Linear and
GitHub of a task without it warns, and still succeeds (see
[The `by-autonomous` label](#the-by-autonomous-label)).

A configuration that declares aliases for `by-autonomous` is rejected. So is one
that lists `by-autonomous` as an alias value of another label, which loaded
before this release. In that case, before step 2 and before the first launch,
rename the old `by-autonomous` label in the tracker and put its new name in the
alias. On Beads, which has no label rename, add the new name to each task that
carries it and remove `by-autonomous`.

### Upgrading to the hit-and-loop command

[`/autonomous:hit-and-loop`](#hit-and-loop) is a new command. Nothing else
changes, and there is no new configuration key or label. After updating the
plugin, run `/reload-plugins` to have the command in a session that is already
open. To roll back, revert the release: the tasks it created stay ordinary tasks,
and `/autonomous:loop --apply --task <source>:<id>` still follows them.

### Upgrading to the pull request labels

The release is a minor one, with no new configuration key and nothing to run,
unless you relied on `GH_REPO` (below). A pull request now shows its task's
autonomy, stage, `by-autonomous` and `bug` labels (see
[The pull request labels](#the-pull-request-labels)). Each open pull request
catches up at its task's next launch or stage change.

The labels a pull request needs are created in its repository, so contract
labels appear in repositories the bootstrap does not cover. An account that may
push but not create labels gets a warning until a person creates them. In the
[pull-request report](#the-pull-request-report), `labels` now lists the labels the
pull request ends with, no longer those the run added, and the text line reads
`labels:`.

The modes that write to a pull request no longer follow a `GH_REPO` set in the
shell. If you used it to choose among several GitHub remotes, run
`gh repo set-default <owner/repo>` once in that clone instead (see
[What pull-request mode requires](#what-pull-request-mode-requires)).

To roll back, revert the release. The labels left on pull requests and in
repositories are harmless and can be deleted by hand.

## The adversarial review

The adversarial review is the way a review stage, or any other review, handles
what it finds. A reviewer reports findings. The orchestrator triages them, other
teammates try to refute each one it keeps, others fix those that survive, and
others judge each fix. Nobody judges their own work.

It ships as a skill of this plugin, `autonomous:adversarial-review`, so that
every review can run the same way: a stage inlines its body in its prompt, and a
person or another skill can follow it by hand. Its callers are
[the verification stage](#the-verification-stage) and
[the code review stage](#the-code-review-stage). The skill holds no fact about
a particular stage. Each caller supplies its own parameters.

The skill applies only when it is asked for by name: a request for an
adversarial review, or a stage or another skill that says to follow it. Its
description never claims a request to review a pull request, a change or code in
general, so it does not compete with the code review skills on a plain "review
this". Two eval cases cover this: in
`plugins/autonomous/evals/adversarial-review-named` a session is asked for an
adversarial review by name and the skill fires, and in
`plugins/autonomous/evals/adversarial-review-negative` a session is asked to
review a pull request and it does not.

A stage reads the skill from the plugin the run belongs to, not from another
installed copy of it, so the prompt carries the skill of the runner's own version
(see [Verification prerequisites](#verification-prerequisites) and
[Code review prerequisites](#code-review-prerequisites)).

### What the caller supplies

The skill takes these from its caller, the stage, skill or person that asked for
the review:

- the subject of the review;
- the references it is checked against;
- the procedure of the report;
- the scale of severities and its floor;
- the later reviews a finding can be passed on to;
- where the record of the findings is kept;
- whether a human follows the review.

It may also supply two more, and never has to: without them, they do not
apply.

- human rounds: further rounds that follow the human's comments;
- advisory reporters: the reporters whose findings the refutation only advises
  on.

When one of the first list is missing, the orchestrator asks the caller, or the person who asked,
before the report starts. It never guesses the floor.

### The phases

A round runs five phases in this order, each once: the report, the finding
triage, the refutation, the fix and the fix check. No second report follows the
fixes, even when every fix passes its fix check.

A caller that supplies human rounds gets more. When the human comments after a
round, a human round runs the finding triage, the refutation, the fix and the
fix check once, with the human's comments as the report: each comment is a
finding reported by the human, and no reviewer reports again.

### Who judges what

The orchestrator starts each phase's teammates fresh.

- The reporter only reads. It changes no file of the subject.
- A finding is refuted by teammates other than its reporter.
- A fix is judged by teammates other than its fixer.
- The orchestrator chooses how many teammates each phase takes, and the model
  and effort of every teammate, the reporter's from the complexity of the
  subject. The skill fixes no number of teammates.
- The orchestrator is the only one that commits.

### The report

The reporter follows the caller's procedure. It reports each finding with its
severity, on the caller's scale, and its evidence: a file and line, or an
artifact section.

### The finding triage

The orchestrator makes the reported findings its own. It may merge findings that
share one root cause and split a finding that mixes concerns, and each finding
it makes names the reported findings it comes from. It sends each finding, with
its reason, to one of four outcomes:

- fix it now;
- pass it on to a later review the caller named;
- defer it to a follow-up task;
- dismiss it.

It never changes a finding's severity, even when it judges the finding lower. It
may dismiss a finding below the floor that the subject plainly contradicts, with
its reason, without a refutation.

When a human follows the review, the orchestrator shows them the finding triage,
each finding with its destination and reason, before any refutation starts, and
applies their changes. When none does, it records each decision and its reason
as an assumption.

### The severity floor

A finding at or above the caller's floor is sent only to fix. It leaves the
review unfixed only when the refutation shows that it does not hold.

The caller may name the findings that go to a later review whatever their
severity. The orchestrator follows it: such a finding goes to that later review,
and the floor holds for every other finding.

### The refutation and the reproduction

Teammates try to refute each finding sent to fix or to defer. A finding passed on
or dismissed is not refuted.

A finding survives only with its reproduction: a test that fails because of it,
when a test can show it, or else the exact text it contradicts or misses, beside
the place that does so. A finding with no reproduction does not survive, and the
record says why it does not hold.

Once the record holds a reproduction test's path and its text, the orchestrator
removes the test from the working tree, so no finding's failing test is in the
tree while another finding is fixed, checked, committed or pushed: in a
repository whose pre-push hook runs its tests, a failing test left behind would
stop the push of every other fix. A test of a finding left unfixed,
because it was refuted or deferred, never comes back and never reaches a commit.

### The fix and the fix check

A teammate fixes each surviving finding sent to fix. It never changes the
finding's reproduction test: the test stays with the fix as a regression test
and is committed with it. Before the fixer starts, the orchestrator puts that
test back in the working tree from the record.

The fixes run one at a time: a fix, its fix checks and the commit of an accepted
fix end before the next fixer starts, so each fix check judges a tree that holds
no other fix.

Teammates other than the fixer then judge the fix. It is accepted only when:

- its reproduction no longer holds;
- its reproduction test, when it has one, fails without the fix and passes with
  it;
- the fix does no more than its finding asks.

The orchestrator commits each accepted fix. A fix gets at most two fix checks: a
fix rejected by the first goes back to the fix with the reasons. A fix rejected
by the second blocks the review when no human follows it, and goes to the human
otherwise. Either way, the orchestrator names the finding and the rejections.

### Follow-up tasks

A deferred finding that survives the refutation becomes a proposed follow-up
task in the record, with a title, its reason, the finding it comes from and its
reproduction. Whether a follow-up task is created, and where, is the caller's to decide. The
verification stage decides it by autonomy (see
[Follow-up tasks](#follow-up-tasks)).

### The record of the findings

The orchestrator keeps the record where the caller says. It holds every reported
finding with its severity, its destination and reason, the refutation's outcome
and its reproduction and, for a fixed one, the fix's commit and its fix check
verdicts. What the caller writes for a person or the next agent is built from
the record.

## The review team

The review team is several reviewers, each judging a change from its own angle.
Their findings and doubts are pooled into one report of a fixed shape, without
being judged. It ships as a skill of this plugin, `autonomous:review-team`, so a
person can run it by hand in any repository, and a stage can follow it for the
report of a code review.

The skill applies only when it is asked for by name, or when a stage or another
skill says to follow it. Its description never claims a request to review a pull
request, a change or code in general. Two eval cases cover this: in
`plugins/autonomous/evals/review-team-named` a session is asked for the review
team by name and the skill fires, and in
`plugins/autonomous/evals/review-team-negative` a session is asked to review a
pull request and it does not.

A tool of the plugin, `src/review-team/cli.ts`, does everything code can do:
it plans the team, runs the reviewers that are command line tools and collects
the report. The session starts the reviewers that are Claude teammates, waits
for all of them and summarises the report. It has three commands:

```bash
bun plugins/autonomous/src/review-team/cli.ts plan [--base <ref>] [--tier <S|M|L> --reason <text>] [--dir <dir>]
bun plugins/autonomous/src/review-team/cli.ts run <id> --dir <dir>
bun plugins/autonomous/src/review-team/cli.ts collect --dir <dir>
```

It exits 0 when it is done, 1 on an error and 2 when it refuses a request.
`run <id>` refuses to start when `HEAD` moved since the plan and writes no
reviewer file, so `collect` reports that reviewer as not having written its
output.

### The subject

The subject is the current branch's committed changes: the diff from the merge
base of `HEAD` with a base ref, to `HEAD`. The base is the one `--base` gives or,
without it, the base of the branch's open pull request or, when there is none,
the repository's default branch. Uncommitted changes are left out of the review.
The plan records that the tree was dirty, and the summary says so.

### The reviewers

| Reviewer          | Angle                                      | Engine                                    |
| ----------------- | ------------------------------------------ | ----------------------------------------- |
| `walkthrough`     | comprehension                              | a Claude teammate                         |
| `code-review`     | correctness                                | Claude Code's built-in `/code-review`     |
| `codex`           | correctness                                | the Codex CLI, another model family       |
| `coderabbit`      | what the CodeRabbit bot would say, earlier | the CodeRabbit CLI                        |
| `fallow-review`   | structure                                  | the `fallow:fallow-review` skill          |
| `tests-lens`      | tests and silent failures                  | a Claude teammate                         |
| `security-review` | security                                   | Claude Code's built-in `/security-review` |

`fallow-review` applies only to TypeScript and JavaScript repositories, and the
shipped team lists it in no tier: it runs when a configuration lists it. The
Codex CLI runs a review of the subject. The `code-review` reviewer is skipped as
shadowed while a user or project skill named `code-review` is installed, and so
is `security-review` while one named `security-review` is.

### The tiers

Code measures the subject's diff with `git diff --numstat`, counting added and
deleted lines and changed files. It sets the review tier: `S` when the diff
changes at most 150 lines and 5 files, else `M` when it changes at most 600
lines and 20 files, else `L`. Lockfiles (`bun.lock`, `bun.lockb`,
`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `Cargo.lock`, `mise.lock`)
and `openspec/changes/**` are left out of both counts. A binary file counts as
one file and no lines. The thresholds come from the configuration.

A caller can raise the tier with `--tier`, which needs a `--reason`. A request
for a tier below the measured one is refused with exit 2 and nothing runs. The
plan and the report record the measured tier, the tier used and the reason.

Each tier takes the reviewers the configuration lists. The shipped team, as the
calibration set it, is:

| Tier | Reviewers                                                                     |
| ---- | ----------------------------------------------------------------------------- |
| `S`  | `walkthrough`, `code-review` at `medium`, `codex` at `medium` effort          |
| `M`  | `S`'s, plus `coderabbit`, with `code-review` at `high`                        |
| `L`  | `M`'s, plus `tests-lens`, with `code-review` at `xhigh` and `codex` at `high` |

Every teammate of the shipped table names its model and effort: `walkthrough`
`opus` at `medium`, and `code-review` and `tests-lens` `opus` at `high`. The plan
records them in the reviewer's engine, and the skill starts the teammate with
them. The shipped team names no Codex model.

### The security trigger

`security-review` joins the team at any tier when a changed path, or an added
line, matches one of the configured security patterns. Its model and effort come
from `review.security`, shipped as `opus` at `high`. The report names the
patterns that matched and where.

### Reviewers that cannot run

A reviewer is skipped, and never fails the review, when it cannot run. The
causes are:

- a missing tool, or a missing login;
- a rate limit;
- a skill that shadows a built-in of the same name;
- a repository it does not apply to, such as `fallow-review` without a
  `package.json`;
- a timeout, or a non-zero exit of a command line reviewer;
- output that fails the finding schema, in which case none of its findings
  reach the report.

The report names every skipped reviewer and its reason. A skipped reviewer is
not replaced. A Codex entry that names a path outside the repository, or a path
holding a backslash, which a finding's path cannot hold, is dropped alone and
named under Codex in the report; any other unreadable Codex output still skips
Codex.

`walkthrough` and `tests-lens` are required: they need only Claude and the
plugin, so they run whenever their tier calls for them. When a required
reviewer fails, for example because its teammate ends without writing its file,
the report records an error naming it instead of producing a partial report
silently. A built-in reviewer is not required.

### Findings, severities and doubts

Every finding follows `autonomous.finding.v1`: an id, its kind, its reviewer,
its engine, a one-line title, a statement, its location (a line range, a file or
the whole change), its evidence, its Conventional Comments label (`issue` or
`suggestion`), its native severity and its severity, and optionally a suggested
fix. Each reviewer's output is validated when the report is collected.

Code sets the severity from the reviewer's native one, through a fixed table
onto `CRITICAL`, `WARNING` and `SUGGESTION`. Nothing re-rates it. `walkthrough`
and `tests-lens` report on that scale directly.

| Reviewer          | `CRITICAL`  | `WARNING`      | `SUGGESTION`                       |
| ----------------- | ----------- | -------------- | ---------------------------------- |
| `code-review`     | `important` | `pre_existing` | `nit`                              |
| `codex`           | `P0`, `P1`  | `P2`           | `P3`                               |
| `coderabbit`      | `critical`  | `major`        | `minor`, `trivial`, `info`, `none` |
| `security-review` | `High`      | `Medium`       | `Low`                              |
| `fallow-review`   | `block`     | `address`      | `consider`, `fyi`                  |

A native severity a table does not list fails the validation, and the reviewer
is skipped with that reason.

What a reviewer cannot judge without knowing the intent is a doubt: kind
`doubt`, the label `question`, a location and a statement, and no severity. The
report lists doubts apart from findings.

### Exact duplicates

Findings located on lines with the same file, the same side, the same line range
and the same title, compared case-insensitively and ignoring whitespace, are
grouped into one entry that names every reviewer that reported it. Findings that
differ in any of these stay separate, and so do findings located on a file or on
the whole change. Merging by root cause is the finding triage's work.

### The walkthrough guide

`walkthrough` drafts the change's walkthrough as a Plannotator guide: a title,
an intent and sections that place every changed file. `collect` validates the
guide against the diff's patch. When Plannotator is not available or the guide
fails validation, the report records that no guide exists and why. The
walkthrough's findings and doubts count either way.

### The report

The report directory is the one `--dir` names or, without it, a new directory
outside the repository. A directory that already holds a review's `plan.json`
is cleaned first: the plan removes that review's generated files (`briefs/`,
`reviewers/`, `raw/`, the `walkthrough.*` files and `report.*`) and keeps
anything else, so no earlier file passes for this run's output. A directory that
holds any of those names but no valid `plan.json` is refused, untouched: empty
it or name another. A directory inside the repository is left out of every
tree check, so the files the review writes there never count as a change. The
plan also fingerprints the contents of the working tree, and `collect` compares
it: editing a file that was already modified or untracked at plan time is
reported as a change. `report.json` and `report.md` hide the home and temp
directories in every text, findings and doubts included. The directory
holds:

- `plan.json`, the plan: the subject, the tiers, the team and the skipped
  reviewers;
- `briefs/`, a filled brief for each teammate;
- `reviewers/<id>.json`, each reviewer's findings;
- `raw/`, each command line reviewer's version, output and errors, for
  diagnosis;
- `walkthrough.json`, `walkthrough.patch` and `walkthrough.html`, the guide, the
  patch it was validated against and the page validation leaves;
- `report.json`, which follows `autonomous.review-report.v1`: the subject, the
  measured and used tiers, every reviewer with its outcome and reason, the
  engine and duration of each reviewer the plan put in the team, the findings,
  the doubts and the guide;
- `report.md`, a short summary for a person.

By hand, the session also summarises the report in the chat: the tier, who ran
and who was skipped, the findings by severity and the doubts.

### It only reports

The review team never changes a file of the subject, triages a finding, merges
findings by root cause, refutes one, fixes one, or posts anything to a pull
request or a tracker. Those are the work of the
[adversarial review](#the-adversarial-review)'s finding triage, after the report.

### Configuration

The optional `review` block of the configuration file sets the thresholds, the
reviewers of each tier with their model, effort and level, and the security
patterns. See [Optional blocks](#optional-blocks).

## Discard mode

```text
/autonomous:run --apply --discard <attempt-id|source:id> [--release-workspace] [--json]
```

Discard mode discards an attempt and exits. It runs no step. It needs
`--apply` and only combines with `--json` and `--release-workspace`. Quote the
value when a GitHub id contains a `#`.

`--discard` names an attempt by its id, `<source>:<task>:<stage>:<n>`, or a
task as `<source>:<task>`. A task resolves to its single attempt that is not
`completed`, `aborted` or `discarded`; when there is none or there are several,
nothing changes and the report lists the attempt ids found. An attempt that is
already `discarded`, `aborted` or `completed` without a pending cleanup, or that
does not exist, is reported and nothing changes: only an attempt that still
holds the task can be discarded, so a closed one never removes a `taken` that a
later attempt holds.

An open attempt on [another host](#attempts-on-a-host) is discarded by that
host, in the order below, `--release-workspace` included. The report is the
host's, with a `host: <label>` line after its first line, or a `host` field with
`--json`, and the attempt's slot is free. When the host does not answer, is busy
or fails, the loop still counts the attempt as open, and the run exits 3 with
the reason. When the host may have discarded it all the same, because its answer
was lost, the report says so and `removed: not known`, which is `null` in
`--json`. The loop's next iteration settles it. When the attempt's id is known,
the reason also gives the command that repeats the discard by that id: by the
task, it could discard a newer attempt.
An attempt here and one on a host that both match are several: nothing changes,
and the reason names each with its place.
Nothing changes either, and the reason names the host, when this machine has no
record of the id and it is of an attempt that ended on a host, or of a task and
stage whose launch on a host has no answer yet.

It does these, in this order, and stops at the first failure:

1. Removes the attempt's session, when it has one and it still exists, through
   the manager recorded in the attempt, whichever one the file selects. For a
   `pending` attempt whose launch may have created a session without recording
   it, it first asks that manager for the session.
2. Removes `taken` from the task, read back to confirm (see
   [The `taken` label](#the-taken-label)).
3. Marks the attempt `discarded`, keeping its directory.
4. With `--release-workspace`, releases the worktree. The branch is kept.
5. Publishes a short [logbook entry](#the-logbook), when the branch has an open
   pull request and the attempt has no `logbook.json`.

The entry is written entirely by code: the marker of the attempt's logbook
entry, the heading `### <emoji> <stage> · attempt <n> · discarded` and the time
of the discard, as `Discarded at YYYY-MM-DD HH:MM UTC.`. It carries the same marker as any other entry, so a discarded
attempt never has two. A branch with no pull request gets no entry. A failure to
find the pull request or to publish the entry is a note in the report
(`notes`, always present in the JSON, `[]` by default; the text report prints a
`notes:` block only when there is one) and never fails the
discard: the outcome stays `advance`.

Without `--release-workspace` the worktree is kept, so the next attempt of that
task reuses it. A failure stops the run with exit 3 and names the error. What
was already removed stays removed and is reported: when the session cannot be
removed, or the manager cannot look for an unrecorded one or finds several,
nothing changes and `taken` stays; when `taken` cannot be removed
after the session was, the reason says so.

With `--json` the report is one document identified by
`schema: "autonomous.discard.v1"`:

```json
{
    "schema": "autonomous.discard.v1",
    "startedAt": "2026-10-17T10:00:00.000Z",
    "outcome": "advance",
    "attempt": "linear:DOT-109:test:1",
    "task": { "source": "linear", "id": "DOT-109" },
    "found": [],
    "removed": { "session": true, "taken": true, "workspace": false },
    "reasons": [
        "session 336c83018fca4d13 removed",
        "taken removed from linear:DOT-109",
        "attempt linear:DOT-109:test:1 discarded"
    ]
}
```

`outcome` is `advance` when the attempt was discarded and `not-evaluable`
otherwise. `attempt` and `task` are `null` when nothing was resolved; `found`
holds the attempt ids a task reference matched when it resolved to none or to
several; `removed` says which of the session, `taken` and worktree were
removed, and is `null` when another host's answer was lost; `reasons` says what
was done or why it stopped. When the configuration
cannot be loaded, the error is printed on stderr and, with `--json`, the
document also holds `config: { path, error }` and removes nothing. Without
`--json` the text report holds the same information:

```text
autonomous discard — started 2026-10-17T10:00:00.000Z
outcome: advance
attempt: linear:DOT-109:test:1
task: linear:DOT-109
removed: session yes, taken yes, workspace no
reasons:
  session 336c83018fca4d13 removed
  taken removed from linear:DOT-109
  attempt linear:DOT-109:test:1 discarded
```

When another run holds the [run lock](#the-run-lock), the discard waits for it,
up to 5 minutes. When it is still held then, nothing changes: the report is
`not-evaluable` with the lock's error as its only reason.

The exit code is 0 for `advance` and 3 otherwise.

## Sessions and workspaces

Sessions and workspaces sit behind two contracts. The workspace contract has one
implementation; the session contract has two, Rex and Agent of Empires (see
[Session managers](#session-managers)). Replacing one touches one module and its
tests, not the steps or the stages.

**`SessionManager`.** It creates a session and starts it, as two separate
operations: in Rex, `create` already starts the agent, and `start` confirms the
terminal and waits for it. It also observes a session (reduced to `open`,
`exited` or `gone`, with whether it needs a person and whether it is busy),
finds the sessions that are candidates for a `pending` attempt (only to recover
it), names the group the session goes to, captures the session's last lines,
and removes it permanently with the worktree kept. A session is identified by
the id its manager gives it, confirmed by reading the session back; the title
never identifies one. The tool is `claude` or `codex`; any other
`sessions.tool` is rejected by the configuration. In AoE, `aoe add` runs with
`--trust-hooks`: it trusts the workspace's hooks and project MCP servers, so it
never stops at AoE's trust prompt. Rex has its own arrangement (see [Trust of
the workspace](#trust-of-the-workspace)). Either way the session runs without
the permission bypass.

**`WorkspaceManager`.** It prepares a worktree for a repository and a branch,
and says whether it created it, and it releases one. worktrunk, through `wt`, is
the one implementation. When the branch already has a worktree, it is reused;
otherwise the branch is created from the repository's default branch. The
worktree is reused whatever directory the run starts from, the task's own
worktree included. Releasing removes the worktree and keeps the branch. The
runner does not wait for the background hooks of `wt`, such as a dependency
install, so a stage that needs dependencies says so in its prompt.

**The title.** A managed session is titled
`🦾|<autonomy><stage> <name> (<task id>)`. 🦾 marks a managed session
launched from this machine. One that a loop on another machine launched here has 📡
instead, as in `📡|🌴🧪 Stage sessions (DOT-109)`.
`<autonomy>` is the emoji of the task's autonomy at launch: 🌴 for `AFK`, 🙋 for
`HITL`, ❔ for a task with no autonomy label. A grill-me task with a provisional
label shows that label's emoji. These emojis are fixed, with no configuration.
`<stage>` is the stage's emoji, with no space before it. The name is at most four English words that
an LLM infers from the task's title, description and labels, treated as
untrusted data. It uses `naming.model` and `naming.effort`, through the same
`claude -p` helper as the judgement and the comparison, with a 10 s limit per
call. After an invalid answer the LLM is asked once more, with the rejected
answer and its error. A failed call or a timeout is not retried. The first words
of the task title are used when the call fails or times out, or when the second
answer is also invalid. The report says which of the three paths the name took.

**The group.** The session gets the project's group, as its manager places it
(see [Placement](#placement)). Names compare case-insensitively with
`/`, `_` and `-` read as spaces.

**The branch.** `feature/<task id>-<slug>`, where the slug is the task title
lower-cased, with runs of other characters collapsed to `-` and cut to 40
characters. In a GitHub id the `/` and `#` become `-`. A task has one branch,
and its worktree is reused across attempts and stages.

**The repository.** It is inferred from the task against the git repositories
directly under `workspace.root`. The signals are, by source:

| Source | Signal                                                         |
| ------ | -------------------------------------------------------------- |
| GitHub | The repository name in the task id (`name` in `owner/name#12`) |
| Linear | The project name, read by the Linear reader; none when unset   |
| Beads  | Every label that is not a contract label                       |

Names compare as for the group. Exactly one repository must match: with none or
several, the task is not launched and the reason lists the signals and the
matches. The report says which signal matched.

**What the runner never does.**

- It never trashes a session. In AoE it removes it with `aoe remove --purge`,
  because AoE's trash keeps a removed session listed as `error`; in Rex it
  closes the session's tab and never a Rex session. The agent's conversation id
  and a capture are saved first, and the conversation itself stays where the
  agent keeps it.
- It never removes a worktree except on `--discard --release-workspace` and after a
  merge (see [The workspace after a merge](#the-workspace-after-a-merge)), never
  asks a session manager to delete one, and never deletes a branch.
- It never creates a session with a permission bypass: there is no `--yolo`,
  whatever the tool.
- It never touches a session whose id is not recorded in an attempt.

### Session managers

Rex and Agent of Empires (AoE) sit behind the one `SessionManager` contract.
Nothing outside the session modules branches on the manager's name.

**Selection.** A launch uses the manager the run selects: the
`--session-manager` flag, else `sessions.manager` of the user's file, else the
shipped default, `rex`. Any other value of the setting is rejected by the
configuration with its path; any other value of the flag is a usage error. A
run without either reports `sessions.manager` among the keys that took a
default.

**An attempt stays with its manager.** The record holds the manager that
launched the attempt, written before the session is created. Recovering,
starting, observing, capturing and removing that session, in `reconcile` and in
`--discard`, use the record's manager, whichever one the run selects. A run can
therefore follow attempts of both. The flag changes nothing for the attempts
already open.

**No fallback.** When the selected manager cannot be reached, `launch` creates
no session, in that manager or in the other: the step is `not-evaluable` and
names the command that failed. In `reconcile`, an unreachable manager is an
error of the attempts recorded in it only.

#### Placement

Each manager decides the group of a session from the repository directory's
name. It uses the existing group that matches, or else a new one named with the
directory's name in sentence case (`daily-agentic-task-force` becomes
`Daily agentic task force`). Without `--apply` nothing is created, and the
report shows the group that would be used or created.

- AoE: the one existing group whose last segment matches. With none, or more
  than one, the sentence-case name, which AoE creates with the session.
- Rex: the first Rex session whose label matches, in Rex's own order. With
  none, a Rex session with the sentence-case label is created.

#### A managed session in Rex

A managed session is one tab that holds one terminal, in the Rex session of the
task's project, titled with the session title and identified by the terminal's
id. The tab opens without taking the focus. It stays after the agent exits,
with its screen available for capture, until the runner removes it. Removing it
closes that tab only and never a Rex session. A tab the person moves to another
Rex session is still followed by its terminal's id.

The terminal's label is the attempt's id, which is how a `pending` attempt is
recovered, and the creation carries the attempt id as its idempotency key, so a
repeated creation after a timeout leaves one tab.

#### The state in Rex

| Rex                                                 | State    | Needs a person               | Busy                                               |
| --------------------------------------------------- | -------- | ---------------------------- | -------------------------------------------------- |
| the terminal no longer exists                       | `gone`   | no                           | no                                                 |
| the agent exited, or the terminal no longer runs it | `exited` | no                           | no                                                 |
| otherwise                                           | `open`   | when any status is `blocked` | when any status is `working`, or none was reported |

Of the statuses an agent reports, `idle`, `done`, `error` and an unknown one
leave an open session neither needing a person nor busy. After a Rex server
restart the agent's tab comes back in the same terminal and conversation, so it
is `open` under the same id. An agent started through `sessions.binary` resumes
as the plain tool, and a terminal that comes back as a plain shell reads
`exited`. Codex reports `blocked` while it waits for an approval.

#### Trust of the workspace

AoE trusts the workspace with `--trust-hooks`. With Rex, for Claude Code the
runner adds `--settings '{"enableAllProjectMcpServers":true}'` in front of the
stage's arguments, so the project's MCP servers are not asked about. It is never
the permission bypass, and the runner never writes `~/.claude.json`.

Claude Code must already trust the workspace root. A new worktree under a
trusted folder inherits the trust. On a machine where the root is not trusted,
Claude Code asks about the folder, no argument avoids it, and while it waits it
reports no status, so the session reads as busy.

Under a trusted root, Claude Code can still ask once about a repository, the first
time a session opens in it. That session reads as blocked and needs a person. Open
Claude Code once in each repository to answer beforehand.

#### The Rex hook

Run `rex skill setup` once. Its hook makes Claude Code report its resume record,
which the runner reads as the agent's conversation id, and lets Rex resume the
agent after a server restart.

#### Open AoE attempts

Attempts opened in AoE are still followed through AoE after the default
changes to Rex. Keep `aoe` installed until they are finalised or discarded; with
it gone, each reconcile reports the failed command for them and leaves them as
they are. `"manager": "aoe"` under `sessions`, or `--session-manager aoe`, keeps
the old behaviour for new launches. Attempts opened in Rex stay in Rex.

The change of default ships as a minor release, with the update hold
`rex-session-manager` (see [Update holds](#update-holds)). Its reason reads:
"New sessions open in Rex instead of Agent of Empires: have rex installed with its server running and Claude Code trusting workspace.root, or, to keep Agent of Empires, stop every loop, set sessions.manager to aoe, then start each loop again with its flags and accept". The loop
does not move to the release until a person accepts the hold on that machine. A
version from before this release does not know `sessions.manager` and rejects a
configuration that sets it, and a held loop still runs that version: stop every
loop, task loops included, before setting the key, then start each again with
`/autonomous:loop --apply`, adding `--task <source>:<id>` for a task loop and the
flags it was started with (its `loop.args.json` records them); the first start
asks the hold.

## The quota gate

Third in the run, after `reconcile` and `capacity`, so a stage that completed is
recorded even when the gate says to wait. For the [active account](#the-active-account) the gate reads OpenUsage and evaluates the `session`
and `weekly` windows: used amount, limit, window length, reset time, and the
usage projected to the end of the window as OpenUsage's `Pace.evaluate`
computes it. Other resources, such as `fable`, are listed but not evaluated; a
balance, such as `rateLimitResets`, is listed with its available amount.
They must still be well-formed, because validation covers the whole OpenUsage
document, including accounts that are not evaluated.

The gate runs `openusage claude`, which prints every Claude account as one
`openusage.limits.v2` document. An account is keyed by its id, such as
`claude@1a2b3c4d`; the bare `claude` is a provider kind, not an account. An
account OpenUsage has not fetched yet is left out. When an account's refreshes fail, OpenUsage keeps its last
values and marks them stale once they expire, 10 minutes after they were
fetched. That account is then `not-evaluable`; the other accounts are
unaffected.

Any non-zero exit is `not-evaluable`, with stderr and the exit code as the
reason, and its output is not read. OpenUsage 0.8.0 exits 2 when no Claude
account is set up and 4 when none has been fetched yet.

The decision, in order of precedence:

1. **wait** when either window, with fresh, complete and valid data, has
   `used ≥ limit` and a reset time still ahead;
2. **not-evaluable** when the account is stale, a window is missing,
   incomplete or invalid, or an exhausted window's reset time has already
   passed (OpenUsage refreshes on its own schedule; to refresh sooner, refresh
   the account in the app);
3. **advance** otherwise.

Projection is reported but never blocks. Missing or stale data is never read as
available capacity.

In an iteration with [hosts](#dispatch) listed, the step also weighs the gate of
each host, for the account that host is logged in as. When this machine's account
does not advance and a host's does, the step is `advance`, and the iteration can
launch only on such a host. When none advances, the step has this machine's outcome
and reasons, then each host's. A run outside the loop reads only its own machine.

### The active account

The gate evaluates the active account: the Claude account that Claude Code is
logged in as when the gate runs. It reads the login with `claude auth status`
and matches it to OpenUsage's accounts by email address, which OpenUsage carries
in the account's display name. The run never chooses an account, never switches
the login and never uses another account of this machine when the active one is
exhausted: it waits
([ADR 0006](docs/adr/0006-the-run-follows-the-active-account.md)). An iteration
with hosts listed can still launch on [another host](#dispatch), with the account
that host is logged in as.

The gate is `not-evaluable` when Claude Code reports no login, when its login
has no email address, when `claude auth status` cannot be read, or when
OpenUsage reports no account, or more than one, with that email address.

The account line of the report starts with the email address:

```text
  account   ana@example.com — claude@1a2b3c4d · Claude · ana@example.com · Pro
```

When the outcome is `wait`, the report also lists the other accounts that have
capacity. It is information only, and the run does not act on it:

```text
  capacity elsewhere (Claude Code is not logged in as these):
    - luis@example.com
```

To run on another account, switch the Claude Code login to it before the run.

`--account` was removed. Passing it is a usage error (exit 1) with the message
`--account is no longer accepted: the run evaluates the account Claude Code is
logged in as`.

## Read-backs and tracker lag

The runner trusts a tracker write only after it reads the task again. A tracker
can serve a read that lags a write it has acknowledged: in the DOT-121 grill,
Linear acknowledged the `proposal` label and its reads still lacked it 8.4 s
later. A read-back therefore does not fail on the first read that lacks the
write.

A read-back that does not show the write yet is read again after 1, 2, 4, 8 and
15 s: six reads over 30 s. Only a read that shows the write counts. A read-back
that settles at once never waits. A read whose tracker command fails is not
repeated, and its failure is reported as before. The 30 s is a bound chosen at
about 3.5 times the longest lag seen, not a limit the tracker states.

Each read-back says what shows the write:

| Read-back                                        | It shows the write when                     |
| ------------------------------------------------ | ------------------------------------------- |
| The transition, after its additions and removals | The task's labels equal the expected set    |
| `taken`, added or removed                        | The labels do not contradict the write      |
| `by-autonomous`, added by the launch             | The label is present                        |
| Label triage's writes, in the step and answers   | Every expected label is present             |
| Persist mode's description                       | Its text equals the text written            |
| Persist mode's comment                           | The first line of one comment is the header |

A read-back that still does not show the write after the sixth read fails as a
mismatch always did, and its message adds `(read 6 times over 30 s)`, before
any trailing hint. The messages are in
[The transition answer](#the-transition-answer),
[The `taken` label](#the-taken-label),
[Applying an answer](#applying-an-answer) and
[What it writes](#what-it-writes).

Three reads stay single, because they confirm nothing the runner wrote: the
read before `taken` is removed, which decides whether there is anything to
remove; the listing in persist mode that decides whether its comment is posted;
and the reads that only report the task's labels after a failed write.

## Tiering: code → Jev → LLM

Every part of every step is placed in the earliest tier that can do it
reliably:

1. **Code** — anything fully deterministic.
2. **Jev** (TypeSafe AI) — narrow, typed judgements that fit a
   schema-constrained answer: a choice, a classification, an evaluation.
   Control flow stays in code.
3. **LLM** — open-ended reasoning or text.

This buys determinism, reliability and a lower token cost. Every part of the
quota gate, and every step's report rendering, is code. `label-triage`'s
tiering:

| Part                                               | Tier |
| -------------------------------------------------- | ---- |
| read and validate the three sources                | code |
| detect missing groups and conflicts                | code |
| scope and autonomy by rule (evidence)              | code |
| the stage from the autonomy, by rule               | code |
| autonomy (and scope without evidence) by judgement | llm  |
| threshold, validity, ordering, cap                 | code |
| writes, label check and read-back                  | code |
| marking and unmarking, the completeness check      | code |
| report                                             | code |
| questions: selection, order, text, options         | code |
| answers: validation, writes and read-back          | code |

The judgement (`claude -p`) is the step's only LLM work, and the only part
expected to move: it is meant to be replaced by Jev (TypeSafe AI) once that
work lands, without touching the contract or threshold. In the report only
the tier changes: judged tasks and the step itself record `llm` today, and
the swap must change that too. An applied answer is written with tier
`human`, which no report renders: a human decided it, not a rule or the
judgement.

The `reconcile` and `launch` steps' tiering:

| Part                                                                           | Tier                      |
| ------------------------------------------------------------------------------ | ------------------------- |
| records, lock, recovery, observation, proofs, finalisation, retention, cleanup | code                      |
| preconditions, inference, branch, workspace, `taken`, creation, start          | code                      |
| session name                                                                   | llm, with a code fallback |
| session advice                                                                 | llm, with a code fallback |
| discard                                                                        | code                      |

The `select` step's tiering:

| Part                                                             | Tier |
| ---------------------------------------------------------------- | ---- |
| machine scope, reading, exclusions, next stage, single candidate | code |
| comparing two or more candidates                                 | llm  |
| validating the choice, the scope rule, the outcome, the report   | code |

The handoff's tiering:

| Part                                                  | Tier |
| ----------------------------------------------------- | ---- |
| selecting, ordering and wording questions and options | code |
| cap, emission conditions, text-mode line              | code |
| asking the questions and mapping choices to values    | llm  |
| parsing, routing, validating and writing answers      | code |

The command's LLM work is relaying the script's output, asking the handoff's
questions and mapping the chosen options back to their values. Transition mode
is code throughout: reading the task, composing the question, and validating
and writing the answer, and the guards on leaving `implement` or `verify`. So is persist
mode: the checks, the splice, the writes, the read-backs and the receipt. The grill itself is the session's work.

## Versioning

Versions are driven by release-please from conventional commits scoped to this
plugin (`feat(autonomous): …`). A release bumps the version in
`.claude-plugin/plugin.json`, `package.json`, and this plugin's entry in the
root `.claude-plugin/marketplace.json`. Tags read `autonomous--v0.1.0`.
