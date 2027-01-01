# Spec Delta

## ADDED Requirements

### Requirement: Blocks in the status answer

For each attempt with a block, the `status` answer SHALL give the reason, when it was declared and whether the attempt is resumed, when the call says that the loop reads blocks. The call SHALL say it outside the request's JSON, so that a host with an earlier version ignores it, and the schemas of the request and the answer SHALL stay as they are. An answer to a call that does not say it SHALL hold no block, and no value an earlier version would reject.

#### Scenario: Both versions know blocks

- **WHEN** the loop asks `studio` for `linear:DOT-9:implement:1`, whose marker declares a block
- **THEN** the answer gives the attempt as `started`, with its block and the reason

#### Scenario: Earlier version on the loop's machine

- **WHEN** a loop that knows no block asks a host that does, for an attempt that is blocked there
- **THEN** the loop reads the answer, which gives the attempt as `started` and observed, and the attempt keeps its slot

#### Scenario: Earlier version on the host

- **WHEN** a loop that knows blocks asks a host that does not, for an attempt whose marker reports `blocked`
- **THEN** the host answers as it did before, the loop reads the answer, and the attempt keeps its slot

#### Scenario: Run lock held

- **WHEN** a `status` call finds the run lock of `studio` held by another run and the attempt blocked as its files stand
- **THEN** the answer gives the block as it was last recorded, and changes nothing

#### Scenario: Same rules on the host

- **WHEN** a person goes on in a blocked session on `studio`, which a `status` call had seen idle
- **THEN** the next `status` call answers that the attempt is resumed
