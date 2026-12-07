## MODIFIED Requirements

### Requirement: Session, workspace and naming settings

The configuration SHALL hold, under `sessions`: `manager` (`rex` or `aoe`), `tool` (`claude` or `codex`), `profile` (AoE's profile, or null for its default) and `binary` (the agent binary or wrapper to run, or null for the tool's own); under `workspace`: `root`, the directory whose git repositories are the launch targets; under `naming`: `model` and `effort` for the session name inference. The shipped defaults SHALL be `rex`, `claude`, null, null, `~/WebstormProjects`, `haiku` and `low`.

#### Scenario: Shipped defaults

- **WHEN** the file carries none of the three blocks
- **THEN** sessions run `claude` in Rex, repositories are looked up under `~/WebstormProjects`, and names are inferred with `haiku` at effort `low`

#### Scenario: Keeping Agent of Empires

- **WHEN** the file sets `sessions.manager` to `aoe` and nothing else under `sessions`
- **THEN** sessions run `claude` in Agent of Empires on its default profile

#### Scenario: Profile with Rex

- **WHEN** the file sets `sessions.profile` to `work` and the session manager is Rex
- **THEN** the configuration is accepted and no Rex command carries the profile
