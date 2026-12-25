## MODIFIED Requirements

### Requirement: The report shows the advice

`launch`'s report SHALL show the advice's model, effort, origin and reason, or its error for `fallback`, in text and in JSON, in the dry run and with `--apply`. The step's tier SHALL be `llm` when the advice or the session name came from the LLM, on its first answer (`llm`) or its second (`llm-retry`).

#### Scenario: Dry run

- **WHEN** the run is invoked without `--apply` and `launch` would launch `verify` with an advised pair
- **THEN** the report shows the pair, `advised` and the reason, and nothing is written

#### Scenario: Fallback shown

- **WHEN** the advice fell back
- **THEN** the report shows the default pair, `fallback` and the error

#### Scenario: Name from the second try

- **WHEN** the session name came from the LLM's second answer
- **THEN** the step's tier is `llm`
