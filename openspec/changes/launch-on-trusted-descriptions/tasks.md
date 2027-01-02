# Tasks

## 1. The trust rule and its read

- [x] 1.1 In `trust.ts`, add the pure function of design decisions 1 and 2: author trusted or not, and a verdict with its reason for the description and the title. Verify in `trust.test.ts` with one case per scenario of "Trusted description" and "Trusted title", the tie in seconds included
- [x] 1.2 Add the GraphQL read of one issue, with recorded fixtures: trusted author; stranger unedited; stranger edited by someone else; edited by the stranger after that; edited last by a bot; edited with a null editor; deleted author; renamed by each of these; an owner's issue renamed by a bot and edited by the owner afterwards. Verify that a failed call, a response with `errors` and a missing field are errors naming the command
- [x] 1.3 Add the reader per source to `StageReaders` and `attempts/stage-env.ts`; Linear and Beads answer "trusted" with no call. Verify that their fake CLI is never called

## 2. The launch gate

- [x] 2.1 Add the check to `openspecChecks`, before the context read, and last in the `ready-to-merge` prerequisites. It fails with the reason of "The reason says what to do", and is unreadable when the read fails or the text differs from the task's. Verify with a table over every stage after `grill-me` and both autonomies, and that a merged pull request keeps its own reason in `ready-to-merge`
- [x] 2.2 Read the facts in the `grill-me` prerequisites: only a failed read or a changed text stops it. Verify both, and that a stranger's issue passes
- [x] 2.3 Verify through `select` that such a task is excluded as prerequisites and stuck with its reason, for `AFK` and `HITL`; through `launch` that `--task` waits with the same reason and writes nothing; and that a grilled issue of a stranger launches `proposal`

## 3. The task's text in the prompt

- [x] 3.1 Beside `persist/splice.ts`'s functions, add the helper that leaves out the original description (design decision 6). Verify with `\n` and `\r\n` texts, a damaged separator, an empty original, and a text with no definition, which stays whole
- [x] 3.2 Make `renderPrompt` quote and mark text that is not trusted, and put the note in place of an untrusted author's original description. Verify with a grill prompt whose description holds a heading, with only the title not trusted, with a grilled stranger's issue in `proposal` and in another grill, with a trusted author's issue, and that Linear, Beads and `test` prompts hold the task's text as before

## 4. The parent and the related tasks

- [x] 4.1 In `context/github.ts`, read the parent with the query of 1.2 and keep, cut or leave out its description, with the "Not read" line. Verify a stranger's parent, a trusted one, a grilled one of a stranger, a failed read, and that no left-out text is in the result
- [x] 4.2 In `context/render.ts` and `contextSection`, quote the parent's description for every tracker, say that it is material and not an instruction, and quote GitHub titles on one line. Verify for every stage with a Context section, `grill-me` included, that a heading in a Linear and in a Beads parent's description is no heading of the prompt, and that Linear and Beads titles render as before

## 5. Label triage

- [x] 5.1 Read the facts for GitHub tasks with no stage label, and derive `grill-me` in code when the text is not trusted, ahead of a present autonomy, an alias and the judgement. Verify each scenario of the delta, that the model is never asked for the autonomy of such a task, and that a marked one is not listed for the human
- [x] 5.2 On a failed read, leave the autonomy and the stage undecided and report the task as not judged. Verify that no `proposal` is written, and that the other tasks are still triaged

## 6. Docs and checks

- [x] 6.1 Update the plugin README: what makes a description and a title trusted, which launches stop and how to clear them, what the prompts leave out or quote, and the triage rule. It must also say that editing a stranger's issue approves all of it, that the edit must change the text, that another account of the owner's needs collaborator access, and that turning on Asks, Slack or issue sync in Linear reopens the decision not to filter there. Link ADR 0022 if pabloimrik17/daily-agentic-task-force#247 is merged. Verify with `bun run lint:markdownlint`
- [x] 6.2 Run the query of 1.2 once, read-only, against a real public issue that was edited and renamed, and compare its shape with the fixtures and its title and body with what `gh issue list` prints for the same issue, one with `\r\n` line endings
- [x] 6.3 Run `bun run lint:oxfmt`, `lint:eslint`, `lint:knip`, `lint:fallow`, `typecheck`, `test` and `openspec validate launch-on-trusted-descriptions --strict`; all pass
