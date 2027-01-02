# A Bitbucket merge compares the head, and accepts a gap

On GitHub the runner merges with `--match-head-commit`, so GitHub itself refuses
the merge when the head is no longer the commit the human saw. We found no such
condition for Bitbucket, neither in `twg` 1.6.2 nor in the documentation of
Bitbucket's REST API. We decided that the runner still merges there after the
human's yes: it reads the head right before the merge, merges only when it is the
commit the human saw, and afterwards reads which commit was merged. A commit
pushed between that read and the merge can get in, and the runner then says so
instead of preventing it.

## Considered Options

- **The human merges on Bitbucket and the runner closes the task**, as it does
  for any pull request merged by hand. It leaves no gap in the runner's hands and
  was the recommendation. Rejected by the owner: the stage asks and then merges,
  as on GitHub. The gap is short, and normally only the loop pushes to a task's
  branch.
- **Merge locally and push the result to the base branch.** Rejected: it goes
  around the merge checks and the branch restrictions of the repository.

## Consequences

- The guarantee differs by forge: GitHub prevents the merge of a commit nobody
  saw, Bitbucket only detects it. The report and the logbook entry of the merge
  name both commits when they differ.
- If Bitbucket or `twg` gains a condition on the head commit, the adapter uses it
  and this decision is superseded.
