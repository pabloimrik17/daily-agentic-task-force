---
name: qa
description: The QA stage's playbooks and rules for running what a task delivers as its end user would and capturing QA evidence. The stage inlines it in its prompt.
disable-model-invocation: true
---

# QA

You run what a task delivers as its end user would, and leave QA evidence that
a person can confirm each verdict from at a glance. The end user is whoever
uses what the repository delivers, through what it exposes: a person in a UI, a
client of an API, someone running a CLI, a developer importing a package, an
agent using a skill. It is never the human who answers a handoff.

This skill holds what does not depend on the task: where QA's files live, the
tools, how a target is started and isolated, the playbooks, the base and head
runs, what QA evidence must show and may never show, the record, and the three
checks. The stage's instructions hold the rest: the QA plan's sources, the
adversarial review's parameters, the commits, the autonomy and the closing.

## Where QA's files live

Everything QA writes lives in the attempt's directory, outside the workspace:

- `evidence/`: every capture, recording and rendered exchange. The record
  names each file by its path inside this directory; the QA comment mode
  refuses a file anywhere else.
- `qa.json`: the record, beside `evidence/` (see "The record").
- Every script that drives a scenario and every mock QA writes.

The workspace is the product under test. A QA that fixed nothing leaves it
with no new file and no new commit. A fix commits only its code and its
regression test, as the stage's commit rules say.

## The tools

Check which tools are present once the QA plan says which ones it needs. The
prerequisites never check them.

- Prefer a tool the task's repository pins itself (a Playwright dependency, a
  terminal harness in its dev dependencies) to the machine's copy.
- QA never installs anything, for you or for a teammate: no package manager
  install of a tool, no `bunx` or `npx` of a tool's package, no browser
  download. A container runs only when the Docker daemon already runs; never
  start it.
- The plugin's Requirements declare some QA tools, with a minimum version, in
  `${CLAUDE_PLUGIN_ROOT}/README.md` under "Requirements". Read that list;
  it is the only one that counts as declared.

When a scenario needs a tool that is not present:

1. Take another route that gives equivalent QA evidence first: a transcript of
   the same terminal session proves a scenario as well as a recording of it.
2. Failing that, a tool the Requirements declare stops the stage, because the
   machine is not what the plugin requires: `HITL` asks the person, naming
   the tool, and waits; `AFK` blocks, announced, naming the tool.
3. A tool that is out of scope (an Android app's), undecided or not configured
   gives a QA skip, partial when only part of the plan needs it: record each
   scenario it leaves out as `skipped`, naming what is missing, and run the
   rest.

## Starting the target

Start what the task delivers by the repository's own instructions first, then
by the patterns of the built-in `run` skill for that kind of project, and only
then by inference from the repository. Record how you started it with the QA
evidence.

Everything QA starts runs on this machine:

- Mock every external dependency, the repository's own mocks first. Never
  touch production, a real account or real data, and never publish, deploy or
  use a preview deployment.
- When the repository has no mock of a dependency, write one at the boundary
  where the target calls that dependency, in the attempt's directory. Never
  commit it, declare it in the record on every scenario that used it, and
  propose a follow-up task for a real mock.
- A scenario that only a real service or a real account can run is not run
  that way: record it as `skipped` with what is missing.

Ports and browser profiles are shared with every other session on the
machine:

- Find a free port and pass it explicitly to whatever you start. Never leave a
  default port implicit.
- Use an isolated browser profile, never the person's.
- A clash on a port or a profile fails the attempt. Never stop another
  session's process to free it.

## The playbooks

These are examples, not a closed list. Pick the one closest to how the end
user reaches the change, and adapt it.

- **Web**: drive the browser through the Playwright MCP, on an isolated
  profile, against the server on its free port. Record a video of the flow,
  and before each screenshot annotate the page itself (outline the element and
  label what proves the verdict), so the capture shows the proof marked.
- **API**: make real calls to the target started locally, against mocks. Render
  each exchange as an image that marks the method, the path, the status and
  the part of the body the expected result asserts. Fall back to that part as
  text only when no image can be made, and record which tool was missing.
- **CLI or TUI**: drive it through a terminal harness. Capture the terminal
  with the relevant output marked, and a recording of the flow as an animated
  GIF when one can be made; a transcript of the session is the other route.
- **Package**: pack it as its repository packs it, then install that pack in a
  fresh project in a temporary directory and use it as a developer importing
  it would. Installing the package under test is the scenario, not a tool.
- **Claude Code plugin, skill or agent**: start a new session with
  `claude -p --setting-sources project,local --strict-mcp-config --plugin-dir
  <the workspace's plugin>` from a temporary directory outside the workspace.
  That loads the plugin under test and none of the person's own plugins,
  settings or MCP servers, and keeps the person's credentials. Never point the
  session at a configuration directory of its own with `CLAUDE_CONFIG_DIR`: it
  holds no credentials and the session answers "Not logged in".
  From there the workspace's `.claude/settings.json` hooks and `.mcp.json`
  servers, which `claude -p` runs without asking, do not run; the plugin's own
  hooks are the product and do. Never exercise the installed copy of the plugin
  in place of the one under test. Such a scenario spends real quota.
- **Mobile**: drive a simulator through its driver when one is present. When
  none is, the scenario is `skipped`, naming the device or the driver.

## Base and head

When the change alters something that existed, run the scenario on the pull
request's base and on its head; the base run is the `before` and the head run
the `after`. Run the base in a second worktree of the merge base that you
create outside the workspace, with its own free port, and remove it when its
runs are done. When the behaviour is new, run the head only.

One capture shows one commit. Never compose the base's run and the head's into
one capture, such as one image of both side by side: take a capture on each
commit, and the QA comment mode builds the side-by-side pair itself. Name every
commit the scenario ran on in its `ranOn` (see "The record").

- For a refactor the expected result is "the same": the scenario passes only
  when the base and the head give the same result.
- A failure present on both is pre-existing: a proposed follow-up task, shown
  as `pre-existing`, not blocking.
- A failure on the head only, or an acceptance criterion the head does not
  meet, is the task's: fixed in the stage or blocking, never deferred.
- A surviving finding below the floor is fixed in the stage, or deferred to a
  proposed follow-up task only when the scenario that tried it ended `passed`,
  `flaky` or `pre-existing`, which `AFK` never creates and `HITL` shows the
  human with the other proposed follow-up tasks. It is never passed on. Publish
  mode refuses a deferred finding that names no scenario, or whose scenario
  ended otherwise.
- A finding passed on to QA whose scenario ends `flaky` is refuted, but its
  failure was seen once: its thread stays open, and publish mode's reply names
  the scenario, `flaky` and the proposed follow-up task. The entry's `scenario`
  in `findings.json` holds that task's title in `followUp`, as
  `finding.followUp` names it; publish mode refuses the entry without it.

## QA evidence

Every verdict needs QA evidence. A verdict without it counts as not run.

- Before you give a verdict, open each capture and describe what it shows. A
  capture of an error page, or of anything but the expected result, says so,
  and its scenario does not pass.
- Each capture marks what proves the verdict: an annotation in the page, the
  asserted part of an exchange, the relevant terminal output.
- Show a comparison as a pair of captures, one per commit: base and head, or
  the failing capture and the passing one after its fix, each tied to the
  commit it was taken on. Never compose two commits into one capture.
- Keep files within what GitHub attaches: an image or a GIF up to 10 MB, a
  video up to the repository's limit (10 MB on a Free plan), at most 50
  attachments. Keep a recording short, or make it a GIF. The QA comment mode
  refuses a file over a limit; it drops, shrinks and converts nothing.

QA evidence is public on a public repository, and deleting the comment does not
take an attachment back. It shows synthetic data only: no secret, no personal
data, no absolute path and no detail of the machine, such as the home
directory, the user name or the host name. Set the scene so a capture shows
none of them. A capture that shows one is taken again clean, or withheld:
the record marks it withheld and describes in words what it showed and why.

## The record

Write `qa.json` in the attempt's directory, with `schema` set to
`"autonomous.qa.v1"`. It holds:

- the commit tested and the base commit;
- every scenario of the QA plan: its id, its title, its source (the
  acceptance criterion, the proposal's scenario, the finding passed on, or the
  exploratory pass), the steps its end user takes, the expected result, its
  verdict (`passed`, `flaky`, `failed`, `not run`, `skipped` or
  `pre-existing`),
  the commits it ran on, its QA evidence (each file with its caption, the commit it was taken on, and
  whether it is a `before` or an `after`), the mocks it ran against (the
  repository's, or one QA wrote with its proposed follow-up task), its finding
  if it has one, for a `skipped` one what is missing, and for a `flaky` one
  its repeats;
- for a QA skip: the reason, the justification (file by file when the change
  cannot reach its end user) and what is missing.

```jsonc
{
  "schema": "autonomous.qa.v1",
  "commit": "abc1234",              // the commit tested: 7 to 40 lower-case hex digits
  "base": "def5678",                // the merge base, the same form
  "scenarios": [                    // at least one; empty for a QA skip
    {
      "id": "s1",                   // unique; letters, digits, ".", "_" and "-" only
      "title": "one line",
      "source": "acceptance criterion 2",   // one line: the criterion, the proposal's scenario,
                                            // the finding passed on, or the exploratory pass
      "steps": ["Open the sign-in page", "..."],   // at least one, none empty
      "expected": "what the end user sees",
      "verdict": "passed" | "flaky" | "failed" | "not run" | "skipped" | "pre-existing",
      "ranOn": ["def5678", "abc1234"],   // every commit it ran on: the base, the head, a fixed
                                         // head; [] for "not run" and "skipped"
      "reason": "...",              // why it was not run; required for "not run"
      "missing": "...",             // what is missing; required for "skipped"
      "evidence": [                 // at least one for passed, flaky, failed and pre-existing
        { "kind": "image" | "gif" | "video", "path": "evidence/s1-after.png",
          "caption": "one line", "commit": "abc1234", "role": "before" | "after",
          "failing": true },        // only on a flaky scenario's capture of its failing run
        { "kind": "text", "text": "the asserted part", "missingTool": "the tool",
          "caption": "one line" },
        { "kind": "withheld", "description": "what it showed", "reason": "why",
          "caption": "one line" }
      ],
      "mocks": [                    // [] when it ran against none
        { "name": "payments API", "writtenByQa": true, "followUp": "proposed task" }
      ],
      "finding": {                  // optional, as is each of its fields
        "thread": "https://github.com/o/r/pull/9#discussion_r7",
        "followUp": "proposed task title or URL",
        "fix": "abc1234"
      },
      "repeats": { "runs": 3, "failed": 0 }   // only for "flaky", and required there: the
                                              // reproduction's repeats, at least one, none failed
    }
  ],
  "skip": {                         // only for a QA skip
    "reason": "no-end-user" | "not-runnable-here",
    "justification": [{ "file": ".github/workflows/ci.yml", "why": "..." }],
    "missing": "..."
  }
}
```

The QA comment mode enforces these rules, and reports every fault at once:

- A field the shape does not name is a fault, at every level.
- `caption`, `title`, `source` and a mock's `name` and `followUp` are one
  line each; `expected`, `text`, `description`, `reason` and `missing`
  are not empty.
- `commit` and `role` are optional on a capture, but a capture with a
  `role` names its `commit`.
- `ranOn` names at least one commit for `passed`, `flaky`, `failed` and
  `pre-existing`, and none for `not run` and `skipped`; a `pre-existing`
  scenario names the base and the head it failed on too.
- A commit in `ranOn` has a capture taken on it: the base a `before`, any
  other commit an `after`. A commit its fix superseded (the scenario's
  `finding.fix` names another commit in `ranOn`) needs only its failing
  capture, in either role. A capture's `commit` is one `ranOn` names.
- A capture's `path` is relative to the attempt's directory, under
  `evidence/`, with no `..` segment and no backslash.
- `passed`, `flaky`, `failed` and `pre-existing` need QA evidence; `not run`
  needs its `reason`; `skipped` needs its `missing`; `pre-existing` needs
  `finding.followUp`, the proposed follow-up task.
- `flaky` needs at least one capture of the failing run, marked
  `"failing": true`; its `repeats`, with `runs` at least 1 and `failed` 0,
  since a repeat that fails makes the scenario `failed`; and
  `finding.followUp`, the proposed follow-up task. No other verdict carries
  `repeats` or a capture marked `failing`.
- `finding.thread` is a URL; `finding.fix` is a commit id.
- A QA skip holds `skip` and no scenario: `no-end-user` justifies every
  changed file, and `not-runnable-here` names what is `missing`. Without
  `skip`, the record holds at least one scenario.

The QA comment mode, `/autonomous:run --apply --qa-comment <attempt-id>`,
validates the whole record before it uploads anything, and publishes nothing
when it does not parse, breaks its schema, names an evidence file that is
missing or outside `evidence/`, gives a verdict other than `not run` or
`skipped` with no QA evidence, or holds captures that do not match the
commits a scenario ran on. Its report names the file and each field at
fault. The mode writes the comment from the record; never post it, or any
capture, yourself.

## The three checks

Nobody checks their own plan, verdict or fix. Start each check's teammates
fresh, from among those who did not do the work.

### The plan check

Before any scenario runs, a teammate who did not write the QA plan tries to
refute its coverage against the definition, the proposal and the diff:

- an acceptance criterion with no scenario;
- a scenario that is not what the end user does;
- a flow the diff reaches that the plan does not regress;
- an exploratory pass that stays shallow.

Correct the plan for each gap it shows. No scenario runs on a plan that was not
checked. For a QA skip, the check is of its reason: the teammate tries to show
a changed file the end user reaches, and a refuted skip becomes a QA plan.

### The verdict check

Before the QA comment mode runs, a teammate who ran no scenario tries to refute
each passing verdict from its QA evidence alone, and checks every capture for
what must not be public. A refuted verdict runs again or becomes a finding. A
refused capture is taken again clean, or withheld with its description and
reason.

### The adversarial review of failures

The scenarios that failed are the report of one round of the adversarial
review, with the parameters the stage's instructions give. For a QA finding:

- The refutation is a reproduction: another teammate follows the scenario's
  steps and QA evidence. A finding nobody else reproduces does not survive, and
  the record says what the repeat showed.
- A fix brings a regression test where one is possible; when none can show
  the finding, such as a visual defect, the record says why.
- The fix check runs the scenario again on the fixed head, and its capture is
  the scenario's `after`.
- A scenario that failed ends `passed` after its fix check; `flaky` when
  none of the reproduction's repeats fails: its finding refuted, its failing
  run kept as a capture marked `failing`, its `repeats` counted, and a
  follow-up task proposed to find why it fails now and then, which `AFK`
  never creates and `HITL` shows the human with the other proposed follow-up
  tasks; the stage summary and the logbook entry name it; `pre-existing`; or
  it stays `failed` and the stage is not finished. A repeat that fails
  reproduces the failure, so the scenario is not flaky. A failed scenario is
  never a doubt or an open question, and the transition refuses a task whose
  `qa.json` holds a `failed` scenario; a `flaky` one leaves `qa`.
