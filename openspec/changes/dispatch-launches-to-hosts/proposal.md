# Proposal

Task: linear:DOT-271

## Why

The loop launches every session on its own machine, so one saturated machine slows everything while others sit idle. DOT-270 gave the loop an inventory of the hosts that could take work, but nothing uses it. This change launches sessions on those hosts and follows them there ([DOT-267](https://linear.app/monolab/issue/DOT-267/autonomous-distribute-the-loops-work-across-the-machines-available-on)).

The terms Host, Host inventory, Dispatch and Dispatched attempt, and ADR 0018, are in [pull request #207](https://github.com/pabloimrik17/daily-agentic-task-force/pull/207).

## What Changes

- **A `dispatch` step** between `select` and `launch`, in an iteration of a loop with hosts listed. In code, it picks the host by scope, inventory and quota, the host of the task's earlier attempts, then fewest open attempts of this loop, the local host winning a tie. A task that no host can take is excluded in `select` with the reason, so it never holds the iteration.
- **Launch on a host.** The host's own runner launches the work unit and keeps the attempt. The loop keeps a pointer: the host and the attempt's id.
- **A versioned JSON interface** between the loop and a host's runner, `--host-request`, with the operations `status`, `launch` and `discard` of the definition, plus `transition` and `compare` (see Deviations).
- **One status call per host per iteration**, in parallel, with a time limit of 120 s and no visible Rex block. In it the host reconciles the attempts dispatched to it and answers their state, its quota, its scope, its repositories and why a waiting task still waits.
- **Slots** count dispatched attempts in the loop and never on their host.
- **Quota.** The gate stops an iteration only when neither this machine nor any host in the inventory has quota.
- **Scope with hosts listed.** A `work` task runs only on a `work` host. On a `personal` loop machine it becomes a candidate only while a `work` host can take it.
- **Failures.** A failed launch puts its host out until the next inventory. An unreachable host keeps its attempts and slots, and every iteration's report says so.
- **`--discard` and `--transition`** of a task whose attempts are on a host, given on the loop's machine, are done by that host.
- **Session titles** of dispatched attempts carry `⌂`, so a person sees that a loop on another machine launched them.

With no host listed and no dispatched attempt on record, nothing changes.

Not in this change: `--host` for named launches and task loops (DOT-268), moving a task to another host (DOT-269), dispatch by load (DOT-248), slot limits per host, Beads sync (DOT-272), and choosing the GitHub account a session works with (a follow-up task).

### Deviations from the task's definition

- **Repositories are known before dispatch.** The definition lets a missing repository fail the launch and count against the host. One uncloned repository would then put a host out at every inventory, so the status answer names the host's repositories and dispatch skips a host without the task's. A launch that still finds it missing counts against the host, as defined. A repository counts as there when it is cloned under the host's workspace root; which GitHub account can reach it is not checked (design D13). *(Decided by the human.)*
- **`compare`.** With two or more candidates, `select` asks Claude on the loop machine's account. Without local quota that fails and nothing is dispatched, so the comparison runs on a host with quota. *(Decided by the human.)*
- **`transition`.** The definition asks that the transition guards read the attempt's host. The whole mode is sent there, which needs its own operation.
- **An attempt that never got a session does not tie its task to a host.** It left nothing there for a later stage to read, and a host that fails its first launch would otherwise keep the task for good.
- **Beads tasks stay on the loop's machine until DOT-272**, because what a host writes to Beads does not reach the loop without that sync.
- **`no quota` ends with the quota.** DOT-270 keeps a host without quota out until the next inventory. The iteration's call reads its quota anyway, so the host comes back as soon as it has some.
- **The host calls run beside `reconcile`**, not beside the quota gate, because `reconcile` is the first step that needs their answers.

## Capabilities

### New Capabilities

- `host-requests`: the versioned exchange between the loop and a host's runner: its operations, answers, limits and failures.
- `host-dispatch`: which host takes a task, the exclusions when none can, the launch on a host and what its failure costs.
- `dispatched-attempts`: what the loop keeps of an attempt on a host, how it follows, counts, reports, discards and transitions it.

### Modified Capabilities

- `host-contract`: a launched session may now start on another host.
- `host-inventory`: a host out for `no quota` returns with its quota, a failed launch puts a host out, and a host no longer listed is still asked about its open attempts.
- `slot-limits`: a dispatched attempt occupies a slot of the loop and none of its host's, and the capacity report says so.
- `quota-gate`: an iteration goes on while any host in the inventory has quota.
- `work-selection`: the repository and prerequisite checks of a task that another host would run, the scopes an iteration accepts with hosts listed, and the merges by hand that a host finished before a bulk read failed.
- `autonomous-run`: the `dispatch` step in the order of steps.
- `autonomous-loop`: the `dispatch` step in an iteration, the host in the step, summary and detail lines, and the symbol of the host lines.
- `task-loop`: a task loop ends when its task's host is another machine with no attempt open there, and attempts on other hosts count for how it ends.
- `stage-sessions`: the machine that an attempt's number is counted on, the title of a dispatched session, who checks a dispatched launch, which attempts a status request reconciles, the loop following its dispatched attempts of a task that a task loop follows, discard on another host, and who holds a host's run lock during a request.

## Impact

- **Code** (`plugins/autonomous/src`): new `dispatch/` (the step and its rules) and `hosts/` modules (request, answer, the host's side of each operation, the pointers); changes in `run.ts`, `args.ts`, `runner.ts`, `attempts/` (`reconcile`, `launch`, `discard`), `capacity/`, `quota-gate/step.ts`, `select/`, `sessions/naming.ts`, `transition/` and `loop/`.
- **State**: a new directory of pointers in the loop's state directory, one new file beside a dispatched attempt's record on its host, and one beside the record of an attempt launched by hand without `--task`. Existing records keep their format.
- **Hosts**: besides what the inventory needs, a host needs what a launch needs on any machine: its own configuration file, `worktrunk`, `gh`, `git`, `openspec` and the tracker tools, each logged in.
- **Overlap**: [#218](https://github.com/pabloimrik17/daily-agentic-task-force/pull/218) (accepted scopes) must land first: it is what stops a `personal` machine with no hosts listed, or given `--task`, from running a `work` task. [#222](https://github.com/pabloimrik17/daily-agentic-task-force/pull/222) (launch before triage) changes the same step order.
- **Release**: a minor, `feat(autonomous)`.
- **Size**: large for one task. The step and the interface are of little use apart, so it stays one proposal.
