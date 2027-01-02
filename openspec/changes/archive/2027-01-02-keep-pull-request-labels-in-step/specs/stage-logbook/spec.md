# Spec Delta

## REMOVED Requirements

### Requirement: The pull request of a bug task carries bug

**Reason**: `bug` is now one of the pull request labels, which follow the task on an opened and a reused pull request alike, and a label the repository lacks is created instead of being reported as a failure.

**Migration**: None. The `pull-request-labels` capability replaces it: "The pull request labels", "Bug follows the task on the pull request", "Pull-request mode sets the pull request labels" and "Labels are created on demand".
