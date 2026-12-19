# A host keeps the attempts dispatched to it, and slots belong to the loop

The loop may launch a session on a host other than its own machine. That
host's runner launches the attempt and keeps it in its own state directory,
where the absolute paths of the prompt, the stage commands and the result
marker hold as they do on the loop's machine. The loop records only which host
holds the attempt, asks that host for its state in each iteration, and counts
it in its own slots. One loop dispatches; the other hosts run no loop, and
their own slot limits never apply to what the loop sends them.

## Considered Options

- **The loop drives the attempt from afar**: it prepares the workspace on the
  host, copies the record and the prompt there, and copies the result marker
  and receipts back. Rejected: every record would exist twice, and every file
  that a stage command or the agent reads or writes by absolute path would need
  a copy kept in step.
- **One loop per machine**, sharing work through the taken label. Left out:
  it needs rules for attempts that another machine holds, which DOT-264
  decides.
- **Slot limits per host.** Rejected for now: one loop runs, so its limits cap
  all of its work wherever it runs. Limits per host can be added later in the
  loop's configuration.

## Consequences

- A host needs the plugin, a logged-in Claude account and the tracker tools
  installed; the loop checks this in its host inventory and installs on each
  host the version of the plugin its own machine has.
- The loop and a host's runner exchange the attempt's state through a
  versioned interface: a loop still on an older version until its restart
  leaves out a host it cannot read.
- A Beads write that a host makes reaches the loop only through the Beads
  remote, so the host pushes after the commands that write and the loop pulls
  at each iteration.
