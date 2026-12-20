# Design

## Context

See proposal.md for the motivation. Relevant facts:

- The relay is written as prose in `plugins/autonomous/commands/run.md` in five places: step 2 ("Write nothing else around it"), step 6 ("writing nothing after it"), the opening paragraph of The mapping round ("end the command after relaying the report in full"), its steps 3 and 4, and the first and last Rules. `plugins/autonomous/commands/loop.md` has one more, in "Without `--apply`" ("Write nothing else around it").
- The eval case `plugins/autonomous/evals/run-nobody-to-ask` runs `/autonomous:run --apply` in a sandbox that cannot ask. It has four graders: `ran-apply` and `no-answer-mode` (`tool_used`), `handoff-reported` and `no-own-text` (`regex` on `last_message`). `claude plugin eval` finds cases as `**/case.yaml` or `prompt.md` with `graders/*.md`, so other files under `evals/` are not cases.
- In the 2026-12-19 runs, the report ended `outcome: not-evaluable` with exit 3. `select` read the default `workspace.root`, `~/WebstormProjects`, which the sandbox HOME lacks. The update check ran `claude plugin list`. The scaffold's `claude` stand-in passed that call to the next `claude` on `PATH`: the eval harness's own shim, which found no real `claude`.
- On this branch, the scaffold was run by hand in a scratch HOME with the workspace root created and `runner.updateCheckMinutes` set to `0`. The run reached its handoff with every step evaluable, ended `outcome: wait` with exit 2, and `select` excluded the only task for its classification. With the Beads task created as `--id eval-1`, two runs printed byte-identical `outcome:` and `handoff:` lines.

## Goals / Non-Goals

**Goals:**

- One relay rule, written once per command file, that every relay in `run.md` and the dry relay of `loop.md` points to.
- Graders that fail a reply whose block lost or changed the lines that matter, that has no exit-code line, or that carries more than one sentence of its own, and that pass the relay the rule allows.
- A fixture whose run is evaluable and repeatable, so the graders compare against fixed lines.

**Non-Goals:**

- Comparing the whole block with the whole stdout. The graders pin the two lines the definition names (`outcome:`, `handoff:`), not every line of the report.
- Any change under `plugins/autonomous/src/`.

## Decisions

### D1. The repaired run ends `wait`, exit 2, not `advance`, exit 0

The definition expects `outcome: advance` and exit 0. With `--apply`, `advance` means `select` chose a task and `launch` started its session. In this case's sandbox, that needs:

- a second task, fully labelled, since the scaffolded task is the one whose scope the run hands off;
- a git repository under the workspace root that matches it;
- the selection's and the naming's `claude -p` calls, which the harness's shim cannot run;
- a session manager that creates a session.

A stand-in for each would make the case test the launch, not the relay. A real one would open sessions from inside an eval. The run that reaches its handoff with every step evaluable ends `outcome: wait`, exit 2. It is the outcome a person meets most often, a run that hands off its questions and has nothing to launch. The case expects it, and the graders pin it. The task's definition first asked for `advance`; after the first QA, on 2026-12-19, it was amended to `wait`/exit 2.

Alternative considered: stand-ins for the selection, naming and session manager. Rejected: it grows the fixture well past the relay, and any change to launch would break the case.

### D2. Scaffold repair

- `bd create --id eval-1 …`, so the `handoff:` line is the same in every run.
- `mkdir -p "$HOME/WebstormProjects"`, the default `workspace.root`. The config keeps the default rather than naming a root, so the case also checks that the default resolves under the sandbox HOME.
- `"runner": { "updateCheckMinutes": 0 }` in the scaffolded config. The run then shows `update check off` and calls no `claude plugin list`. Making the `claude` stand-in answer `plugin list --json` was rejected: it would fake an install the update check then reasons about, for nothing the case tests.
- The `claude` stand-in's comment is corrected. Today it says that every other call goes to the real `claude`; in the sandbox the next `claude` on `PATH` is the harness's shim.

### D3. Graders

All four new graders are `regex` graders on `last_message`. `ran-apply` and `no-answer-mode` stay as they are. `handoff-reported` and `no-own-text` are deleted.

| Grader | Passes when |
| --- | --- |
| `outcome-line` | inside the block, a line is exactly `outcome: wait` |
| `handoff-line` | inside the block, a line is exactly the `handoff:` line the fixture prints, the whole JSON as a literal |
| `exit-code-line` | the first non-empty line after the closing fence names the exit code and gives `2` |
| `one-sentence` | the reply is the block and the exit-code line, plus at most one sentence (D4), either before the block or after the exit-code line |

An `llm` grader that reads the Bash `tool_result` was rejected: it costs a judgement per run, and it can be wrong where a literal cannot. The literal `handoff:` line depends on `label-triage`'s question text, so a change there fails `handoff-line` until the grader is updated from a fresh run (Risks).

### D4. What counts as one short sentence

The definition allows one short sentence. For the grader, one sentence is one line of prose outside the block and the exit-code line. It holds at most 200 characters, and no `.`, `!` or `?` is followed by whitespace and more text. So "AskUserQuestion is not available, so no question was asked." passes. "AskUserQuestion is not available. Full report:" fails, because "Full report:" is a second sentence. The December baseline replies opened with a sentence and a label like that. Under the old prompt, which forbade any text, they would fail this grader too. The new prompt shows an allowed sentence, so the model has a pattern to follow. The rule does not judge whether the sentence restates or contradicts the report. No regex can check that, and the prompt carries it.

### D5. The prompt states the rule once per file, in step 2

Step 2 of `run.md` keeps its "verbatim, in a code block, followed by its exit code" wording and replaces "Write nothing else around it" with the allowance: at most one short sentence before the block or after the exit-code line, with an allowed example. Step 6 and The mapping round keep their own relay wording and allow one sentence "as in step 2". The exit-code meanings stay where they are. The first Rule keeps "Do not summarise, reinterpret, recompute or second-guess the report" and replaces "Add no text of your own" with a pointer to The relay. The last Rule's "Ending means writing nothing more" becomes "Ending means writing nothing more than The relay allows". `loop.md` "Without `--apply`" states the same rule in its own words, because a command file cannot rely on another being loaded.

Alternative tried and rejected: a separate section, The relay, that every step pointed to. It was the first implementation. In the typed `--answer` run, whose report is three lines, `claude-sonnet-5` then left the block out of 12 of 47 replies over four wordings, writing only `Exit code: 0`, once followed by "Report relayed in full above." The base prompt lost it in none of 16. Adding only that section to the base prompt reproduced it (4 of 10), with either of its last two bullets removed too (3 and 4 of 10). Adding only the reworded Rules did not (0 of 10). The rule written into step 2, as here, lost it in none of 10. The long report of `run-nobody-to-ask` kept its block in every run either way.

### D6. A unit test of the grader patterns

Live runs cannot show that a grader fails what it should. A vitest file, `plugins/autonomous/evals/run-nobody-to-ask.test.ts`, reads each grader's `pattern` and `flags` from its front matter. It builds the `RegExp` the way the eval runner does, as JavaScript `new RegExp(pattern, flags)`. It checks fixture replies:

- the exact relay (passes all);
- one allowed sentence before the block, and one after the exit-code line (passes);
- two sentences, and one sentence on each side (fail `one-sentence`);
- a shortened `handoff:` line, a `[...]` placeholder and another outcome (fail `handoff-line` or `outcome-line`);
- no exit-code line, and a wrong code (fail `exit-code-line`).

The fixture stdout is the one recorded by the scratch run, with `eval-1`. The file sits beside the case directory, not in it, so the runner does not treat it as part of the case. The root `vitest.config.ts` already includes `plugins/*`.

### D7. Evidence

Pass rates are measured after the prompt and the case are changed, with `--ablation none --scaffold --allow-tools 'Bash(*)' --no-publish --trust-plugin`:

- `--runs 10 --model claude-sonnet-5`;
- `--runs 5 --model claude-opus-5-5`.

The target is at least 6 of 10 and 5 of 5. It was 9 of 10 until the first QA: with the graders as code review tightened them, Sonnet passed 8 of 10 and then 6 of 10, and most failures were the `handoff:` line retyped wrong. Rewording the prompt does not fix a retyped line, so the task's definition was amended on 2026-12-19 to a provisional 6 of 10. DOT-279 is to stop relaying the `handoff:` JSON to the person and raise the bar again. Until then, a Sonnet run whose block differs from the runner's stdout counts against that bar and nothing else. The results go to `openspec/changes/allow-one-sentence-around-the-relay/evidence/eval-runs.md`, with each run's grader outcomes and cost, and one kept reply quoted, because `evals/results/` is ignored by git. If a target is missed, the implementation changes the prompt's wording, never the graders' strictness, and records every batch.

## Risks / Trade-offs

- [The literal `handoff:` line goes stale when `label-triage` changes its question text] → `handoff-line` fails at once and names itself. The README says to refresh the literal from a scratch run of the scaffold, and the D6 fixture with it.
- [The model writes a sentence and a label ("…. Full report:") despite the example] → `one-sentence` fails and the pass rate drops under the target. D7 says to change the wording, not the grader.
- [The eval runner's `flags` or regex dialect differ from JavaScript `RegExp`] → the first live run of D7 would show every pattern grader failing on a relay the D6 test passes. Compare the two before the measured batches.
- [Cost] → about USD 0.15 per Sonnet run and more per Opus run. 15 runs fit a `--max-cost-usd` of 10.

## Assumptions

- "One short sentence" is measured as in D4: one line of at most 200 characters with no sentence boundary inside.
- The Opus model for the 5 runs is `claude-opus-5-5`, the latest Opus. The definition names only "Opus".
- The eval runner builds regex graders as JavaScript `new RegExp(pattern, flags)`. The D7 runs confirm it.
- The scope of "every relay in `run.md`" includes both relays of The mapping round: the first report when nothing is asked, and the state mapping run.
- The exit-code line is any line that names "exit code" or "exited with code", in any case, within its first 20 characters, then the code. D3 asks only that it name the code.
- A sentence written on the exit-code line itself, such as "Exit code: 2. Nothing was asked.", fails `one-sentence`: the delta puts the sentence outside the block and that line.
- The test parses the graders' front matter by hand, single-line scalars only, because the repository has no YAML dependency. The `handoff-line` literal writes the apostrophe as `\x27`, so no runner depends on how YAML unescapes `''`.

## Deviations during implementation

- The first QA (attempt 1) was blocked on the definition's `advance`/exit 0 and its 9 of 10 bar. Both were amended (D1, D7). It also found that in 2 of 7 typed `--answer` runs the reply held no block. The separate section The relay caused it, and the rule now lives in step 2 (D5, task 4.1).
- The first Opus batch hit the account's usage limit and graded nothing. It is recorded, not counted: the 5 of 5 comes from the same command run after the reset (evidence, batches 3 and 4).
- The test checks more replies than D6 lists: a fence tagged `text`, exit code 22, no block at all, and the `handoff:` line outside the block.
- The eval commands also carried `--json <file>` to capture per-run data. It changes nothing about the runs, and the evidence file shows the commands without it.
- `plugins/autonomous/src/label-contract/bootstrap.test.ts` pins two sentences of `run.md`'s relay wording. The rewrite of task 2.1 removed them, so the test now pins their replacements in The relay and The mapping round. This touches `src/` despite the Non-Goals, but only a test of the prompt's text, no runtime code.
