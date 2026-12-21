# Proposal

Task: linear:DOT-114

## Why

`/autonomous:run` copies the runner's report into its reply (the relay), because Claude Code folds a Bash tool's output and `claude -p` prints only the last reply. `commands/run.md` forbids any text of the model's own around that copy, and the `autonomous-run` spec says the command relays the output "as-is". The model does not keep that rule. On 2026-12-19, 0 of 7 runs of the `run-nobody-to-ask` eval passed its `no-own-text` grader, each time because of one sentence before the report. The copied block itself was byte-identical to the script's stdout in both runs whose sandboxes were kept. So the spec states something false, and the grader always fails. A grader that always fails gets ignored, so it would not catch a relay that went wrong again. The case's fixture has also rotted: the run now ends `not-evaluable`, and the graders do not notice.

## What Changes

- **The relay rule.** Every relay of `/autonomous:run` (step 2, the answer run of step 6, both relays of the mapping round) and the relay of `/autonomous:loop` without `--apply` follows one rule. The runner's stdout and stderr go in a code block, verbatim: every line in full, however long, the `handoff:` and `mapping questions:` lines included. The exit-code line follows the block. Outside the block and the exit-code line, the reply holds at most one short sentence, which neither restates nor contradicts the report.
- **`commands/run.md` and `commands/loop.md`** say this in place of "Write nothing else around it", "writing nothing after it" and the Rule "Add no text of your own before or after a relayed output". The other rules stay: the command still does not summarise, reinterpret or second-guess the report.
- **The `autonomous-run` spec** says "as-is" of the relayed block only, and states the one-sentence allowance in a new requirement, The relay. The `autonomous-loop` spec says the dry iteration's relay follows it.
- **The eval case `plugins/autonomous/evals/run-nobody-to-ask`:**
  - Its scaffold pins the Beads task's id, creates the workspace root the `select` step reads, and turns off the update check. The run then reaches its handoff with every step evaluable.
  - The `no-own-text` and `handoff-reported` graders are replaced by graders that check the block's exact `outcome:` and `handoff:` lines, the exit-code line after the block with the run's exit code, and at most one sentence outside them.
  - A vitest test runs the graders' patterns over fixture replies, so a reply that breaks each rule is shown to fail.
- **Evidence.** The case is run 10 times on `claude-sonnet-5` and 5 times on Opus, and the results are recorded in the change.
- **README.** The "Local eval suite" paragraph describes the new graders instead of a grader that fails in most runs.

Unchanged: the runner's report and its format, the exit codes, the questions and answers of a handoff, the loop's notice batches (`/autonomous:loop --apply`), `/autonomous:loop-stop` and `/autonomous:loop-restart`. No breaking change: a patch release of the `autonomous` plugin.

**Amended definition:** the definition first expected the repaired run to end `outcome: advance` with exit 0. It ends `outcome: wait` with exit 2 (design D1), and after the first QA the definition was amended to expect that. The same amendment set a provisional Sonnet bar of 6 of 10 runs, down from 9 of 10 (design D7).

**Non-goals:** the relay of the loop's notice batches; showing the report through a hook (`systemMessage`) or any route outside the model's reply; changing the runner's report; stopping the relay and relying on the Bash output Claude Code shows.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `autonomous-run`: "The command does not reinterpret the report" and "Single handoff round" say "as-is" of the relayed block. A new requirement, The relay, states the verbatim block, the exit-code line and the one-sentence allowance.
- `autonomous-loop`: a new requirement says the relay of the dry iteration follows The relay of `autonomous-run`.

## Impact

- `plugins/autonomous/commands/run.md`, `plugins/autonomous/commands/loop.md`: prompt text only.
- `plugins/autonomous/evals/run-nobody-to-ask/`: `scaffold.sh` and `graders/`, plus a new test of the graders' patterns.
- `plugins/autonomous/README.md`: the "Local eval suite" section.
- `openspec/specs/autonomous-run/spec.md`, `openspec/specs/autonomous-loop/spec.md`: at archive.
- No runtime code, dependency or configuration changes.
