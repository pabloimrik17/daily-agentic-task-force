# Spec Delta

## MODIFIED Requirements

### Requirement: The grill-me stage

A stage `grill-me` with emoji 🔥 SHALL be registered. It SHALL run only with the `claude` session tool, its session advised, with the shipped default pair `opus` and `high`. A selected `grill-me` work unit, or one supplied with `--task … --stage grill-me`, SHALL be launched like any registered stage.

#### Scenario: Selected grill-me unit

- **WHEN** selection picks Linear `DOT-121` for its `grill-me` stage and every launch precondition holds, and the task carries `AFK`
- **THEN** a managed session is created with the pair of its advice and titled `🦾|🌴🔥 <name> (DOT-121)`

#### Scenario: Supplied grill-me unit

- **WHEN** the run is invoked with `--apply --task beads:<id> --stage grill-me`
- **THEN** the arguments are accepted and `launch` launches the grill-me stage for that task

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `grill-me` attempt is launched
- **THEN** its session is created with `--model opus --effort high`
