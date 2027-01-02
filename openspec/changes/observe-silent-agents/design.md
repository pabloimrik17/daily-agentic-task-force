# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- `rex.ts`: `read()` makes the Rex calls of one observation (`process`, `program_status`, a second `process` in `recheck()` when a record's owner differs, `program_resume_records`) and `observed()` sets `busy` when there are no records.
- `reconcile.ts`: `reconcileStarted()` observes, checks the two proofs, and `decide()` turns `busy` and the proofs into `finalise`, `completing`, `retain` or `observe`. Only there are the session's state and the proofs both known. `summarise()` lists under `needsHuman` every attempt whose session is open and needs a person, whatever was done to it.
- `request-status.ts` rejects an attempt with a key it does not know, and so does the parser of an attempt record's observation in `state.ts`. Hosts and the loop's machine can run different versions.
- `rex block call title` answers `{ "title": "…", "owner": { "pid": …, "name": "…" } }`. Its schema says the title is empty when none is set, the owner is left out when the server cannot tell, and that the owner's name should be compared as well as its pid, because pids are reused.

What a Claude Code 2.1.358 that got no answer about status support shows in its title. The first rows come from the task's grill, the last two were recorded for this proposal. Each was seen in one run, in a pseudo-terminal that never answers:

| Moment | Title |
| --- | --- |
| Starting, before its interface is up | `Claude Code`, no symbol |
| Ready, no prompt taken yet | `✳` |
| Working, a running tool included | `◐` and `◑` in turns |
| Waiting on a permission or a question | `✳` |
| Turn ended | `✳` |
| Turn ended, a background command still running | `✳`, then `◐` and `◑` again when the command ended and woke it |
| Asking whether to trust the folder | sets no title |

With status support, its title carries no symbol.

## Goals / Non-Goals

**Goals:**

- Finalise, or report, an attempt of a silent agent without ever closing one that may be working.
- Keep the change readable by hosts and builds on other versions.

**Non-Goals:**

- A second reading, a waiting time, or a comparison between runs.
- A notice of the loop for an attempt that needs a person. `autonomous-loop` ("What gets no detail line") excludes it for every agent, and this change keeps that: the run report tells it.

## Decisions

### D1. The title is the source, read once per observation (human)

Taken in the grill, with the three readings of the title and its rejected alternatives: comparing the screen between runs, `rex wait`, and reports sent from our hooks. See the task's definition.

### D2. The adapter reports a fact; reconcile decides who needs a person (agent)

`Observed` gains one optional field for a silent agent in an open session, with the value `not-working` or `unknown`, absent otherwise. `rex.ts` sets `busy` to false only for `not-working`, and leaves `needsHuman` false. `decide()` stays as it is. After the decision, `reconcileStarted()` derives the flag and the reason:

| Silent agent | Decision | Needs a person | Reason |
| --- | --- | --- | --- |
| `not-working` | `finalise` | no | none |
| `not-working` | `observe`, a proof missing | yes | `the agent reports no status, and its terminal title shows that it is not working` |
| `unknown` | `completing` | yes | `the agent reports no status, and its terminal title does not show whether it still works` |
| `unknown` | `observe` | no | none |

Alternative: `needsHuman: true` from `rex.ts` for `✳`. Rejected: an attempt finalised in that run would be listed under `needs a person` too, and `unknown` cannot be decided there at all.

The first reason does not say that the agent waits for an answer: it may also have stopped without a result, or wait for its own background work.

### D3. The result travels in existing fields (agent)

The flag goes in `session.needsHuman` and the reason in the attempt's `detail`, which is null today for `observed` and `completing`. The text report, `--json`, the host's answer and the loop's machine that reads it carry both already, whatever their version. `session.status` stays `no status`.

Alternative: a field of its own for the reason. Rejected: an older loop machine would reject the whole answer of a newer host.

The text report already ends an attempt's line with its `detail`. Under `needs a person`, an entry whose action is `observed` or `completing` and has a detail becomes `<id>: <detail>`; any other stays the id alone. `needsHuman` in the data stays a list of ids. An attempt on another host is not in that list today and is not added: its own line gives the flag and the reason.

### D4. When and how the title is read (agent)

`read()` calls `title` after `recheck()` and before `program_resume_records`, only when there are no status records, the tool is Claude Code and the agent is in the foreground. It counts when the owner's pid is the foreground's and the owner's name is one of its names. The symbol is the title's first character.

A failed call, a shape that does not parse, a missing owner or one that differs gives `unknown`. None is an error of the observation, unlike the other Rex calls: today's result, busy, is a safe answer without the title. A terminal closed in between is still caught by the `program_resume_records` call, which then reads `gone` as today.

There is no second `process` reading when the owner differs, unlike `recheck()`. There a wrong answer retained a live attempt; here it costs one run's delay, and the next observation reads both again.

### D5. A silent Codex is unknown (agent)

Reading Codex's title is a non-goal, and its titles are not known to carry these symbols with this meaning. So its title is not read. It stays busy as today, and is reported as needing a person once both proofs hold, as the definition asks of any silent agent whose state is unknown.

### D6. Cases with no proofs to judge by (agent)

- **The task cannot be read.** The proofs are neither held nor missing. The run already reports the failure, so no flag is added.
- **A stage this build does not implement.** It can check no proof, so it cannot tell a finished attempt from a stuck one. The attempt is only observed, as "Attempts of unimplemented stages" asks.

### D7. An agent whose status Rex dropped is a silent agent (human)

A reset of the terminal ("Reset Terminal", or a program that prints `ESC c`) makes Rex drop the agent's status records and its title. Nothing Rex answers afterwards tells that agent from one that never reported, so it is treated as silent until it reports again. Decided by a person after the QA found it.

Alternatives: reporting nobody when the title is empty, rejected because a finished silent agent with no title would again wait with nobody told; keeping the last reported status in a file, rejected because it stores new state, compares runs and still misses an agent that no run observed.

### D8. The saved observation holds what the session manager saw (human)

The observation in the attempt's record keeps the adapter's `needsHuman`. It is written before the proofs are read and no code reads it back, so it can say false where the report says true. The run's conclusion belongs in the report.

## Assumptions

Made without a human, as the task is AFK:

- D2 to D6, including the wording of both reasons.
- **`✳` in the seconds after a start needs no handling.** A run in that moment may report a new silent agent as needing a person. It changes nothing on the attempt, and the next run corrects it. Waiting it out would need the waiting time the definition excludes.
- **`✳` while only background work runs is accepted.** With both proofs, the attempt is finalised: the marker is the last thing a stage writes. With a proof missing, the report is a false alarm until the work ends. Only a background command was tried, not a teammate; a stage that waits for teammates is assumed to show the same.
- **Only an attempt of this machine gives the reason under `needs a person`.** Ids repeat across hosts, so one of another host with the same id is not looked at.
- **The pull request also upgrades `js-yaml` 4.3.2 to 4.3.3 in `bun.lock`.** It is outside the proposal. The CVE gate blocked the pull request on GHSA-2xrw-5p2q-h55j, which `main` has as well, and stopped CI before its tests. The package is a transitive dependency of development tools only.
- **The trust question keeps reading as busy.** Claude Code sets no title there, so the title is another process's or none.

## Risks / Trade-offs

- [The symbols are undocumented and were seen in one run per case, on one version] → any other title is unknown: never finalised, and reported once the attempt has both proofs. A later version that showed `✳` while it works would finalise too early, but only once both proofs hold.
- [A silent agent that works on after writing its marker, in the instant its title shows `✳`] → accepted: both proofs hold, as for an agent that reports `done`.
- [An unknown title while the agent writes its last message gives one extra warning] → accepted in the grill.
- [After a terminal reset, the reason says that the agent reports no status although it did before] → accepted in D7: the real Claude Code then showed an empty title, so nothing is finalised for it. An agent that showed `✳` after a reset would be finalised once both proofs hold; only a stand-in did.
- [Tests use recorded answers and cannot see Rex] → a manual check observes a real terminal (tasks.md, group 3).

## Migration Plan

None for data. After the patch release, the first run with `--apply` finalises the finished attempts of silent agents that show `✳`. Rollback is reverting the commit: nothing new is stored.
