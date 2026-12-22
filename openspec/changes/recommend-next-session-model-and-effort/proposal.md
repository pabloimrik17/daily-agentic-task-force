# Proposal

## Why

The session advice (DOT-119) chooses each session's model and effort from what `launch` can read: the stage, the task's text and labels, and the size of its change. It sees nothing of what the previous session learnt: how risky the change turned out, what is still open, or whether the next round is only a check. That session knows the task best, and its knowledge is lost to the choice. Linear DOT-274 holds the definition confirmed in its grill.

## What Changes

- **Sessions recommend.** Every session that saves a stage summary, from `grill-me` to `wrap-up`, also leaves a **session recommendation** for the session that comes next on the task: the stage it is for, a model, an effort and a reason. `ready-to-merge` and `test` leave none.
    - It may be for the next stage, another round of the same stage (external review and wrap-up), `grill-me` when a proposal returns the task, or a new attempt of the same stage when the session ends blocked.
    - It may name any model and effort the session advice accepts, in any combination.
- **A file that code checks.** The session writes `recommendation.json` in the attempt's directory, beside its stage summary. Persist mode checks it before it writes anything:
    - an invalid one is refused, with what to correct, so the session can correct it while it is still open;
    - a missing one is reported, and the rest is saved.
- **Shown on the task.** The stage summary comment ends with the recommended stage, model, effort and reason.
- **The judgement weighs it.** `launch` gives the judgement the newest recommendation made for the stage it launches, inside the fenced data and presented as an opinion that may underrate the work. The judgement still decides, in the one call it makes today.
- **Never in the way.** A missing, damaged or unreadable recommendation stops no launch and no reading of other attempts. A pinned stage or a switched-off advice behaves as today, and a failed judgement still falls back to the stage's default.
- **Report and record.** `launch`'s report, in text and in JSON, shows what was recommended beside what was chosen. The attempt keeps both, the recommendation in a file of its own, so an earlier version still reads the attempt.

Non-goals:

- giving the judgement the previous stage's summary (`agentic-task-ykv3`);
- using the recommendation without the judgement;
- asking the person to confirm or change it;
- recommending for teammates or for `codex` sessions;
- scoring recommendations or advices.

## Capabilities

### New Capabilities

- `session-recommendation`: who leaves a recommendation and for which session, its file, how persist mode checks and shows it, which one `launch` uses, and what the launched attempt keeps.

### Modified Capabilities

- `session-advice`: the recommendation becomes an input of the judgement, with how its prompt presents it, what a fallback does with it and how the report shows it.
- `autonomous-run`: persist mode's preconditions refuse an invalid recommendation, its stage summary comment also shows a valid one, and its report carries the recommendation.
- `grill-me-stage`, `proposal-stage`, `implementation-stage`, `verification-stage`, `code-review-stage`, `qa-stage`, `external-review-stage`, `wrap-up-stage`: the closing order writes the recommendation beside the stage summary, and names the stage it is for.
- `obsolescence-check`: a proposal session that returns its task recommends for `grill-me`, and a refused recommendation is not the failed run that ends a return blocked.

## Impact

- **Code:** `plugins/autonomous/src`.
    - A new `sessions/recommendation.ts` (the file's schema and checks) and a new `attempts/received.ts` (which recommendation a launch uses).
    - `persist/persist.ts` and `persist/report.ts`: the check, the comment and the report.
    - `sessions/advice.ts`, `attempts/launch.ts` and `attempts/launch-render.ts`: the judgement's prompt, the read and the report.
    - `stages/openspec-stage.ts`, `stages/grill-me/prompt.ts`, `stages/proposal/prompt.ts` and the other stage prompts: the instructions, from one new shared module.
- **Unchanged on purpose:** `record.json`, `launch.json`, `advice.json`, `result.json` and `persisted.json`. An earlier version parses the first four strictly.
- **Docs:** `plugins/autonomous/README.md` and `plugins/autonomous/commands/run.md`. The glossary's **Session recommendation** is already written.
- **Cost:** no additional `claude -p` call. The judgement's prompt grows by one paragraph and a short reason; each closing session writes one more small file.
- **Release:** a minor `feat(autonomous)`, with no configuration change. Attempts launched by an earlier version leave no recommendation and are advised as today.
