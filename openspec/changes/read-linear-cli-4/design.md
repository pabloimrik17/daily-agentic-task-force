## Context

See proposal.md for the problem. The plugin calls `linear` from three files: the tracker (`label-triage/trackers/linear.ts`), the selection reader (`select/readers/linear.ts`) and the task context (`context/linear.ts`). Every read validates its JSON strictly and fails naming the path, so a 4.0.0 list read by today's parsers fails at `$` or `$.nodes` instead of returning wrong data.

Facts about `linear-cli` 4.0.0, from its source at tag `v4.0.0` and from the read-only checks of the brew cycle (agentic-task-3x6d.6) against a real workspace:

- `issue query --all-teams --limit all --json` prints an array; `--limit 0` exits 2. Without `--limit` the default is 50, and with no `pageInfo` a cut list looks complete.
- Each listed issue asks for `inverseRelations(first: 100)` and no further page.
- `issue view <id> --no-comments --json` prints an object whose `labels` and `children` are arrays. It reads every page of both. `state` has `name` and `color`, no `type`. `parent` has no `url`.
- `issue comment list <id> --json` prints an array. `--limit` defaults to `all`, and every page is read.
- `label list --all --json` prints an array; every page is read.
- `linear api` takes the same arguments and prints the same raw `{"data": …}`.

## Goals / Non-Goals

**Goals:** every Linear read of the plugin works against `linear-cli` 4.0.0, and a read that could be cut still fails.

**Non-Goals:** the non-goals of proposal.md.

## Decisions

### D1. Hard cut, no version check

The parsers read the 4.0.0 shape only. An older `linear` fails at the first read: `--limit all` is rejected, and a `{nodes}` object fails with "`$` must be an array". The plugin does not run `linear --version`; agentic-task-pqz8 decides whether it should.

- Alternative: parsers that accept an array or `{nodes}`, plus a retry for `--limit`. Rejected: code to write, test and retire for a window of minutes on two hosts.
- Alternative: move the reads to `linear api`, whose output did not change. Rejected: own pagination for no gain today.

### D2. `--limit all` is always passed to `issue query`

The default of 50 would cut the listing with no sign of it. `issue comment list` and `label list` need no flag: both default to every row.

### D3. The limit of 100 blocker relations stays

`issue query` 4.0.0 asks for one page of 100 inverse relations and prints no `pageInfo` for it, as 2.6.0 did. A list of 100 may hide more, so it still fails the read. The message says "entries" where it said "nodes".

### D4. The limit of 250 children and the comments guard go

`issue view` and `issue comment list` 4.0.0 fetch page after page until the last. A full first page is no longer a sign of a cut list, and the output carries no `pageInfo` to check. Both guards are removed, with their error messages.

### D5. Fixtures keep their level of detail

The fixtures stay synthetic and trimmed to the fields the parsers and tests use, in the shape of real 4.0.0 output: every key they hold exists there with the same type. The comments fixture gains the keys 4.0.0 adds (`quotedText`, `resolvedAt`, `resolvingCommentId`, `resolvingUser`).

## Risks / Trade-offs

- [A host updates the plugin before `linear`] → Every Linear read fails closed, naming `linear issue query`; nothing is launched from Linear. The release notes and the README say 4.0.0 or later.
- [A later `linear-cli` changes a default limit] → `--limit all` is explicit where a default cuts today; the other two lists are covered by the dry iteration of the loop after each upgrade.

## Migration Plan

Stop the loop on each host, install `linear` 4.0.0, update the plugin, run `/autonomous:loop` with no `--apply` once, restart the loop. The order across hosts belongs to the brew cycle (agentic-task-3x6d.7).
