# Spec Delta

## MODIFIED Requirements

### Requirement: An HITL wrap-up asks the human in the session

For `HITL`, the prompt SHALL tell the agent to ask the human each decision in the session, with its options and recommendation, and to act on the answer in the same round. It SHALL show the human how many threads were left out because their author is not trusted, with their links; one the human adopts SHALL be a finding of the reviewer `human`. Only the follow-up tasks the human confirms SHALL be created.

#### Scenario: Untrusted thread adopted

- **WHEN** one thread was left out and the human adopts it
- **THEN** it is a finding of the reviewer `human` in this round, and its thread is answered as any other

#### Scenario: Follow-up confirmed

- **WHEN** the human confirms the proposed follow-up task of a finding
- **THEN** the agent creates it, and the record defers the finding to its URL, or to `beads:<id>` for a task created in Beads

### Requirement: The human's replies are decisions

The prompt SHALL tell the agent that a trusted person's reply in a decision thread whose first word is one of its options is the decision, and the rest of the reply its reason, and to act on it in this round. A `defer` reply SHALL confirm the follow-up task, which the agent creates even for `AFK`. A reply that starts with no option's word SHALL be put to the human again in the same thread.

#### Scenario: Fix

- **WHEN** the human replied `fix` in the decision thread of a Greptile finding
- **THEN** the round fixes it, and its thread is answered with the fixing commit

#### Scenario: Defer

- **WHEN** the human replied `defer` in the decision thread of a finding of an `AFK` task
- **THEN** the round creates the follow-up task, and its thread is answered with its URL, or `beads:<id>` for a task created in Beads, and resolved

#### Scenario: Unclear reply

- **WHEN** the human replied `not sure, look again`
- **THEN** the round puts the decision to the human again in that thread
