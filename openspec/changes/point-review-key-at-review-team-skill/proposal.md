## Why

The user's `/review-team` command is replaced by the autonomous plugin's `autonomous:review-team` skill (DOT-163). The command's reviewers no longer work: `/verify` cannot be invoked by a model, and `/code-review:code-review` goes once DOT-162 removes the official plugin. The gh-dash `F` key still starts reviews with the old command, and the claude shim still strips it on resume.

The work lands in `pabloimrik17/dotfiles`; this change plans it from the task's repository, as the task's other dotfiles-bound stages do. Its delta specs name capabilities of the dotfiles repository.

## What Changes

- `ghd-aoe` registers a review with `--extra-args "/autonomous:review-team owner/repo#N"`. The reference stays after the name: the skill ignores it, but the conversation records the PR and the shim's match and the `reviewRef` association stay unchanged.
- The claude shim, on an explicit `--resume` of a managed review, strips `/autonomous:review-team <ref>` and the old `/review-team <ref>`, each as one argument or as two, so reviews registered before the change still resume.
- `dot_claude/commands/review-team.md` is deleted; `.claude/commands/review-team.md` is added to `.chezmoiremove` (the file only) so existing machines lose it on `chezmoi apply`.
- The `gh-dash-keybindings`, `ghd-aoe-sessions` and `claude-node-launch` specs follow; the `gh-dash-keybindings` spec stops naming the three old reviewers and says the team reports in-session and posts nothing to the PR. The `F` row of `docs/manual.html` follows.
- No glossary or ADR change, and no split into subtasks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `gh-dash-keybindings`: the `F` key starts `/autonomous:review-team`; adds the removal of the old command.
- `ghd-aoe-sessions`: a new review starts with, and a resumed one omits, `/autonomous:review-team`; a review registered with the old command still resumes.
- `claude-node-launch`: the shim strips both command names on explicit resume.

## Impact

In `pabloimrik17/dotfiles`: `dot_local/lib/ghd-aoe.ts`, `dot_local/bin/shims/executable_claude`, `.chezmoiremove`, `dot_claude/commands/review-team.md` (deleted), `tests/ghd-aoe.test.ts`, `tests/claude-node-launch.test.ts`, the three specs above and `docs/manual.html`. Non-goals: the review team itself (DOT-163), the code review stage (DOT-164), archived OpenSpec changes and `openspec/explorations/`.
