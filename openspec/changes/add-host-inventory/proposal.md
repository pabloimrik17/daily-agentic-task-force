# Proposal

## Why

The loop launches every session on the machine it runs on. To spread its sessions across the machines that Rex reaches over Tailscale ([DOT-267](https://linear.app/monolab/issue/DOT-267/autonomous-distribute-the-loops-work-across-the-machines-available-on)), it first needs to know which listed hosts can take work now: reachable, on the plugin's version, logged in to Claude, with a known scope and quota. A host that nobody brings up to date stops being usable after every release, so the loop also keeps each host on the version its own machine installs. This change is the first of three subtasks (linear:DOT-270); dispatching sessions is DOT-271 and Beads sync is DOT-272.

The terms Host, Host inventory, Dispatch and Dispatched attempt, and ADR 0018, come from the DOT-267 grill and are in [pull request #207](https://github.com/pabloimrik17/daily-agentic-task-force/pull/207). This change uses them and does not change them.

## What Changes

- **A `hosts` configuration block**: `"hosts": [{ "label": "<rex host label>" }]`, optional, with `[]` as its shipped default (ADR 0003). Each entry has only `label`, a Rex host label. The local host is implicit and is never listed. With no block, or `[]`, the loop behaves as before and records no host line, except that, like any block the configuration leaves out, an absent `hosts` is named among the defaulted blocks on the report's defaults line.
- **A host contract**, separate from the session manager's: run a command on a host and read its exit code and answer, and copy files to and from it, through Rex (`rex -S <label>`), each call with a time limit. A command runs in a detached Rex block, so no probe opens a visible block on the host.
- **A host status mode**, `--host-status`, which a host's own copy of the plugin answers: its plugin version, its Claude login, its machine scope (`chezmoi` `machineType`) and the quota gate's outcome for its own active account, in a JSON answer that carries a schema version (`autonomous.host-status.v1`).
- **The host inventory**, made by the loop's process when it starts, before its first iteration, and again after each update check between iterations. It probes the listed hosts in parallel, so it takes about as long as the slowest host. On each host it brings the plugin to the target version, the version the loop's machine ends up with after its own update check, without asking the update holds again; then it reads the host's status. Each host is in, or out with one reason: `unreachable`, `plugin install failed`, `version unreadable`, `not logged in`, `scope unreadable` or `no quota`. A host that is out stays out until the next inventory; one whose status the loop cannot read stays out until the loop restarts. The inventory lives in the loop's memory and nothing reads it yet: DOT-271 dispatches to it.
- **Report**: at the start and after each update check, the loop records one inventory line and one detail line per listed host, with its state or its reason.

Not in this change: dispatching sessions and dispatched attempts (DOT-271), Beads sync (DOT-272), `--host` for named launches and task loops (DOT-268), preparing a host (cloning repositories, installing tools or the plugin, adding the marketplace, logging in to Claude), using hosts that `rex hosts` lists but the config does not, and reading a host's quota in each iteration (DOT-271).

## Capabilities

### New Capabilities

- `host-contract`: what the loop can do on a host: run a command and read its result, copy files, each call bounded in time and never in a visible Rex block.
- `host-inventory`: the listed hosts, the host status mode and its versioned answer, how the inventory probes each host and brings it to the target version, the reasons a host is left out and how long it stays out, and the inventory lines of the report.

### Modified Capabilities

- `label-contract`: the optional configuration blocks gain `hosts`, with its shipped default `[]` and its validation.
- `autonomous-loop`: the loop makes the host inventory when it starts and after each update check between iterations, and records its lines.

## Impact

- **Code** (`plugins/autonomous/src`): `config.ts` (the `hosts` block), a new `hosts/` module (the Rex host contract, the inventory, the host status mode and its answer), `run.ts` and `args.ts` (the `--host-status` mode), `loop/loop.ts` and `loop/notices.ts` (the inventory at start and after each update check, its lines), reusing `update/install.ts`, `quota-gate/` and `select/machine-scope.ts` for what the host checks.
- **Config and docs**: `config.defaults.json` (`"hosts": []`), `config.example.json`, the README (configuration, the host inventory, its lines, what a host needs).
- **Hosts**: a listed host needs Rex reachable from the loop's machine, the plugin installed at user scope from the same marketplace, `bun`, `chezmoi`, OpenUsage and a Claude login. The loop installs no tool and adds no marketplace on a host.
- **Release**: a minor, `feat(autonomous)`. No update hold: with no `hosts` block nothing changes.
