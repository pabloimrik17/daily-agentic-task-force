# Blocked and retained attempts release their slot

An attempt that cannot pass its stage used to keep its slot until a person
discarded it. Its session never exits by itself, so the loop saw an open
session, said nothing, and worked with one slot fewer for hours or days.

We decided that the agent declares the block in its result marker, and that a
blocked attempt and a retained attempt occupy no slot. The slots limit the work
in progress; a separate blocked limit, five by default, limits what piles up
waiting for a person. The task keeps `taken` and the session stays open, so
[ADR 0002](0002-remove-taken-on-finalisation.md) still holds: nothing
relaunches a stage over its failure. This replaces the part of
[ADR 0005](0005-slot-limits-bind-only-the-loop.md) by which every open attempt
occupies its slot until it is finalised or discarded.

## Considered Options

- **Keep the slot and only report the block.** Rejected: the loop still loses
  capacity to a session that does nothing until a person acts.
- **Release the slot with no other limit.** Rejected: a general fault, such as
  an expired login, would block task after task while nobody watches, and each
  attempt spends quota and has to be discarded by hand.
- **Infer the block from an idle session with no marker.** Rejected: a session
  that waits for a person's answer looks the same.
- **Discard the attempt and launch the stage again.** Rejected: it is likely to
  meet the same failure, and it loses the session where the person can answer
  with all its context.

## Consequences

- An open session no longer implies an occupied slot.
- The loop watches a blocked session. When it works again, the attempt takes a
  slot back, even above the limit, and the loop then launches nothing of that
  kind until the count falls. It keeps the slot between turns and releases it
  on a new block or after 30 idle minutes.
- At the blocked limit the loop launches nothing, says so, and still finalises
  what completes. Named launches neither count nor are refused.
- An agent that stops without declaring a block still keeps its slot.
