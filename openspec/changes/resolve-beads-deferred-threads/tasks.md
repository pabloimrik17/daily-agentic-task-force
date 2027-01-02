# Tasks

## 1. Record and publication

- [ ] 1.1 In `plugins/autonomous/src/publish/record.ts`, make `deferred` accept `beads:<id>` as design.md says, and update its comment; verify with cases in `publish/record.test.ts`: a Beads reference with a dotted id is accepted, `linear:` and `github:` are refused naming the URL form, and a bare id, `beads:`, an id with a space and a non-http URL are refused
- [ ] 1.2 Add a case to `publish/outcome.test.ts` or `publish/publish.test.ts`: an entry deferred to `beads:<id>` replies `deferred to beads:<id>` and resolves its thread
- [ ] 1.3 Add a case to `publish/publish.test.ts`, which covers the quiet round of `publish/quiet.ts`: the quiet round resolves a runner's or a review bot's thread whose last reply says `deferred to beads:<id>`
- [ ] 1.4 Add a case to the tests of `review-bots/wrap-up-report.ts`: such a thread counts as answered and is not reported

## 2. Prompts and documentation

- [ ] 2.1 Add the shared wording to `src/stages/openspec-stage.ts` and use it where a prompt says to record a created follow-up "with its URL": `code-review/prompt.ts` (follow-ups, publication field), `qa/prompt.ts` (follow-ups, publication field), `external-review/prompt.ts` (follow-ups, publication field) and `wrap-up/prompt.ts` (both follow-up texts, the replies section, publication field); verify that `rg -n "with its URL|to its URL|task's URL|Record its URL" plugins/autonomous/src/stages` leaves only texts that also name `beads:<id>`, `grill-me` aside
- [ ] 2.2 Show both forms in the `followUp` line of `recordJson` in `code-review/prompt.ts`; verify that the tests of the four stages expect the `beads:<id>` form in their prompts and record example
- [ ] 2.3 In `plugins/autonomous/README.md`, say both forms where it says a created follow-up is named by its URL (the record's `publication` row, the thread state table, the comment section and the `defer` reply); verify with `bun run lint:markdownlint` and a search for "URL" near "follow-up"

## 3. Integration

- [ ] 3.1 Run `bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:oxfmt` and `bun run lint:knip`; all pass
