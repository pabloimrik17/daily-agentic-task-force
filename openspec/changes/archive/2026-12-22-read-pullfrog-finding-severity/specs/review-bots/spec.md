# Spec Delta

## MODIFIED Requirements

### Requirement: Severity comes from the reporter's own mark

A review bot's finding SHALL take its severity from the bot's mark and never from a model: `CRITICAL` for CodeRabbit `Critical` and Greptile or Pullfrog `P0` or `P1`; `SUGGESTION` for CodeRabbit `Minor`, `Trivial` or `Nitpick` and Greptile `P3` or lower; `WARNING` for CodeRabbit `Major`, Greptile or Pullfrog `P2`, a Pullfrog comment with no mark or another level, and any mark that is not recognised. A finding of `ci` is `CRITICAL`. A human reviewer's finding takes its severity from its mark as in the code review.

A Pullfrog comment's mark SHALL be read from its first line: `alt="P<n>"` anywhere in an `<img>` tag, or `**P<n>**` at its start. The external review and wrap-up prompts SHALL state how Pullfrog marks severity and that `P0` and `P1` are `CRITICAL` and `P2` is `WARNING`.

#### Scenario: CodeRabbit major

- **WHEN** a CodeRabbit comment's first line holds `Major`
- **THEN** the finding is `WARNING`

#### Scenario: Greptile P1

- **WHEN** a Greptile comment's badge reads `P1`
- **THEN** the finding is `CRITICAL`

#### Scenario: Pullfrog comment

- **WHEN** Pullfrog comments on a line with no mark
- **THEN** the finding is `WARNING`

#### Scenario: Pullfrog P0 or P1 badge

- **WHEN** a Pullfrog comment's first line holds `<img align="absmiddle" alt="P1" src="https://pullfrog.com/badges/p1.svg">`, or the same with `P0`
- **THEN** the finding is `CRITICAL`

#### Scenario: Pullfrog P2 badge

- **WHEN** a Pullfrog comment's first line holds a badge whose `alt` is `P2`
- **THEN** the finding is `WARNING`

#### Scenario: Pullfrog text prefix

- **WHEN** a Pullfrog comment's first line starts with `**P0**` or `**P1**`
- **THEN** the finding is `CRITICAL`, and with `**P2**` it is `WARNING`

#### Scenario: Pullfrog unknown level

- **WHEN** a Pullfrog comment's first line is marked `P3`
- **THEN** the finding is `WARNING`

#### Scenario: Prompt states Pullfrog's marks

- **WHEN** the run builds the prompt of an external review or a wrap-up
- **THEN** the prompt says that Pullfrog marks its findings `P0`, `P1` or `P2`, that `P0` and `P1` are `CRITICAL` and that `P2` is `WARNING`
