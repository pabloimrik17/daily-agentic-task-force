# Spec Delta

## ADDED Requirements

### Requirement: Autonomy emojis

A task's autonomy SHALL be shown as 🌴 for `AFK`, 🙋 for `HITL` and ❔ for a task with no autonomy label. The emojis SHALL be fixed in code, with no configuration.

#### Scenario: One emoji per autonomy

- **WHEN** three tasks, one with `AFK`, one with `HITL` and one with neither, are launched
- **THEN** their session titles carry 🌴, 🙋 and ❔ before the stage emoji

## MODIFIED Requirements

### Requirement: Session title and group

A managed session SHALL be titled `🦾|<autonomy><stage> <name> (<task id>)`, with the task's autonomy emoji at launch and the stage's emoji, and no space between them. The name is at most four English words inferred by an LLM from the task's title and description. The group SHALL be the project's, as the attempt's session manager places it. A session that a loop on another machine launched SHALL carry `⌂` and a space right after `🦾|`, and SHALL be grouped like any other session of the project.

#### Scenario: Name inferred

- **WHEN** the LLM returns a valid name for Linear `DOT-109`, which carries `AFK`, at stage `test`
- **THEN** the session is titled `🦾|🌴🧪 <name> (DOT-109)`, the report says the name was inferred and the source is `llm`

#### Scenario: Session launched by a loop on another machine

- **WHEN** the loop of another machine asks this host to launch Linear `DOT-109`, which carries `HITL`, at stage `test`
- **THEN** the session is titled `🦾|⌂ 🙋🧪 <name> (DOT-109)`, in the project's group on this host

#### Scenario: Grill with a provisional label

- **WHEN** Linear `DOT-121` is launched for `grill-me` carrying the provisional label `AFK`
- **THEN** the session is titled `🦾|🌴🔥 <name> (DOT-121)`

#### Scenario: No autonomy label

- **WHEN** Linear `DOT-121` is launched for `grill-me` with no autonomy label
- **THEN** the session is titled `🦾|❔🔥 <name> (DOT-121)`

#### Scenario: Session opened with the former title

- **WHEN** a run reconciles an open attempt whose record holds the title `auto 🔥 <name> (DOT-121)`
- **THEN** its session is matched by that title, and the session is not renamed
