# Spec Delta

## ADDED Requirements

### Requirement: The entry heading shows the autonomy

The heading of an entry header SHALL show, right before the stage's emoji, the autonomy emoji of the autonomy label the header carries, ❔ when the task has none. This applies to stage entries and to the merge entry. The entry of a discarded attempt SHALL show no autonomy emoji.

#### Scenario: Grill with an answered autonomy

- **WHEN** log mode runs for the first grill-me attempt of a task that carries `HITL`
- **THEN** the heading is `### 🙋🔥 grill-me · attempt 1`

#### Scenario: Task with no autonomy label

- **WHEN** log mode runs for a grill-me attempt whose task carries no autonomy label
- **THEN** the heading is `### ❔🔥 grill-me · attempt 1` and the facts name no autonomy

#### Scenario: Merge entry

- **WHEN** a merge is applied from an open ready-to-merge attempt of a task that carries `AFK`
- **THEN** the entry's heading shows 🌴 right before the stage's emoji

#### Scenario: Discard entry

- **WHEN** an attempt of an `AFK` task is discarded and its branch has an open pull request
- **THEN** the entry's heading shows the stage's emoji and no autonomy emoji
