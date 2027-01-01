# Design

## Context

See proposal.md for the motivation. `bun` reads `bunfig.toml` and the `.env` files of the current directory before it runs a script. The tools' child processes inherit the variables of `.env`, and `GIT_CONFIG_*` variables can make any `git` call run a program.

Tested for this proposal with bun 1.4.5, in a scratch repository with a `preload` in `bunfig.toml`, and `core.fsmonitor` set through `.env`, `.env.local`, `.env.development` and `.env.development.local`:

| Flags               | `plan`                     | `prepare`    |
| ------------------- | -------------------------- | ------------ |
| none                | preload and `.env` scripts | preload      |
| `--config` only     | `.env` script              | nothing runs |
| `--env-file` only   | preload                    | preload      |
| both                | nothing runs               | nothing runs |

`prepare` and `decide` call no `git`, so only the preload reaches them. The grill reports that all five commands ran clean with both flags; only `plan` and `prepare` were repeated for this proposal. The test of D4 settles the other three.

## Goals / Non-Goals

**Goals:**

- Close both ways in with the command alone, with no runtime code.
- Keep a later skill from bringing the problem back.

**Non-Goals:**

- Protecting the session itself: what Claude Code, git or Worktrunk load from the worktree is outside the command.
- A shared launcher for the plugin's tools.

## Decisions

### D1: Two flags in the command, always

Each command becomes `bun --config=/dev/null --env-file=/dev/null ${CLAUDE_PLUGIN_ROOT}/src/<tool>/cli.ts …`. The flags come before the script's path, because bun passes what follows the path to the script.

Alternatives:

- Clean the environment inside the tools: too late, since a preload runs before the tool's first line.
- Change to another directory first: the tools read the repository from the current directory, and a compound command would no longer match the permission rule.
- Add the flags only for third parties: it needs an author check, which can fail (decided in the grill).

Each `SKILL.md` says in one sentence that the flags stay and why, so that an agent does not drop them as noise.

### D2: The permission rule repeats the flags

The rules become `Bash(bun --config=/dev/null --env-file=/dev/null ${CLAUDE_PLUGIN_ROOT}/src/<tool>/cli.ts *)`. A wider rule such as `Bash(bun *)` would allow any script.

The grill left open whether Claude Code matches such a rule. It does: with Claude Code 2.1.358, in the default permission mode with no user or project settings, a scratch plugin's skill with this rule ran its command. The same command under the old rule was denied.

The code review stage embeds the skill's body without its frontmatter, so this rule never applied there and nothing changes for its sessions.

### D3: A guard test over the skills' text

A new test, `plugins/autonomous/src/skill-commands.test.ts`, reads every file under `plugins/autonomous/skills/`, frontmatter and reviewers' briefs included. It finds each `bun` command that runs a path under `${CLAUDE_PLUGIN_ROOT}`, quoted or not, in a code block, inline or in `allowed-tools`, and requires both flags before the path. It also rejects there any other `--config`, `-c` or `--env-file` form.

That second rule goes beyond the task's definition, which asks for a failure when either flag is missing. Verification found that a repeated option undoes the protection while both flags are present: bun 1.4.5 then loads the directory's `.env` or runs its `bunfig.toml` preload.

Two checks keep it from passing on nothing: it must find commands in both skills, and its matcher is tested on sample texts with no flag, one flag, both, the flags after the path, and another file option beside both.

It does not read `plugins/autonomous/commands/`, which the task leaves out.

### D4: One test runs the commands in a hostile repository

A new test, `plugins/autonomous/src/skill-commands.hostile.test.ts`, builds the scratch repository above in a temporary directory and runs the real `bun` there. The text test cannot tell whether the flags still work after a bun upgrade; this one can.

- It takes each command's flags from `SKILL.md`, so it tests what the skills say.
- The hostile scripts append to marker files outside the repository. With both flags no marker exists after any of the five commands.
- A control runs `plan` without flags and expects both markers, and `prepare` without flags and expects the preload's. Without it, a broken fixture would pass.
- `codex`, `coderabbit`, `gh`, `claude` and `plannotator` are stand-ins first on `PATH`, `HOME` and the plugin's configuration are temporary, and `plan` gets `--base`. The test makes no network call.
- It finds the real `bun` binary before it replaces `HOME` and `PATH`, because `bun` may be a shim that needs them. It removes the inherited `NODE_ENV`, which Vitest sets to `test` and which changes the `.env.*` files bun loads.
- `run` refuses a reviewer that is not in the plan's team, and a refused `run` leaves no marker either. So the test plans with `--tier M --reason <text>`, because a small diff measures as `S`, which has no CodeRabbit. The stand-ins pass the login checks: `codex login status` exits 0, and `coderabbit auth status --agent` prints a line with `"authenticated": true`. The test asserts that the plan's `team` holds both before it runs them.
- It removes inherited `GIT_*` variables, because pre-push runs the tests inside a git hook.
- It checks that each command did its work, not only that no marker exists. `collect` may exit 1, since no teammate wrote its file, but must write its report.

### D5: The reviewers' own tools need nothing more

`run` starts `codex` and `coderabbit`. The CodeRabbit CLI is built with bun, so it could load the same files by itself. It does not: with version 1.20261221.1, in the hostile repository, the preload did not run and the `git` calls of `coderabbit doctor` and of a started `coderabbit review` inherited no variable of `.env`. The CLI was not signed in, so no review was completed.

### D6: The README's usage blocks stay as they are

The two usage blocks in `plugins/autonomous/README.md` show commands a person runs in this repository, by relative path. Each section gets one sentence saying that the skill adds the flags, and why.

## Assumptions

Made without a human, to check when reviewing:

- The README's usage blocks do not need the flags (D6).
- The guard covers the skills only, not the plugin's commands, as the task's non-goals say. `/autonomous:hit-and-loop` was added after the grill and is left out as a command.
- The plugin runs on macOS and Linux only, where `/dev/null` exists.
- The tools need nothing from the user's global bun configuration, should `--config` replace it too.

Made while implementing:

- The stand-ins for `codex` and `coderabbit` call `git status`, as the real tools call git. `run` itself only calls `git rev-parse`, which does not start `core.fsmonitor`, so a missing `--env-file` would not show there.
- `prepare` and `decide` call no git, so the hostile repository test cannot tell when they lose `--env-file`. The guard of D3 catches it.
- The guard accepts only the `--config=/dev/null` and `--env-file=/dev/null` spellings, because the permission rule matches the command's text. It reports any other form of these options before the path, `-c` included, even one that would load nothing.
- The tests of group 1 share a commit with the skills' change: they fail without it, and the pre-push hook runs them.
- The branch also moves the development dependency `js-yaml` from 4.3.2 to 4.3.3 in `bun.lock`. An advisory published on 2026-12-30 (GHSA-2xrw-5p2q-h55j) made CI's CVE gate fail before its tests, on a version this change did not add. The patched version is within its parents' ranges, and the contributor instructions ask to upgrade first.

## Risks / Trade-offs

- [A bun upgrade changes what a flag does] → the hostile repository test (D4) fails.
- [A reviewer's tool starts loading the directory's files in a later version] → not covered by a test, because the tools are stand-ins there. Accepted: `F` stays off limits for untrusted pull requests until `agentic-task-820m9` is done.
- [Someone reads this as making untrusted worktrees safe] → the proposal and the README say what still runs before the skill.
- [An open pull request adds a `bun` command to a skill] → the guard test fails on whichever lands second.
