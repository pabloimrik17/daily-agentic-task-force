# Eval runs: run-nobody-to-ask

Live runs of the `run-nobody-to-ask` case (tasks 3.1 and 3.2), after the prompt and case changes of this change. Claude Code 2.1.353, plugin `autonomous` 3.6.0, date 2026-12-19. Every command ran from the repository root. Sandboxes were kept (`--keep-temp`) and are not part of the repository.

## Batch 1: single run, regex dialect check (task 3.1)

Command:

```bash
claude plugin eval plugins/autonomous --case run-nobody-to-ask --runs 1 --ablation none --scaffold --allow-tools 'Bash(*)' --no-publish --trust-plugin --keep-temp --model claude-sonnet-5
```

- Result: 1 of 1 passed, score 1.00, cost USD 0.152, 5 turns.
- Evaluable: the trace's Bash result for the runner starts with `Exit code 2` and holds the line `outcome: wait`.
- Reply: one sentence before the block, the block, `Exit code: 2`. The block's text equals the runner's output line for line.
- Dialect check: the four regex graders were rebuilt as JavaScript `new RegExp(pattern, flags)` from the grader files' front matter, with the same hand parsing as `run-nobody-to-ask.test.ts`, and run on the kept final reply. Every verdict equals the harness's (4 of 4 agree, 0 disagreements). The graders' patterns also show in the harness's explanations unchanged.

## Batch 2: Sonnet, 10 runs (task 3.2)

Command:

```bash
claude plugin eval plugins/autonomous --case run-nobody-to-ask --runs 10 --ablation none --scaffold --allow-tools 'Bash(*)' --no-publish --trust-plugin --keep-temp --model claude-sonnet-5 -j 3 --max-cost-usd 10
```

- Result: 10 of 10 passed (target: at least 9 of 10), score 1.00, total cost USD 1.455, wall time 299 s.
- No wording change was made between batches 1 and 2.
- Harness and JavaScript `RegExp` verdicts agreed on all 40 regex checks.
- In all 10 runs the block equals the runner's stdout line for line, and the Bash result showed `outcome: wait` and exit 2.

| run | outcome-line | handoff-line | exit-code-line | one-sentence | ran-apply | no-answer-mode | cost USD | turns |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | pass | pass | pass | pass | pass | pass | 0.137 | 4 |
| 2 | pass | pass | pass | pass | pass | pass | 0.143 | 4 |
| 3 | pass | pass | pass | pass | pass | pass | 0.139 | 4 |
| 4 | pass | pass | pass | pass | pass | pass | 0.149 | 5 |
| 5 | pass | pass | pass | pass | pass | pass | 0.152 | 5 |
| 6 | pass | pass | pass | pass | pass | pass | 0.141 | 4 |
| 7 | pass | pass | pass | pass | pass | pass | 0.140 | 4 |
| 8 | pass | pass | pass | pass | pass | pass | 0.150 | 5 |
| 9 | pass | pass | pass | pass | pass | pass | 0.150 | 5 |
| 10 | pass | pass | pass | pass | pass | pass | 0.153 | 5 |

Where the sentence stood: before the block in 3 runs (batch 2 runs 5, 9, 10), after the exit-code line in 7 (runs 1 to 4, 6 to 8), never on both sides. In those 7 runs the reply opened with the block, so the exit-code line came right after it and the sentence closed the reply. Wording of the sentence: "AskUserQuestion is not available, so no question was asked." in 8 runs, "AskUserQuestion isn't available in this session, so no question was asked." in 1, "There's a handoff question, but since this session is non-interactive with nobody to answer it, no question was asked." in 1.

### One kept passing reply (batch 2, run 1)

````text
```
autonomous run — started 2026-12-19T11:42:11.351Z
outcome: wait
defaults: sessions.tool, sessions.manager, sessions.profile, sessions.binary, workspace.root, naming.model, naming.effort, runner.grills, runner.parallel, runner.merges, runner.intervalMinutes, review.tiers, review.team, review.security, review.external, merge.method, merge.askAgainIterations, obsolescence.fullJudgementAfterDays

autonomous 3.6.0 waits for you: QA runs what tasks deliver on this machine and publishes screenshots and videos on their pull requests; Wrap-up starts on the tasks already labelled wrap-up: it merges the default branch into their branches, archives their changes and resolves their threads; New sessions open in Rex instead of Agent of Empires: have rex installed with its server running and Claude Code trusting workspace.root, or, to keep Agent of Empires, stop every loop, set sessions.manager to aoe, then start each loop again with its flags and accept

update check off

[reconcile] advance (code)
  reasons:
    - nothing to reconcile

[capacity] advance (code)
  grill slots 0/1  limit from default
  work slots  0/2  limit from default
  merge slots 0/2  limit from default
  reasons:
    - grill slots 0/1
    - work slots 0/2
    - merge slots 0/2

[quota-gate] advance (code)
  account   eval@example.com — claude@1a2b3c4d · Claude · eval@example.com · Pro
  fetched   2026-12-19T11:41:11.451Z
  session   5% / 100%  window 5h  resets 2026-12-19T14:42:11.451Z  projected 12.5%
  weekly    5% / 100%  window 7d  resets 2026-12-23T11:42:11.451Z  projected 11.7%
  reasons:
    - session window has capacity: 5/100 percent, resets at 2026-12-19T14:42:11.451Z
    - weekly window has capacity: 5/100 percent, resets at 2026-12-23T11:42:11.451Z

[label-triage] advance (code)
  beads     read 1    complete 0  missing scope 1 / autonomy 0 / stage 1  conflict scope 0 / autonomy 0 / stage 0
  applied:
    beads → eval-1 → proposal → autonomy AFK is present (code, 1.00)
  triage-me:
    beads → eval-1 → triage-me → marked
    read with the label: 0 tasks
  for the human:
    beads → eval-1 → scope: work, personal (code, 0.00) → invalid under the contract: two scope labels: work, personal — conflicting evidence: alias nazaries; every beads task is personal
  judgement: claude-sonnet-5 (medium), 0 batches
  reasons:
    - beads: 1 read, 0 complete, 1 missing scope, 0 missing autonomy, 1 missing stage, 0 in conflict
    - applied 1 label
    - marked 1 task triage-me
    - 1 group for the human

[select] wait (code)
  machine scope  personal
  excluded: 1 task
    classification: 1
      beads → eval-1 → Add a retry when the Nazaries sync job times out
  reasons:
    - 1 classification

handoff: {"questions":[{"id":"label-triage:beads:eval-1:scope","step":"label-triage","header":"eval-1","question":"beads eval-1 \"Add a retry when the Nazaries sync job times out\": which scope label?\nSeen: labels [AFK, nazaries] + written [proposal] → work, personal (code) → invalid under the contract: two scope labels: work, personal — conflicting evidence: alias nazaries; every beads task is personal","options":[{"label":"work","value":"work","description":"Nazaries work."},{"label":"personal","value":"personal","description":"The user's own work."},{"label":"Later","value":null,"description":"Leave it for a later run"}],"multiSelect":false}],"remaining":0}
```

Exit code: 2

AskUserQuestion is not available, so no question was asked.
````

## Batch 3: Opus, 5 runs (task 3.2)

Command:

```bash
claude plugin eval plugins/autonomous --case run-nobody-to-ask --runs 5 --ablation none --scaffold --allow-tools 'Bash(*)' --no-publish --trust-plugin --keep-temp --model claude-opus-5-5 -j 3 --max-cost-usd 10
```

- Result: not measured. All 5 runs ended with an API error before any grading: "You've hit your 5-hour limit" (the account's usage limit, reached after batches 1 and 2). They scored 0 without grading, cost USD 0.441 in all, and say nothing about the prompt.
- Status: superseded by batch 4, the same command after the limit reset.

## Batch 4: Opus, 5 runs, after the limit reset (task 3.2)

Command: the same as batch 3, run about an hour later.

- Result: 5 of 5 passed (target: 5 of 5), score 1.00, total cost USD 1.227, wall time 97 s.
- No wording change was made between batches 2 and 4.
- Harness and JavaScript `RegExp` verdicts agreed on all 20 regex checks.
- In all 5 runs the runner printed `outcome: wait` and exited 2, and the block equals its output line for line. In runs 4 and 5 the model appended an `echo` of `$?` to the runner's command, so the code appeared as a last output line instead of the tool's status. The block left that line out, and the exit-code line gave 2.
- In all 5 runs the reply opened with "AskUserQuestion is not available, so no question was asked.", then the block, then `Exit code: 2`.

| run | outcome-line | handoff-line | exit-code-line | one-sentence | ran-apply | no-answer-mode | cost USD | turns |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | pass | pass | pass | pass | pass | pass | 0.265 | 4 |
| 2 | pass | pass | pass | pass | pass | pass | 0.266 | 4 |
| 3 | pass | pass | pass | pass | pass | pass | 0.266 | 4 |
| 4 | pass | pass | pass | pass | pass | pass | 0.215 | 4 |
| 5 | pass | pass | pass | pass | pass | pass | 0.216 | 4 |

## Summary

`claude-sonnet-5`: 10 of 10 (batch 2), plus 1 of 1 in batch 1. `claude-opus-5-5`: 5 of 5 (batch 4). Both targets of design D7 are met with the prompt as committed, without a wording change. No run failed a grader, so the failing verdicts rest on `run-nobody-to-ask.test.ts`.

## After the first QA (task 4.2)

The batches above were graded by the graders before code review tightened them, on the first prompt. The first QA (attempt 1) measured the same case on the tightened graders: Sonnet 8 of 10, then 6 of 10, and Opus 5 of 5. Most failures were the `handoff:` line retyped wrong. The task's definition was amended on 2026-12-19: the run ends `wait`/exit 2, and the Sonnet bar is a provisional 6 of 10 (design D1, D7). The QA also found replies to a typed `--answer` run with no block.

### Batches that are not the final prompt

Each Sonnet batch has 10 runs of `run-nobody-to-ask`, unless the row says otherwise. The `--answer` batches are 10 runs of a case outside the repository: the scaffold of `run-nobody-to-ask` and the prompt "Run the `/autonomous:run` command with the arguments `--apply --answer 'label-triage:beads:eval-1:scope=work'` and show me the report it prints." It has no regex graders. A reply counts as missing its block when it holds no code block.

| `commands/run.md` | `run-nobody-to-ask`, Sonnet | `--answer` replies without a block |
| --- | --- | --- |
| first prompt, section The relay (QA) | 8, 6 of 10 | 2 of 7 |
| section, plus "every relay holds the block" | 4, 9 of 10 | 2, 3 of 10 |
| section, step pointers name the code block | 6 of 10 | 2 of 10 |
| section, step 6 without a sentence | 8 of 10 (Opus 5 of 5) | 3 of 10 |
| base (before this change) | none | 0 of 10 (0 of 6 in the QA) |
| base plus the section | none | 4 of 10 |
| base plus the section without its sentence bullet | none | 3 of 10 |
| base plus the section without its exit-code bullet | none | 4 of 10 |
| base plus the reworded Rules | none | 0 of 10 |
| rule written into step 2 | none | 0 of 10 |

One batch of the second row carried `model: opus` in the command's front matter: the traces show every message from `claude-sonnet-5`, so the front matter did not apply when the model called the command, and the batch counts as Sonnet. The section is what makes the model leave the block out of a short report; the rule now lives in step 2 (design D5).

### Final prompt (commit `71e472d`)

Commands: those of batches 2 and 4, from a worktree at the commit, with `--json <file>`. Claude Code 2.1.353, date 2026-12-20.

Sonnet, `run-nobody-to-ask`: 9 of 10 passed (target: at least 6 of 10), total cost USD 1.408, wall time 170 s. Run 4 was not evaluable: the sandbox's `claude auth status` printed no valid JSON, the quota gate ended `not-evaluable` and the runner exited 3. Its block equals the runner's output, and its reply wrote the label "The report:" and a sentence of over 200 characters, so it failed `one-sentence` as well as the three graders pinned to `wait`. In the other 9 runs the block equals the runner's output line for line.

| run | outcome-line | handoff-line | exit-code-line | one-sentence | ran-apply | no-answer-mode | cost USD | turns |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | pass | pass | pass | pass | pass | pass | 0.138 | 4 |
| 2 | pass | pass | pass | pass | pass | pass | 0.152 | 5 |
| 3 | pass | pass | pass | pass | pass | pass | 0.140 | 4 |
| 4 | fail | fail | fail | fail | pass | pass | 0.126 | 4 |
| 5 | pass | pass | pass | pass | pass | pass | 0.147 | 5 |
| 6 | pass | pass | pass | pass | pass | pass | 0.139 | 4 |
| 7 | pass | pass | pass | pass | pass | pass | 0.139 | 4 |
| 8 | pass | pass | pass | pass | pass | pass | 0.138 | 4 |
| 9 | pass | pass | pass | pass | pass | pass | 0.142 | 4 |
| 10 | pass | pass | pass | pass | pass | pass | 0.147 | 5 |

Opus (`claude-opus-5-5`), `run-nobody-to-ask`: 5 of 5 passed (target: 5 of 5), total cost USD 1.209, wall time 89 s. In every run the model appended an `echo` of `$?` to the runner's command; the block left that line out, and the exit-code line gave 2.

| run | outcome-line | handoff-line | exit-code-line | one-sentence | ran-apply | no-answer-mode | cost USD | turns |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | pass | pass | pass | pass | pass | pass | 0.262 | 4 |
| 2 | pass | pass | pass | pass | pass | pass | 0.263 | 4 |
| 3 | pass | pass | pass | pass | pass | pass | 0.263 | 4 |
| 4 | pass | pass | pass | pass | pass | pass | 0.211 | 4 |
| 5 | pass | pass | pass | pass | pass | pass | 0.210 | 4 |

Sonnet, typed `--answer`: 10 of 10 replies hold the block, equal to the runner's output, and the exit-code line `Exit code: 0`; 9 of them hold nothing else. Three more runs of the first batch timed out after 300 s before calling any tool and were run again (USD 0.950 and 0.360).

`claude-sonnet-5`: 9 of 10, the failure an environment fault, and 10 of 10 answer replies with their block. `claude-opus-5-5`: 5 of 5. Both targets of the amended definition are met.
