# Design

## Context

See proposal.md for the motivation. What exists today:

- **The primitives** (`label-triage/trackers/beads-sync.ts`): `remotes`, `pull` with its conflict check, `push`. The order that uses them, with the one retry, is private to `triage-push.ts`. Its worst case, 570 s, was built for a command with 600 s.
- **Host requests** (`hosts/`) have limits of 120 s (`status`), 3 min (`discard`), 5 min (`transition`) and 10 min (`launch`). `status`, `launch` and `discard` hold the host's run lock. The contract ends the Rex session of a request when its command ends, so nothing can go on pushing in the background.
- **The parsers of the exchange are strict**: a key the other side does not know makes the answer malformed.
- **Beads tasks stay on the loop's machine** through one check, `beads` in `dispatch/eligible.ts`.
- **`agentic-task-5k9t5`** is merged ([#238](https://github.com/pabloimrik17/daily-agentic-task-force/pull/238)). Its step `beads-pull` runs after `quota-gate` and before `select`. Its data, which later steps read from the results of the run, is `pulled`, `no-remote` or `failed` with the kind and the error. After a failure `select` reads no Beads task. `pullBeads` in `beads-pull/pull.ts` is its sequence: remotes, pull, conflict check.

### Tried on throwaway databases

Two embedded databases of bd 1.3.4 with a local directory as their remote:

| Case | Result |
| --- | --- |
| Each side adds another label to the same task | Second push rejected as behind; after a pull, no conflict, and both labels are there |
| The host writes the state and removes `taken`; the loop's side adds a label and a comment | The pull merges them, with no conflict |
| A task created on one side and not pushed | The other side does not find it, before or after its own pull |
| The same task once pushed | Found only after the other side pulls |
| A push with nothing to push | Exit 0 |
| `bd sql`, to compare the local head with the remote's | Refused in embedded mode, which is bd's default |

Not covered: the time of a push on a large database (33 s is the definition's measure), a server-mode database as a remote's client, and two real hosts.

## Goals / Non-Goals

**Goals:**

- The loop never decides on Beads data that a host has already changed, once that host can push.
- No launch, status or transition is lost or repeated because a push was slow or failed.
- One push sequence in the code.

**Non-Goals:**

- Making a push faster.
- Checking that two machines use the same Beads database. A different one shows as D7's mismatch.

## Decisions

### D1. The machine that asked requests the push

Requests never push. Their answers carry `beads.unpushed`, and the asker then sends `push`, an operation of its own.

- `status` has 120 s and its loss makes the host unreachable for the iteration. A push of 33 s, up to 225 s when bd's integrity check is slow, does not fit.
- A `launch` that runs out of time puts the host out. A slow push must not do that to a session that started well.
- `status`, `launch` and `discard` hold the host's run lock, which a push does not need.
- It also repairs itself: after a crash or a failure, the next `status` still says `unpushed`.

In an iteration the call is chained to each host's own `status` promise, so the hosts push in parallel and a slow one holds back only the end of `reconcile`. The person's `--discard` and `--transition` do the same through `dispatch/ask-for.ts`.

*Alternative:* push inside each request, with longer limits. Rejected: every iteration would wait longer for a host that hangs, and a lost answer would hide a finished launch.

*Alternative:* always send `push` after `status`, with no flag. Rejected: 2 to 3 s and a Rex call per host in every iteration, and it says nothing about failures.

### D2. What counts as a write

The Beads tracker is wrapped once, where the trackers are made. Before `addLabel`, `removeLabel`, `closeTask`, `cancelTask`, `updateDescription`, `addComment` or `writeState`, the wrapper checks whether another machine reads the task: it has an attempt with a `dispatch` here, or another host holds it, with a launch of this machine's loop still open there or as the task's host. If so, it writes the record of D3. When the pointers, or the attempt records of this machine that tell whether a later session was here, cannot be read, the task counts as held: at worst one push carries nothing. No mode has to remember to push, and modes added later are covered.

`dispatch.json` is written before the attempt's record, and the record before `taken`, so the first write of a launch is already seen as dispatched. `--transition <source>:<task>` takes no attempt id, and the check by task covers it.

An attempt launched by hand on that machine has no `dispatch`, so nothing changes there.

*Alternative:* a list of modes that push. Rejected: the definition's own list missed `status`, `discard` and `return`.

### D3. The record: `beads-unpushed.json`

One file in the state directory of the machine that writes, a host or the loop's machine, written atomically, with a schema and a random token that changes with each write to Beads. A push reads the token first and, when it succeeds, writes that token to a second file, `beads-pushed.json`. `noRemote` also writes it. The machine has writes to push while the two tokens differ, so a write made during the push still counts. The record is never removed.

A reader reads `beads-pushed.json` first and the record second, so it never misses a write noted between the two reads. A `beads-pushed.json` that is missing or cannot be read counts as no push.

It is written before the write to Beads, marked as being written, and again after it without the mark. A push that reads a marked record still pushes but does not write `beads-pushed.json`, unless the mark is older than the longest a write can take or dated in the future, so a crash between the two costs only the pushes made until then and one more.

*Alternative:* ask bd whether the local head is ahead of the remote's. Rejected: `bd sql` does not work in embedded mode, and other sessions' writes would make the loop push for them.

*Alternative:* reuse `triage-unpushed.json`. The definition excludes it, and the start of each triage phase deletes it.

### D4. One sequence, with a deadline

`pushBeads(sync, { left })` in a module beside `beads-sync.ts`: `remotes`, `push`, and on `behind` a `pull` and one more `push`. It returns `pushed`, `no remote` or `failed`, and whether it retried. `left` bounds each call by what remains, and no call starts without time. `push` and `remotes` gain an optional time limit, as `pull` has.

| Caller | Time for the sequence |
| --- | --- |
| Triage push | No deadline: today's limits, unchanged |
| A command on the host | What is left of 9 minutes from its start, the bound the runner already uses under the Bash tool's 10. It leaves 5 s for a call that ignores its limit |
| `push` request | 280 s, inside its limit of 5 minutes |
| The loop's machine before a launch | 280 s |

`runTriagePush` keeps its record, its report and its texts, and its tests must pass unchanged.

### D5. Commands on the host push in `run.ts`

After the mode has printed its report, `run.ts` pushes if this process wrote (the wrapper of D2 says so), and tells the result in one line on the error output. The report comes first because the session may lose what follows: if the Bash tool stopped the command during the push and no report had been printed, the session would run a transition that already happened. The line stays out of the report, so with `--json` the output is still one document. `commands/run.md` already gives each of these commands 10 minutes. This covers persist, transition, answers, return, close, discard and a pipeline run by a person on the host. `--host-request` is the one mode that skips it (D1).

### D6. A host pulls in `status` and before a Beads `launch`

`status` pulls because the host judges its waiting tasks from its own copy. Without a pull, a label changed on another machine would leave a task excluded for good: the loop sees one stage and the host answers for another.

The pull is the sequence of `beads-pull/pull.ts`, which runs here as a call and not as a step. It runs under the run lock, before the attempts are reconciled, within 45 s in all: the deadline of D4 bounds its three calls, the conflict check included, whose limit was fixed at 30 s. It takes 2 to 3 s on the real database. The answer gains:

```text
beads: { state: "in step" | "not enabled" | "no remote" | "failed" | "not checked", reason?, unpushed: boolean }
```

`not checked` is for a run lock held by another run. A failed pull makes the host's Beads tasks `unreadable` in its answer and does not touch the other sources. The loop tells such a task as `no host`, with the host's reason (D8); only when another run held the host's run lock does it say "its host is out", as for any source.

`launch` pulls again, since the loop's machine has just pushed (D7). On failure it answers `waits` with a new code, `beads-pull`, before it writes anything.

### D7. The loop's machine pushes first

`launch` pushes the local database before it writes the pointer. It pushes always, because no file or bd command says whether other sessions left something unpushed, and a push with nothing to do succeeds.

After a failed push the loop's memory (`HostMemory`) keeps the reason, and `eligible.ts` refuses Beads tasks to every other host. Without this, the most advanced Beads task would be selected in each iteration and nothing would launch. Each later iteration pushes again beside the hosts' `status` calls and forgets the failure once one succeeds. `reconcile` waits for that push, as for the hosts' pushes, so it has ended before the `beads-pull` step starts. It does not wait for an inventory, which never comes with the update checks off.

While another host is listed, an iteration also pushes there when the record of D3 tells of writes to push. The push before a launch never comes for a task that its host leaves out of its answer because of labels that only this machine changed. Every push that works clears the record, the one before a launch included.

For the same reason, a host that answers `not-open` or `stage-moved` for a Beads task, after a push here and a pull there, is remembered beside the unmet prerequisites: that task, at that stage, not on that host, until the next inventory. The exclusion is `no host`, not `prerequisites`, so the task is not told as stuck. The two databases then differ for a cause that another iteration does not change.

*Alternative:* only the host pulls, and a task it does not have is set aside until somebody pushes. No wait, but `label-triage` writes labels that nobody pushes, so new tasks would usually be set aside. The person chose the push.

### D8. Eligibility

The `beads` check of `dispatch/eligible.ts` no longer refuses every other host. It refuses one whose `beads.state` is not `in step`, or all of them when the loop's machine has no remote or its last push failed, always with the detail. That the loop's machine has no remote is the `no-remote` of its `beads-pull` step. A failed pull needs no rule here, since `select` then reads no Beads task. `select` and `dispatch` read it as they do now.

A task whose own host is refused for Beads is excluded as `no host`. It is not stuck, since the reason is the host's and goes away by itself or shows in the report.

### D9. Version 2 of the exchange

New operation, new key in three answers, new `waits` code: a version 1 loop would call these malformed, so both schemas go to `v2`. The existing rule then applies: an updated host is out as `version unreadable`, with its attempts and slots kept, until the loop restarts.

### D10. Notices

The lines are in the delta of `autonomous-loop`: `⚠` when the push of a host or of the loop's machine starts to fail, `⌂` when it works again. The memory follows `loop/silent-hosts.ts`. The report of every iteration has the reason in `reconcile` or `launch`.

## Deviations found while implementing

- **Rules of [#238](https://github.com/pabloimrik17/daily-agentic-task-force/pull/238) said the opposite of D7**: no iteration pushes Beads, no step but `beads-pull` pulls, and some runs, or a run after its launch, run no `bd` sync command. They keep their meaning, with the pushes around dispatched work and the pull that retries one as the exception. The requirements "The Beads pull step", "Runs that do not pull Beads", "The triage of a run uses the run's pull" and "Runs that open no triage phase" say so. The person approved these corrections on 2027-01-02.
- **The record of D3 is written again after the write to Beads**, not only before it. The record made before the write is marked, and the one made after it has no mark, so the next push that succeeds can clear it without waiting for the mark to expire.
- **The record of D3 is never removed; a push writes the token it carried to `beads-pushed.json`.** D3 first had the push remove the record when its token was still the same. While it was cleared the record was missing for a moment, so a process killed then lost a write not yet pushed. The person approved the change on 2027-01-02.
- **The loop's machine also pushes what it writes to a Beads task that another host holds.** `label-triage` can write to such a task, and D7 pushed only before a launch, so its host never read the change and left the task out of its answer for good. The wrapper of D2 now notes that write too, the next iteration pushes it, and a run started by hand pushes it at its end. The person approved this on 2027-01-02.
- **The QA on two real hosts (task 6.2) is done in the QA stage**, after the verification and the code review, as the person decided on 2027-01-02. The implementation covers the sync with two real databases on one machine (task 6.1).
- **A push also counts a late exit as a timeout.** `bd` can trap the signal of its time limit and exit 0, which would read as pushed and clear the record. The pulls already had this guard; the triage push keeps today's behaviour.
- **A host that is out and holds no open attempt is not asked to push again**, unless it is out only for having no quota: that one is still called. A `push` only follows an answer of the same host, and the main spec of `host-requests` makes no call to such a host. The failure stays in the loop's memory until an inventory brings the host in. Its tasks wait for it in any case. "A failed push is told and repeated" now says each iteration whose `status` call the host answers. The person approved this on 2027-01-02.
- **A run lock held on the task's own host is told as "its host is out"**, as for a task of any source, and not as `no host`. That exclusion comes first, as the requirement "A task no host can take is excluded" orders them.
- **A Beads task whose own host is in with quota is `no host` when Beads is not in step there or that host reads it differently**, unless another run holds its run lock or another exclusion comes first. The requirement "A Beads task its own host cannot take" says so. The person approved this on 2027-01-02.
- **Details settled while implementing.** After a repeated push that worked, a Beads launch elsewhere still makes its own, so an iteration can push twice: something may have been written after the first. An answer that launched nothing (`busy`, `waits`) is also followed by a push when it says there are writes. `--discard` from the loop's machine asks for the push after it releases its run lock. When the record cannot be cleared after a push that worked, the command says so and the next one pushes again. A long-lived `--loop --apply` process makes no push when it ends; the record stays for the loop that dispatched the work.
- **The 9 minutes of a command on a host bound its push, not the whole command.** A full run started by hand that got the run lock at once has no time limit. The person approved this on 2027-01-02.
- **With no remote, or when another push already carried the writes, a command makes no push and prints no line**, because nothing is left to push. The person approved this on 2027-01-02.

## Risks / Trade-offs

- [Two pushes and one launch in the same iteration hold the loop's run lock about 70 s more] → only when a Beads task goes to another host. A run by hand waits up to 5 minutes for the lock.
- [A host whose push always hangs costs up to 5 minutes in every iteration] → it is told once with `⚠` and named in every report. Emptying `hosts` or fixing the remote ends it.
- [The push carries everything in the host's database, a person's own unpushed writes included] → that is how `bd dolt push` works, and the triage push does the same.
- [Both machines write the same field of the same task and the pull conflicts] → the runner never resolves it. The host is out for Beads tasks with that reason, and its other tasks go on.
- [A process killed in the middle of a push] → the two tokens still differ, so the next command or iteration pushes again.
- [A person who works on the task from a third machine sees `taken` only after its push and their own pull] → as today between machines, but shorter.

- [The pull inside `status` takes up to 45 s of its 120 s] → it took 2 to 3 s when measured. A host that runs out of time is unreachable for that iteration only.

## Migration Plan

None. The hosts get the version through the inventory. Rollback: let the open dispatched attempts of Beads tasks end or discard them, then go back. An earlier version ignores `beads-unpushed.json` and `beads-pushed.json`, and one `bd dolt push` on each host sends what is left.
