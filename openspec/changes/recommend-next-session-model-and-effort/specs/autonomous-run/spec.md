# Spec Delta

## MODIFIED Requirements

### Requirement: Persist preconditions

Persist mode SHALL write nothing when the attempt is unknown, is not open, or belongs to a stage other than `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `wrap-up`, or when its directory lacks a file its stage persists, or that file is empty: `definition.md` and `stage-summary.md` for `grill-me`, `stage-summary.md` for `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `wrap-up`. It SHALL also write nothing when the directory holds a `recommendation.json` that the session-recommendation spec refuses; a missing one refuses nothing. It SHALL report the reason and exit 3.

#### Scenario: Missing stage summary

- **WHEN** the attempt directory holds `definition.md` but no `stage-summary.md`
- **THEN** nothing is written to the tracker, the report names the missing file and the process exits with code 3

#### Scenario: Attempt already completed

- **WHEN** the attempt named is `completed`
- **THEN** nothing is written and the process exits with code 3

#### Scenario: Proposal attempt without a definition file

- **WHEN** a `proposal` attempt's directory holds `stage-summary.md` and no `definition.md`
- **THEN** persist mode does not report the definition as missing

#### Scenario: Test stage

- **WHEN** the attempt named belongs to the `test` stage
- **THEN** nothing is written and the process exits with code 3

#### Scenario: Verification attempt without a stage summary

- **WHEN** a `verify` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: Code review attempt without a stage summary

- **WHEN** a `code-review` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: External review attempt without a stage summary

- **WHEN** an `external-review` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: QA attempt without a stage summary

- **WHEN** a `qa` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: Wrap-up attempt without a stage summary

- **WHEN** a `wrap-up` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: Invalid recommendation

- **WHEN** an `implement` attempt's directory holds `stage-summary.md` and a `recommendation.json` that names the model `gpt-5`
- **THEN** nothing is written, the report names the model and the accepted ones, and the process exits with code 3

#### Scenario: No recommendation

- **WHEN** an `implement` attempt's directory holds `stage-summary.md` and no `recommendation.json`
- **THEN** persist mode goes on, and does not report the file as a reason

### Requirement: Persist report

With `--json`, persist mode SHALL print one JSON document identified by `schema: "autonomous.persist.v1"`. It holds the start time, the outcome, the attempt id, the task, what was written and read back, the attempt's recommendation or `null`, the reasons, the notes, and the receipt's path when one was written. `notes` SHALL always be present, empty by default, and list what did not stop the persistence. Without `--json`, it is a text report of the same information. A configuration that cannot be loaded is reported as in answer mode.

#### Scenario: Persist JSON report

- **WHEN** the run is invoked with `--apply --persist <attempt-id> --json`
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.persist.v1` and `notes` equal to an empty array when nothing was noted

#### Scenario: Note in the report

- **WHEN** the tracker returns the description re-serialised, with the same text as the one written
- **THEN** the JSON report lists one note in `notes`, and the text report prints it in a `notes:` block after the `receipt:` line

#### Scenario: No note in the text report

- **WHEN** persist mode writes the receipt and has no note
- **THEN** the text report has no `notes:` line

#### Scenario: Recommendation in the report

- **WHEN** persist mode saves an attempt whose recommendation is for `verify`, `sonnet` and `high`
- **THEN** the JSON report's `recommendation` holds the stage, the model, the effort and the reason, and the text report shows them in a `recommendation:` line

#### Scenario: No recommendation in the report

- **WHEN** persist mode saves an attempt that left no recommendation
- **THEN** the JSON report's `recommendation` is `null`, `notes` holds one note saying there was none, and the text report prints that note and no `recommendation:` line
