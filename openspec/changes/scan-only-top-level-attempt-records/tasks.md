# Tasks

## 1. Scan only the record at the top of each attempt's directory

- [x] 1.1 Replace the recursive listing in `recordFiles` (`plugins/autonomous/src/attempts/state.ts`) with the level-by-level walk of design D1 and D2: known sources only, one task-id level (two for `github`), any stage name, attempt numbers matching `^[1-9]\d*$`, real directories only, `record.json` taken only from an attempt's own directory, and a directory that disappears during the walk read as empty (D4). Keep the functions within the fallow budget (D5). Verify with `state.test.ts` cases: the incident shape, a malformed record at `beads/x/qa/1/scratch/state/attempts/beads/x/qa/1/record.json` beside a valid `beads/x/qa/1/record.json`, lists only the valid record; a valid record below an attempt's directory is not listed; `beads/x/record.json`, `beads/x/qa/notes/record.json`, `beads/x/qa/0/record.json` and `backup/x/qa/1/record.json` are not listed; a record at `github/owner/name#12/qa/1/record.json` is listed; a record file at `beads/x/review/1/record.json` is read and rejected naming the file.
- [x] 1.2 Read every record in `listRecords` before failing (design D3): sort the paths by code-unit order, read with `Promise.allSettled`, and on any rejection throw an `Error` with the first rejection's message in path order, followed by `; <k> more attempt record(s) cannot be read` when `k > 0`, and `cause` set to the first rejection. Verify with `state.test.ts` cases: three malformed records at their own locations reject with the first path in order and `2 more attempt records cannot be read`, the same message on a second call; two give `1 more attempt record cannot be read`; the existing "lists a malformed record as an Error" case still passes unchanged.
- [x] 1.3 Add `reconcile.test.ts` cases: a malformed record only below an attempt's directory leaves `reconcile` not `not-evaluable`, and with several malformed records at their own locations the step is `not-evaluable` with exactly one reason naming the first in path order and the count. Verify the existing "is not evaluable naming the file of a malformed record" case passes unchanged.
- [x] 1.4 Check that no caller of `listRecords` changed: `git diff --stat main...HEAD -- plugins/autonomous/src/attempts/reconcile.ts plugins/autonomous/src/select/step.ts plugins/autonomous/src/attempts/launch.ts plugins/autonomous/src/attempts/discard.ts plugins/autonomous/src/transition/guards.ts plugins/autonomous/src/transition/receipt.ts plugins/autonomous/src/transition/transitioned.ts plugins/autonomous/src/merge/entry.ts` prints nothing.

## 2. Documentation

- [x] 2.1 In `plugins/autonomous/README.md`, say under the attempt directory listing that only the `record.json` at the top of an attempt's directory is its record, and that a session's working files there may hold anything, record files included, which the runner ignores. Rewrite the paragraph on a record that cannot be parsed so it names the first unreadable record in path order and the count of the others, and still says `--discard` cannot resolve such a record. Use the glossary term **Attempt's directory**, never "scratch folder". Verify with `bun run lint:markdownlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/README.md`.

## 3. Integration

- [ ] 3.1 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck`, `bun run test`, and `openspec validate scan-only-top-level-attempt-records --strict`.

## Workflow follow-up

- Archive the change once the pull request's reviews are settled, and check that the archived `stage-sessions` spec holds the two new requirements next to "Local state directory".
