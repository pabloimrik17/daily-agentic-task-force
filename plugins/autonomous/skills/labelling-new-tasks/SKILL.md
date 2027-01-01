---
name: labelling-new-tasks
description: Use when about to create or file one or more new issues, tasks, tickets, or bugs in Linear, Beads, or GitHub, including through bd create, gh issue create, linear issue create, or a Linear MCP create.
allowed-tools: Bash(bun --config=/dev/null --env-file=/dev/null --tsconfig-override=/dev/null ${CLAUDE_PLUGIN_ROOT}/src/label-at-creation/cli.ts *)
---

# Label new tasks

For each task being created, keep its intended tracker, title, description,
parent, and other fields. Decide its contract labels before the create call.
This skill applies to task creation, not comments, edits, relabelling, closure,
or pull requests. When one request creates several tasks, run every step below
once per task, with its own `prepare` and `decide` calls, even when tasks look
alike or share labels.

1. Collect every label the task will carry: labels the user names and other
   planned ones. For `bd create --parent <id>` without
   `--no-inherit-labels`, read the parent's labels with `bd show <id>` and
   include them, except `by-autonomous`, which only a launch sets. Write each
   contract label in its exact spelling, `work`, `personal`, `AFK`, `HITL`,
   `grill-me` or `proposal`, so `afk` becomes `AFK` and `Grill Me` becomes
   `grill-me`. Pass and create only the corrected form, never the variant. On
   Linear, write the bug label as `bug`, never `Bug`.
   Note the issue type too when the user names one (Beads and GitHub only;
   Linear has no issue types).
2. Run `prepare`, adding `--repo` only for GitHub and one `--label` per
   collected label:

    ```bash
    bun --config=/dev/null --env-file=/dev/null --tsconfig-override=/dev/null ${CLAUDE_PLUGIN_ROOT}/src/label-at-creation/cli.ts prepare --source <linear|beads|github> [--repo <owner/name>] [--label <name>]... [--type <name>]
    ```

    Keep all three flags on every command: without them bun runs code from the
    current directory's `bunfig.toml`, `.env`, and `tsconfig.json` or
    `jsconfig.json`, which may be someone else's.

    Add `--type <name>` only when the user named a type. Read the criteria, each
    group line and the `bug:` line: `bug: named (...)` means the user already
    named it, and `bug: judge (bug)` means you judge it in the next step.

3. Judge every `judge` group, and a `derived` group only when the conversation
   contradicts its evidence. Judge from the whole conversation and the intended
   title and description, with that group's labels and an honest decimal
   confidence such as `0.9`. When `prepare` printed `bug: judge (bug)` and the
   task may be a bug (a crash, wrong output, a regression), judge it as well with
   your honest probability that it is a bug, and pass `--judged bug=bug@<confidence>`.
   If it is not a bug, pass no bug judgement. **Always run `decide`**, including when `prepare`
   reports a conflict or no group needs judgement. Pass the same source, repo,
   and labels, plus one `--judged` per judged group:

    ```bash
    bun --config=/dev/null --env-file=/dev/null --tsconfig-override=/dev/null ${CLAUDE_PLUGIN_ROOT}/src/label-at-creation/cli.ts decide --source <linear|beads|github> [--repo <owner/name>] [--label <name>]... [--type <name>] [--judged <scope|autonomy>=<label>[,<label>]@<confidence>]... [--judged bug=bug@<confidence>]
    ```

    Only `decide` chooses the labels to apply or ask about, adding `proposal`
    beside an autonomy label; `grill-me` alone means "decide it in a grill".
    It also prints a `bug:` line with the tracker's mark (`--type bug`,
    `--type Bug` or `--label bug`) or `none`. `bug` is never among the
    `apply` labels.

4. For each `ask` line, use the `AskUserQuestion` tool when it is available:
   ask one question before creation with that group's options and reason. Run
   `decide` again with that group's `--label` values replaced by the answer and
   its `--judged` removed. When that tool is absent, do not ask in plain text
   or wait for a reply: create now with the `apply` labels (`none` means no
   contract label), then name each omitted group and its reason in the reply
   for later `/autonomous:run --apply` triage. If a group is still asked about
   after the second `decide`, take that same path.

    An `ask bug` line works the same way, with the options `bug` and
    `not a bug`. Ask the user, then run `decide` again without the bug
    judgement: for `bug`, name it (`--type bug` on Beads, `--type Bug` on
    GitHub, `--label bug` on Linear); for `not a bug`, pass nothing. Without
    `AskUserQuestion`, create the task without the bug mark and say in the reply
    that the bug was left undecided and why.

5. Create the task with its intended non-contract labels plus the helper's
   `apply` labels in the create call itself, using the session's tracker tool.
   With `bd create --parent`, also pass `--no-inherit-labels`: the parent's
   non-contract labels are already in that list, and Beads would otherwise
   copy the parent's contract labels back beside `apply`. Put the `bug:` line's
   mark in the same call, as in the table; `none` adds nothing.

| Tool                  | Label input at creation                            | Bug mark                               |
| --------------------- | -------------------------------------------------- | -------------------------------------- |
| `bd create`           | `--labels name1,name2`                             | `--type bug`                           |
| `gh issue create`     | repeat `--label name`                              | `--type Bug`                           |
| `linear issue create` | repeat `--label name`                              | `--label bug`, beside the other labels |
| Linear MCP create     | `labels` field, resolving names to IDs if required | `bug` in the `labels` field            |
| Any other create tool | its labels field                                   | none                                   |

If the tracker rejects a missing label and created nothing, retry once,
dropping just the rejected labels. Report their names and point to
`/autonomous:run --bootstrap-labels`; for GitHub, first add the repository to
the user configuration. If `gh issue create --type Bug` fails because the repository has no issue
type `Bug`, retry once without the type and say in the reply that the issue
was meant to be a bug and has no type `Bug`. Never create a tracker label from
this skill. In the reply, name every contract label applied and every group left for triage.
