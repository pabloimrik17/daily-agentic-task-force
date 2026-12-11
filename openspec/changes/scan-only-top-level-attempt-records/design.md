# Design

## Context

See proposal.md, "Why". The current state that shapes the approach:

- `recordFiles` in `plugins/autonomous/src/attempts/state.ts` lists `<state>/attempts` with `readdir(..., { recursive: true })` and keeps every entry whose base name is `record.json`. `listRecords` reads them with `Promise.all`, so the first rejection to settle wins, and sorts the records by id.
- `attemptDir` writes an attempt's files under `<state>/attempts/<source>/<task id>/<stage>/<n>/`. A task id holds a `/` only for `github` (`owner/name#12`), so its directory nests one level deeper. `parseAttemptId` accepts the sources `linear`, `beads` and `github`, and an attempt number matching `^[1-9]\d*$`.
- `readRecord` throws an `Error` whose message names the file, for a file that cannot be read, is not JSON or does not match `autonomous.attempt.v1`. Tests rely on that: `state.test.ts` expects the rejection to contain the record's path, and `reconcile.test.ts` expects exactly one reason that contains it.
- Eight production callers use `listRecords` (reconcile, select, launch, discard, the transition guards, receipt and record (`transition/transitioned.ts`), the merge entry). Each turns a rejection into its own `not-evaluable` or error.
- The glossary entry **Attempt's directory** (`plugins/autonomous/GLOSSARY.md`) already says that only the record at the directory's own top level is the attempt's record.

## Goals / Non-Goals

**Goals:**

- The scan never looks below an attempt's directory, so no file a session keeps there can stop a run, whatever it is called or holds.
- The error for unreadable records is the same from one run to the next while the files are the same.
- `listRecords` keeps its signature and its contract: it resolves to every record sorted by id, or rejects with an `Error` naming a file.

**Non-Goals:**

- Isolating an unreadable record to its own task (agentic-task-18kh).
- Checking that a record's id agrees with the directory it was found in. Today's scan does not, and nothing in the definition asks for it.
- Cleaning up stray records already on disk.

## Decisions

### D1. Walk the attempts tree level by level, to a depth set by the source

The scan reads `<state>/attempts` one level at a time instead of recursively: the source directories, then one task-id level (two for `github`), then the stage directories, then the attempt-number directories, then the entries of each attempt's directory, keeping it when it lists `record.json`. Only real directories are descended into (`Dirent.isDirectory()`, so a symbolic link is not followed), and the walk never lists anything below an attempt's directory.

Alternative: keep `readdir(..., { recursive: true })` and filter the entries by their path shape. It reads the same records, but it still descends into every session's working files. A session folder that cannot be listed (permissions), a link loop or a very large copied tree would then make the scan throw or crawl, and `reconcile` would be `not-evaluable` again because of a session's files, which is the failure this change removes.

### D2. The shape of an attempt's directory

- **Source:** only `linear`, `beads` and `github`. Any other directory directly under `attempts/` is skipped silently (assumption A1).
- **Task id:** one directory level for `linear` and `beads`, two for `github`.
- **Stage:** any directory name. `parseRecord` still rejects a stage the version does not declare, so a newer version's record fails loudly instead of being missed (the human's decision: filtering by known stages would let an older plugin miss a newer stage's records and launch a duplicate attempt).
- **Attempt number:** a directory name matching `^[1-9]\d*$`, the rule `parseAttemptId` uses. Any other name (`0`, `notes`, `scratch`) is skipped silently.
- **Record:** the entry `record.json` in the attempt's directory, whatever its file type: a directory named `record.json` there reaches `readRecord` and fails naming the file, as today.

A `record.json` at any other depth is skipped silently (the human's decision: those files belong to the session, and QA harnesses plant them on purpose).

### D3. Read every record, then fail with the first in path order

`listRecords` sorts the record paths by code-unit order of the full path (the default `Array.prototype.sort`), reads them with `Promise.allSettled`, and when any read rejected, throws a new `Error` whose message is the first rejection's message in that order, followed by `; <k> more attempt record(s) cannot be read` when `k > 0` (`1 more attempt record cannot be read`, `2 more attempt records cannot be read`). Its `cause` is the first rejection. With exactly one unreadable record the message is the one `readRecord` gives today, so every existing test and notice keeps reading as before.

Alternative: list every unreadable path in the message. It grows without bound (the incident had about 40 files), and the person needs only one file to start from and the scale.

### D4. A directory that disappears during the walk

A directory removed while the walk lists it (`--discard` and the merge entry remove attempt directories) yields `ENOENT` on its own `readdir`; the walk treats it as empty. A missing `<state>/attempts` resolves to no record, as today. Any other listing error propagates as today (assumption A2).

### D5. Keep the walk within the complexity budget

The fallow audit gate allows a cyclomatic complexity of at most 9 in internal source. The walk is split into small helpers (list the subdirectories of a directory, the id depth of a source, whether a name is an attempt number, the aggregated error), so no function grows past the budget.

## Assumptions

Recorded because this proposal was prepared without a person (AFK).

- **A1.** A directory directly under `attempts/` that is not a known source is skipped, not read. Its depth is unknown, and a version that does not know a source can neither select nor launch that source's tasks, so skipping it cannot launch a duplicate attempt. The definition leaves this case open.
- **A2.** A directory that disappears during the walk counts as empty (D4). Today such a race fails the scan; the definition does not cover it, and failing on it would make the scan depend on the timing of a concurrent discard.
- **A3.** The new rule and the unreadable-record rule are two ADDED requirements of `stage-sessions`, next to "Local state directory", instead of new text inside that requirement. Its description is 480 characters; adding the rule would take it past the 500-character limit that `openspec validate --strict` enforces on main specs, and splitting it is a change of its own. "Local state directory" is left unchanged.
- **A4.** The count in the error message appears only when more than one record cannot be read, so the single-record message stays exactly as today.
- **A5.** The plugin README's attempt directory listing and its paragraph on a record that cannot be parsed are updated, though the definition lists only the glossary, because they would otherwise describe the old scan.

## Implementation notes

- **A6 (implementation).** Three existing tests (`launch.test.ts`, `select/step.test.ts`, `select/step-task-loop.test.ts`) planted their unreadable record at `<state>/attempts/broken/record.json`, which is off an attempt's shape and is now skipped, so those steps advanced instead of being `not-evaluable`. Their fixtures now plant it at `<state>/attempts/beads/broken/implement/1/record.json`; their assertions are unchanged. No source file outside `state.ts` changed, and no caller of `listRecords` changed.

## Risks / Trade-offs

- [A record written by a future version under a new source is not seen by this version] → Accepted (A1): this version cannot act on that source's tasks anyway.
- [A stray record at an attempt's own location (for example, one copied by hand) still stops every run] → Unchanged by design: per-task isolation is agentic-task-18kh.
- [A session could still plant a file at another attempt's own location] → Out of scope: sessions are told to work in their own attempt's directory, and such a record is read as today.

## Migration Plan

None. The change only narrows what the scan reads; records at their own locations are read as before. Rolling back is reverting the release; the scan then reads deeper records again, as in 3.1.0.
