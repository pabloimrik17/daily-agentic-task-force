# Design

## Context

See proposal.md for the motivation, and ADR 0023 for why the agent declares the block and why a separate limit exists. What shapes the approach:

- `reconcile.ts`: `decide()` turns the observed session and the two proofs into `finalise`, `completing`, `retain` or `observe`. A session that is open with no proof is always `observe`. A `retained` record is never evaluated again.
- `record.ts`: `OPEN_STATES` and `doesHoldTask()` answer "does this attempt hold its task?" for select, launch, transition, discard, the merge and the host's answers. `capacity/step.ts` uses the same list for "does it occupy a slot?".
- The parsers of an attempt record, a dispatched pointer, a host request and a host answer are strict. They reject an unknown key or value, and one file that cannot be read stops the whole run. Sessions of an earlier plugin version read the same state directory, because a session keeps the version it started with.
- `readPointers()` parses every `.json` file in the pointers' directory as a pointer.
- In Rex, an agent that reports no status reads as `busy`. In Agent of Empires, `starting` and `creating` read as `busy` too.
- `capacity` runs right after `reconcile`, and its `wait` ends the iteration before `quota-gate`, `select`, `launch` and `label-triage`.

## Goals / Non-Goals

**Goals:**

- One answer to "does this attempt occupy a slot?", apart from "does it hold its task?".
- A blocked attempt that passes after all is finalised with no special path.
- Every file and answer stays readable by an earlier version, in both directions.

**Non-Goals:**

- The non-goals of the task: sessions that wait for an answer, sessions that stop without declaring a block, Inbox messages, and retrying or discarding by itself.
- A second stage summary or logbook entry for an attempt that passes after a block (see Risks).
- Any change to how Rex's status is read. Pull request #253 does that.

## Decisions

### D1. `blocked` is an outcome of the existing marker, with the reason in `summary`

The schema stays `autonomous.result.v1` with the same keys. An earlier version reads the outcome as unknown and the marker as absent, which is today's behaviour.

`readMarker()` gives back a declared block as a result of its own, neither valid nor absent, so no caller can take it for a proof. It carries the reason and the block's identity, a digest of the file's bytes. The `marker` field of the report keeps its shape: `ok: false` with the reason `stage blocked: <reason>`. When the session ends, `retain()` uses that text, so the retained reason names both.

### D2. The attempt stays `started`, and a file beside the record keeps the block

`block.json`, schema `autonomous.block.v1`, bound to its record by `pendingAt` like `advice.json`, written atomically under the run lock:

| Field | Meaning |
| --- | --- |
| `marker` | the digest of the marker that declared it |
| `reason`, `at` | the reason, and when a run first read it |
| `seenIdle` | a run has seen the session open and not busy since then |
| `resumedAt`, `workingAt` | null while blocked; when it resumed, and when a run last saw it working |
| `told` | an iteration of a loop has told it |

`readRecord()` adds it to the record in memory as `block`, and `writeRecord()` leaves it out of `record.json`.

Alternatives: a new attempt state `blocked`, or a key in `record.json`. Rejected: an earlier version would reject the record and stop every run. Modelling it as `retained` was rejected too: work that passes after a resume would never be finalised.

### D3. One pure function decides the block's next state

`nextBlock()`, given the recorded block, the declared one, whether both proofs hold, the observation and the time, runs in `reconcileStarted()` when the decision is `observe` or `completing` and the stage is implemented. The first row that applies wins:

| Now | Seen | Next |
| --- | --- | --- |
| any | both proofs hold, and the agent is busy | no block: the file is removed, and the attempt is completing like any other |
| any | a declared block whose digest is not the recorded one | a new block, `seenIdle` = not busy, not resumed, not told |
| no block | no declared block | none |
| blocked, `seenIdle` | working | resumed, `workingAt` = now |
| blocked | open and not busy | `seenIdle` |
| resumed | working | `workingAt` = now |
| resumed | not working, and 30 minutes or more since `workingAt` | blocked, `seenIdle` |
| any other | | unchanged |

The digest, and not the reason, identifies a block, because the old marker stays on disk while the person goes on in the session. It also catches two blocks between two runs. A marker that is missing or cannot be read never undoes a block.

Without `--apply` the function runs and nothing is written, so the report and `capacity` say what a run would do.

The 30 minutes are a constant in code, not a setting: the definition asks only for the limit to be configurable.

### D4. `working` is a fact of its own in the observation

`Observed` gains `working`: true for a Rex status record `working`, and for `running` in Agent of Empires. `busy` keeps its meaning and its use in finalisation. Resuming needs `working`, and being seen idle needs `open` and not `busy`, so an agent that reports no status is neither. It is not saved in `observed` of the record, and it does not travel in the host's answer.

### D5. One predicate for the slot

`attempts/slot.ts` holds the rule: an attempt occupies a slot when it is `pending`, `created`, or `started` and not blocked, or when it owes a cleanup. `OPEN_STATES` and `doesHoldTask()` stay as they are, so select, transitions, discard and the stage commands work in a blocked session as in any other.

`capacity` takes each attempt as `reconcile` left it. Three cases need care:

- **Dry runs.** The state does not change there, so an attempt whose action is `retained` or `ambiguous` counts as retained.
- **Attempts of a task that a task loop follows.** `reconcile` does not take them. It carries their ids in `leftOpen`, and now also which of them are blocked or retained, from the records.
- **Attempts on other hosts**, from D8.

`dispatch/order.ts` reads the same lists, so a host is not avoided because blocked attempts wait on it.

### D6. The blocked limit is a `wait` of `capacity`

`CapacityData` gains `waiting`: the attempts that count, the limit, its source and whether it is reached. In an iteration of the loop, a reached limit makes the step `wait` with its own reason, ahead of the full kinds. The kinds are not shown as full, because they are not.

The key is `runner.blockedLimit`, an integer of 1 or more, with 5 as the shipped default. 0 is rejected: it would stop the loop for good. Like `merges`, it has no flag.

An attempt whose launch is not known to be named counts, as it does for a slot.

### D7. What the loop tells

- **The line comes from `reconcile`**, not from `select`, which often does not run. An attempt whose block is not told and that an iteration of a loop takes is marked for the notices, and the same write sets `told`. So a run outside the loop that reads the block first does not swallow the line, and a restart does not repeat it.
- **The count** is the attempts that are blocked and not resumed in the `reconcile` data, on any host, attempts of named launches included. The blocked limit counts differently (D6), so its reason says how many "wait for you", never how many are "blocked".
- **Stuck tasks.** A blocked attempt makes its task stuck in the report. Its stuck notice and its place in `need you` are left out: the block has its own line and its own count.
- **Task loops.** A row beside `retained` ends the task loop with `needs you: <attempt> blocked: <reason>`. `launch` waits first for a supplied task's blocked attempt, with the same reason, as it does for a retained one.
- **Silent and failing hosts.** Their lines say that attempts keep their slots only of those that occupy one.

### D8. Other hosts

The host runs D3 on its own files during a `status` call. The answer's attempt gains one optional key, `block`, with the reason, when it was declared, whether it is resumed, and its digest. `action` stays `observed`.

An earlier loop rejects an unknown key, so the host sends it only to a loop that can read it. The loop says so with an environment variable, `AUTONOMOUS_READS_BLOCKS=1`, in the command line that `hosts/ask.ts` builds for a `status` request. An earlier host ignores the variable.

| Loop | Host | Result |
| --- | --- | --- |
| this version | this version | the block travels |
| earlier | this version | no variable, so no key: the attempt is open, as today |
| this version | earlier | the variable is ignored: no block, as today |
| earlier | earlier | as today |

Alternatives: a key in the request, rejected because an earlier host calls the request malformed. A second schema with a fallback, rejected because it costs a second call in every mixed iteration. Comparing versions, rejected because the release number is not known here.

When the host's run lock is held, the answer gives the block as `block.json` holds it.

On the loop's machine, the last answered block and whether it was told are kept in `<state>/dispatched-blocks/<launch>.json`, a directory apart from the pointers because `readPointers()` parses every file of its own. While the host is silent, that file decides the slot, the count and the limit. An answer with no block removes it. It is written before the iteration's notices, like a pointer.

### D9. The prompts

`stages/prompt.ts` renders the marker section. For a prompt with any blocked path it also holds the `blocked` marker. That is not the same as having the section "If you are blocked": the `HITL` proposal has no such section, and its failed return declares a block. The marker comes with these rules: write it only where a step says to declare the block, as the last thing you do; if a person goes on with you, continue from the step that stopped you; replace the marker when the stage completes, and write a new one, with a new time, when you block again.

These are all the places in `src/stages` that end with no marker:

| Place | Now |
| --- | --- |
| `openspec-stage.ts`, `blockedSection()` | declares the block |
| `openspec-stage.ts`, `afkTransition()`, refused twice | declares the block |
| `wrap-up/prompt.ts`, the transition refused twice | declares the block |
| `proposal/prompt.ts`, persist or return mode failed twice | declares the block, `AFK` and `HITL` |
| `proposal/prompt.ts`, the `AFK` transition | runs it once more, then declares the block |
| `openspec-stage.ts`, `proposal/prompt.ts` and `wrap-up/prompt.ts`, `HITL`: "Later", or an answer not applied | unchanged: waits for the person |
| `grill-me/prompt.ts`, a close that fails | unchanged: a person has just confirmed it |
| `ready-to-merge/prompt.ts`, a transition or a merge refused | unchanged, and a gap: see assumption 7 |

The sentences that say "the attempt is kept once this session ends" change with them, because the session stays open and the attempt is told at once.

## Assumptions

Made without a human, as the task is `AFK`. A reviewer can overturn any of them:

1. The refused `AFK` proposal transition is a blocked path. The definition names "a transition refused twice", and this one stops after the first refusal, with nobody in the session. It now gets a second run, like the other stages.
2. "Apart from the `need you` count" means that a blocked attempt is not in both counts, and that its task gets no stuck line.
3. At the blocked limit the iteration stops at `capacity`, as it does when every kind is full. So `select` and `label-triage` pause too: no task merged by hand is finished, no draft is marked ready and no task is marked until the count falls.
4. A run without `--task` outside the loop is not bound by the blocked limit, because only the loop is. Its attempts count, as they occupy slots.
5. Every blocked attempt an iteration takes is in the summary count, also one of a named launch, which the limit leaves out.
6. An empty reason reads as `no reason given`, because losing the block would cost more than a poor reason.
7. `HITL` paths that end with "Later" or with a refusal told to the person declare no block, and neither does a log mode that keeps failing after the transition was applied. They are sessions that stop without declaring a block. So is a `ready-to-merge` session whose transition is refused before anyone is there: it keeps its merge slot and the loop says nothing. The definition asks for the paths that end blocked today, and that prompt has none, so this gap stays for a follow-up task.
8. Thirty idle minutes are counted between observations. The release can come up to one interval late. It can also come early, because work between two observations is never seen: with an interval of 30 minutes or more, one idle observation is enough.

## Risks / Trade-offs

- [Persist mode and log mode post once per attempt. An attempt that blocks and then passes keeps the stage summary and the logbook entry of its block, and the next stage reads that summary] → Not fixed here: it happens today, and changing what those modes post is a separate decision. The stage summary of this stage names it, for a follow-up task.
- [A background command that wakes a blocked agent looks like a person who goes on] → The attempt takes a slot and releases it after 30 idle minutes.
- [A person who answers before any run saw the session idle is not seen to resume] → The attempt works with no slot until a run sees it idle and then working. Passing is still finalised.
- [Blocked sessions stay open and use memory] → The blocked limit bounds those the loop launched.
- [After the update, five retained attempts stop a loop that ran before with free slots] → The reason says what to do, and the README's upgrade note says it too.
- [An earlier version run on the same state reads a blocked attempt as occupying its slot] → Accepted: that is today's behaviour.
- [#253, #200, #185 and #183 change `reconcile.ts`, the notices, the record's readers and the wrap-up prompt] → The rules sit in new files (D3, D5), and the first task brings the branch up to date. This change does not modify "Observed session state in Rex", which #253 does.

## Migration Plan

No data to migrate. An attempt that blocked before the update has no `blocked` marker and keeps its slot until it is discarded, or until its agent is asked to write one. Retained attempts free their slots at once. Rollback is reverting the change: earlier versions ignore both new files.
