# Bugs use each tracker's own kind, not a contract label

A bug task must be told apart from other tasks so that a bug flow can treat it
differently later. Every other fact the contract records about a task (scope,
autonomy, stage, taken, triage-me, no-loop) is a label. We decided that a task
is a bug through its tracker's own means instead: type `bug` on Beads, issue
type `Bug` on GitHub, and the label `bug` on Linear, which has no issue types.
The contract only translates each one. The `bug` label itself marks the pull
request of a bug task.

## Considered Options

- **A `bug` contract label on every tracker.** Rejected: Beads and GitHub
  already mark bugs natively, and many Beads tasks are typed `bug` already. A
  label beside the type would say the same thing twice, and the two could
  disagree.
- **A kind group (`bug`, `feature`, `chore`…) in the contract.** Rejected:
  nothing reads a kind yet. A group would make every task untagged for it and
  give label triage work without a flow that uses the answer.

## Consequences

- Reading whether a task is a bug differs by tracker. Linear is the one tracker
  where it is a label, and its workspace label was renamed by hand from `Bug`
  to `bug` so the bootstrap finds it.
- Label triage neither derives nor asks about the kind; the creation skill
  chooses it when it creates a task.
- Changing a task's kind after its creation is a person's job in the tracker.
