# Tasks

## 1. The helper

- [x] 1.1 Add the `facts` mode in `plugins/autonomous/src/new-task/` (design D2), built on `loadConfig`, `listRepositories`, `readMachineScope` and `acceptedScopes`. Verify with tests for a `work` and a `personal` machine, an unreadable machine scope, a disabled source, a missing configuration (exit 3, naming its path) and an unreadable workspace root.
- [x] 1.2 Add the `check` mode on `inferRepository`, the stage's `repositoryPrerequisites` and `acceptedScopes`, with no comparison rule of its own. Verify with one test per scenario of the spec's requirements "The destination resolves to one repository", "Repository ready for the stage" and "The machine accepts the scope", plus a pass per tracker, a disabled source and each usage error (exit 1); and with a test that gives the same task to `inferRepository` and to `check` and gets the same answer.
- [ ] 1.3 Add `src/new-task/cli.ts!` to the plugin's entries in `knip.config.ts`, and describe both modes, their output and exit codes in `plugins/autonomous/README.md`. Verify with `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck` and `bun run lint:markdownlint`.

## 2. The command

- [ ] 2.1 Write `plugins/autonomous/commands/hit-and-loop.md` from the spec and design D1 and D3 to D6. Verify by reading it against every requirement of the spec, and with `bun run lint:markdownlint` and `bun run lint:oxfmt`.
- [ ] 2.2 Test the command's text, in the way of `src/loop/relay-text.test.ts`, and its frontmatter, in the way of `plugins/stonks/src/command.test.ts`: `disable-model-invocation: true` and the exact `allowed-tools`; the flags accepted and refused; where the prompt starts; the three options of the stage and that it is never inferred; the end with no task when something is undecided; no retry without a contract label; the look before a retry; the report ending its turn before the hand-over; the link and command when the loop does not start; and nothing created, started or asked without `--apply`. Verify with `bun run test`, and that removing a tested sentence makes its test fail.
- [ ] 2.3 Document the command in `plugins/autonomous/README.md`: the usage block, the count of commands, a section beside "The task loop" with an example of the preview and of a creation, what ends it with no task, and an upgrade note with `/reload-plugins`. Verify against the spec, and with `bun run lint:markdownlint` and `bun run lint:oxfmt`.

## 3. Real sessions, in a sandbox

Every session here uses a scratch `HOME`, `AUTONOMOUS_CONFIG` and `AUTONOMOUS_STATE`, with only a scaffolded Beads database enabled and stand-ins for `openusage`, `claude auth status` and `chezmoi`, as `plugins/autonomous/evals/run-nobody-to-ask/scaffold.sh` does. The command is person-only, so it is typed as the prompt of a nested print-mode session that loads this branch's plugin (`claude -p --plugin-dir plugins/autonomous '/autonomous:hit-and-loop …'`), or as the prompt of a case run with `claude plugin eval`, as the README's "Local eval suite" does. Such a session cannot answer a question. A session that cannot start one of these runs stops as blocked and leaves its task unchecked. None may write to a real tracker or launch a real stage session. Record what happened in `openspec/changes/add-hit-and-loop-command/evidence/real-sessions.md`, with no detail of the machine.

- [ ] 3.1 Run the command from this branch without `--apply`, with `--grills 2`, with an empty prompt, and with `--apply` and no stage where nobody can answer. Verify that the scaffolded database holds no new task after each, and that each reply says what the spec requires. Then ask in plain words, without typing the command, for a task and its loop, and verify that the model cannot invoke it, since the documentation describes `disable-model-invocation` for skills and not for flat command files.
- [ ] 3.2 Run it with `--apply` and a prompt that says the repository, the stage and the scope, with the `openusage` stand-in reporting an exhausted quota, so the task loop starts and waits without launching. A fresh state directory sees every shipped update hold as pending, so accept them first there, with `--update-check --apply --accept-hold <ids>`. Verify that one task exists with its labels, that the report came in a message of its own before the loop's first notice, that the hand-over went through the Skill tool, and that the notices were relayed; then stop the task loop and see its stop line relayed. If the tool refuses the hand-over, make the fallback of design D5 the way and correct the design.
- [ ] 3.3 With the quota stand-in back to free capacity, run `/autonomous:run --task` on that task without `--apply`. Verify that `launch` passes the label, scope and repository checks and reports what it would launch, or stops only at a prerequisite the sandbox lacks.
- [ ] 3.4 Run it with `--apply` where the loop cannot start, in a second, fresh state directory where the shipped update holds are still pending and nobody can answer. Verify that the task stays and that the last message holds its id and the exact loop command.

## 4. Integration

- [ ] 4.1 Run the repository checks and verify that each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:marketplace`, `bun run typecheck`, `bun run test` and `openspec validate add-hit-and-loop-command --strict`.

## Workflow follow-up

- The first use on a real tracker belongs to a person, because it creates a real task and starts a real loop. It is also the first time the questions are asked and answered, and the first creation in Linear or GitHub: check the stage question, the tracker question and the labels of the created task then.
- Archive the change once the pull request's reviews are done.
