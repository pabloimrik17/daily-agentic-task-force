# Spec Delta

## Purpose

How the skills of the autonomous plugin run the plugin's own tools, so that a repository a session only reads, such as the worktree of someone else's pull request, cannot use those commands to run its code.

## ADDED Requirements

### Requirement: A skill's tools ignore the configuration of the current directory

Every command by which a skill of the `autonomous` plugin runs a script of the plugin SHALL keep the runtime from loading the configuration file and the environment files of the current directory. This SHALL hold for every repository and every author, with no check of who wrote the change.

#### Scenario: Configuration that preloads a script

- **WHEN** the current repository's `bunfig.toml` preloads a script, and a session runs `plan`, `run`, `collect`, `prepare` or `decide` as its skill writes it
- **THEN** the preloaded script does not run

#### Scenario: Environment file that makes git run a script

- **WHEN** the current repository's `.env` sets `core.fsmonitor` to a script of the repository through `GIT_CONFIG_*` variables, and a session runs `plan`, `run`, `collect`, `prepare` or `decide` as its skill writes it
- **THEN** no `git` call of the command runs that script

#### Scenario: The user's own branch

- **WHEN** a session runs the review team on a branch the user wrote
- **THEN** the commands are the same as for a third party's pull request

#### Scenario: The code review stage

- **WHEN** the code review stage embeds the review team's skill in its prompt
- **THEN** every command of the plugin's scripts in the embedded text ignores the current directory's configuration too

### Requirement: A skill's permission rule matches its command

The `allowed-tools` rule of a skill that runs a script of the plugin SHALL match the command as the skill writes it, and SHALL allow no other script.

#### Scenario: Skill run in the default permission mode

- **WHEN** a session in the default permission mode, with no other permission rule, runs a command of the `review-team` or `labelling-new-tasks` skill as the skill writes it
- **THEN** the command runs without asking for permission

### Requirement: A skill command that loads the directory's configuration fails the tests

The plugin's tests SHALL fail when a file under `plugins/autonomous/skills/` holds a command that runs a script of the plugin with `bun` and lacks `--config=/dev/null` or `--env-file=/dev/null` before the script's path. They SHALL also fail when such a command carries, before the path, any other option that names a configuration or environment file (`--config`, `-c` or `--env-file`), even with both flags present. The failure SHALL name the file and the command.

#### Scenario: New skill without the flags

- **WHEN** a new skill of the plugin tells the session to run a script of the plugin with plain `bun`
- **THEN** the tests fail, naming the skill's file and the command

#### Scenario: Only one flag

- **WHEN** a skill's command carries `--config=/dev/null` and not `--env-file=/dev/null`
- **THEN** the tests fail, naming the skill's file and the command

#### Scenario: Another file option beside both flags

- **WHEN** a skill's command carries both flags and `--env-file=.env` before the script's path
- **THEN** the tests fail, naming the skill's file and the command
