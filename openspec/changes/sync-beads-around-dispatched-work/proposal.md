# Proposal

Task: linear:DOT-272

## Why

The machines share one Beads database through its remote. Each works on its own copy, as recent as its last pull, and a push or a pull merges the changes of both sides. Nothing makes those pushes and pulls happen around the work that the loop dispatches: what a session writes on another host (`taken`, a stage label, a close) reaches the loop only when somebody happens to push there and pull here. So DOT-271 kept Beads tasks on the loop's machine. This change syncs both ways around the dispatched work and lifts that limit. It is the last subtask of [DOT-267](https://linear.app/monolab/issue/DOT-267/autonomous-distribute-the-loops-work-across-the-machines-available-on).

## What Changes

- **Beads tasks can be dispatched** like any other, to a host whose Beads database is in step with the remote.
- **Host to loop.** Each command that writes to a dispatched Beads task on its host is followed by one push there, however many labels it wrote. A push takes about 33 s.
    - The commands a session runs on the host (persist, transition, return, close, answers) push before they end.
    - The requests the loop's machine sends (`status`, `launch`, `discard`, `transition`) do not push. Their answers say that the host has something to push, and the loop's machine then sends a new `push` request, with its own time limit and without the host's run lock.
- **Loop to host.** The loop's machine pushes its Beads database before it asks a host to launch a Beads task, and the host pulls before it launches one. A host also pulls in each `status` call.
- **A failed push** never undoes or fails the command it follows. It is reported and tried again: by the next command that writes there, and by each iteration of the loop.
- **One shared sequence** for a push: check the remotes, push and, if the push is rejected as behind, pull and push once more. The triage push uses it too and behaves as before.
- The exchange between the loop and its hosts moves to version 2.

With no host listed, nothing changes in how Beads is synced.

**Depends on `agentic-task-5k9t5`** (Beads), merged in [#238](https://github.com/pabloimrik17/daily-agentic-task-force/pull/238): it makes the loop pull Beads in every iteration that reaches selection. Without that pull the loop would never read what the hosts push, and would launch finished stages again.

Not in this change: the loop's own pull and what its failure does (`agentic-task-5k9t5`), resolving Beads conflicts, the record of unpushed triage answers, `--host` for named launches (DOT-268), and pushing what a session writes with `bd` itself, which goes out with the next push of that database.

## Deviations from the definition

- **More commands push than the four it lists** (launch, transition, persist, close). `status` finalises an attempt and removes `taken`, `discard` removes `taken`, and `return` moves labels. Without a push after `status`, the loop would keep reading `taken` and never launch the next stage.
- **The hosts also pull, and the loop's machine also pushes.** The definition has only the opposite direction. A task created or labelled on the loop's machine and not pushed does not exist on the host, even after the host pulls (tried on two throwaway databases). The host would refuse it, and the loop would select it again in every iteration and launch nothing else. The person chose that the loop's machine pushes first, which makes an exception to a decision of `agentic-task-5k9t5`, that the loop only pulls.
- **A failed push does not only wait for the next write.** After the last write of a stage there may be none, so the loop asks again in each iteration.

- **An iteration can call a host more than once.** The parent task has one call per host. The `status` call stays one, and a `push` call follows it only when that host has something to push.

## Capabilities

### New Capabilities

- `host-beads-sync`: how Beads is kept in step between the loop's machine and the hosts it dispatches to: who pushes and pulls, when, and what a failure does.

### Modified Capabilities

- `autonomous-loop`: the notices of a Beads push that starts to fail or works again.
- `host-dispatch`: a host other than the local one can take a Beads task, when its Beads database is in step.
- `host-requests`: the version 2 exchange, its `push` operation, and what the `status` answer says about Beads.
- `autonomous-run`: "The Beads pull step" and "Runs that do not pull Beads". The commands of a push around dispatched work, the pull that retries one included, are the exception to the rules that only the `beads-pull` step pulls and that some runs run no `bd` sync command.
- `triage-sync`: "The triage of a run uses the run's pull" and "Runs that open no triage phase". A push around dispatched work may run in an iteration or after the report of a run, and leaves the record of unpushed triage answers as it is.

## Impact

- **Code** (`plugins/autonomous/src`): `label-triage/trackers/beads-sync.ts` and `triage-push.ts` (the shared sequence); `hosts/` (request, answer, ask); `dispatch/` (eligibility, status calls, launch); the Beads tracker, which notes writes to dispatched tasks; `run.ts`; `loop/` (what the loop remembers of a host, the notices).
- **State**: two new files, `beads-unpushed.json` and `beads-pushed.json`, in the state directory of a machine that writes to a Beads task another machine reads, a host or the loop's machine. Neither is removed; the machine has writes to push while their tokens differ.
- **Time**: about 33 s more in an iteration that launches a Beads task on another host, and as much again after it; about 33 s in one where a host finished a stage of one; 2 to 3 s in each `status` call, in parallel.
- **Hosts**: each needs `bd` with the same remote as the loop's machine, and credentials to push to it.
- **Docs**: the README's dispatch and Beads sections, `commands/run.md` (the line about the push), and the glossary's **Beads push**.
- **Release**: a minor, `feat(autonomous)`. Hosts and loop must both be on it: until the loop restarts, an updated host is out as `version unreadable`, as with any new version of the exchange.
