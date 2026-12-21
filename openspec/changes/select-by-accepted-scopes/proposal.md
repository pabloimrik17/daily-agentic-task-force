# Proposal

## Why

Selection treats the machine scope as a preference: free slot, then the most advanced stage, then the LLM comparison. A task of the other scope can win on stage and be launched as a visible "machine-scope exception": on a `work` machine a `personal` task in `implement` beats a `work` task in `proposal`, and a `work` task can launch on a `personal` machine. That is not what the machines are for, and the exception machinery exists only to justify it (linear:DOT-129).

## What Changes

- Scope comes before stage, as a hard rule on accepted scopes: a `personal` machine accepts only `personal` tasks; a `work` machine accepts `work` and `personal`, considering `work` candidates first (stage, then LLM) and `personal` ones only when no `work` candidate can launch.
- Order of selection: exclusions (classification, taken, blocked, no free slot, and so on), then accepted scopes, then scope tier, then most advanced stage, then the LLM comparison.
- A task of a non-accepted scope is excluded as "scope not accepted on this machine", one line per task. A `personal` task waiting behind a `work` task is set aside as "lower scope tier".
- **BREAKING**: the machine-scope exception goes away: the single-candidate exception, the LLM `exception` field and its validation, the exception line of the report, and the "other scope at a later stage" outcome. The LLM still sees each candidate's scope.
- The loop's summary line carries `· <n> scope not accepted` and `· <n> lower scope tier` only when above 0, and raises no `⚠` notice.
- Stuck-task notices and the `· n need you` count follow the accepted scopes instead of the machine scope alone.
- Glossary (already on the branch), README and both specs agree with the code.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `work-selection`: scope not accepted exclusion, scope tier before stage, no exception in the single-candidate rule, the comparison, its validation, the report and the JSON data.
- `autonomous-loop`: stuck notices and the `need you` count by accepted scopes, and the scope counts in the summary line.

## Impact

- Code in `plugins/autonomous/src/select/` (`step.ts`, `candidates.ts`, `compare.ts`, `validate.ts`, `render.ts`, `types.ts`, `excluded.ts`, `stage.ts`) and `plugins/autonomous/src/loop/notices.ts` plus the loop's summary line, with their tests.
- `plugins/autonomous/README.md` and `plugins/autonomous/GLOSSARY.md` (the glossary change is already committed on this branch).
- No change to how the machine scope is read (`machineType` from `chezmoi data`), to the classification of tasks without a scope, or to the slot capacity step. No way for a machine to accept the other scope when idle or urgent.
