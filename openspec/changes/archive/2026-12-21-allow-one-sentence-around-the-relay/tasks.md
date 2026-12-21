# Tasks

## 1. The eval case

- [x] 1.1 Repair `plugins/autonomous/evals/run-nobody-to-ask/scaffold.sh` (design D2): create the Beads task as `--id eval-1`, create `$HOME/WebstormProjects`, add `"runner": { "updateCheckMinutes": 0 }` to the config, and correct the `claude` stand-in's comment on where other calls go. Verify by running the scaffold and `bun plugins/autonomous/src/run.ts --apply` in a scratch HOME with the stand-ins first on `PATH`: the report shows `update check off`, every step evaluable, `outcome: wait` and the `handoff:` line for `label-triage:beads:eval-1:scope`, and it exits 2. Keep that stdout for 1.3.
- [x] 1.2 Replace the graders (design D3, D4): delete `graders/no-own-text.md` and `graders/handoff-reported.md`, and add `outcome-line.md`, `handoff-line.md`, `exit-code-line.md` and `one-sentence.md`, `regex` on `last_message`. `handoff-line` holds the `handoff:` line of 1.1's stdout as an escaped literal. Leave `ran-apply.md` and `no-answer-mode.md` as they are. Verify with 1.3.
- [x] 1.3 Add `plugins/autonomous/evals/run-nobody-to-ask.test.ts` (design D6). It reads each grader's `pattern` and `flags` and builds `new RegExp(pattern, flags)`. It checks the fixture replies D6 lists, built from 1.1's stdout: the exact relay and one allowed sentence pass every grader, and each broken reply fails the grader named for it. Verify with `bun run test` and `bun run typecheck`.

## 2. The relay rule in the prompts

- [x] 2.1 In `plugins/autonomous/commands/run.md`, add the section The relay (design D5). Point step 2, step 6, the opening paragraph of The mapping round and its steps 3 and 4 to it in place of their own "verbatim … Write nothing else around it" wording, keeping each exit-code list where it is. Rewrite the first Rule's "Add no text of your own" and the last Rule's "Ending means writing nothing more" to match. Verify by reading every relay of the file against the `autonomous-run` delta (The relay, The command does not reinterpret the report, Single handoff round), and `grep -n "nothing else around\|no text of your own" plugins/autonomous/commands/run.md` printing nothing.
- [x] 2.2 In `plugins/autonomous/commands/loop.md`, rewrite "Without `--apply`" to state the same rule (design D5), and leave "With `--apply`" and the Rules on notices unchanged. Verify against the `autonomous-loop` delta (The dry iteration's relay), and confirm with `git diff` that no line outside that section changed.
- [x] 2.3 Update the "Local eval suite" paragraph of `plugins/autonomous/README.md` on `run-nobody-to-ask`: what the case checks now, its `wait`/exit 2 end, the new graders, and how to refresh the `handoff-line` literal and the test fixture after `label-triage` changes its question text. Verify with `bun run lint:markdownlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/README.md plugins/autonomous/commands/run.md plugins/autonomous/commands/loop.md`.

## 3. Evidence and integration

- [x] 3.1 Run one live batch first, `claude plugin eval plugins/autonomous --case run-nobody-to-ask --runs 1 --ablation none --scaffold --allow-tools 'Bash(*)' --model claude-sonnet-5 --no-publish --trust-plugin --keep-temp`. Compare its grader verdicts with what 1.3's test says of the same reply, read from the kept trace (design Risks: regex dialect). Verify the run is evaluable: the trace's Bash result shows `outcome: wait` and exit 2.
- [x] 3.2 Run the measured batches (design D7): `--runs 10 --model claude-sonnet-5` and `--runs 5 --model claude-opus-5-5`, with `-j 3` and a `--max-cost-usd` of 10. Record every batch, any wording change between them, each run's grader outcomes, the costs and one kept reply in `openspec/changes/allow-one-sentence-around-the-relay/evidence/eval-runs.md`. Verify at least 9 of 10 and 5 of 5 pass (the bar then; see 4.2). If not, change only the prompt's wording (2.1, 2.2) and run again.
- [x] 3.3 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck`, `bun run test`, and `openspec validate allow-one-sentence-around-the-relay --strict`.

## 4. After the first QA

- [x] 4.1 In `plugins/autonomous/commands/run.md`, replace the section The relay with the rule written into step 2, which keeps its "verbatim, in a code block" wording (design D5); step 6, The mapping round and the Rules allow one sentence "as in step 2". Repin `src/label-contract/bootstrap.test.ts` to that wording. In the README's handoff section, replace "nothing more is written" with the one-sentence allowance. Verify with the typed `--answer` run of 4.2: no reply lacks the block.
- [x] 4.2 With the amended definition (`wait`/exit 2, Sonnet at least 6 of 10, Opus 5 of 5), run the measured batches of 3.2 again on the current graders and prompt, and a batch of 10 Sonnet runs of `/autonomous:run --apply --answer 'label-triage:beads:eval-1:scope=work'` on the case's scaffold. Record them in `evidence/eval-runs.md` beside the earlier batches. Verify at least 6 of 10 and 5 of 5 pass, and that every answer reply holds the block.
- [x] 4.3 Run the checks of 3.3 again and verify each passes.

## Workflow follow-up

- Archive the change once the pull request's reviews are settled, and check that the archived `autonomous-run` and `autonomous-loop` specs read as the deltas say.
