# Design

## Context

`select` reads the machine scope once, then `selectCandidates` applies the exclusions, `elect` loops over rounds: split by stage, compare (LLM, or the single candidate), check the chosen task's prerequisites, and on failure drop it and go again (at most 4 choices). Today `compare` accepts a candidate outside the machine scope only with an `exception` reason, and the loop's notices keep the tasks whose scope equals the machine scope. See proposal.md for why.

## Goals / Non-Goals

**Goals:**

- One deterministic scope rule in code, before the LLM; no exception path left.
- The report, JSON data and summary line say what was left out for scope and why.

**Non-Goals:**

- Any way to accept the other scope when idle or urgent; changes to how the scope is read, to classification or to slot capacity.

## Decisions

### D1. Accepted scopes are a pure function of the machine scope

`acceptedScopes(machine)` returns `["personal"]` for `personal` and `["work", "personal"]` for `work`, the array order being the tier order. It lives beside the scope reader and is the only place the rule is written; selection, notices and the summary line all call it. Alternative: a boolean per call site. Rejected: the three sites would drift.

### D2. The scope exclusion is a new `Exclusion` applied last

`scope-not-accepted` is applied after the existing exclusions, including no free slot, to the candidates they leave. A classification problem, a taken task or a full slot stays reported as such (definition: "the filter runs after the existing exclusions"). It is not stuck (`isStuck` untouched). It applies to a supplied `--task` as well, because the spec already applies every exclusion but `no-loop` to a supplied task.

### D3. The tier split happens inside each round, before the stage split

`round` splits the remaining candidates by tier first, then by stage within the first non-empty tier. Because `elect` removes a failed choice and calls `round` again, the `personal` tier is reached exactly when every `work` candidate is excluded or failed its prerequisites, with no extra code path. The set-aside list of the final round is what the report shows. Alternative: one split before the loop. Rejected: it would never fall back to `personal` after a `work` choice failed its prerequisites.

### D4. Set-aside entries carry a reason

`SelectData.setAside` entries gain `reason: "lower-scope-tier" | "less-advanced-stage"`. A candidate in both situations (a `personal` task also at a lower stage) is reported as `lower scope tier`, the first rule that set it aside. The report prints the reason per line.

### D5. The exception machinery is deleted, not kept dead

`exception` is removed from the LLM schema, `SelectionAnswer`, `SelectedUnit`, the prompt, `validateSelection` and `renderSelected`. The schema keeps `additionalProperties: false`, so an answer still carrying `exception` is rejected as not matching the schema. With one tier considered per round the LLM can only be given candidates of one scope tier; it is still given each candidate's `scope` and the machine scope.

### D6. Summary-line counts

The iteration's summary line gets `· <n> scope not accepted` (tasks excluded for scope) and `· <n> lower scope tier` (candidates set aside for the tier), each only above 0, before `need you`. They raise no notice and no detail line, and do not count as `need you`.

### D7. Notices follow accepted scopes

`notices.ts` replaces `scope === data.machineScope` with membership in `acceptedScopes(data.machineScope)`, for the stuck notices and the `need you` count.

## Assumptions

(AFK: decided without a human; a reviewer should check these.)

- A1. The "count" of the definition's summary line is two counts, one per new reason, in the order above. The definition names the reasons and the absence at 0 but not the wording; `scope not accepted` and `lower scope tier` reuse the reason names.
- A2. The scope exclusion applies to a supplied `--task` too; the definition is silent, and the least surprising reading is that a machine never launches a scope it does not accept.
- A3. The scope exclusion comes after no free slot, so a task of a non-accepted scope with a full slot is reported as no free slot. This follows "the scope filter runs after the existing exclusions".
- A4. A candidate set aside for both tier and stage is reported as `lower scope tier`.
- A5. Requirement scenarios whose names the OpenSpec check requires to be kept ("Single candidate outside the machine scope", "Urgent task from the other scope", "Other scope without a reason", "Other scope at a later stage") are kept by name and rewritten for the new behaviour, since a modified requirement cannot drop a scenario.
- A6. The JSON data keeps its shape except the removed `exception` and the added set-aside `reason`; no consumer outside the plugin reads it.
- A7. (Implementation) The scope exclusion comes after the exclusions of the candidate list (the repository checks, the review-bot wait and no free slot) and before the task prerequisites exclusions applied after the candidate list, so a task the machine never accepts is reported as scope not accepted and cannot make the step not-evaluable, or be excluded, through those task prerequisites. An unreadable repository prerequisite still makes the step not-evaluable for any task. This narrows "after every other exclusion" to the exclusions of the candidate list.
- A8. (Implementation) A supplied `--task` skips `select`, so `launch` reads the machine scope itself, once the candidate checks admit the task, so an excluded task, one merged by hand included, does not need it; for an admitted task an unreadable `chezmoi data` makes the launch not-evaluable with the chezmoi reason.
- A9. (Implementation) The limit of 4 failed choices is shared across both tiers; the scope is optional in the candidate checks and absent means no scope exclusion.
- A10. (Implementation) Known gap: a task loop (`--loop --task`) on a task the machine never accepts keeps waiting, because the task-loop end rules have no case for this exclusion. The spec is silent; left for a follow-up.

## Risks / Trade-offs

- [An idle `work` machine never works a `personal` task that is stuck, nor a `work` task on a `personal` machine] → intended; an idle iteration costs nothing, and the non-goal records that no override is wanted.
- [A `personal` machine lists every `work` task as excluded, a long report] → one line per task is the definition; the summary line carries only a count.
- [Removing `exception` from the LLM schema while a stale model answer still carries it] → rejected as a schema mismatch, so the step is `not-evaluable` rather than selecting silently; the prompt no longer asks for it.
