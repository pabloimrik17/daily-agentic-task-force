# Proposal

Task: beads:agentic-task-2olz

## Why

The attempt-record scan reads every file named `record.json` under `<state>/attempts`, at any depth. Sessions keep working files in their attempt's directory, in folders they name themselves. On 2026-12-08 (autonomous 3.1.0) a QA session copied the loop's state into such a folder. One of the copied records did not parse, so `reconcile` was `not-evaluable` for over an hour in every loop and task loop that shares the state directory. Each iteration named a different file, and nothing in the runner would have cleared it.

## What Changes

- The scan reads only the record at the top of each attempt's directory, `<state>/attempts/<source>/<task id>/<stage>/<n>/record.json`. The task id takes two levels for `github` (`owner/name#12`) and one for `linear` and `beads`, and `<n>` is a positive integer. A `record.json` anywhere deeper, or anywhere else off that shape, is skipped silently.
- The stage position accepts any directory name. The record's strict parser still validates the stage, so a record of a stage this version does not know still fails, as today.
- The scan reads every record before it fails. When some cannot be read, the error names the first unreadable one in path order and says how many others cannot be read, so the notice stays the same from one iteration to the next.
- An unreadable record at its own location still stops the run as a whole, as today.
- The plugin README's description of the attempt's directory and of an unreadable record says the same. The glossary entry **Attempt's directory** is already on the branch.

No breaking change: no flag, configuration key, exit code or file format changes, and no caller of the scan changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `stage-sessions`: which record file is an attempt's record (only the one at the top of its attempt's directory), and how a run reports records that cannot be read (all read first, the first named in path order, the others counted).

## Impact

- Code: `plugins/autonomous/src/attempts/state.ts` (`recordFiles` and `listRecords`), with tests in `state.test.ts` and `reconcile.test.ts`. None of the eight callers of `listRecords` changes (reconcile, select, launch, discard, the transition guards, receipt and record (`transition/transitioned.ts`), the merge entry).
- Docs: `plugins/autonomous/README.md` (the attempt directory listing and the paragraph on a record that cannot be parsed). `plugins/autonomous/GLOSSARY.md` already defines **Attempt's directory** (commit 7e61d42).
- Stray records already on disk inside attempts' directories are ignored from this version on, and are left where they are.
- Out of scope: stopping only the unreadable record's task instead of every run (agentic-task-18kh); moving sessions' working files out of `attempts/`; any stage prompt, the qa skill or QA evidence paths.
