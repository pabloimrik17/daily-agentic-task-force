# Design

## Context

See proposal.md, "Why", and [ADR 0015](../../../plugins/autonomous/docs/adr/0015-named-launches-occupy-no-slot.md). The current state that shapes the approach:

- `AttemptRecord` (`plugins/autonomous/src/attempts/record.ts`) says nothing about who launched it. `parseRecord` in `state.ts` is strict: it rejects unknown keys. `agentArgs` is the precedent for a field that older records lack and that parses as `null` (design D5 of the archived `add-stage-pull-request-and-logbook`).
- `launch.ts` already knows whether a launch is named: `ctx.args.task !== undefined`, with or without `--loop`. `begin()` writes the `pending` record, and every later state change spreads that record.
- `reconcile` hands `capacity` two things: `attempts` (the records it took, each with its action and state) and `leftOpen` (the ids of the open attempts of tasks a live task loop follows, which a run that is not that task loop leaves alone; design D10 of the archived `add-task-loop`). `capacity`'s `openIds` counts both. Under the new rule `leftOpen` still matters: an attempt the loop launched for a task that a task loop now follows reaches `capacity` only through it, and it must keep counting.
- `select`'s `slots(ctx)` turns `capacity`'s `full` flags into `no-free-slot` exclusions, applied after every other exclusion. Its `wait` reasons are grouped by exclusion, largest first. `stepLine` in `loop/notices.ts` prints `reasons[0]` of the first step that did not advance, so the 242 `no-free-slot` tasks were hidden behind `368 classification`.

## Goals / Non-Goals

**Goals:**

- The launch kind is decided once, at launch, and read from the record afterwards; nothing guesses it from live task loops.
- `capacity` stays a pure count over `reconcile`'s data. It reads no file and writes nothing.
- Records already on disk keep parsing and keep counting.

**Non-Goals:**

- No change to the task-loop spec: none of its requirements mentions slots (see "Assumptions", A5).
- No overall cap on open sessions, and no change to the quota gate (ADR 0015, "Consequences").
- No change to what `select` excludes or in which order.

## Decisions

### D1. The record gains `named: boolean | null`

`AttemptRecord.named` is `true` for a named launch (`--task` given, once or in a task loop), `false` for a launch whose task selection chose, and `null` for a record written before the field existed. `begin()` in `launch.ts` sets it from `ctx.args.task !== undefined` in the `pending` record; no later write touches it. `parseRecord` accepts the key, reads it absent as `null`, and rejects any value other than a boolean or `null`. The schema id stays `autonomous.attempt.v1`.

An attempt occupies a slot unless `named === true`, so a `null` record counts, as the definition requires.

Alternatives: a string `launch: "named" | "selected"` says the same with more to validate. A separate file beside the record (for example `launch.json`) would let older builds read new records, since they ignore unknown files, but it splits one fact about the attempt across two files, and reconcile would read it for every record. The precedent of `agentArgs` accepted the same cross-version limit; see "Risks".

### D2. `ReconcileData` carries the named ids

`ReconcileData` gains an optional `named?: AttemptId[]`: the ids of every record, taken or left open, that holds its task when reconcile reads it and whose `named` is `true`, sorted. It is absent when there is none, as `leftOpen` is. `leftOpen` keeps its meaning (every open attempt left to another runner) and its shape.

`capacity` keeps computing the open ids as today, from `attempts` and `leftOpen`, then splits them: an id in `named` goes to the kind's not-counted list, every other one is counted. So a loop-launched attempt of a followed task (in `leftOpen`, not in `named`) counts, and a task loop's attempt counts nowhere, whichever run reads it.

Alternatives: putting `named` on each `ReconciledAttempt` and turning `leftOpen` into `{ id, named }[]` carries the same information, but changes the shape of a field other code and tests read. A capacity step that read the records itself would duplicate reconcile's reading and break the rule that it counts from the attempts as reconcile left them.

### D3. Each kind lists its named attempts apart

`KindCapacity` gains `named: AttemptId[]`, the open named attempts of that kind in id order. `occupied`, `attempts` and `full` count only the attempts that occupy slots. The step's reasons (`work slots 1/2`) and its `wait` reason do not change. The text report prints the named attempts after the counted ones, each as `    <id>  named, not counted`. With `--json` they appear only in `named`.

### D4. The slots-full line comes from `select` and `capacity` data

In `notices.ts`, when the step that stopped is `select` with outcome `wait` and its data's `excluded` holds at least one task whose reason is `no-free-slot`, what happened is `⏸ nothing to launch: slots full: <kinds> · <n> wait for a slot`. The kinds are those whose `full` is `true` in `capacity`'s data, in the order grill, work, merge, each `<kind> <occupied>/<limit>`, joined by `, `. `<n>` counts the `no-free-slot` exclusions. The stuck count and the next time follow as today. Every other case keeps `stepLine`.

An iteration that waits at `capacity` (every kind full) keeps its line: `select` did not run, so there is no count of waiting tasks, and the reason already names every kind.

### D5. Retained and cleanup-pending named attempts occupy no slot

D1's rule depends only on the record's `named`, whatever the state, so a retained named attempt and a named attempt whose cleanup is owed occupy none. The definition's non-goal "retained attempts keep their slot until a person discards them" is read as: retention does not free the slot of an attempt that occupies one.

## Risks / Trade-offs

- [An older build rejects the new key] Its `listRecords` throws on the first record it cannot parse, so a loop still on an older version is not evaluable from the moment this version launches an attempt on the machine. → The update check finds the newer installed version and asks for the loop restart; once restarted, the loop reads every record. The README's release note says so.
- [Rollback] The previous version cannot read the records this version wrote. → Finish or discard every attempt this version launched before rolling back, as for `agentArgs`.
- [More sessions than the limits] The loop's limits plus one session per named attempt can be open at once. → Accepted in ADR 0015; the quota gate still holds back every launch.
- [Older records keep counting] An attempt a task loop launched before the change still occupies its slot until it ends. → Accepted by the definition: nothing is guessed from live task loops. A person can finish or discard it.

## Migration Plan

No configuration change and no data migration. Records without `named` parse as before and count. Loops pick the release up through the update check and the loop restart. Rollback: revert the release, after finishing or discarding every attempt launched by this version.

## Assumptions

The task is AFK, so these gaps were decided without a human:

- A1. A retained or cleanup-pending attempt of a named launch occupies no slot (D5).
- A2. The slots-full line appears only when `select` is the step that waited and excluded at least one task as no free slot. An iteration that waits at `capacity`, and a `launch` that waits after `select` chose a task, keep their current lines (D4).
- A3. The line names only the full kinds, as `grill`, `work` and `merge`, in that order, as in the definition's example.
- A4. The record field is `named: boolean | null`, and absent or `null` counts (D1).
- A5. The task-loop spec gets no delta. The definition lists "the related scenarios of `task-loop`", but none of its requirements mentions slots; its behaviour follows from `slot-limits`.
- A6. The text report marks a named attempt `named, not counted`, and the JSON lists it under the kind's `named` (D3).
- A7. A dry iteration counts the same way: the launch kind comes from the records, not from `--apply`.
- A8. Implementation: reconcile builds `named` from every record it read, before it reconciles any, so it can name an attempt it then finalises or aborts. `capacity` lists and leaves out of the count only the open ids, so such an id appears nowhere in the report.
- A9. Implementation: when `select` waited with a `no-free-slot` exclusion but `capacity`'s data is missing or shows no full kind, the summary line falls back to `select`'s own line, since a "slots full" line naming no kind would be wrong. The spec does not cover this case.
- A10. Implementation: the README's stage sections that say "an attempt takes a work slot in the loop" stay as they are. They describe an attempt the loop's selection launched, which still occupies its slot.

No task of `tasks.md` needed a deviation from the proposal.
