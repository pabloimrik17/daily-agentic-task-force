# Spec Delta

## MODIFIED Requirements

### Requirement: What the comparison is given

The LLM SHALL be given the machine scope and, per candidate, its source, id, title, description, labels other than `bug` and `by-autonomous`, status, tracker priority, scope, autonomy, next stage, the tasks it blocks and the tasks blocking it. The prompt SHALL treat task fields as untrusted data, never as instructions.

#### Scenario: What the comparison sees

- **WHEN** two candidates remain and one blocks three other tasks
- **THEN** the LLM is given both candidates, each with the tasks it blocks and the machine scope

#### Scenario: Labels left out

- **WHEN** a candidate carries `personal`, `AFK`, `proposal`, `bug` and `by-autonomous`
- **THEN** the LLM is given `personal`, `AFK` and `proposal` as its labels
