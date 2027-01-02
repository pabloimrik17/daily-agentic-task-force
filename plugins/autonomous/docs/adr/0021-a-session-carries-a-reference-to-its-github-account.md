# A session carries a reference to its GitHub account, never a token

On a machine with several GitHub accounts, a managed session has to work with
its repository's one, whatever the machine's default account is and even if it
changes meanwhile. The runner chooses the account before it launches the session,
checks that it is logged in and can write to the repository, and gives the session
a reference to it: settings that make `gh`, and Git through `gh`, look the token
up on every use. The session never receives the token itself, and nothing runs
`gh auth switch`.

## Considered Options

- **Put the token in the session's environment (`GH_TOKEN`).** It is the
  documented way and was the workaround by hand. Rejected: Rex saves a terminal's
  environment with the terminal and warns against secrets there, and a token
  copied at launch stops working when it is renewed or revoked during a long
  session.
- **Switch the machine's default account at launch.** Rejected: it is one setting
  for the whole machine, so sessions on repositories of different owners would
  take it from each other.
- **Start the agent through a wrapper that sets the account.** Rejected: after a
  restart, Rex resumes the agent without its wrapper, and the session would go on
  with the default account.
- **Leave the choice to each machine's own setup.** Rejected as the only answer: a
  host could be sent tasks before it is set up, and the loop could not tell. It
  remains useful for sessions opened by hand.

## Consequences

- The check before the launch is not optional. When `gh` is pointed at an account
  that is not logged in, it can use another one without a word and exit 0, so a
  wrong reference does not fail by itself.
- Git needs settings of its own in the session: a credential helper such as the
  macOS keychain does not follow the account of `gh`.
- The session's environment does not cover the runner. One process of the loop
  works on repositories of several owners, so the plugin chooses the account for
  each command.
