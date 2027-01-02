# Tasks

## 1. Failing tests first (design D3, D4)

- [x] 1.1 Add `plugins/autonomous/src/skill-commands.test.ts`, the guard over every file under `plugins/autonomous/skills/`. Test: the matcher on sample texts (no flag, one flag, both, flags after the path, another configuration or environment file option beside both flags, quoted path, inline code, `allowed-tools`); commands are found in both skills; a failure names the file and the command. Verify: the sample cases pass, and the check of the real skills fails on `review-team` and `labelling-new-tasks` only.
- [x] 1.2 Add `plugins/autonomous/src/skill-commands.hostile.test.ts`, with the hostile repository, the stand-ins and the isolation of design D4. Test: the control without flags leaves the markers the design names; `plan`, `run codex`, `run coderabbit`, `collect`, `prepare` and `decide`, with the flags read from `SKILL.md`, each do their work and leave none; the plan's team holds `codex` and `coderabbit`. Verify: the control passes, and `plan` and `prepare` as the skills write them today fail on a marker.

## 2. The two skills (design D1, D2, D6)

- [x] 2.1 In `skills/review-team/SKILL.md`, add both flags to the four commands and to `allowed-tools`, and one sentence on why they stay. Update the assertions of `src/review-team/skill.test.ts`, `src/stages/plugin-skill.test.ts` and `src/stages/code-review/code-review.test.ts`; the last checks that the prompt's embedded commands carry both flags. Verify: the three files pass.
- [x] 2.2 In `skills/labelling-new-tasks/SKILL.md`, add both flags to the two commands and to `allowed-tools`, and the same sentence. Assert the rule in `src/label-at-creation/skill.test.ts`. Verify: that file and both tests of group 1 pass.
- [x] 2.3 In `plugins/autonomous/README.md`, add one sentence to the sections of the two tools: the skill runs the tool with the flags, why, and that they do not make an untrusted worktree safe. Verify: `bun run lint:markdownlint` and `bun run lint:oxfmt` pass.

## 3. The whole change

- [x] 3.1 Check the permission rule with the real skill: in a headless Claude Code session in the default permission mode, with this branch's plugin loaded and no user or project settings, follow `labelling-new-tasks` up to `prepare`, creating no task. Verify: the session's output lists no permission denial, and the logbook entry says so.
- [x] 3.2 Run every check: `bun run lint:oxfmt`, `lint:eslint`, `lint:markdownlint`, `lint:knip`, `lint:fallow`, `lint:marketplace`, `typecheck` and `test`, and `openspec validate isolate-skill-commands-from-the-worktree --strict`. Verify: all pass.
