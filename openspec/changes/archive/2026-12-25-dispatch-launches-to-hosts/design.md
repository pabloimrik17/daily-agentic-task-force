# Design

## Context

See proposal.md for the motivation, and [pull request #207](https://github.com/pabloimrik17/daily-agentic-task-force/pull/207) for the terms and ADR 0018. What exists today:

- **The inventory** (`hosts/inventory.ts`, `loop/host-inventory.ts`) is kept in the loop's memory as `HostState[]`, and nothing reads it. It knows each host's install path when it reaches the status step, but `HostState` does not keep it.
- **The host contract** (`hosts/rex.ts`) runs a command in a detached block of a temporary Rex session, with a time limit, and kills that session at the end. It runs `sh` with `~/.bun/bin` and `~/.local/bin` added to the `PATH`. The block goes through the account's login shell, but not through its interactive startup files.
- **The steps** share a `RunContext`. `reconcile` returns `ReconciledAttempt[]`, and `capacity` counts from them, by attempt id.
- **Records** are read strictly: an unknown key rejects the file, and one unreadable record makes `listRecords`, and so the run, fail. Extra facts already live beside the record (`launch.json`, `advice.json`). This change adds two such files, `dispatch.json` and `outside-loop.json` (D5).
- **`launch` tries one task** and waits when a precondition fails (spec stage-sessions, "Launch never tries another task").

## Goals / Non-Goals

**Goals:**

- One implementation of launch, reconcile, discard and the transition guards, run where the attempt lives.
- No lost session and no double launch, wherever the loop, the host or the connection dies.
- A task that cannot be placed never costs an iteration.

**Non-Goals:**

- Recovering a host's attempts after the loop's state directory is lost, or when the loop moves to another machine (DOT-264).
- Cancelling host calls on a stop (DOT-276).

## Trial on a real host

Task 1.2 ran on one real host, with the person.

| Check | Result |
| --- | --- |
| Tools resolve | In the block as it was, `wt`, `gh`, `git`, `rex`, `claude` and the enabled trackers' tools resolved, and `openspec` and `pnpm` did not. In an interactive block `openspec` resolved in every call; `pnpm` was seen with the login interactive shell's `PATH` |
| Tools are logged in | `gh` and `claude` were logged in, one read of each enabled tracker succeeded, and the active `gh` account saw every GitHub repository cloned on the host |
| A stage session | A session created by `rexSessions` landed in a window of the project's session, which was already open, and was alive after the temporary session had gone |
| A command past its time limit | With a child process, and with a holder of the plugin's lock, no process was left alive, both in the block as it was and in an interactive one. The lock file stayed, and the next `acquireLock` took it |
| The `sh` line of D4 | It found the runner, and `--host-status` gave a readable answer. It also did with the inventory's rule for the install, run in the block as it was with the login shell's `PATH` added |

An interactive block took about 2 s more per call than the block as it was. Its output, errors and exit code came back as before.

Not covered: a real launch with `wt` and its hooks, a project with no open Rex session, the agent itself running in the session, and `bd` synchronisation with its remote. `--host-request` did not exist yet. The D4 line with the inventory's rule and no `PATH` part was not run in an interactive block.

## Decisions

### D1. The host does the work; the loop asks

ADR 0018 leaves open who finalises. Finalising needs the session manager, the attempt's directory and the workspace, all on the host. So the `status` request runs the existing `reconcile` there, over the attempts of the launches it names, and the loop merges the answer into its own `ReconcileData`, each attempt with its `host`. `capacity`, `select`'s stuck tasks and the notices then work as they do now. Attempt ids can repeat across hosts, so every lookup by id becomes one by host and id.

A run that a person makes on the host reconciles these attempts too: they are ordinary records there. The loop compares its pointer with the answer, so it still tells the end of an attempt that someone else finalised.

Alternative: the host reports raw state and the loop decides. Rejected: it needs further calls for the capture, the session and `taken`, and a second copy of the finalisation order.

### D2. Who answers each reader of local state

Every current reader of attempt records or workspaces, and what changes:

| Reader | For a task on another host |
| --- | --- |
| `attempts/reconcile.ts` | `status` answer (D1) |
| `loop/step-observer.ts` (count of open attempts) | open pointers |
| `capacity/step.ts` | `status` answer; open pointers when the host does not answer |
| `select/step.ts`, `candidates.ts` (open attempt, repository) | pointers; repositories of the `status` answer |
| `select/wait.ts` (review bots, replies, a person's review; marks a draft ready) | `status` answer, checked on the host |
| `merge/wait.ts` (merged by hand, asked later) | `status` answer, checked and finished on the host |
| `select/prerequisites.ts` | the host's `launch` |
| `select/excluded.ts`, `loop/notices.ts` (stuck-task report) | a pointer whose last answer was `retained`; the prerequisites a host answered to a launch (D8) |
| `attempts/launch.ts`, `stage-env.ts` (branch, attempt number) | the host's `launch` |
| `attempts/discard.ts` | `discard` request |
| `transition/mode.ts`, `answer.ts`, `guards.ts`, `receipt.ts`, `ready.ts`, `transitioned.ts`, `merge/question.ts`, `merge/entry.ts` | `transition` request, the whole mode |
| persist, pull-request, log, publish, QA comment, return and close modes (`attempts/open.ts`) | already run on the host, inside the session; elsewhere they fail naming the host |

### D3. One mode, `--host-request`, with an envelope

`hosts/request.ts` holds both schemas and their strict parsers. A request is `{ schema, op, … }`; an answer is `{ schema, op, ok: true, … }` or `{ schema, op, ok: false, reason }`. One flag keeps `args.ts` small and gives the version one place. `--host-status` stays unchanged for the inventory, so a host that is out can still be judged by an older loop.

| Operation | Request | Answer |
| --- | --- | --- |
| `status` | open launch identifiers, `askAgainMinutes` | version, scope, quota, repositories, one entry per launch, waiting tasks |
| `launch` | identifier, the loop machine's name, task, stage | `launched`, with its warnings / `waits` / `busy` |
| `discard` | launch identifier, `releaseWorkspace` | the discard report and whether the attempt ever had a session, or `busy` |
| `transition` | task and `from`, or the answer to its question | the transition or answer report |
| `compare` | model, effort, machine scope, candidates | the raw answer, validated by the loop |

A launch's `failed` is the `ok: false` answer itself, and such an answer has `op: null` when the request named no known operation. A host that cannot read a request's schema adds `unread`, with that schema, to its `ok: false` answer. `waits` carries the code of the wait, so that a prerequisite is told from the rest. `compare` carries the machine scope because the comparison's prompt prints it. Each attempt in a `status` answer says whether a session was ever created for it, which decides the task's host. `waits` has the code `stage-moved` for a task that is no longer in the requested stage. A waiting task whose list or detail could not be read is told as `unreadable`, with no stage when it is not known. `tasks` is null when the run lock was held. A task that the host leaves out of its waiting tasks, such as one that carries `taken`, is left for the next iteration.

The host's runner starts in the contract's interactive block, so its checks find the tools that the person's terminal finds there, `openspec` among them.

`askAgainMinutes` is `merge.askAgainIterations` times the loop's effective interval, since the host has neither the loop's flags nor its file. A request under 64 KB travels in the command line; a larger one, in practice only `compare`, is copied with `copyTo` first and named by path.

Alternative: extending `--host-status` to v2. Rejected: every release that touched the answer would also break the inventory's reading of the host.

### D4. The path of the host's runner

`HostState` keeps the runner path that the inventory found, or `AUTONOMOUS_HOST_RUNNER`'s. A host with open attempts must also be asked when no inventory of this process reached it, and `--discard` and `--transition` have no inventory at all. For those, the same call finds the path on the host: a small `sh` line reads `claude plugin list --json` there and runs the `run.ts` of the install the inventory's rule picks, without updating it. That is the user-scope install of the loop's own marketplace or, for a loop run from a checkout, the first user-scope install with the loop's version. With none, the request fails with a reason that says so. It stays one contract call. The runner path is kept once the host's status was read, and never reaches a report, a notice or the JSON log.

### D5. Pointers, written before the request

`<state>/dispatched/<launch identifier>.json` holds `autonomous.dispatched.v1`: host label, task with title, stage, time, attempt id or null, open. The identifier is a random UUID the loop makes. The sequence:

1. Write the pointer, open, with no attempt id.
2. Ask the host. It writes the identifier and the loop machine's name in `dispatch.json` beside the record, before the record itself, as `launch.json` is.
3. `launched`: save the attempt id. `waits` or `busy`: close the pointer. `failed` or no answer: leave it open, since the launch can fail after its record, `taken` or its session exists. Until a `status` answer settles it, the task and its slot are held.
4. The next `status` names every open identifier, to a host that is out too. The host answers the attempt, which the loop then follows, or `none`, which closes the pointer. A launch still running there holds the host's run lock, and a `status` that finds the lock held answers `unknown` for an identifier with no attempt, so a pointer is never closed under a launch in progress.

The file also keeps whether the attempt had a session and the last state the host answered.

`outside-loop.json` is the other file this change puts beside a record. A run by hand with `--apply` and no `--task` writes it, before the record. Its attempt occupies a slot while it is open, but the loop did not launch it, so the dispatch order leaves it out of the attempts it counts. An attempt from an earlier version has no such file and counts until it ends.

A closed pointer with no attempt id, or whose attempt never had a session, does not make a host the task's host. The others are kept for good; they are small, and the rule that ties a task to its host needs them.

A pointer that cannot be read makes `reconcile` `not-evaluable`, as an unreadable record does: launching without knowing what is open could launch twice.

Alternatives: adopting any attempt the host lists as dispatched (rejected: it needs a loop identity that survives renames, and a second loop would adopt them too); keeping the pointer in `attempts/` as a record state (rejected: earlier versions reject the file and stop).

### D6. Where the calls sit in an iteration

The iteration starts the `status` calls as soon as it holds the run lock and hands their promises to the steps. `reconcile` does its local part, then waits for them. The definition says "in parallel with the local quota gate", but `reconcile` comes first and needs the answers, so the calls run beside its local part. The added time is still at most that of the slowest host.

`dispatch` sits between `select` and `launch`. `label-triage` comes last, after `launch`, as #222 has it. It also runs when `dispatch` does not advance, as it does after a `select` or a `launch` that does not, so the steps it runs despite include `dispatch`. `launch` is then skipped.

The answers live in `RunContext` as one `hosts` value that only the loop sets. With none, every step takes today's path, which is how an unconfigured loop stays identical.

### D7. Eligibility in `select`, the choice in `dispatch`

`dispatch/eligible.ts` is one pure function: task, stage and the hosts' answers in; the hosts that can take it, or one reason per host, out. `select` calls it to exclude (`its host is out`, `no host`), and to know, before it checks prerequisites, whether the task would leave this machine. `dispatch/step.ts` calls it for the selected task and applies the order.

If eligibility were only in the step, the most advanced task on a sleeping host would be selected in every iteration and nothing would ever launch, because `launch` never tries another task.

With hosts listed but none in an inventory yet, the task stays on this machine.

`no host` also covers a task with a host that is in and has quota but cannot take it for a reason of the task: its scope is not accepted there, or it is a Beads task and the host is not the local one. A task whose own host lacks the repository is excluded as repository, from that host's answer.

`its host is out` comes before the repository checks and the waits, since only the host can answer those. `no host` comes after them, so a task that is also blocked or has no repository says so.

### D8. What puts a host out

| What happened | Effect |
| --- | --- |
| `status` past 120 s, or no connection | unreachable for this iteration |
| `status`: from a host that is in, or out only for its quota, an answer that the loop cannot use | out for this iteration, `cannot be read`, with the reason |
| `launch`: `failed`, no answer, past 10 minutes | out, `launch failed`, until the next inventory; the pointer stays open until a `status` answer settles it (D5) |
| `launch`: `waits` on an unmet prerequisite | this host does not take this task at this stage until the next inventory |
| `launch`: `waits` on a prerequisite that could not be read | nothing the first time; at the second launch in a row, the same as an unmet one, for at most 3 tasks at once per host |
| `launch`: `waits` for another reason, or `busy` | nothing; the next iteration reads again |
| Schema not read, either way | out, `version unreadable`, until the loop ends (`StickyHosts`) |
| Quota spent | not chosen in this iteration |
| Listed host that no inventory has yet | takes no task, `not in the inventory yet`, until the next inventory |

A call past its limit leaves no live process on the host, and the lock file it may leave does not make the next request `busy`. A cleanup block that Rex says is already closed counts as gone: otherwise a launch that worked would count as one with no answer.

These live in the loop's memory beside the inventory. With update checks off (`runner.updateCheckMinutes` 0) the next inventory is the next start, as DOT-270 already has it.

The launch limit is 10 minutes because one launch can take 2 for the worktree, 1 for the advice, 20 seconds for the name, 20 for the terminal, and the tracker calls.

### D9. Comparison on a host

`select` builds the request as today and gives it to an executor. Locally that is `claude`; without local quota it is a `compare` call to a host that can take one of the candidates. One round compares tasks of a single scope (#218), so `work` tasks are never sent to a `personal` host. The loop validates the answer with its own rules. `label-triage` needs nothing: a failed judgement leaves its tasks unjudged and the step still advances, and local quota brings them back.

### D10. Scope, and pull request #218

#218 has merged and makes scope a hard rule: a `personal` machine accepts only `personal`, a `work` one both, its own first. With hosts listed, the accepted scopes come from the hosts that are in: `work` when one of them is `work`. The tier order is the loop machine's own scope, then the other. That keeps the grill's decision that selection still prefers the loop machine's scope. The rule stays in `acceptedScopes`, but its callers in `select` and `loop/notices.ts` pass only the machine scope today, so an iteration must also give them the hosts that are in. The notices and the `need you` count follow it. Its use in `attempts/launch.ts`, for a supplied task, keeps the machine's own scope. The specs say this in "Scopes with hosts listed", which takes precedence over what #218 derives from the machine scope, and in the modified "Scope not accepted on this machine". A `work` task that no host can take is excluded as `no host`, which comes before scope not accepted.

### D11. Session title

`auto ⌂ <emoji> <name> (<id>)`: `⌂` already means "host" in the loop's lines. The person asked for a mark in DOT-270's review. The Rex group stays the repository's, so the session sits with the others of its project.

### D12. Beads

A `taken` or a stage label that a host writes to Beads stays in that host's database until something pushes it. The loop would then read the old stage and launch it again. So only the local host can take a Beads task. The rule is one line of D7's function, for DOT-272 to remove.

### D13. A host has a repository when it is cloned there

The `status` answer lists the folders under the host's workspace root, the same names that repository inference reads today. It does not ask GitHub whether the host's account can reach the repository, nor try the other accounts logged in there. The person chose the simplest check for now. A machine with several GitHub accounts can therefore take a task and then have its session use the wrong one. That happens today without hosts too, and choosing the account per repository is a follow-up task of its own.

Alternative: ask GitHub for each repository with each account. Rejected for now: it adds network calls to every iteration, and knowing that some account has access does not make the session use it.

## Risks / Trade-offs

- [A tool may be missing in the contract's block, or the stage session may die with the temporary Rex session that launched it] → the trial found `openspec` and `pnpm` missing in a non-interactive block, which the interactive one settles, and a session that survived. Not covered: a real launch with `wt` and its hooks, a project with no open Rex session, and the agent itself running.
- [A host whose startup files end the shell or wait for input fails every call] → the inventory shows it as that host's reason, before any launch. A call that waits ends at its limit.
- [Killing the block at a time limit may leave the host's runner alive, holding its run lock] → the trial found no live process, and the lock it left was taken by the next `acquireLock`.
- [A hung host with open attempts adds more than the 120 s limit of its `status` call to every iteration: a few seconds when Rex still answers there, and up to 50 s when each call that ends the wait and cleans up hangs too, 170 s in all] → it is the price of asking again each time; a host without attempts is asked only while it is in.
- [A single tracker command that hangs on the host can use the whole limit of the `status` call] → the host then counts as unreachable for that iteration, and its attempts keep their slots. A host judges at most 4 waiting tasks at once.
- [A person who launches a stage by hand on a host makes an attempt that the loop knows nothing about, so it does not count as the task's host] → `taken` still protects the running attempt. The later stage can go to another host, as today between machines.
- [The iteration holds the loop machine's run lock through its host calls, up to 10 minutes for a launch and the same 50 s after it, and a person's run there finds it held] → as with a slow local launch today. [#199](https://github.com/pabloimrik17/daily-agentic-task-force/pull/199) has merged: a run by hand now waits up to 5 minutes for the lock. A host that answers a request does not wait: `launch` and `discard` answer `busy`, and `status` answers without changing anything.
- [A host that runs a loop of its own is `busy` for much of the time, and its loop can launch the next stage of a dispatched task itself] → not supported: one loop per group of machines, said in the README. `taken` still prevents two sessions on one task.
- [Pull requests #218 and #222 edit the same steps and requirements] → #218 has merged. It changed none of the requirements that this change modified then, and "Scopes with hosts listed" is reconciled with its "Scope not accepted on this machine" and "Scope tier before stage" (D10). #222 has merged too, during the verification. It put `label-triage` after `launch` and changed five of the requirements that this change modifies, whose blocks were copied again. `label-triage` also runs despite a `dispatch` that does not advance (D6).
- [A host's active `gh` account may have no access to the task's repository, although the repository is cloned] → not detected before the launch (D13). A read that fails during the launch is that host's `failed` or `waits`, with the reason; one that fails later is told by the session. On the host of the trial the active account saw every cloned repository, and the README says that each host needs the right active account.
- [The loop dies right after it asks for a launch, and restarts before the host's runner takes its run lock] → `status` can answer that there is no attempt, which closes the pointer, and that session then runs without the loop following it. `taken` still prevents a second one, but no iteration of the loop finalises it: the task stays excluded as taken until a person runs `/autonomous:run --apply` on that host. The window is the few seconds between the request and the lock, and a loop that restarts makes its inventory before its first `status`. The crash test stops the loop at each step, but not in this window.
- [A task that would stay on this machine and fails a prerequisite here is told as stuck, even if another host could take it] → accepted: the reason names the prerequisite to fix.
- [A prerequisite that a host cannot read ends the iteration that asked for the launch] → at the second launch in a row that ends so, the task is remembered for that host until the next inventory, as with an unmet one, for at most 3 tasks at once per host. When an inventory follows every iteration, the task can still be tried in each one.

## Migration Plan

None. Without `hosts`, and with no pointer, no path changes. Rollback: empty the `hosts` block and let the open dispatched attempts end, or discard them first. A version from before this change ignores the pointers, so after a downgrade those attempts are finished on their hosts by a run there.

## Deviations during implementation

- Task 1.1 merged `main` into the branch instead of rebasing on it. The branch's commits were already pushed, and pushed commits are never rewritten.
- The contract's block that runs the command is an interactive one, as the Rex app's own terminals and stage sessions are. Reason: `openspec` and `pnpm` were missing without it, and the host's runner needs the environment of the person's terminal there. It takes about 2 s more per call, the inventory's calls included. Rejected: reading the login shell's `PATH` in a line of our own, which takes the same time, is more code, and goes on silently without the tools when a startup file fails. Decided by the human.
- In its cleanup, the contract takes a block that Rex says is already closed as gone, and the released inventory gains the same fix. Reason: a good answer was lost when a cleanup block closed while the contract waited for it. Over the local socket 11 of 139 calls lost theirs, and none of 30 calls to the host did. Decided by the human.
- The path of the runner found on the host (D4) follows the inventory's rule for the install. Reason: the request then runs the same copy that the inventory would have brought to the target. Decided by the human.
- A launch that the host answers as `failed` leaves the loop's pointer open; only `waits` and `busy` close it (D5, D8). Reason: the launch can fail after its record, `taken` or its session exists, and the next `status` answer settles it. Decided by the human.
- A task with a host that is in and has quota, but cannot take it for a reason of the task, is excluded as `no host` and is not stuck (D7). Reason: no exclusion covered it, so it could be selected in every iteration and never launch. Decided by the human.
- The notices have lines that the specs give no text for: `⚠ retained <id> on <host>: …`, `✔ <task> <stage> completed on <host>` for an attempt that a person's run finalised there, `⌂ <host> cannot be read: …` for an answer that cannot be used, and `⌂ <host> answers again`. Reason: the specs ask for these facts, not for their words.
- A stuck task whose scope no machine that is in accepts is kept in the loop's memory, and told once when one accepts it. Reason: it was recorded as told and never shown. A task retained on a host is told and counted in `need you` while that host is out, whatever its scope.
- The data of `select` gains `acceptedScopes`, only in an iteration that knows other hosts. Reason: the notices need the scopes that the iteration accepted.
- Every launch on this machine checks the pointers, the loop's own included, except one that another machine's loop asked for. Reason: a second guard after `select`, since the pointer is what prevents a second session.
- A launch that the host made but whose pointer cannot be saved is `not-evaluable` and names the attempt. The pointer stays open for the next `status` (D5).
- A task loop ends when its task's host is another machine and no attempt of it is open there, with a reason that names the host. So the scenarios of "A task loop keeps waiting" are of a task whose host is this machine, or that has no host. Reason: only the loop launches on that host, and it leaves a followed task alone, so the task loop waited for ever and nobody launched the task. Decided by the human.
- The main requirement on a repository that fails a stage's repository prerequisites is modified; the proposal's first delta had no block for it. Reason: D2, D7 and D8 leave the check of a task that leaves this machine to the host that launches it, and, for a task with no attempt on it, a host's `status` answer does not say whether its repository meets a stage's prerequisites. Rejected: checking it on this machine before the choice, which would leave out tasks that another host can do. Decided by the human.
- `main` was merged again during the verification, and every MODIFIED block was compared with the main specs again; the five whose requirement had changed were copied again. The order of the steps is D6's. Reason: #222 had merged after task 1.1.
- The delta of `stage-sessions` says that the loop follows its attempts on other hosts even when a task loop follows their task, and the delta of `autonomous-loop` modifies "Notice symbols", so that `⌂` also marks a host that stops answering or answers again. Reason: a task loop asks no host, and the main requirement gave `⌂` only to the host inventory and a host that is in it. Decided by the human.
- Requirement texts that dispatch made untrue were corrected in the deltas: the two checks of prerequisites that failed, or could not be read, earlier in the loop; the stuck task notice and `need you` count of a retained `work` task whose host is out; and "An attempt", whose number counts on the machine that launches it, so two hosts can hold the same id. Reason: each said something that no longer holds with hosts listed. Decided by the human.
- A task whose launch on another host is still open is moved by that host, as a task whose host it is. Reason: its guards read what is there, and moving it on the loop's machine checked nothing. Decided by the human.
- `--discard` with an attempt id that no record on this machine and no pointer names, while the launch of that task and stage on another host has no answer, is refused and names the host. Reason: the loop does not know the id of that launch's attempt yet, and guessing could discard another one. Decided by the human.
- `main` was merged a third time, for #225, whose launch adds `by-autonomous` and only warns when it cannot. A `launched` answer now carries the launch's warnings, which the loop reports with the host's name. Reason: the answer held only the attempt, so that warning was lost for every launch on a host. A host asked again for the same launch answers with none, since they are not in the record. Decided by the human.
- The notices tell a dispatched attempt that its host fails to settle in two iterations in a row: `⚠ cannot reconcile <attempt> on <host>: <reason> · it keeps its slot`. It is told once, and again only after the host has settled it. Reason: the error was only in the report of each iteration, while the attempt kept its slot. Decided by the human.
- The capacity report of a host names the machine whose loop launched a dispatched attempt, in the text and with `--json`. Reason: the host kept the name, and its report only said that it was another machine. Decided by the human.
- "Its host is out" is also the reason for a task whose host is in but could not check it, left it out of its answer or checked it for another stage. Reason: the loop has no check of the task to use in that iteration, and the next one asks again.
- A task that the configuration of its host leaves out is excluded as repository, with the host and the setting, whatever the stage the host answered for. Reason: the host dropped it from its answer, so the task waited as its host is out and nobody was told.
- A prerequisite that a host could not read in two launches in a row sets the task aside there until the next inventory (D8). Reason: the task was tried again in every iteration, and no other candidate was ever launched.
- A listed label that is the loop's own machine is never dispatched to nor asked for its status as a host of the inventory, and the `dispatch` report says why. Reason: every iteration chose it, found its own run lock taken and launched nothing.
- When the answer of a transition or a discard on another host is lost, the reason says that the host may have done it all the same. Reason: the same transition typed again moved the task a second time.
- The dispatch order leaves out the attempts of runs by hand without `--task`, which `outside-loop.json` tells apart (D5). Reason: they were counted as launched by the loop, so the next task went to another host instead of staying on the loop's machine.
- `main` was merged again for #199, which makes a run wait for the run lock. The two requirements of `autonomous-loop` that both change, "Step lines in the notices" and "Iteration summary line", carry its words too. Reason: a MODIFIED block replaces the whole requirement, so the archive would have undone them.
- A host's `status` and `launch` requests hold its run lock as `the loop of another machine`, and its `discard` requests as `a discard`; the delta of `stage-sessions` modifies "The run lock names its holder" for it. Reason: #199 made the lock name its holder, and its list had none for a request.
