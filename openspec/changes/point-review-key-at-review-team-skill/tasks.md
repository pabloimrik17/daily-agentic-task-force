## 1. ghd-aoe and the shim (in pabloimrik17/dotfiles)

- [ ] 1.1 In `dot_local/lib/ghd-aoe.ts`, send `/autonomous:review-team <reviewRef>` as the review's `--extra-args`.
- [ ] 1.2 In `dot_local/bin/shims/executable_claude`, on explicit `--resume` of a managed review, strip `/autonomous:review-team <ref>` and `/review-team <ref>`, each as one argument or as two.
- [ ] 1.3 In `tests/ghd-aoe.test.ts`, expect the new instruction on first launch and its absence on resume.
- [ ] 1.4 In `tests/claude-node-launch.test.ts`, cover both command names in both argument forms, and a mismatched reference left unchanged.

## 2. Removal of the old command

- [ ] 2.1 Delete `dot_claude/commands/review-team.md`.
- [ ] 2.2 Add `.claude/commands/review-team.md` (the file only) to `.chezmoiremove`.
- [ ] 2.3 Check that `chezmoi apply` leaves no `~/.claude/commands/review-team.md` and other commands untouched.

## 3. Specs and docs

- [ ] 3.1 Apply the delta specs to `gh-dash-keybindings`, `ghd-aoe-sessions` and `claude-node-launch`.
- [ ] 3.2 Update the `F` row of `docs/manual.html`: the instruction is `/autonomous:review-team`, the team reports in-session and posts nothing to the PR.

## 4. Verification

- [ ] 4.1 Run the dotfiles toolchain (tests, lint, `openspec validate`) and fix what fails.
