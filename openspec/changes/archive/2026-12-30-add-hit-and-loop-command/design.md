# Design

## Context

See proposal.md for the motivation. The task's definition holds the decisions the person settled in the grill; this file adds how they are met. What exists today:

- `launch` infers the repository with `listRepositories(workspace.root)` and `inferRepository` (`src/workspace/infer.ts`). Names are compared through `comparableName`, and exactly one clone must match. For Beads, every label outside the contract is a signal, aliases included.
- `launch` checks the scope with `acceptedScopes(readMachineScope())`, and the stage's `repositoryPrerequisites`, which read only the repository (`openspecRepository` for `proposal`, none for `grill-me`).
- No mode prints these answers for a task that does not exist yet. `--host-status` prints the machine scope, after reading the quota too. `--host-request` lists the clones, but it is internal and reconciles attempts.
- `labelling-new-tasks` settles labels through `src/label-at-creation/cli.ts`, a small CLI outside the step runner. When it cannot ask, it creates the task without the label.
- `/autonomous:loop` carries no `disable-model-invocation`. `loop.md` reaches `/autonomous:loop-restart` through the Skill tool.
- Text written before a tool call in the same turn may never reach the person (`src/loop/relay-text.test.ts`), and `loop.md` ends the turn that starts the wait with an empty message.
- `/stonks:sync` is a flat command file with `disable-model-invocation: true` and a test of its frontmatter.

## Goals / Non-Goals

**Goals:**

- The answer before creation is the one `launch` gives afterwards, because it comes from the same functions.
- Everything that needs judgement or words stays in the command file.

**Non-Goals:**

- No change to `run.ts`, `args.ts`, `loop.md` or the labelling skill.
- The helper reads no tracker and creates nothing. The agent lists the Linear projects and the Beads labels.
- The prerequisites of `launch` that need a tracker, an attempt or another plugin stay with `launch`.

## Decisions

### D1. A command file, `commands/hit-and-loop.md`

Its frontmatter has `disable-model-invocation: true`, an `argument-hint`, and `allowed-tools: Bash(bun:*), Skill(autonomous:labelling-new-tasks), Skill(autonomous:labelling-new-tasks *), Skill(autonomous:loop), Skill(autonomous:loop *)`. The documentation says that `Skill(name)` matches only a call without arguments, hence both forms. The tracker's create call is not pre-approved: it follows the person's permission rules.

The flag keeps the model from invoking this command. It says nothing about the commands this one invokes.

The command checks the flag values itself, by the task loop's rules (`--interval` an integer of 1 or more, `--session-manager` `rex` or `aoe`, each once). The step runner would reject them only after the task exists.

### D2. A read-only helper, `src/new-task/cli.ts`

The helper has two modes, and only composes functions that exist:

- `facts` prints one JSON object: `judgement.threshold`, the scopes this machine accepts, or why they cannot be read, each source with `enabled` and its Beads directory or GitHub repositories, and the folder names of the clones.
- `check --source <s> (--project <name> | --label <name>... | --repo <owner/name>) [--stage <grill-me|proposal>] [--scope <work|personal>]` prints the repository and the signal it came from, or the reason for a refusal. It covers a disabled source, a GitHub repository outside the configuration, `inferRepository`, the stage's `repositoryPrerequisites` and the accepted scopes. Exit code 0 is a pass, 3 a refusal or something unreadable, 1 a usage error.

Alternative: describe the rule in the command file and let the agent list the folders and compare names. This is what the definition hoped for. Rejected: the task has to pass `launch`'s check, and a second statement of the rule in prose can drift from the code or be applied wrongly, on names with punctuation or among many clones. That failure is the one the command exists to prevent. The repository's tiering puts what code can decide in code.

Alternative: a mode of `run.ts`. Rejected: the definition keeps new logic out of the step runner, and a mode costs flags, usage text and combination rules.

The command stays thin: every decision with judgement is in the file, and the helper adds no rule.

### D3. Order: destination, stage, labels, check, create

1. The agent reads `facts`, then settles the repository and the tracker. For Linear it lists the projects that are neither completed nor cancelled, with their teams. For Beads it takes a label in use that resolves to the repository, or else the clone's folder name.
2. The stage question.
3. The labels, through the skill (D4).
4. One `check` with everything the task will carry. For Beads that is the full label list, since any extra label can match a second clone. Nothing is created unless it passes.

A `check` with only the destination may run at step 1 to find the trackers to offer. The last one is the one that counts.

### D4. The skill settles the labels, and the command decides whether to create

The command invokes `labelling-new-tasks` with the repository label (Beads), the stage and the autonomy as named labels, so the skill does not ask for them again. It follows the skill's steps up to the final labels and bug mark, with these differences, which the command file states:

- What the skill would leave for triage ends the command.
- A contract label the tracker rejects ends the command. The skill's retry without it would create a task the loop cannot launch.
- Without `--apply`, only `prepare` and `decide` run, and each `ask` line becomes a line of the preview.

The `label-at-creation` requirement "Creation is never blocked or altered" still holds: it binds the skill, and here the command decides, for its own reasons, that there is nothing to create.

### D5. The report ends its own turn, and the hand-over starts in the next

If the report were written before the Skill call in one turn, it might never reach the person. So the command does what `loop.md` does for a restart: it starts a cue in the background (`bun --version`), then ends the turn with the report as its message. When the cue ends, it shows nothing of it and calls the Skill tool with `autonomous:loop` and the arguments `--apply <flags> --task <source>:<id>`. If the tool cannot run it, the agent follows the steps of `commands/loop.md` with those arguments.

The report already holds the exact loop command, so the person has it even if the session dies during the hand-over. When `/autonomous:loop` ends without starting the loop (`Later`, exit code 1 or 3), the last message adds the link and the command again. Once the loop runs, the relay rules of `loop.md` govern every message.

### D6. Looking for a task after an unclear error

Full-text search can lag behind a creation. So the agent lists the newest tasks of the destination (the project, the repository or the database), from shortly before the create call, and compares the exact title, the original prompt at the end of the description and, for Beads, the settled repository label or, for Linear, the settled team. More than one match is a failed look. It looks once and never makes the create call again, because the first one may still be stored.

The description goes to the tracker's tool through a file, never pasted into a shell command, because the prompt is free text.

A result that does not show the new task's id is unclear too, and leads to the same look. With the `linear` CLI (4.0.0), `issue create` has no `--json` option, can ask for confirmation and applies the team's default template, which can add labels. So the command file passes `--no-input`, `--yes` and `--no-use-default-template`, with `--team`, `--project` and `--description-file`, and reads the link with `linear issue url <id>` when the output does not show it.

### D7. A new capability, and one changed requirement

`hit-and-loop` has its own spec. The only existing requirement that changes is `autonomous-run`'s "Single entry command": it lists the plugin's commands and allows no other, and this change adds a fifth. `task-loop` and `label-at-creation` keep their requirements, and another open pull request already modifies `task-loop`.

### Assumptions

No person followed this session. These were decided here, and a reviewer can overturn them:

1. The helper of D2 is acceptable although the definition speaks of an instruction file alone.
2. The stage's repository prerequisites are checked before creation. The definition names the repository check but not these; without them, `proposal` in a repository without OpenSpec would create a task whose loop stops at once.
3. A Linear project with several teams leads to a question.
4. `proposal` without an autonomy asks only `AFK` or `HITL`; an autonomy without a stage asks the full question.
5. For Beads, any clone is a possible destination, since its label may be new: a label needs no creation there.
6. A contract label missing in the tracker ends the command, unlike in the skill. A missing issue type `Bug` does not, because `launch` does not need it.
7. The description carries no detail of the machine, on any tracker, as the plugin's stage prompts already require.

Added during the implementation, with no person following it either:

8. `check` matches a GitHub repository against the configuration exactly, as `launch` does, so the command spells it as `facts` prints it.
9. `check` does not compare `--scope` and `--stage` with the Beads labels it gets. The command file says to repeat the same values in both.
10. A list the command needs and cannot read, such as the Linear projects, ends it with no task, unless the destination is settled without the list. Without `--apply`, a failure of `facts` is a refusal line of the preview, and the draft is still shown.
11. The create call runs as a command of its own, and the temporary directory is removed in a later call: a real session joined the two, which could hide the result of the creation (`evidence/real-sessions.md`).
12. The real sessions ran through `claude plugin eval` only, since a nested `claude -p` cannot log in under a scratch `HOME`. Task 3 allows either.
13. `--interval=5` is an error, as in the task loop, and a repeated `--apply`, `--force` or `--json` counts once.
14. A prompt that names another repository than the current directory's always leads to a question, as the spec's scenario says.
15. The description ends with the line `Original prompt:` and the prompt in a fenced block. Absolute paths in the prompt become placeholders, as secrets do.
16. The Linear create call names the project by its id. The look after an unclear error also reads each candidate with `linear issue view`, because the list carries no description.
17. `check` judges the stage and the scope only when it is given them, and lists every reason of a refusal at once.
18. The `--flag='<value>'` form is kept to the command's own calls, since the labelling skill's helper does not accept it.

Added during the verification, with no person following it either:

19. The proposal had no delta for `autonomous-run`, and archiving would have left the main spec saying there are four commands. The scenario keeps its old title "Three commands", because OpenSpec refuses a renamed scenario in a modified requirement.

## Risks / Trade-offs

- [The chain from this command to `/autonomous:loop` through the Skill tool, and the relay after it, had never been run before this change. The documentation allows invoking a command without the flag, but does not describe one command invoking another.] → Task 3.2 ran it in a sandbox, and the tool accepted the hand-over (`evidence/real-sessions.md`). The fallback of D5 stays for a refusal of the tool.
- [How an agent follows an instruction file cannot be proved by tests of its text.] → The text tests fix the sentences that carry a rule, and task 3 runs real sessions.
- [Before the merge, no run answers a question or creates a task in Linear or GitHub, since a nested session cannot answer and the sandbox has only Beads.] → The text tests cover those rules, and the first real use, by a person, checks them (tasks, "Workflow follow-up").
- [The permission grants may end before the loop's later turns.] → The loop's commands are `Bash(bun:*)`, which `loop.md` grants again when it is invoked; at worst the person sees a permission prompt.
- [The general loop may launch the task before its task loop starts.] → Accepted in the definition: the task loop waits for that attempt.
- [PR #240 will settle the repository label of Beads tasks in the skill.] → The label is passed as a named one, so whichever lands second has nothing to ask. If it adds its own code for the label, D3's choice for Beads can use it.

## Migration Plan

Additive. After the update, `/reload-plugins` shows the command in an open session. Rollback is removing the command and the helper; tasks already created stay ordinary tasks.
