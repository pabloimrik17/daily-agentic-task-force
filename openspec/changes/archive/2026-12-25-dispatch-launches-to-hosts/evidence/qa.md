# QA evidence: dispatch on two real machines (task 8.1)

Run on 2026-12-23 by the agent, with the person, at commit `89465d8`. Labels are
placeholders: `laptop` is the loop's machine (scope `work`) and `studio` the
host (scope `personal`). `owner/trial` is a private repository made for the
trial, with one `personal` and one `work` task.

Both machines ran the same copy of this branch, the host through
`AUTONOMOUS_HOST_RUNNER`. The trial had its own configuration, state directory
and clone on each machine, so it neither read nor changed the person's own. The
stage sessions were real ones.

## A. The loop's machine out of quota: launched on the host

A stand-in for `openusage`, in the `PATH` of the trial's loop only, made the
session window of `laptop` read as spent. The launch took 18 s.

```text
13:37 ⌂ hosts: 1 of 1 in · running from ~/autonomous-trial/bin/host-runner.ts
  ⌂ studio in · autonomous 3.9.0 · personal · person@example.com
13:38 ⋯ dispatch
13:38 ⋯ launch 🔥 grill-me github:owner/trial#1 on studio
13:38 ▶ launched 🔥 grill-me github:owner/trial#1 on studio · next 13:39
```

From the report of that iteration:

```text
[quota-gate] advance (code)
    - session window exhausted: 100/100 percent, resets at 2026-12-23T14:38:01.292Z
    - studio has quota
[select] advance (code)
  excluded: 1 task
    no host: 1
      github → owner/trial#2 → Work-scope task that no personal machine may take → this machine is out: no quota; studio is personal
[dispatch] advance (code)
  host   studio
  not chosen:
    - this machine is out: no quota
    - github:owner/trial#1 goes to studio because no other host can take it
```

The session opened in a new Rex session of its project, which had none open on
the host. Claude asked there to trust the new repository, although the folder
above it was trusted, and the person accepted.

## B. Transition from the loop's machine, and finalised on the host

The person answered the grill and chose "Later", so the task stayed in
`grill-me`. `--transition` and then `--answer` ran on `laptop`, in 5 s and 11 s.

```text
autonomous transition
host: studio
outcome: advance

autonomous answers
outcome: advance
  applied   transition:github:owner/trial#1 → HITL → studio: added proposal, removed grill-me on github owner/trial#1, read back
```

Once told so, the session wrote its result marker. The next iteration finalised
the attempt on the host: its tab closed and `taken` was removed.

## C. Its next stage on the same host

`laptop` had its real quota again, and wins a tie. The same iteration launched
the next stage on `studio`.

```text
13:50 ▶ launched 📝 proposal github:owner/trial#1 on studio · next 13:51
  ✔ github:owner/trial#1 grill-me → proposal on studio

[dispatch] advance (code)
  host   studio
  not chosen:
    - this machine: the task's attempts are on studio
  reasons:
    - github:owner/trial#1 goes to studio because its earlier attempts are there
```

## D. The host unreachable with an open attempt, then back

The person turned the host's wifi off. Turning its Tailscale app off had not been
enough, since Rex keeps a connection of its own.

```text
13:58 ⏸ nothing to launch: select: 1 open attempt · next 13:59
  ⌂ studio unreachable: no connection · its 1 attempt keeps its slot
13:59 ⏸ nothing to launch: select: 1 open attempt · next 14:00
14:00 ⏸ nothing to launch: select: 1 open attempt · next 14:01
14:01 ⏸ nothing to launch: select: 1 open attempt · next 14:02
14:02 ⏸ nothing to launch: select: 1 open attempt · next 14:03
14:04 ⏸ nothing to launch: select: 1 open attempt · next 14:05
14:05 ⏸ nothing to launch: select: 1 open attempt · next 14:06
14:06 ⏸ nothing to launch: select: 1 open attempt · next 14:07
  ⌂ studio answers again
```

Seven iterations did not reach it. Each kept the slot (`work slots 1/1 … full`)
and named the open attempt with its host. Nothing was launched, although
`laptop` had quota. A `--discard` in that time changed nothing and exited with 3:

```text
host: studio
outcome: not-evaluable
removed: session no, taken no, workspace no
reasons:
  studio could not be reached
  studio: no connection
```

## E. Discard from the loop's machine

The first `--discard` ran when the host answered again but could not reach
GitHub yet. It removed the session, said that `taken` could not be removed, and
exited with 3. The pointer stayed open. A repeat, still with no GitHub, changed
nothing. The next one, once GitHub answered there, finished it:

```text
host: studio
outcome: advance
removed: session no, taken yes, workspace yes
reasons:
  session … was already gone
  taken removed from github:owner/trial#1
  attempt github:owner/trial#1:proposal:1 discarded
  worktree … released
exit code 0
```

## F. Nothing left

After the loop stopped, both pointers were closed and the attempts were
`completed` and `discarded`. The host had no worktree of the trial, no temporary
Rex session and no work folder of an earlier call. A checksum over the attempt
files of the host's own state was the same before and after the trial.

## Not shown here

- A `work` task sent to another host, or a loop on a `personal` machine that
  accepts `work` because of its hosts: the only other machine is `personal`.
- The order between two free machines, and a comparison made on a host.
- The host's runner found through its installed plugin, since
  `AUTONOMOUS_HOST_RUNNER` replaces that. It needs a released version.
- A stage that works to its end on real code.
