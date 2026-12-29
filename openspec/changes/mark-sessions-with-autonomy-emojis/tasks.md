# Tasks

All paths are under `plugins/autonomous/`.

## 1. Autonomy emojis and session title

- [x] 1.1 Add the autonomy emoji function to `src/label-contract/contract.ts` (design D1); a test covers `AFK` 🌴, `HITL` 🙋 and null ❔.
- [x] 1.2 Title sessions `🦾|<autonomy><stage> <name> (<task id>)`, with `⌂ ` right after `🦾|` when dispatched (design D2), in `src/sessions/naming.ts`; tests in `naming.test.ts` cover each autonomy, a provisional label on `grill-me` and the dispatched title.
- [x] 1.3 Update the titles the other tests and fixtures expect (`src/attempts/test-fixtures.ts` among them), keeping one reconcile test on an `auto …` title; `bun run test` passes.
- [ ] 1.4 Update the titles in `README.md` (each stage section, the report example and "The title"); ``grep -nE '[`"]auto |title +auto ' README.md`` returns no session title.

## 2. Launch notice

- [x] 2.1 Add `autonomy` to `LaunchData` in `src/attempts/launch.ts`, set for a local launch and for one on another host (design D3); tests cover both.
- [x] 2.2 Show the pair before the stage in `launchedLine` (`src/loop/notices.ts`); tests cover the three autonomies, a launch on another host, and an unchanged `⋯ launch` step line.
- [ ] 2.3 Update the summary line, its example and the `label-triage follows` line in `README.md`; they read as the `autonomous-loop` delta says.

## 3. Logbook heading

- [ ] 3.1 Add the autonomy emoji to the heading in `renderHeader` (`src/logbook/header.ts`, design D4); tests in `header.test.ts`, `logbook.test.ts` and the merge entry's cover a labelled task, an unlabelled one and an unchanged discard entry.
- [ ] 3.2 Update "The header" in `README.md`; the sample heading is `### 🙋🔥 grill-me · attempt 1`, matching its `HITL` facts line.

## 4. Checks

- [ ] 4.1 `bun run test`, `bun run typecheck`, `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip` and `bun run lint:fallow` pass.

## Workflow follow-up

- QA launches one real session per session manager and checks the listed title and that reconcile matches it (design, Risks).
