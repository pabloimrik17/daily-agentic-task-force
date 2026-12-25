## 1. Read the 4.0.0 shapes

- [x] 1.1 In `plugins/autonomous/src/label-triage/trackers/linear.ts`, read an array at the root in `parseTasks`, `parseComments` and `parseLabels`, and an array in `labelNames`. Pass `--limit all` to `issue query`. Remove the one-page guard of `readAuthoredComments` (design D4). Name v4.0.0 in the header comment.
- [x] 1.2 In `plugins/autonomous/src/select/readers/linear.ts`, read an array at the root in `parseListing` and arrays for `inverseRelations` and `children`. Pass `--limit all`. Keep the limit of 100 inverse relations (D3) and remove the limit of 250 children (D4). Name 4.0.0 in the comments.
- [x] 1.3 In `plugins/autonomous/src/context/linear.ts`, name 4.0.0 in the header comment. No code change: it reads through `linear api`.

## 2. Fixtures and tests

- [x] 2.1 Put `linear-query.json`, `linear-view.json`, `linear-view-subtask.json` and `linear-comments.json` in the 4.0.0 shape (D5).
- [x] 2.2 Update the argv assertions to `--limit all`, and the inline listings of `linear.test.ts` (tracker and reader) and `merge/wait.test.ts` to arrays.
- [x] 2.3 Replace the test of the comments guard and the tests of the children limit: 300 children read complete, and an old `{nodes}` object fails naming `$` (listing, comments) or `$.children`.

## 3. Texts

- [x] 3.1 `plugins/autonomous/README.md`: `linear` 4.0.0 or later; the `select` step without the children limit; persist mode without the one-page limit; the label bootstrap names 4.0.0.

## 4. Checks

- [x] 4.1 Run `bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow` and `bun run lint:marketplace`, and confirm all pass. Confirm that `openspec validate read-linear-cli-4 --strict` passes.
- [x] 4.2 Check against real `linear` 4.0.0 output of `issue query --all-teams --limit all`, `issue view` (a parent with 51 children, and one of them), `issue comment list` and `label list --all`: every key of the fixtures exists there with the same type, and the parsers read all five outputs.

## Workflow follow-up

- Do not merge the release-please pull request with this change: the brew cycle (agentic-task-3x6d.7) stops the loop on both hosts first, then merges it.
- After `linear` 4.0.0 and the plugin are on a host, run `/autonomous:loop` with no `--apply` once before restarting the loop.
- Archive the change once it is merged.
