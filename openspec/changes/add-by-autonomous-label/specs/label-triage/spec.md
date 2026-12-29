# Spec Delta

## MODIFIED Requirements

### Requirement: Derive labels by rule first, then by judgement

For a missing group, the step SHALL first apply the contract's evidence: a structural rule or an alias yields its label with confidence 1 and tier `code`. For a scope or autonomy group without evidence, it SHALL obtain a judgement, tier `llm`, from an LLM run in print mode with a JSON schema, given the task's title, description, existing labels other than `bug` and `by-autonomous` and source, and returning per group the labels, a confidence between 0 and 1 and a one-sentence reason.

#### Scenario: Scope by structural rule

- **WHEN** a Linear task lacks a scope label and the configuration makes Linear `personal`
- **THEN** `personal` is derived with confidence 1 and reason naming the rule

#### Scenario: Entry by judgement

- **WHEN** a task lacks an autonomy label and a stage label, and no evidence decides its autonomy
- **THEN** the LLM is asked and its autonomy decision, confidence and reason are recorded for that task

#### Scenario: Stage group never judged

- **WHEN** a task lacks a stage label
- **THEN** the stage group is not judged, whatever other groups the LLM is asked for
