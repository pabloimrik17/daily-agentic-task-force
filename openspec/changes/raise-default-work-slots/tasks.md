# Tasks

## 1. The shipped default and its tests

- [ ] 1.1 Set `runner.parallel` to `3` in `plugins/autonomous/config.defaults.json` (design D1), and update the four tests of the shipped default named in design D2 in `plugins/autonomous/src/runner-settings.test.ts` and `plugins/autonomous/src/config.test.ts`. Leave the fixtures and input values D2 lists at 2. Verify with `bun run test` in `plugins/autonomous`, and that a config with no `runner.parallel` resolves to `{ value: 3, source: "default" }`.
- [ ] 1.2 Set `runner.parallel` to `3` in `plugins/autonomous/config.example.json`. Verify with `bun run test` (the `config.example.json` suite of `src/config.test.ts` parses it) and `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/config.example.json`.

## 2. Documentation

- [ ] 2.1 In `plugins/autonomous/README.md`, set `"parallel": 3` in the example configuration block and `3` in the `runner.parallel` row of the defaults table. Leave the notice and capacity report examples as they are (design A2). Verify with `bun run lint:markdownlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/README.md`.

## 3. Integration

- [ ] 3.1 Check that no other place asserts the shipped work slot limit: `grep -rn "parallel" plugins/autonomous --include=*.json --include=*.ts --include=*.md` and read each hit that is not an input or an example. Verify the grep finds no remaining shipped default of 2.
- [ ] 3.2 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:marketplace`, `bun run typecheck`, `bun run test`, and `openspec validate raise-default-work-slots --strict`.

## Workflow follow-up

- Archive the change after review, which applies the `slot-limits` and `label-contract` deltas to the main specs.
