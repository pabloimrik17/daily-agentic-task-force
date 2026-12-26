# Proposal

## Why

Since Pullfrog 0.1.157 (2026-12-02) every Pullfrog finding is rated `P0`, `P1` or `P2`, but the `autonomous` plugin still holds that Pullfrog leaves no mark. Every Pullfrog comment is `WARNING`, so a `P0` or `P1` never reaches the `CRITICAL` severity floor of external review or wrap-up (linear:DOT-244).

## What Changes

- A Pullfrog comment takes its severity from the mark on its first line: `alt="P<n>"` anywhere in the badge's `<img>` tag, or a `**P<n>**` prefix. `P0` and `P1` are `CRITICAL`, `P2` is `WARNING`; no mark, or another level, is `WARNING`.
- The review bots paragraph of the external review and wrap-up prompts says how Pullfrog marks severity and what each level equals, so a mark in a review body is rated the same way.
- The wrap-up report quotes the body of every review a review bot left on the head commit, not only those that request changes: Pullfrog only comments, so a `P0` or `P1` found only in its body never reached wrap-up.
- The severity table of the plugin README is updated to match.

Not part of this change: making findings from a review body in code, changing what the session may do with Pullfrog's "Non-blocking" list, and changing how CodeRabbit or Greptile severities are read or described.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `review-bots`: the requirement "Severity comes from the reporter's own mark" reads Pullfrog's `P0`, `P1` and `P2`, and requires the prompts to state them; the new requirement "Other review bodies in the report of a wrap-up" has the report quote them.

## Impact

- `plugins/autonomous/src/review-bots/severity.ts` and its tests in `report.test.ts`. External review (`report.ts`) and wrap-up (`wrap-up-report.ts`) both rate through `botSeverity`, so neither caller changes.
- `plugins/autonomous/src/stages/review-round.ts`: the shared review bots paragraph.
- `plugins/autonomous/src/review-bots/wrap-up-report.ts` and `plugins/autonomous/src/stages/wrap-up/report.ts`: the review bodies in the wrap-up report.
- `plugins/autonomous/README.md`: the severity table and the wrap-up report.
- More rounds can act: a Pullfrog `P0` or `P1` now reaches the `CRITICAL` floor.
- No configuration, record schema or dependency changes.
