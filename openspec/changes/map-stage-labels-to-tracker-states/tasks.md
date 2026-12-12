# Tasks

## 1. Baseline

- [x] 1.1 Verify the starting point: `bun run test`, `bun run typecheck`, `bun run lint:fallow` and `bun run lint:markdownlint` pass before any code change, and the branch holds the glossary term State mapping and ADR 0016. Verify by running the four commands and reading the two files.

## 2. Configuration

- [x] 2.1 Add the optional `states` key to the Linear and Beads source blocks in `config.ts` (design D1): Linear keyed by team key, both mapping stage labels to non-empty strings, unknown stages rejected, Beads `closed` rejected, no shipped default; add an example to `config.example.json`. Verify with `config.test.ts`, one test per scenario of "State mappings in the configuration file" and of the label-contract delta, every existing test unchanged.

## 3. Trackers

- [x] 3.1 Add to the tracker port a read of the states a task's scope can take (name and whether finished) and a state write, implemented for Linear (team states by team key without reading `issue.state`; `linear issue update <id> --state <name>`) and Beads (`bd statuses --json`, built-in and custom, `done` category finished; `bd update <id> --status <s>`); GitHub refuses both (design D3, D4). Verify with each adapter's test on a fake `Exec` and fixtures taken from real responses with every account detail removed: the commands, a finished state, a missing state, and a failed call naming its command.
- [x] 3.2 Widen the Beads listings of label triage and of the selection reader to the statuses `sources.beads.states` names (design D10). Verify with tests for both scenarios of "Tasks in a mapped Beads status stay listed" and the label-triage delta.

## 4. The state follows the stage

- [x] 4.1 Implement the shared state write (design D2 to D5): the mapping lookup (team key from the identifier's prefix), the unmapped no-op, the finished-or-missing refusal, the write, and the notice naming task, team or directory, state and error. Verify with unit tests, one per scenario of "Unmapped stages leave the state untouched", "Finished states are never written", "A failed state write keeps the stage change" and "The task's state is never read".
- [x] 4.2 Call it at the end of a successful `applyTransition` and of the return, and carry its note in `Settlement.notes` and the return report. Verify with transition and return tests for "Transition with a mapping", "Return to the grill", "Label write fails" and "Linear refuses the state", and with the existing transition tests unchanged.
- [x] 4.3 Call it in label triage after the read-back of a task whose write included a stage label (rule, judgement and answer), carrying its note in the task's report entry. Verify with triage tests for "Stage set by label triage" and a failed state write, and with a test showing that launch, `taken`, the merge and the close write no mapped state ("Stage changes outside the mapping").

## 5. The bootstrap

- [x] 5.1 Read, in the label bootstrap, every Linear team from `linear team list --json` and the Beads directory: offered states, saved mapping, and for each Linear team with a mapping its `gitAutomationStates` (design D8, D9); a failed read makes the source not evaluable. Verify with bootstrap tests for "The bootstrap reads the states of each scope", "Warning about Linear Git automation" and "States unreadable".
- [x] 5.2 Compose a mapping question for each scope without a saved mapping, with its id and digest, header, numbered states, the nine stages and the two options; add the mapping section and questions to the JSON and text reports (design D6). Verify with tests for "The bootstrap asks for a missing mapping", "What a mapping question holds", "Mapping section" and the existing bootstrap report tests unchanged.

## 6. State mapping mode

- [x] 6.1 Add `--apply --state-mapping <id>=<answer>` to `args.ts` and `run.ts` with its usage errors, parse the answer, read the states again, check the digest, and save the scope's entry with an atomic, validated rewrite of the configuration file (design D7). Verify with tests, one per scenario of "How a mapping answer reads", "State mapping mode" and "Saving a mapping keeps the rest of the file", the file written in a temporary directory through `AUTONOMOUS_CONFIG`.
- [x] 6.2 Add the mapping round to `commands/run.md`: ask every mapping question in one round, keep a non-null option or the typed text verbatim, run the mode once. Verify by reading it against "The mapping round" and the modified "The command does not reinterpret the report".

## 7. Documentation

- [x] 7.1 Document in the README the state mapping (configuration, what writes it, notices, finished states, the Beads listings), the bootstrap's mapping questions and the state mapping mode with its exit codes, the recommendation to turn off Linear's Git automation, and that a configuration kept in a dotfiles manager must be added back after a mapping is saved. Verify the documented commands against the usage message and run `bun run lint:markdownlint`.
- [x] 7.2 Run `bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow` and `openspec validate map-stage-labels-to-tracker-states --strict`. Verify that all pass.

## 9. Rework of the mapping question (QA finding)

The person could not understand the free-text mapping question when running task 8.1. The human decided on 2026-12-12 (Plannotator Inbox) for a proposed mapping, a Customize choice and one question per stage (design D11, D12).

- [x] 9.1 Add `phase` to `TrackerState` (Linear type, Beads category) and compute the proposal from the offered states (design D11). Verify with tests for "Proposal for DOT", "Proposal for Beads" and "Team with no started state", and the existing tracker tests unchanged.
- [x] 9.2 Replace the scope question with the proposed table, numbered inventory and four options, and parse `proposed`, `none`, `customize` and edits through Other (design D6, D7). Verify with tests for "Question for DOT", "Use this mapping", "Edit through Other", "Valid answer" and "Unknown number".
- [x] 9.3 Make `customize` save nothing and return the nine stage questions; save a customized scope from its stage answers, unanswered stages taking the proposal (design D12). Verify with tests for "Customize", "Customize leads to questions", "Stage question options", "Stage answers saved" and "Stage question after a state change".
- [x] 9.4 Rewrite the mapping round in `commands/run.md` and the README: rounds of four, stage questions, one run with all answers. Verify by reading both against "The mapping round" and "The command does not reinterpret the report", and run `bun run lint:markdownlint`.
- [ ] 9.5 Run `bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow` and `openspec validate map-stage-labels-to-tracker-states --strict`. Verify that all pass.

## 8. QA on real trackers (needs a human on Linear)

- [ ] 8.1 With the person present, run the bootstrap, answer the mapping question for one Linear team and the Beads directory, and move one test task through two stage changes; check the Linear state and the Beads status follow, an unmapped stage leaves them, and the Git automation warning shows. Verify with the QA evidence.
