# Tasks

## 1. The briefing's text and its facts (design D1, D4, D6)

- [x] 1.1 In `obsolescence/definition.ts`, let the function that recognises a stage summary comment take any stage that persist mode accepts, and export it. Test: a header of each such stage is recognised for its own stage only, and a comment that only quotes a header is not. Verify: `definition.test.ts` passes.
- [x] 1.2 Add `stages/briefing-prompt.ts`: whether an attempt repeats its stage (D4), the creation date (D6) and the briefing's lines for the three versions (D1). Settle the wording with the `mattpocock-skills:writing-for-agents` skill. Test: each version's points and word limit; the pull request only in its own version; the extra sentence only for a repeated stage; the rules on the moment, on a command's question, on giving it once and on what to leave out; number 2; number 1 with a summary of the same stage, with one of another stage and with none; a returned grill at number 1; an unreadable date. Verify: `briefing-prompt.test.ts` passes and `bun run lint:knip` reports no new import cycle.

## 2. The stages from proposal to wrap-up (design D2)

- [x] 2.1 Before changing any prompt, save the `AFK` prompt each of the seven stages renders from its tests' fixtures, outside the repository. Verify: seven files exist.
- [x] 2.2 Add the `Briefing` section after the `HITL` section in the seven prompts, detailed for `proposal` and short for the others, and update the tests that name section numbers. Verify: the seven stages' tests pass.
- [x] 2.3 Compare the `AFK` prompts with the ones saved in 2.1. Verify: `diff` finds no difference in any of the seven.

## 3. The grill (design D2, D5)

- [x] 3.1 In `grill-me/stage.ts`, read the context once, keep it under `CONTEXT_KEY` and pass it to `obsolescenceContext`; remove `readObsolescence` and move its tests. Test: one context read per launch, an unreadable context gives the reason it gives today, and a missing skill still reads nothing. Verify: `grill-me.test.ts` and `definition.test.ts` pass.
- [x] 3.2 Let `contextSection` accept `grill-me`, and add the unnumbered Context section to the grill's prompt. Test: comments, parent and related tasks as in the proposal prompt; a comment holding `### 3. Closing` stays quoted; an empty context; a returned task's reason still quoted in section 1; and removing the section's text from the prompt leaves headings 1 to 5 and no other mention of it. Verify: `grill-me.test.ts` passes.
- [x] 3.3 Add the unnumbered Briefing section before section 1. Test: for `AFK`, `HITL` and no autonomy, the detailed version with the creation date; the extra sentence for a returned task at number 1. Verify: `grill-me.test.ts` passes.

## 4. Ready to merge (design D2, D3)

- [x] 4.1 Add the `Briefing:` block and start step 1 with giving the briefing before the transition runs. Say in the step's refusal rule that the briefing is not repeated. Test: for `AFK` and `HITL`, the short version with what the pull request changes; the briefing named before the transition command; the extra sentence only from number 2; the constraints unchanged. Verify: `ready-to-merge.test.ts` passes.

## 5. Every stage together, and the README

- [ ] 5.1 Add one table test over every registered stage, autonomy, and first or repeated attempt: which prompts ask for a briefing, which version, and which ask for the extra sentence; `test` asks for none. Verify: `stages.test.ts` passes.
- [ ] 5.2 Document the briefing in the README: a section with who gives it, when, its two versions and a repeated stage; a link to it from the sections on what the grill-me and ready-to-merge sessions do; the grill's Context section and that it is on trial; and the term in the Domain language list. Verify: `bun run lint:markdownlint` and `bun run lint:oxfmt` pass.
- [ ] 5.3 Render one prompt per stage for `HITL`, and `grill-me` and `ready-to-merge` for `AFK`, and read each against the acceptance criteria of DOT-290 and the table of first requests in design D2. Verify: the logbook entry says what was read and what, if anything, was reworded.
- [ ] 5.4 Run every check: `bun run lint:oxfmt`, `lint:eslint`, `lint:markdownlint`, `lint:knip`, `lint:fallow`, `lint:marketplace`, `typecheck` and `test`, and `openspec validate add-session-briefing --strict`. Verify: all pass.
