# Design

## Context

See proposal.md for the motivation. The terms Host, Host inventory and Dispatch, and ADR 0018, are in [pull request #207](https://github.com/pabloimrik17/daily-agentic-task-force/pull/207).

- **Update check** (`update/check.ts`, `update/install.ts`): `claude plugin marketplace update <marketplace>`, then `claude plugin update <plugin>@<marketplace> --scope user --json`, then `claude plugin list --json` again. `claude plugin update` has no version argument (Claude Code 2.1.353): it always installs what the marketplace offers. The check installs first and reads holds afterwards, so after a `held` outcome `installed.version` is already the new version. For `skipped`, `off` and `failed`, `installed` can be `null`.
- **The loop** (`loop/loop.ts`) runs the update check after an iteration when it is due (the first one after the first iteration), records its lines in the same record as the iteration's, and keeps iterating on the version it runs until a restart.
- **What a host must answer** is already read locally by three modules: `quota-gate/login.ts` (`claude auth status`), `select/machine-scope.ts` (`chezmoi data`), and the quota gate's account selection and decision (`quota-gate/select.ts`, `decide.ts`, OpenUsage).
- **Configuration** (`config.ts`): optional blocks are overlaid key by key on `config.defaults.json` (ADR 0003); `config-readme-order.test.ts` ties the README's configuration section to the defaults file.
- **Rex** (CLI on the loop's machine): `rex -S <label>` addresses a host; `rex run` always places its block in a window, so it cannot be used for probes.

### Spike: running a command on a Rex server with no visible block (2026-12-19, local server)

- `rex api call session.create '{"label":"…","initial_windows":[]}'` creates a session with no window.
- `rex api call session.new_block '{"session_id":…,"flavor":"com.superlogical.terminal.shell","options":{"command":["sh","-c","…"]}}'` creates a terminal block that `session.list_blocks` reports with `"placement":"detached"`: it is in no window.
- `rex wait -s <session> <block> --for 20s` returns the command's exit status (7 in the test). Without `-s` it looks only in the caller's own session and reports the block as not found.
- `rex capture -s <session> -b <block> --trim` read 3,000 lines; a 3,000-character JSON line came back soft-wrapped and was whole only with `--unwrap`. One block closed as soon as its command exited and could no longer be captured, while another stayed: reading the screen races the block's end.
- Not checked locally: whether the Rex app shows a session that has no window in its session list, `-S <label>` and `rex cp`. Task 1.2 checked them on a real host (next section).

### Spike on a real host (task 1.2, 2026-12-19)

- `rex -S <label>` reached the host. A session created with no window, and a terminal block created in it with `session.new_block`, sat in no window (`placement: detached`).
- The command's output, error output and exit code, written to files, came back whole with `rex -S <label> cp`, a 3,000-character line included. `rex cp` resolves host paths relative to the host's home, so the work directory is `~/.cache/autonomous-hosts/<id>`, not the host's temporary directory.
- A block whose shell exits 0 closes by itself, so `wait` then reports "not found": the `code` file is the only authority. `block.close` and `wait` need `-s <session>`.
- The Rex app on that host shows no window with a new block, but a session with no window does show in the app's session list. The person decided that each call creates its own temporary session and removes it (D1).
- The plain `sh` Rex runs does not read the person's shell startup files: `bun`, installed in `~/.bun/bin`, was not on its `PATH`, while `chezmoi` was. The person decided that the contract's commands add `~/.bun/bin` to the `PATH` (D1). The QA later found that `claude`, installed in `~/.local/bin`, was missing too on a host whose `claude` lives there; the prelude now adds that directory as well (see Deviations).

## Goals / Non-Goals

**Goals:**

- A host contract that DOT-271 can reuse for dispatch without changes: run, copy to, copy from, each bounded in time.
- An inventory whose duration is that of the slowest host, and which never leaves a host on a version the loop's machine would not run.

**Non-Goals:**

- Anything that reads the inventory to choose a host (DOT-271).
- Reading a host's quota in each iteration (DOT-271): the inventory reads it only when it is made.

## Decisions

### D1. The host contract runs commands in a detached block and reads files, not the screen

`hosts/rex.ts` implements `HostContract { run(label, argv, limitMs), copyTo(label, local, remote, limitMs), copyFrom(label, remote, local, limitMs) }`. `run`:

1. Creates a temporary session on the host with no window (`rex -S <label> api call session.create`), labelled `⌂ autonomous · desde <the loop's machine>`. The session exists only for this call.
2. Creates a detached shell block in it whose command is `sh -c 'PATH="$HOME/.bun/bin:$PATH:$HOME/.local/bin"; export PATH; <argv quoted> >"$d/out" 2>"$d/err"; echo $? >"$d/code"'`, with `$d` a fresh directory `~/.cache/autonomous-hosts/<random id>` (`rex cp` resolves host paths relative to the host's home, so the directory cannot be under the temporary directory). The `PATH` prelude is there because Rex's plain `sh` does not read the person's shell startup files: `~/.bun/bin` goes first for `bun`, and `~/.local/bin` goes last for `claude`, so nothing the host already resolves changes.
3. `rex -S <label> wait -s <session> <block> --for <limit>` only blocks until the command ends; its status is not used, since a block that closed before `wait` attached reports "not found". `wait` and `block.close` both need `-s <session>`.
4. `rex -S <label> cp :<d>/out`, `err` and `code` back to the loop's scratch directory (the `-S` form, since a label can hold a space), then removes `$d` on the host with a second detached block. A missing `code` file is a failed call.
5. Removes the session with `rex -S <label> kill`, on every path: success, failure, time limit and abort. That closes the blocks in it, so no block is closed one by one; only when the kill fails are the blocks closed with `block.close`, and the kill failure is reported. No session stays on the host.

Files rather than `capture` or `wait`'s status: the spike showed that a block can close before it is read, and that a long line needs `--unwrap`. `rex cp` copies atomically. Rex's global `--timeout` (10 s) bounds each connection; `--for` bounds the wait. Rex's own failure to connect is reported as unreachable (spec host-contract, "An unreachable host").

Alternatives: `rex run --focus=false` (rejected: it still places a block in a window); ssh (rejected: Rex is the transport the parent task chose, and it already reaches every host over Tailscale); capturing the screen (rejected, above).

### D2. `--host-status`, a read-only mode with a versioned answer

`run.ts` gains `--host-status`, which prints one JSON object `{ schema: "autonomous.host-status.v1", version, login, scope, quota }`, each check as `{ ok: true, … }` or `{ ok: false, reason }`, and `quota` as `{ outcome, reason }`. It reuses `readLogin`, `readMachineScope` and the quota gate's account selection and decision unchanged. It takes no run lock, so a person's own run on the host never blocks the inventory. The loop reads the object with a strict validator; a `schema` other than v1 is `version unreadable`.

The inventory runs the status mode of the target copy on the host: `bun <installPath>/src/run.ts --host-status`, with `installPath` from the host's `claude plugin list --json` after the install step. Rex's plain `sh` does not read the login shell's startup files, so `bun` is found because the host contract's command prepends `~/.bun/bin` to the `PATH` and appends `~/.local/bin` (D1).

### D3. The target version comes from the update check's outcome

| When | Target |
| --- | --- |
| Loop start | the version of the copy the loop runs (the start command started it from the check's root) |
| After a check that reports `current` or `installed` | `installed.version` |
| After `held`, `skipped`, `failed` or `off` | the version of the copy the loop runs |

So a held release never reaches a host (the definition's "unless an update hold keeps it back"), and a released one reaches the hosts at the same check that installs it on the loop's machine, as the acceptance criteria ask. While the loop still runs the old version until its restart, a host on the new version answers with a status the loop may not read; that host is then out with `version unreadable` until the restart (spec host-inventory, "Release that changes the status schema"). A host's own hold acceptances are never touched: holds are read only by an update check (`update/check.ts`), which runs in the pipeline mode of a run, the `--update-check` mode, the loop and its restart (spec autonomous-run, "Update check at the start of a run"). A host runs no loop, the stage commands run no update check, and `--host-status` runs none either.

### D4. Bringing a host to the target reuses the update check's calls through a host-bound exec

`update/install.ts` is called with an `Exec` that runs `claude` on the host through the host contract, and with its one local file read (the marketplace manifest in `readOffered`) made a port that `copyFrom` serves on a host. The order is: read the host's user-scope install of `autonomous@<marketplace>`, with the marketplace of the loop's own install; equal to the target, stop; otherwise refresh the marketplace, read the offered version, and update only when it is the target; read the install again. `claude plugin update` cannot name a version, so a marketplace that offers anything else leaves the host out rather than running it ahead.

Alternative rejected: copying the loop's installed plugin directory to the host's plugin cache. It would pin the exact version, but it writes into files Claude Code owns (`installed_plugins.json`), which the update check never does.

A loop that does not run from an installed copy has no marketplace to follow and installs nothing on a host, as it installs nothing on its own machine (spec autonomous-loop, "A loop that does not run from an installed copy"); a host then passes only when it already has the target version.

For QA before a release, `AUTONOMOUS_HOST_RUNNER` names the step runner of a branch checkout that a person made on every host, at the same path relative to each host's home. With it, the inventory skips the install step and runs `bun <path> --host-status` there. An environment variable rather than a `hosts` key keeps the configuration to `label` only, as the grill decided, and keeps a test switch out of the shipped defaults. The person chose branch checkouts for the QA (proposal review, 2026-12-19).

### D5. One reason per host, in a fixed order

The checks run in the order of the spec (reach, install, status answer, login, scope, quota) and the first failure gives the reason. Reach is the first host contract call (`claude plugin list --json`): a Rex connection failure or a time limit there is `unreachable`; a failure at any later call is the reason of the step it belongs to. A status command that fails or prints no valid object is `version unreadable` too, but only a valid object with another `schema` keeps the host out until restart (`stickyUnreadable` in the loop's memory); a failed status is probed again at the next inventory.

`scope unreadable` is a sixth reason, beyond the five the definition names: a host whose scope cannot be read could not be dispatched to under DOT-271's scope rule, and folding it into another reason would mislead. A quota gate that reports `not-evaluable` on the host is `no quota`, with the gate's reason, as the local gate stops an iteration in that case.

### D6. Parallel probes with one deadline per host

`hosts/inventory.ts` runs one async probe per host with `Promise.all`; each probe gets a 5-minute deadline, split into per-call limits (30 s for each read, 180 s for the marketplace refresh and for the update, capped by what is left of the deadline). Tests drive it with a fake `HostContract` whose calls resolve after controlled delays and a fake clock, and assert that three hosts of 2, 3 and 40 seconds end at 40.

### D7. The loop holds the inventory and records its lines

`loop/loop.ts` makes the inventory after the start line, which then says `host inventory running`, and before the first iteration, and after each update check, when `hosts` is not empty. The result is kept in the loop's state (`hostInventory`, plus the set of hosts out for an unreadable schema); nothing reads it yet. `loop/notices.ts` renders `⌂ hosts: <in> of <listed> in` and one detail line per host. A stop request aborts the probes through the loop's existing stop signal, and the loop records no inventory line. The first update check runs after the first iteration, so a loop with hosts makes two inventories within minutes of its start; the second finds every host already on the target and costs only its reads.

### D8. Configuration

`hosts` is a top-level array in `config.ts`, validated strictly (only `label`, non-empty, unique ignoring case), with `"hosts": []` in `config.defaults.json`. A list in the user's file replaces the default whole, since overlaying an array key by key has no meaning. `config.example.json` shows one host; the README documents the block in the order the order test expects.

## Risks / Trade-offs

- [The spike ran on the local server only] → done in task 1.2 on a real host (see "Spike on a real host"). The app shows a windowless session in its session list, so each call uses a temporary session that it removes, labelled with the loop's machine.
- [A loop killed between creating the temporary session and removing it leaves that session on the host] → accepted: it has no window and holds no running command beyond its call's limit; its label says what it is.
- [DOT-271: dispatched work sessions] → the person's idea, for that task only: they keep the repository's name, with an emoji that marks a loop on another machine as their launcher. Nothing here depends on it.
- [A release published between the loop machine's check and a host's refresh leaves that host out until the next check, up to `runner.updateCheckMinutes`] → accepted: the next inventory brings it in; running ahead would be worse.
- [The inventory delays the first iteration by up to 5 minutes when a host hangs] → bounded by the deadline; with no hosts nothing changes.
- [`claude plugin update` on a host while a person works there] → it installs without restarting the person's session, as on the loop's machine.
- [A host with the plugin from another marketplace] → out with `plugin install failed`, naming the marketplace the loop expects.

## Deviations during implementation

- **Temporary session per call, removed with `rex kill`** (person, 2026-12-19). Design D1 first had one standing `autonomous-hosts` session. The Rex app lists a session with no window, so a standing session would show on the host. Each call now owns its session and removes it.
- **Work directory under the host's home** (agent, forced by `rex cp`). `rex cp` resolves host paths relative to the home, so the directory is `~/.cache/autonomous-hosts/<id>`, not under the temporary directory.
- **`~/.bun/bin` on the `PATH`** (person, 2026-12-19). Rex's plain `sh` does not read the shell startup files, so D2's assumption that `bun` comes from the login shell was wrong. The command prepends the directory.
- **`~/.local/bin` on the `PATH`, after the inherited one** (agent, found by the QA as f4, fixed in `f21c8e1`). The prelude added only `~/.bun/bin`, so a host whose `claude` is in `~/.local/bin` (Claude Code's native installer) came out `not logged in`. The prelude is now `PATH="$HOME/.bun/bin:$PATH:$HOME/.local/bin"; export PATH;`. The directory goes last, so a `claude` the host already resolves is kept.
- **QA with one host** (person, 2026-12-19). Only one other machine is reachable through Rex, so task 7.2 runs with it; one step lists it under both of its Rex labels to see two probes run at once. Probing two distinct hosts in parallel is covered by the tests.
- **A time limit with no exit code file is `timed-out`** (agent). With `block.close` gone, the contract can no longer ask whether the block was still open; a missing `code` file after the limit has passed is now always a time limit, where it was "the exit code file is missing" for a block that had already ended.
- **A long detail is cut at 160 characters in the inventory lines** (agent, found in the QA; kept by the person in the quick look, 2026-12-19). A host left out because its status command failed carried the whole usage text, and an unreachable one every endpoint Rex tried, which buried the report. The text lines cut the detail and end it with `…`; the JSON form of `loop.log` keeps it whole. The spec's line format is unchanged otherwise.
- **QA substitutions** (agent). Task 7.2 asked to take the host offline and to remove its checkout. The QA used a label that resolves to no machine for `unreachable`, and a runner path with no checkout for `version unreadable`, so the person's machine was left alone. A name lookup that fails is not the same as a known host that is asleep; the time limit of a silent host is covered by the tests.
- **A merge of `main` instead of a rebase** (agent, task 1.1). The branch's commits were already pushed, and the stage forbids rewriting them; `main` had gained only a release commit.
- **The relay requirement gets a MODIFIED delta** (agent; the human approved it in verification). The inventory lines also reach the command's relay, so "The command relays only notices" no longer held as written for a loop with hosts listed. Its quiet-day scenario now splits in two, with and without hosts.
- **The memory-only requirement allows the log lines** (agent; the human approved it in verification). "The inventory lives in the loop's memory" said nothing of it is written to the state directory, while "When the inventory lines are recorded" sends its lines to `loop.log`, in the state directory. The memory requirement now says the inventory is never read back from disk and no state file holds it, and that only its report reaches `loop.log`, as its lines or, with JSON output, as one record holding each host's state.
- **The inventory's lines are recorded with the iteration's and the check's, in one record** (agent; the human chose it in verification). The scenario "Update check due" first said the check's lines were recorded before the inventory started. The line-recording rules require the single write, which also keeps a ↻ restart line from being written before a stop; a ↻ line can wait for the inventory (5 minutes at most). The scenario now says so; the code is unchanged.
- **`hosts` is named on the defaults line when the block is absent** (human, in verification). The task's acceptance criterion says that with no `hosts` block the loop "behaves exactly as before". Every block the configuration leaves out is named among the defaulted blocks on the report's defaults line, and `hosts` follows that convention, so the line differs from before by that one name.

## Migration Plan

None: `hosts` defaults to `[]`, and with it the loop makes no inventory and runs no host call. Rollback is removing the `hosts` block.
