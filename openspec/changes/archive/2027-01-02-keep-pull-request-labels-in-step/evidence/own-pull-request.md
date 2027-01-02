# Pull-request mode on this change's own pull request

Run on 2026-12-31 from this branch's code (`bun plugins/autonomous/src/run.ts --apply --pull-request linear:DOT-291:implement:1`), against pull request #256 of this repository. The task carried `AFK` and `implement` and is not a bug task. The pull request had no label before.

## First run

```text
autonomous pull-request — started 2026-12-31T12:56:11.553Z
outcome: advance
attempt: linear:DOT-291:implement:1
task: linear DOT-291 → "autonomous: copy a task's tracker labels onto its pull request"
branch: feature/DOT-291-autonomous-copy-a-task-s-tracker-labels
base: main
pull request: #256 reused, https://github.com/pabloimrik17/daily-agentic-task-force/pull/256
title: "feat(autonomous): keep a task's labels on its pull request (DOT-291)"
empty commit: none
labels: AFK, implement, by-autonomous
```

Exit code 0. The pull request then carried `AFK`, `by-autonomous` and `implement`, and nothing else. Its timeline shows one `labeled` event for each.

## Second run

```text
autonomous pull-request — started 2026-12-31T12:56:19.574Z
outcome: advance
attempt: linear:DOT-291:implement:1
task: linear DOT-291 → "autonomous: copy a task's tracker labels onto its pull request"
branch: feature/DOT-291-autonomous-copy-a-task-s-tracker-labels
base: main
pull request: #256 reused, https://github.com/pabloimrik17/daily-agentic-task-force/pull/256
title: "feat(autonomous): keep a task's labels on its pull request (DOT-291)"
empty commit: none
labels: AFK, implement, by-autonomous
```

Exit code 0. The pull request carried the same three labels, and its timeline had no new `labeled` or `unlabeled` event.

## The repository's labels

The list of names and colours (`gh label list --json name,color`) was the same before the first run and after the second: no label was created or recoloured. Every label the pull request needed already existed, so creation on demand was not exercised here.
