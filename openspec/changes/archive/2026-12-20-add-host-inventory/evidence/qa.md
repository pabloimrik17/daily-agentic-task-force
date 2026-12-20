# QA evidence: host inventory (task 7.2)

Run on 2026-12-19 by the agent, with the person, against the one other machine
reachable through Rex. Host labels are placeholders: `host-a` and
`host-a-alias` are the same machine under its two Rex labels, and
`qa-offline-host` is a label that resolves to no machine. Every loop ran from
this branch's checkout with a temporary configuration whose task sources were
all disabled, so no loop launched any work.

## A. Released plugin on the host, `AUTONOMOUS_HOST_RUNNER` unset

The host has autonomous 3.7.0 from the same marketplace, which has no
`--host-status`. The loop runs from a checkout, so it installs nothing; the
host's install stayed at 3.7.0. Both labels are out with `version unreadable`,
the made-up label with `unreachable`, at the start and again after the update
check. Before the detail cap (commit "keep a host's long detail from flooding
the inventory lines"), the whole usage text filled each detail line; the lines
below are cut here to 400 characters.

```text
13:49 ▷ loop started · host inventory running
13:49 ⌂ hosts: 0 of 3 in
  ⚠ host-a out: version unreadable: --host-status failed: unrecognised argument: --host-status Usage: /autonomous:run [--force] [--json] [--apply] [--no-handoff] [--session-manager <rex|aoe>] /autonomous:run --bootstrap-labels [--json] /autonomous:run --triage-questions [--task <source>:<id>] [--json] /autonomous:run --apply --answer <id>=<value>[,<value>]... [--json] /autonomous:run --app…
  ⚠ host-a-alias out: version unreadable: --host-status failed: unrecognised argument: --host-status Usage: /autonomous:run [--force] [--json] [--apply] [--no-handoff] [--session-manager <rex|aoe>] /autonomous:run --bootstrap-labels [--json] /autonomous:run --triage-questions [--task <source>:<id>] [--json] /autonomous:run --apply --answer <id>=<value>[,<value>]... [--json] /autonomous:run --app…
  ⚠ qa-offline-host out: unreachable: qa-offline-host could not be reached: connecting to Rex server: probing https://qa-offline-host: connecting to API control: failed to WebSocket dial: failed to send handshake request: Get "https://qa-offline-host/api/control": dial tcp: lookup qa-offline-host: no such host probing https://qa-offline-host:7297: connecting to API control: failed to WebSocket di…
13:49 ⋯ reconcile · 0 open attempts
13:49 ⋯ capacity
13:49 ⋯ quota-gate
```

## B. Branch checkout on the host, `AUTONOMOUS_HOST_RUNNER` set

A git worktree of this branch on the host answered `--host-status` with
`autonomous.host-status.v1`. Both labels are in; the start line and the
inventory line are 2 seconds apart in `loop.log` for three hosts probed at
once.

```text
14:29 ▷ loop started · host inventory running
14:29 ⌂ hosts: 2 of 3 in · running from ~/src/qa-dot-270/plugins/autonomous/src/run.ts
  ⌂ host-a in · autonomous 3.7.0 · personal · person@example.com
  ⌂ host-a-alias in · autonomous 3.7.0 · personal · person@example.com
  ⚠ qa-offline-host out: unreachable: qa-offline-host could not be reached: connecting to Rex server: probing https://qa-offline-host: connecting to API control: failed to WebSocket dial: failed to…
14:29 ⋯ reconcile · 0 open attempts
14:29 ⋯ capacity
14:29 ⋯ quota-gate
```

## C. Checkout missing on the host

`AUTONOMOUS_HOST_RUNNER` pointed at a path with no checkout: both labels are
out with `version unreadable`.

```text
14:30 ▷ loop started · host inventory running
14:30 ⌂ hosts: 0 of 3 in · running from ~/no-such-checkout/plugins/autonomous/src/run.ts
  ⚠ host-a out: version unreadable: --host-status failed: error: Module not found "~/no-such-checkout/plugins/autonomous/src/run.ts"
  ⚠ host-a-alias out: version unreadable: --host-status failed: error: Module not found "~/no-such-checkout/plugins/autonomous/src/run.ts"
  ⚠ qa-offline-host out: unreachable: qa-offline-host could not be reached: connecting to Rex server: probing https://qa-offline-host: connecting to API control: failed to WebSocket dial: failed to…
14:30 ⋯ reconcile · 0 open attempts
14:30 ⋯ capacity
14:30 ⋯ quota-gate
```

## D. Nothing left on the host

After about 15 calls, the host's Rex session list held only the person's own
sessions: every temporary `⌂ autonomous · desde <machine>` session had been
removed, and the work directory `~/.cache/autonomous-hosts/` was empty. The
person then checked the Rex app on the host: no window gained a tab or a
pane, and no `⌂ autonomous` session was in its session list.
