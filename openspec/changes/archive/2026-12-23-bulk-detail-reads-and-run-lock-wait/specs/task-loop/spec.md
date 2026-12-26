# Spec Delta

## MODIFIED Requirements

### Requirement: A held run lock

When an iteration of a task loop is `not-evaluable` because another process still holds the run lock once the iteration's wait for it has run out, the next iteration SHALL start one minute after it ended instead of the interval, and the summary line's next time SHALL say so.

#### Scenario: The loop's iteration in progress

- **WHEN** an iteration of a task loop starts at 9:55 and ends at 10:00, not evaluable because an iteration of the loop held the run lock all that time, and the interval is 10 minutes
- **THEN** its summary line carries `✖ not evaluable:` and ends with `· next 10:01`, and the next iteration starts at 10:01

#### Scenario: The loop's iteration ends during the wait

- **WHEN** an iteration of a task loop starts at 9:55 while an iteration of the loop holds the run lock, and that iteration ends at 9:57
- **THEN** the task loop's iteration runs its steps from 9:57, and its next iteration starts the interval after it ends
