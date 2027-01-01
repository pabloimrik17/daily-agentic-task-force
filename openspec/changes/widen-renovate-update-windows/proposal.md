# Proposal

Task: `beads:agentic-task-k70.12`. The policy was decided in `agentic-task-k70.2`.

## Why

Patch, minor and major updates all open only on the first day of a month and share at most 10 open PRs. An update that gets no PR that day waits for its next window. On 1 January 2027 the Dependency Dashboard showed 10 open Renovate PRs and 12 more updates under Rate-Limited. `branchConcurrentLimit` is unset, so it inherits the 10, and a branch without a PR takes a slot.

## What Changes

In `renovate.json`:

- Add `branchConcurrentLimit: 20`. Keep `prConcurrentLimit: 10` and `prHourlyLimit: 2`.
- Add `vulnerabilityAlerts.branchConcurrentLimit: 0`, so the new limit does not cap security branches.
- Turn each single day into a week of its own:

| Update | Schedule          | Window                                  |
| ------ | ----------------- | --------------------------------------- |
| patch  | `* * 1-7 * *`     | days 1-7, every month                   |
| minor  | `* * 8-14 */2 *`  | days 8-14, every 2 months from January  |
| major  | `* * 15-21 */3 *` | days 15-21, every 3 months from January |

Release ages, grouping, custom managers and `:maintainLockFilesWeekly` stay as they are.

## Capabilities

### New Capabilities

- `renovate-config`: the limits and update windows that `renovate.json` declares.

### Modified Capabilities

None.

## Impact

- `renovate.json` and the new `renovate-config` spec. `README.md`, `AGENTS.md` and the existing specs state no Renovate schedule or limit, so they do not change.
- Minor and major updates move from day 1 to the second and third week. A PR merged during a window frees a slot that the same window can refill.
