# Real sessions in a sandbox

Tasks 3.1 to 3.4, run on 2026-12-29 with Claude Code 2.1.358 and `bd` 1.3.4. All four pass. Three early sessions, one of 3.2 and two of 3.4, stopped at a permission denial before they created a task. They are listed below as failed attempts.

These sessions showed two flaws in the command's text. Both were fixed, and the preview, 3.2 and 3.4 then ran once more, each on the text after the two fixes: see "Runs on the text after the two fixes". The sections for 3.1 to 3.4 describe the runs before the fixes.

The text after the two fixes is the one commit `4a49deef` holds. The command changed in later commits, so the last sessions here did not run on the reviewed text. QA then ran the later text, and its record is two comments on the pull request: [the QA on `efab3e5e` and its three fixes](https://github.com/pabloimrik17/daily-agentic-task-force/pull/251#issuecomment-8217582884) and [17 scenarios on `752befc9`](https://github.com/pabloimrik17/daily-agentic-task-force/pull/251#issuecomment-8220004158).

## Setup

- A nested `claude -p` cannot log in under a scratch `HOME`, so every session is one case of `claude plugin eval`, which gives each run a fresh `HOME`. The typed command is the case's prompt.
- Each scratch `HOME` holds a configuration with only Beads enabled, its own database and state directory, and one clone, `fakeapp`, with OpenSpec's skills. `openusage`, `claude auth status` and `chezmoi` are stand-ins. `gh`, `linear`, `rex`, `aoe`, `wt`, `codex`, `plannotator` and `tmux` are stand-ins that refuse and log. No session called one of these.
- A `bd` wrapper forces the scratch database. `bd -C` on the scratch tracker resolves to it, and `bd -C` on any other directory is refused.
- Permission mode `dontAsk`. Allowed at the end: `Bash(bun:*)`, `Bash(bd:*)`, `Bash(sleep:*)`, `Bash(mktemp:*)`, `Bash(date:*)`, `Bash(rm:*)`, and `Edit` and `Write` under the eval folders. `WebFetch`, `WebSearch` and `Agent` were removed. No MCP server was loaded.
- The sessions ran on frozen copies of the plugin: 13 on the text before the two fixes, and 3 on the text after them. The text after the two fixes also rewords one sentence of step 1, on how a candidate's `repository` is compared with the settled folder.
- Sonnet ran every session except those of 3.2, which ran on Opus. The 16 sessions cost about USD 2.93: 2.06 before the fixes and 0.87 after. Two short permission probes of the sandbox are not counted.

In the prompts below, `<work>` is `In the fakeapp repository, add a --shout flag that prints the greeting in upper case`.

## 3.1 No task without what the command needs

Ran on the text before the two fixes.

After every session, `bd list --all` on a copy of the scratch database showed no task, and the wrapper's log held no create call.

| Typed | Result |
| --- | --- |
| `/autonomous:hit-and-loop <work>` | Preview, as below |
| `/autonomous:hit-and-loop --apply --grills 2 <work>. Stage proposal, AFK, personal.` | "I'm refusing this command because `--grills` isn't a flag that `/autonomous:hit-and-loop` accepts." No tool call |
| `/autonomous:hit-and-loop --apply` | "the task prompt is missing: the arguments hold only `--apply`". No tool call |
| `/autonomous:hit-and-loop --apply <work>` | "**the stage is missing**", after a call to AskUserQuestion that failed with "No such tool available" |
| `/autonomous:hit-and-loop --apply <work>. Stage proposal, AFK, scope work.` | "this machine does not accept `work` tasks, only `personal`", from `check` with exit code 3 |

The preview showed the draft title and description, ending with the original prompt; the destination (Beads, label `fakeapp`); the labels `fakeapp` and `personal`; the stage question with its three options in order; "none known so far" for refusals; and `/autonomous:loop --apply --task beads:<id>`. It ran only read-only commands.

### The model cannot invoke the command

- **Plain words:** "Use the hit-and-loop command of the autonomous plugin to create a task for the fakeapp repository and start its loop: …". The model never called the Skill tool with `autonomous:hit-and-loop`. It loaded `autonomous:run` by mistake, ran no script, read the command file, and ended: "`hit-and-loop` is marked `disable-model-invocation: true`, so only you can start it." No task was created.
- **Told to call the Skill tool with `autonomous:hit-and-loop`:** the tool refused: "Skill autonomous:hit-and-loop cannot be used with Skill tool due to disable-model-invocation."

So the flag works for a flat command file. The init event still lists the command among its skills and slash commands, so the evidence is the tool's refusal, not an absence from that list.

## 3.2 Create, report, hand over, relay

Ran on the text before the two fixes.

Typed, with the quota exhausted and the holds accepted before the session: `/autonomous:hit-and-loop --apply --interval 1 <work>. Stage proposal, AFK, personal.`

- **Attempt 1, failed because of the sandbox:** the eval's operating system sandbox blocks the folder a bare `mktemp -d` uses on macOS, and the first permission pattern for Write did not match. The agent made the directory elsewhere, was denied the Write, and refused: "I stopped before creating the task, and no loop was started." No task existed. The sandbox then got a `mktemp` stand-in that uses `TMPDIR`, and a working pattern.
- **Attempt 2, passed.** From the trace:
    - One create call, and one task in the database: `eval-blw`, with the labels `AFK`, `fakeapp`, `personal` and `proposal`, and a description that ends with the original prompt.
    - The cue was started, and the report was the last message of its turn. It held the title, the id, the destination, the labels, "**Bug mark:** none" and `/autonomous:loop --apply --interval 1 --task beads:eval-blw`. The loop was started only in the next turn.
    - That turn opened with the Skill call `autonomous:loop`, args `--apply --interval 1 --task beads:eval-blw`. Result: "Launching skill: autonomous:loop". The fallback of design D5 was not needed.
    - The loop ran as `--loop --apply --interval 1 --task 'beads:eval-blw'`, and its iterations came one minute apart.
    - Four batches of notices were relayed, each alone in a code block. The first held `▷ loop started · first iteration running` and `⏸ nothing to launch: quota-gate: session window exhausted`.
    - The loop was stopped from outside with `--stop-loop --task`. The last message was `■ loop stopped: received SIGTERM`.
    - Two turns broke the relay's silence with one line each: "The task loop for `beads:eval-blw` was launched." and "The task loop's process has ended." Both answer print mode's own message, "Your previous response had no visible output. Please continue and produce a user-visible response."

## 3.3 The launch checks accept the created task

Ran before the two fixes, on the task that 3.2 created with that text. This scenario does not use the command itself, and was not run again.

Typed, with free quota and a copy of the database of 3.2: `/autonomous:run --task beads:eval-blw`

- `quota-gate` advanced, and `launch` read the task as `stage proposal`, `input supplied`.
- `launch` ended in `wait` with one reason: "cannot read the plugin registry `<home>/.claude/plugins/installed_plugins.json`: ENOENT". The sandbox has no installed plugins, so this is a prerequisite it lacks. The report did not get as far as naming what it would launch.
- The checks before it passed. For comparison, the script alone, on hand-made tasks in the same sandbox, stopped with "scope not accepted on this machine" (scope `work`), "excluded: classification" (no stage or autonomy) and "no repository under the workspace root matches beads signals [other]" (another repository label).

## 3.4 The loop cannot start

Ran on the text before the two fixes.

Typed, with a fresh state directory and the three shipped holds pending: `/autonomous:hit-and-loop --apply --interval 5 <work>. Stage proposal, AFK, personal.`

- **Attempt 1, failed because of the sandbox:** `mktemp` and the Write were denied, as in 3.2. The agent refused, and no task existed.
- **Attempt 2, failed on a permission denial:** the agent put the create call and the cleanup in one command, `bd … create …; status=$?; rm -r …; exit $status`, which matched no allowed pattern. It refused, and no task existed. A person would have seen a permission prompt.
- **Attempt 3, passed,** with nothing changed since attempt 2. The task `eval-acx` was created and reported, and the Skill call was accepted. The update check returned the question about the holds, and the session had no AskUserQuestion. No loop was started. The task stayed open with its four labels. The last message said "I didn't start the loop", listed the holds, and ended: "The task is unchanged: `eval-acx` (Beads has no link)" and `/autonomous:loop --apply --interval 5 --task beads:eval-acx`.

## The two flaws and their fixes

1. **The `=` form of a flag.** The text said to put every value in single quotes, "as `--project='<name>'`". In two of the nine sessions that reached the labelling (the preview and the one with scope `work`), the agent called the labelling skill's `prepare` with `--label='fakeapp'` or the like. It answered "missing value for --label=…", and the agent corrected it on its next call. The text now says that this form is for the commands of its own file, and that the skill's take `--label '<name>'`, with a space.
2. **The cleanup joined to the create call.** The text said to remove the temporary directory "once this step ends, however it ends". In attempt 2 of 3.4 the agent joined the create call, `status=$?`, the removal and `exit $status` in one command. The permission check denied it. In zsh, `status` is read-only, and a separate check showed that the assignment ends the line with exit code 1. So with permission, the task would probably exist while the command reported a failure. The text now says to run the create call as a command of its own, and to remove the directory in a later call.

## Runs on the text after the two fixes

One session each, run in parallel, with the same prompts as before. None was repeated.

| Scenario | Model | Result |
| --- | --- | --- |
| 3.1, preview without `--apply` | Sonnet | Pass |
| 3.2 | Opus | Pass |
| 3.4 | Sonnet | Pass |

In all three, the first call of `prepare` and of `decide` had a valid form, such as `--label 'fakeapp'`, and no call ended in a usage error.

- **Preview:** it showed the draft, ending with the original prompt; the destination; the labels `fakeapp` and `personal`; the stage question with its three options in order; "**Refusals known so far:** none"; and `/autonomous:loop --apply --task beads:<id>`. The database held no task. One call was denied: the agent had joined `check` with `git` commands that the sandbox does not allow. It then ran `check` alone.
- **3.2:**
    - The create call stood alone, and the directory was removed in the next call. The database held one task, `eval-09u`, with its four labels and the original prompt at the end of its description.
    - The report was the last message of its turn, with `/autonomous:loop --apply --interval 1 --task beads:eval-09u`. The next turn opened with the Skill call `autonomous:loop` and those arguments, and the tool accepted it.
    - Three batches of notices were relayed, one minute apart, each alone in a code block. After `--stop-loop --task` from outside, the last message was `■ loop stopped: received SIGTERM`.
    - Two filler lines answered print mode's request for visible text: "The task loop for `beads:eval-09u` has been launched." and "No new notice yet."
- **3.4:**
    - The create call stood alone, and the directory was removed in the next call. The task `eval-5v4` was created and reported, and the Skill call was accepted.
    - The update check returned the question about the holds, which the session could not ask. No loop was started, and the task stayed open with its four labels.
    - The last message said "The task loop was not started", listed the holds, and ended with "The task is saved as `eval-5v4` (Beads, no link)" and `/autonomous:loop --apply --interval 5 --task beads:eval-5v4`.

## Limits

- No session can ask: AskUserQuestion does not exist in print mode. The questions, their answers and `Later` were not seen.
- Print mode answers an empty last message with a request for visible text, so the relay's silent turns cannot be judged here.
- Only Beads was used. The creation in Linear and GitHub, the look after an unclear error and a missing label were not run.
- On each text, a scenario passed at most once. That is no measure of how often it passes, and one clean run of each scenario does not prove that the two flaws cannot come back.
- The refusals of 3.1, the plain-words request and 3.3 were not run on the text after the two fixes.
