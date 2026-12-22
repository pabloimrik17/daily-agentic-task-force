# Spec Delta

## Purpose

The session recommendation: what a stage's session, as it closes, proposes for the session that comes next on its task (the stage it is for, a model, an effort and why), how persist mode checks and shows it, and which one a launch hands to the session advice, which weighs it and decides.

## ADDED Requirements

### Requirement: Who leaves a recommendation

The prompt of every stage from `grill-me` to `wrap-up` SHALL tell its session to leave one session recommendation wherever it tells it to write the stage summary, before persist mode runs. The prompts of `ready-to-merge` and `test` SHALL ask for none. No prompt SHALL tell the session to ask the person to confirm or change it.

#### Scenario: Implementation prompt

- **WHEN** an implementation prompt is written for an `AFK` task
- **THEN** its closing and its blocked path each tell the agent to write the recommendation beside the stage summary, before the persist command

#### Scenario: Stages without one

- **WHEN** a `ready-to-merge` or a `test` prompt is written
- **THEN** it names no recommendation

#### Scenario: HITL task

- **WHEN** a proposal prompt is written for an `HITL` task
- **THEN** it tells the agent to write the recommendation, and nowhere tells it to ask the human about it

### Requirement: The session a recommendation is for

Each prompt SHALL name the stages its recommendation may be for, and when: the next stage when the session ends with its transition; the same stage after a round that acted, in `external-review` and `wrap-up`; `grill-me` when a proposal returns the task; and the same stage, for a new attempt, when the prompt has a blocked path and the session ends blocked.

#### Scenario: Stage that closes

- **WHEN** a `verify` session ends with its transition to `code-review`
- **THEN** its prompt has told it to recommend for `code-review`

#### Scenario: Round that acted

- **WHEN** an `external-review` session ends a round that pushed a fix
- **THEN** its prompt has told it to recommend for `external-review`

#### Scenario: Quiet round

- **WHEN** a `wrap-up` session ends the quiet round
- **THEN** its prompt has told it to recommend for `ready-to-merge`

#### Scenario: Returned task

- **WHEN** a `proposal` session finds its task obsolete and returns it
- **THEN** its prompt has told it to recommend for `grill-me`

#### Scenario: Blocked session

- **WHEN** an `implement` session of an `AFK` task ends blocked before it saved its stage summary
- **THEN** its prompt has told it to recommend for `implement`

### Requirement: The recommendation's choice space

Each prompt SHALL list the models and the efforts the session advice accepts, and say that any model may be combined with any effort and that neither the session's own pair nor the stage's usual one is a reference.

#### Scenario: Wording

- **WHEN** a prompt of any stage from `grill-me` to `wrap-up` is written
- **THEN** it lists `haiku`, `sonnet`, `opus` and `fable`, and `low`, `medium`, `high`, `xhigh` and `max`, and says that any combination is allowed

### Requirement: The recommendation file

The session SHALL write its recommendation to `recommendation.json` in its attempt's directory, beside `stage-summary.md`: a JSON document with `schema` equal to `autonomous.recommendation.v1`, the stage it is for, a model, an effort and a reason. The prompt SHALL give its path and its shape. The reason SHALL be read as one line without control characters, cut to 600 characters.

#### Scenario: Path and shape in the prompt

- **WHEN** a prompt is written for attempt `linear:DOT-121:verify:1`
- **THEN** it names `recommendation.json` in that attempt's directory and shows the five keys

#### Scenario: Reason over several lines

- **WHEN** a recommendation's reason holds line breaks and an escape character
- **THEN** it is shown and given to the judgement as one line without them

### Requirement: What the reason holds

The prompt SHALL ask that the reason say what the session learnt that the task's text and the size of its change do not show, such as how risky the change turned out, what is still open or whether the next session only checks. It SHALL say that the reason is shown on the task and follows the stage summary's rules on what a public text may hold.

#### Scenario: Public task

- **WHEN** a prompt is written for a GitHub task
- **THEN** it says that the reason holds no absolute path and no other detail of the machine, by the rule it gives for the stage summary

### Requirement: Persist mode checks the recommendation

Persist mode SHALL check a `recommendation.json` before it writes anything. It SHALL refuse one that is not the document described, that names a model or an effort the session advice does not accept, that names a stage that cannot come next, or whose reason is empty. A refusal SHALL write nothing, exit 3 and name every fault with the values accepted.

#### Scenario: Unknown model and empty reason

- **WHEN** a `verify` attempt's recommendation names the model `gpt-5` and an empty reason
- **THEN** persist mode writes nothing to the tracker, exits 3, and its reasons name both faults and list the accepted models

#### Scenario: Grill with an invalid recommendation

- **WHEN** a `grill-me` attempt's recommendation names the effort `extreme`
- **THEN** neither the description nor a comment is written, and no receipt is left

#### Scenario: Corrected

- **WHEN** the session corrects the file and runs persist mode again
- **THEN** the comment is posted, the receipt is written and persist mode exits 0

### Requirement: Stages persist mode accepts

Persist mode SHALL accept as the stage of a recommendation the attempt's own stage, the stage its transition leads to, and `grill-me` for a `proposal` attempt. It SHALL refuse any other value, a known stage included, naming the accepted ones.

#### Scenario: Known stage that cannot come next

- **WHEN** a `proposal` attempt's recommendation is for `qa`
- **THEN** persist mode refuses it and names `proposal`, `implement` and `grill-me` as accepted

#### Scenario: Wrap-up recommends for the merge

- **WHEN** a `wrap-up` attempt's recommendation is for `ready-to-merge`
- **THEN** persist mode accepts it

### Requirement: A missing recommendation stops nothing

With no `recommendation.json`, persist mode SHALL save everything else as it does today, and its report SHALL say in a note that there was none.

#### Scenario: None left

- **WHEN** a `qa` attempt's directory holds `stage-summary.md` and no `recommendation.json`
- **THEN** the comment is posted without a recommendation, the receipt is written, persist mode exits 0 and the report's notes say that there was no recommendation

### Requirement: A refused recommendation never blocks a stage

Each prompt SHALL tell the agent to correct a refused recommendation as the report says and run persist mode again, and, when it is refused a second time, to delete the file and run persist mode once more. It SHALL say that such a refusal is not a blocker and does not count as the failed run of a task's return.

#### Scenario: Refused once, AFK

- **WHEN** persist mode refuses the recommendation of an `AFK` session that finished its stage
- **THEN** the prompt has the agent correct the file and run persist mode again, not follow the blocked path

#### Scenario: Refused twice

- **WHEN** persist mode refuses the corrected recommendation too
- **THEN** the prompt has the agent delete the file, run persist mode once more and go on with the closing

#### Scenario: Another failure

- **WHEN** persist mode exits 3 because the tracker's command failed
- **THEN** the prompt's own rule for a failed persist mode applies

### Requirement: The comment shows the recommendation

The stage summary comment SHALL end, after the stage summary, with a section headed `## Session recommendation` that names the recommended stage, model, effort and reason. Without a recommendation the comment SHALL hold no such section. The comment's first line SHALL stay as each stage defines it.

#### Scenario: Shown on the task

- **WHEN** a `verify` attempt is persisted with a recommendation for `code-review`, `opus`, `medium` and a reason
- **THEN** the task's new comment starts with the attempt's header, holds the stage summary, and ends with the section naming `code-review`, `opus`, `medium` and the reason

#### Scenario: Persisted again

- **WHEN** persist mode runs again after the comment was posted
- **THEN** the recommendation is checked, and no second comment is posted

### Requirement: Which recommendation a launch uses

`launch` SHALL use the newest recommendation of the task made for the stage it launches, in the order the task's attempts were launched, whatever the state of the attempt that left it. It SHALL never use one made for another stage.

#### Scenario: Next stage

- **WHEN** `verify` is launched after `linear:DOT-121:implement:1` left a recommendation for `verify`
- **THEN** the judgement is given that recommendation

#### Scenario: Next round

- **WHEN** `linear:DOT-121:external-review:2` left a recommendation for `external-review`, `linear:DOT-121:external-review:1` left another, and `external-review` is launched
- **THEN** the judgement is given the one of attempt 2

#### Scenario: Blocked attempt discarded

- **WHEN** `linear:DOT-121:implement:1` ended blocked with a recommendation for `implement`, a person discarded it, and `implement` is launched again
- **THEN** the judgement is given that recommendation

#### Scenario: Made for another stage

- **WHEN** the task's only recommendation is for `implement` and `proposal` is launched
- **THEN** the judgement is given none

### Requirement: Only a saved recommendation counts

`launch` SHALL use a recommendation only from an attempt that holds its persistence receipt. An attempt cut short before persist mode saved it leaves none.

#### Scenario: Attempt cut short

- **WHEN** `linear:DOT-121:verify:1` was cut short with a `recommendation.json` and no receipt, and `verify` is launched again
- **THEN** the judgement is given the newest recommendation for `verify` that an earlier attempt saved

### Requirement: A recommendation that cannot be read

A recommendation that is missing, damaged or unreadable SHALL count as none left by its attempt. It SHALL never stop a launch, delay the launch beyond the advice's own time limit, or affect the reading of any attempt's record. The advice kept with the attempt SHALL name the fault of a damaged or unreadable one among its input errors.

#### Scenario: Damaged file

- **WHEN** the newest attempt's `recommendation.json` is not JSON, an earlier attempt saved one for the same stage, and the stage is launched
- **THEN** the launch goes on, the judgement is given the earlier one, and the advice's input errors name the damaged file

#### Scenario: Only a damaged file

- **WHEN** the only recommendation of a task is damaged
- **THEN** the judgement is made as without a recommendation, and `reconcile` reads every attempt as before

### Requirement: When no recommendation is read

`launch` SHALL read no recommendation when no judgement is asked: the stage is pinned, the advice is switched off, the session is `codex`, or the stage is `test`. The launch SHALL then behave as without this capability.

#### Scenario: Pinned stage

- **WHEN** `advice.stages.verify.pin` is true, a recommendation for `verify` exists and `verify` is launched
- **THEN** the session gets the stage's configured pair, and the report and the attempt hold no recommendation

### Requirement: The launched attempt keeps what was recommended

An attempt launched with a recommendation SHALL keep it in `received-recommendation.json` in its directory: the attempt that left it, the model, the effort and the reason. It SHALL be apart from the record, from the advice and from the recommendation the attempt's own session leaves. An attempt launched without one SHALL hold no such file.

#### Scenario: Both kept

- **WHEN** `linear:DOT-121:verify:1` is launched with `sonnet` and `medium` after a recommendation of `haiku` and `low`
- **THEN** its `advice.json` holds `sonnet` and `medium`, and its `received-recommendation.json` holds `haiku`, `low`, the reason and `linear:DOT-121:implement:1`

#### Scenario: Own recommendation

- **WHEN** the session of that attempt leaves its own recommendation
- **THEN** `received-recommendation.json` is unchanged

### Requirement: Attempts readable by an earlier version

The recommendation SHALL add no key and no value to the attempt's record, launch, advice, result or persistence receipt files, so that an earlier version of the plugin reads every attempt this version launches.

#### Scenario: Earlier version

- **WHEN** a version without session recommendations reads the state after this version launched and closed attempts with recommendations
- **THEN** it reads every attempt and goes on
