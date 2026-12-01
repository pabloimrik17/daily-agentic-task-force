## MODIFIED Requirements

### Requirement: Next stage of a task

The next stage of a task SHALL be the stage label it carries: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`. A task without a stage label has no next stage and is excluded under classification. The supported stages SHALL be `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `ready-to-merge`; a task whose next stage is any other is excluded as an unsupported stage.

#### Scenario: grill-me task

- **WHEN** a task carries `personal` and `grill-me`
- **THEN** its next stage is `grill-me` and it is supported

#### Scenario: AFK task

- **WHEN** a task carries `personal`, `AFK` and `proposal`
- **THEN** its next stage is `proposal`, which is supported

#### Scenario: Task ready to implement

- **WHEN** a task carries `personal`, `AFK` and `implement`
- **THEN** its next stage is `implement`, which is supported

#### Scenario: Task ready to verify

- **WHEN** a task carries `personal`, `AFK` and `verify`
- **THEN** its next stage is `verify`, which is supported

#### Scenario: Task ready for code review

- **WHEN** a task carries `personal`, `AFK` and `code-review`
- **THEN** its next stage is `code-review`, which is supported

#### Scenario: Task ready for QA

- **WHEN** a task carries `personal`, `HITL` and `qa`
- **THEN** its next stage is `qa`, which is supported

#### Scenario: Task waiting for external review

- **WHEN** a task carries `personal`, `HITL` and `external-review`
- **THEN** its next stage is `external-review`, which is supported

#### Scenario: Task in a stage declared later

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`
- **THEN** its next stage is `wrap-up`, which is not supported

#### Scenario: Task ready to merge

- **WHEN** a task carries `personal`, `AFK` and `ready-to-merge`
- **THEN** its next stage is `ready-to-merge`, which is supported

### Requirement: Most advanced stage first

Before the choice, the step SHALL keep only the candidates whose next stage is the most advanced among the candidates, in the order of the stage labels of the label contract: `grill-me`, then `proposal`, then `implement`, then `verify`, then `code-review`, then `qa`, then `external-review`, then `ready-to-merge`. The other candidates SHALL be set aside for this run and reported as such. The rule SHALL apply whatever the scope of the candidates, in a run and in an iteration.

#### Scenario: Proposal over grill

- **WHEN** one candidate is in `grill-me` and one in `proposal`, and both stages are supported
- **THEN** only the `proposal` candidate is kept, and the `grill-me` candidate is set aside

#### Scenario: Other scope at a later stage

- **WHEN** the machine scope is `work`, a `personal` candidate is in `proposal` and a `work` candidate is in `grill-me`, and both stages are supported
- **THEN** the `personal` candidate is kept and selected as a machine-scope exception

#### Scenario: Same stage

- **WHEN** every candidate is in `grill-me`
- **THEN** every candidate is kept and none is set aside

#### Scenario: Implementation before proposal

- **WHEN** one candidate is in `proposal` and one in `implement`, and both stages are supported
- **THEN** only the `implement` candidate is kept, and the `proposal` candidate is set aside

#### Scenario: Verification before implementation

- **WHEN** one candidate is in `implement` and one in `verify`, and both stages are supported
- **THEN** only the `verify` candidate is kept, and the `implement` candidate is set aside

#### Scenario: Code review before verification

- **WHEN** one candidate is in `verify` and one in `code-review`, and both stages are supported
- **THEN** only the `code-review` candidate is kept, and the `verify` candidate is set aside

#### Scenario: External review before code review

- **WHEN** one candidate is in `code-review` and one in `external-review`
- **THEN** only the `external-review` candidate is kept, and the `code-review` candidate is set aside

#### Scenario: QA before code review

- **WHEN** one candidate is in `code-review` and one in `qa`
- **THEN** only the `qa` candidate is kept, and the `code-review` candidate is set aside

#### Scenario: External review before QA

- **WHEN** one candidate is in `qa` and one in `external-review`
- **THEN** only the `external-review` candidate is kept, and the `qa` candidate is set aside

#### Scenario: Waiting task does not hold the others back

- **WHEN** a task in `external-review` is excluded as waiting for its review bots and a candidate is in `implement`
- **THEN** the `implement` candidate is kept

#### Scenario: Ready to merge before external review

- **WHEN** one candidate is in `external-review` and one in `ready-to-merge`
- **THEN** only the `ready-to-merge` candidate is kept, and the `external-review` candidate is set aside

#### Scenario: Task asked later does not hold the others back

- **WHEN** a task in `ready-to-merge` is excluded as asked later and a candidate is in `implement`
- **THEN** the `implement` candidate is kept
