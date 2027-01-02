# Spec Delta

## MODIFIED Requirements

### Requirement: Code review follow-up tasks

The prompt SHALL tell the agent to propose a follow-up task for each deferred finding that survives the refutation. For `AFK` it SHALL create none and the finding is published as an open thread. For `HITL` it SHALL create those the human confirms, labelled at creation, related to the task and never its subtasks; the finding is published resolved, with the new task's URL, or `beads:<id>` for a task created in Beads.

#### Scenario: HITL follow-up created

- **WHEN** the human confirms a proposed follow-up task
- **THEN** one task is created, related to the task and not its subtask, and its URL, or `beads:<id>` for a task created in Beads, reaches the record for publication
