## Context

`autonomous:review-team` takes no argument: it reviews the worktree's committed `HEAD` with the base from the branch's open pull request. `wt switch pr:N` already checks out that branch, so the `F` key's worktree is the subject. The key, the `ghd-aoe` association and the shim all key on the string `<command> <ref>`.

## Decisions

- **Keep `owner/repo#N` after the command name.** The skill ignores it, but the conversation records the PR, and the shim match (`<command> <ref>`) and `reviewRef` association stay unchanged. Alternative, dropping it, would change the shim match and the marker for no gain.
- **The shim accepts both names.** Reviews registered before the change were started with `/review-team`; resuming them must not resend it. The old name can be dropped once none remain.
- **Removal through `.chezmoiremove`, the file only.** Listing the directory would delete commands added later.
- **Delta specs mirror the dotfiles specs.** The capabilities live in `pabloimrik17/dotfiles`; the deltas are written against their current text and applied there, not archived into this repository's specs.

## Assumptions

- The change is implemented in `pabloimrik17/dotfiles`, as the task says, though the proposal sits in this repository (the workspace of this stage).
- Test cases cover both command names in both argument forms, as the acceptance criteria require.
- `.chezmoiremove` entries are paths relative to `$HOME`, so the entry is `.claude/commands/review-team.md`, outside any darwin-only template block.

## Risks

- A review registered with the old name whose marker lacks `reviewRef` is not managed, so its arguments pass through unchanged; this is the existing behaviour.
