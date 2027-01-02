# Proposal

## Why

A stage session that cannot pass its stage explains why, writes no result marker and stops. An interactive session never exits by itself, so the loop sees an open session, says nothing and keeps the slot until a person discards the attempt. At least 7 attempts ended this way, held from about 30 minutes to 40 hours. Closing the session by hand does not help, because a retained attempt holds a slot too.

Task: `agentic-task-o5guv`. ADR 0023 has the reasons, and the glossary defines "Blocked attempt", "Resumed attempt" and "Blocked limit".

## What Changes

- Every path of a stage prompt that ends blocked writes the result marker with the new outcome `blocked` and the reason, as its last step. This includes a refused `AFK` proposal transition, which today stops after one refusal and says nothing.
- A `blocked` marker never completes an attempt. When the session passes the stage after all and replaces the marker, the attempt is finalised as any other.
- A blocked attempt and a retained attempt occupy no slot. The task keeps `taken`, the session stays open and nothing relaunches the stage.
- The loop tells each block once, with its reason, and every summary line counts the blocked attempts, apart from `need you`. A task loop whose attempt blocks ends with the reason.
- When a run sees a blocked session working after having seen it idle, the attempt is resumed and occupies a slot again, even above the limit. It is blocked again on a new `blocked` marker, or after 30 minutes without working.
- With `runner.blockedLimit` blocked and retained attempts (5 by default), the loop launches nothing and says why. Resumed attempts and named launches do not count, and a named launch is never refused for it.
- Attempts on other hosts follow the same rules. With an earlier version on either side they behave as today.

Nothing here is breaking: the new key has a shipped default, and earlier versions still read every file and answer.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `stage-sessions`: the `blocked` outcome, blocked and resumed attempts, the file that keeps a block, the prompt's marker section, the supplied task and the report.
- `slot-limits`: blocked and retained attempts occupy no slot; the blocked limit; the slot of a resumed attempt; the capacity report.
- `label-contract`: the setting `runner.blockedLimit`.
- `work-selection`: a blocked attempt makes its task stuck.
- `autonomous-loop`: the line that tells a block, the blocked count, and what the stuck notices leave out.
- `task-loop`: a blocked attempt ends the task loop.
- `dispatched-attempts`: the block of an attempt on another host.
- `host-dispatch`: the order counts the attempts that occupy a slot.
- `host-requests`: blocks in the `status` answer, across versions.
- `obsolescence-check`, `proposal-stage`, `implementation-stage`, `verification-stage`, `code-review-stage`, `qa-stage`, `external-review-stage`, `wrap-up-stage`: the last step of their blocked paths.

## Impact

- Code, in `plugins/autonomous/src`: `attempts/` (marker, record, state, reconcile, launch), `capacity/`, `sessions/` (what each manager reports as working), `loop/`, `select/`, `dispatch/`, `hosts/`, `stages/` and the configuration.
- Documentation: the plugin's README, `commands/run.md`, `commands/loop.md` and the example configuration.
- State: one new file beside an attempt's record and one beside a pointer. No migration.
- After the update, attempts already retained free their slots and count for the blocked limit.
- No new dependency. Open pull requests #253, #200, #185 and #183 touch the same code.
