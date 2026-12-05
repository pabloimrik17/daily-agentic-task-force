# Rex is the default session manager, and an attempt stays with its manager

AoE was the only session manager the runner knew. Rex reports the state of the
program in a terminal and the record needed to resume it, without scraping the
screen. We decided that Rex is the default and that AoE stays supported. A
registry maps the manager's name to its adapter, and a resolver returns the
adapter for a name. A launch asks the resolver for the selected name; every
later step on an attempt asks it for the name in the attempt's record. The
selected name is the `--session-manager` flag, else `sessions.manager` in the
user's file, else the shipped default `rex`. There is no fallback: if the
selected manager fails, the launch fails and names the command that failed.

## Considered Options

- **Pass both managers and branch at each call site.** Rejected: every new
  call site would need the branch, and a third manager would touch them all.
- **Accept `--session-manager` in every mode and ignore it where nothing is
  launched.** Rejected: every other flag of the runner is a usage error where
  it has no effect, and an ignored flag on `--discard` would suggest that it
  moves the attempt.
- **Merge `create` and `start` in this change.** Rejected: AoE needs both, the
  attempt state `created` and the rule that created attempts are started rest
  on the split, and records on disk carry that state. Merging them is a
  follow-up, DOT-213.

## Consequences

- A user with open AoE attempts keeps `aoe` installed until those attempts
  end. If `aoe` is gone, they report the failed command at each reconcile and
  stay as they are.
- A user who wants to stay on AoE sets `sessions.manager` to `aoe` or passes
  `--session-manager aoe`. Attempts opened in Rex stay followed in Rex.
- Placement and recovery moved behind the contract: each adapter names the
  group a session lands in and finds the sessions of an attempt, and nothing
  outside `sessions/` branches on the manager's name.
- Attempts are never migrated from one manager to the other.
