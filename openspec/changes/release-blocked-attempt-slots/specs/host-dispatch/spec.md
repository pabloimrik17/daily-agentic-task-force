# Spec Delta

## MODIFIED Requirements

### Requirement: The dispatch order

When several hosts can take the selected task, dispatch SHALL choose the one with the fewest attempts launched by this loop that occupy a slot. On a tie it SHALL choose the local host, and otherwise the first in the order of the `hosts` block. The choice SHALL be made in code.

#### Scenario: Fewest attempts

- **WHEN** the loop has two open attempts on its own machine and one on `studio`, and both can take the task
- **THEN** the task goes to `studio`

#### Scenario: Tie

- **WHEN** the loop has one open attempt on its own machine and one on `studio`, and both can take the task
- **THEN** the task stays on the loop's machine

#### Scenario: Blocked attempts do not count

- **WHEN** three attempts of the loop are open on `studio`, all blocked, one is started on its own machine, and both can take the task
- **THEN** the task goes to `studio`

### Requirement: Comparison without local quota

When the local quota gate does not advance and two or more candidates remain, the comparison SHALL be made on a host whose quota gate advances, with the request, the model, the effort and the validation of a local comparison. The host SHALL be one that can take some of the candidates, with the fewest attempts launched by this loop that occupy a slot. The report SHALL name it. When that call fails, `select` SHALL be `not-evaluable` with the reason, and no fixed order SHALL replace it.

#### Scenario: Two candidates and no local quota

- **WHEN** the loop's account is out of quota, `studio` has quota and two candidates that `studio` can take remain
- **THEN** the comparison runs on `studio`, its choice is validated as a local one is, and the chosen task is dispatched to `studio`

#### Scenario: Work candidates

- **WHEN** the candidates are `work` tasks and the hosts with quota are `studio`, `work`, and `laptop`, `personal`
- **THEN** the comparison runs on `studio`, and `laptop` receives nothing about them

#### Scenario: One candidate

- **WHEN** the same iteration has one candidate
- **THEN** it is selected without a comparison and no `compare` call is made
