# The session that relays the loop restarts it

The loop runs as its own process from the plugin version that was installed
when it started, so a new version reaches it only through a loop restart. When
an update check installs a version other than the one the loop runs, the loop
records a restart notice and keeps iterating on its own version. The session
that relays the loop's notices answers that notice with
`/autonomous:loop-restart`, which stops the loop between two iterations and
starts it again from the installed version, as a background task of that
session. The script decides whether to restart and on which version; the
session only follows the notice.

## Considered Options

- **The loop restarts itself.** It would start the new version as a detached
  process and exit. Rejected: the new process would no longer belong to the
  session that started the loop. That session would not show it and could
  stop it only through `/autonomous:loop-stop`, and the loop lock would pass
  between two processes with no session following them.
- **Each iteration runs in a child process of the latest version.** Most
  updates would then apply with no restart. Rejected: the loop's own code
  (the interval, the lock, the notices) would still need a restart, and it is
  the largest change of the three for an update that arrives a few times a
  day at most.
- **The loop stops after announcing.** Rejected: with no session to restart
  it, the loop would stay stopped and no task would advance until a person
  noticed. The restart would also have to start a loop when none is alive,
  which it never does.

## Consequences

- With no session relaying the notices, nobody restarts the loop. It keeps
  working on its old version, repeats the restart notice once a day, and
  stops cleanly 13 days after its version was replaced, a day before Claude
  Code removes its files.
- A release that must wait for a person declares an update hold. The loop
  announces it in place of the restart notice, and the session does not
  restart it.
- Only a person can reload a session's plugins (`/reload-plugins`), so the
  session keeps the commands of the version it loaded. The steps that a
  command's text drives, such as the triage questions and `/autonomous:run`,
  run on that loaded version; only the loop's process moves to the installed
  one. The restart notice tells the person how to reload.
- A session of one version relays a loop of another. The lines the session
  reads (the notices, `next:`, the stop line and the restart line) are a
  contract between versions, and change only in ways an older session still
  reads.
- A restart is a new loop, so it tells the stuck tasks again.
- A new version that fails to start leaves the loop stopped with its error
  shown. Nothing returns to the previous version on its own.
