# QA stage: end-to-end verification

Results of section 12 of `tasks.md`. Times are UTC.

## 12.1 A QA comment published by hand

Status: published and read back on 2026-11-29. One part is still open: the run from a session the runner launched (see the end of this section).

### Setup

- Pull request: [#131](https://github.com/pabloimrik17/daily-agentic-task-force/pull/131), a draft, on `feature/add-qa-stage` at `e29b846`.
- `gh` 2.100.0.
- A state directory made for the test (`AUTONOMOUS_STATE`), holding one started attempt `linear:DOT-187:qa:1` whose workspace is this worktree, a `qa.json` of four passed scenarios, and five synthetic evidence files drawn by scripts: three PNG (1.5 kB each), one GIF of eight frames (5.9 kB) and one H.264 MP4 of three seconds (7.1 kB).
- Command: `bun plugins/autonomous/src/run.ts --apply --qa-comment linear:DOT-187:qa:1 --json`, run from the worktree in an interactive session.

### Result

- Exit code 0, `outcome: advance`, `write: published`, five attachments.
- Comment: <https://github.com/pabloimrik17/daily-agentic-task-force/pull/131#issuecomment-7263773802>.
- Note in the report: "GitHub does not show the plan of pabloimrik17, so a video is held to the Free plan's limit of 10 MB".
- The receipt `qa-published.json` was written with the comment's URL and the digest of `qa.json` (`66582b1d…`), the same digest the comment's hidden marker holds.

What the pull request shows, checked in the comment's body, in its rendered HTML from the API and in a full-page screenshot of the pull request taken without signing in:

| Check | Result |
| --- | --- |
| The image shows inline | Yes. Every `![…](…)` reference was rewritten to a `github.com/user-attachments/assets/…` URL; the rendered HTML holds seven `<img>` and the body holds no local path. |
| The GIF plays | The GIF is served as a GIF asset and shows in place, in the table and in its scenario. The animation itself was not watched: the check was a still screenshot. The file holds eight frames and loops. |
| The video shows a player | Yes. The reference standing alone in its paragraph became a bare asset URL, and GitHub renders a `<video>` player, 0:03 long, titled `progress.mp4`. |
| Before and after sit side by side | Yes. One table row, two cells, headed `before · 277da3c` and `after · e29b846`. |
| The summary table | Four rows with their verdicts. The three image scenarios show their first image as the thumbnail, at the width the column gives it (Markdown images take no width). The video scenario links to its evidence. |
| The pull request stays a draft | Yes. |
| A second run publishes nothing | Yes: "comment: already published", exit code 0, and the pull request still holds one QA comment (its other comment is CodeRabbit's). This is also case 9 of task 12.3. |

### What this found before publishing

Reading the source of `gh` 2.100.0 (`internal/attachments/references.go`) showed that `--attach` rewrites only Markdown image and link nodes. The first body used `<img>` tags for the thumbnails and for the before and after pair, which `gh` would have left pointing at local paths. The body was changed to Markdown references before this run (commit `e29b846`). Paths that start with `../`, which the mode writes because the evidence lives outside the workspace, are matched and rewritten.

### Still open

- The same command from a session the runner launched. It was run here from an interactive session. Task 12.2 covers it.
- Watching the GIF animate in a browser.

## 12.2 Real task

Not run.

## 12.3 Sandbox cases

Not run, except case 9 (`--qa-comment` run twice), recorded under 12.1.
