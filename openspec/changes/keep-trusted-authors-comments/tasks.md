## 1. Reader and rendering

- [x] 1.1 Add `leftOut` to `TaskContext` and `emptyContext()`, and filter comments in `context/github.ts` with `isTrustedAuthor`, writing the count note (singular and plural) and the issue's URL. Verify with fixture-based cases in `context/github.test.ts`: `OWNER`, `MEMBER` and `COLLABORATOR` kept; `CONTRIBUTOR`, `FIRST_TIME_CONTRIBUTOR`, `NONE`, null author and missing association left out; count line present with the right number and absent when none; no login or body of a left-out comment in the result
- [x] 1.2 In `context/render.ts`, say "no comments by trusted authors" when `leftOut` is set and there is nothing else. Verify with cases in `context/render.test.ts` for both wordings
- [x] 1.3 Confirm Linear and Beads keep every comment and set no `leftOut`. Verify that `linear.test.ts` and `beads.test.ts` pass and assert `leftOut` is `null`

## 2. Prompts

- [x] 2.1 Make `contextSection` take whether a human attends the session, and add the line when `leftOut` is set. Pass the autonomy from proposal, implement, verify, code-review, qa, external-review and wrap-up. Verify per stage that an `HITL` prompt with comments left out holds the count and URL, an `AFK` one does not, and an `HITL` one with none left out holds nothing
- [x] 2.2 In grill-me, pass attended always and use the trusted-authors wording in `NO_COMMENTS` and `unrelated`. Verify with cases for a task carrying `AFK`, for a task whose only comment is left out, and that removing the section leaves the rest of the prompt unchanged
- [x] 2.3 Verify through the GitHub reader that a stage summary by an untrusted author sets no last definition, return reason or repeated stage, and one by an `OWNER` does

## 3. Docs and checks

- [x] 3.1 Update the plugin README where it describes what the Context section holds, and confirm `GLOSSARY.md` "Trusted author" still matches. Verify with `bun run lint:markdownlint`
- [ ] 3.2 Run `bun run lint:oxfmt`, `lint:eslint`, `lint:knip`, `typecheck`, `test` and `openspec validate keep-trusted-authors-comments --strict`; all pass
