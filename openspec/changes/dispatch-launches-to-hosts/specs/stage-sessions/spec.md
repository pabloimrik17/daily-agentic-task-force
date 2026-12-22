# Spec Delta

## MODIFIED Requirements

### Requirement: Session title and group

A managed session SHALL be titled `auto <emoji> <name> (<task id>)`, where the emoji is the stage's, and the name is at most four English words inferred by an LLM from the task's title and description. When the LLM's answer is invalid (more or fewer than one to four words, characters outside letters, digits, apostrophes and hyphens, or an answer that does not match the schema), the runner SHALL ask the LLM once more, with the same prompt plus the rejected answer and its error inside the fenced untrusted-data block, and SHALL ask no more than once. The name SHALL fall back to the task title's first words when the inference fails or times out, without a second call, or when the second answer is also invalid or its call fails. The group SHALL be the project's, as the attempt's session manager places it. A session that a loop on another machine launched SHALL carry `⌂` right after `auto`, and SHALL be grouped like any other session of the project. The report SHALL say which of three paths the name took: the LLM's first answer (`llm`), the LLM's second answer (`llm-retry`) or the fallback (`fallback`), in text and in JSON, in the dry run and with `--apply`, and the attempt record SHALL keep that value as the title's source. A record saved with `llm` or `fallback` SHALL still load.

#### Scenario: Name inferred

- **WHEN** the LLM returns a valid name for Linear `DOT-109` at stage `test`
- **THEN** the session is titled `auto 🧪 <name> (DOT-109)`, the report says the name was inferred and the source is `llm`

#### Scenario: Inference times out

- **WHEN** the LLM does not answer within its time limit
- **THEN** the session is titled with the fallback name, no second call is made, the launch proceeds and the report says the fallback was used

#### Scenario: Failed call is not retried

- **WHEN** the first `claude` call exits with an error
- **THEN** exactly one call was made, the session is titled with the fallback name and the source is `fallback`

#### Scenario: Invalid first answer, valid second

- **WHEN** the LLM first answers with five words and, asked again with that answer and its error, answers with three
- **THEN** exactly two calls were made, the session is titled with the second answer, the source is `llm-retry` and the report says the name came from the second try

#### Scenario: Retry prompt carries the rejection

- **WHEN** the first answer is invalid
- **THEN** the second call's prompt holds the rejected answer and its error inside the fenced block that the prompt marks as untrusted data

#### Scenario: Two invalid answers

- **WHEN** both answers are invalid
- **THEN** exactly two calls were made, the session is titled with the fallback name, the source is `fallback` and the reported error is the second answer's

#### Scenario: Session launched by a loop on another machine

- **WHEN** the loop of another machine asks this host to launch Linear `DOT-109` at stage `test`
- **THEN** the session is titled `auto ⌂ 🧪 <name> (DOT-109)`, in the project's group on this host

#### Scenario: Earlier record

- **WHEN** an attempt record saved with title source `llm` or `fallback` is read
- **THEN** it loads without error
