# secret-scan Specification

## Purpose

Defines the Secret scan in CI, the check that fails a change when the change, or the history it builds on, adds text matching a credential pattern, and how False positives and Revoked secrets are recorded so the Secret scan skips them. The hook runs of the Secret scan are defined in `change-gates`; how gitleaks is pinned and installed is defined in `security-tooling`.

## Requirements

### Requirement: CI scans the full history on every run

The `main` job of the CI workflow SHALL run the Secret scan over the full history of the commit it checks out, on every pull request and on every push to `main`, and SHALL fail when it finds a match. It SHALL read the whole of that history, whatever the pull request's base, and no other branch. Its output SHALL redact the matched text and name the rule, file, line and commit of each finding.

#### Scenario: Pull request adds a secret

- **WHEN** a pull request contains a commit that adds a credential
- **THEN** the `main` check fails
- **AND** the pull request cannot be merged under the "Protected branches" ruleset

#### Scenario: New rule matches an old commit

- **WHEN** a pull request only bumps gitleaks and the new version has a rule that matches a commit already on `main`
- **THEN** the `main` check of that pull request fails

#### Scenario: Commits older than the pull request's base

- **WHEN** a pull request triggers CI
- **THEN** the Secret scan reads every commit reachable from the checked-out commit, including the commits older than the pull request's base

#### Scenario: Direct push to main

- **WHEN** a commit that adds a credential is pushed to `main` without a pull request
- **THEN** the `main` job of the run for that push fails

#### Scenario: Secret on another branch

- **WHEN** a branch other than the one a run checks out holds a commit that adds a credential
- **THEN** that run does not report it

#### Scenario: Finding output

- **WHEN** the Secret scan finds a match
- **THEN** it prints the rule, file, line and commit of the match
- **AND** the matched text is redacted

#### Scenario: Clean history

- **WHEN** no commit in the history adds a match beyond the recorded False positives and Revoked secrets
- **THEN** the Secret scan passes and the `main` job goes on to its other checks

### Requirement: Inline allow comments are ignored

Every Secret scan command SHALL pass `--ignore-gitleaks-allow`: the pre-commit hook, the pre-push hook, the CI scan and the by-hand command the documentation gives. An exception SHALL exist only as a False positive in `.gitleaks.toml` or as a Revoked secret in `.gitleaksignore`.

#### Scenario: Allow comment in the history

- **WHEN** a commit in the history adds a credential on a line that carries a `gitleaks:allow` comment
- **THEN** the CI scan finds it and the `main` check fails

#### Scenario: Allow comment and the by-hand command

- **WHEN** a contributor runs the by-hand command from the README over a history that holds such a line
- **THEN** the Secret scan finds it

### Requirement: The exception files always exist

`.gitleaks.toml` and `.gitleaksignore` SHALL exist at the repository root even when they record no exception, each starting with a comment that says what belongs in it. `.gitleaks.toml` SHALL always hold `[extend]` with `useDefault = true`, so gitleaks' default rules stay loaded.

#### Scenario: No exception recorded

- **WHEN** the repository has no False positive and no Revoked secret
- **THEN** `.gitleaks.toml` holds its header comment and `[extend]` with `useDefault = true`, and no allowlist
- **AND** `.gitleaksignore` holds only its header comment

#### Scenario: Default rules stay loaded

- **WHEN** a commit adds a token in a format one of gitleaks' default rules describes
- **THEN** the Secret scan finds it without a rule of its own in `.gitleaks.toml`

#### Scenario: Configuration without the default rules

- **WHEN** `.gitleaks.toml` is empty or holds only comments
- **THEN** gitleaks loads no rules and reports no leak for a commit that adds a credential
- **AND** the file does not meet this requirement, so a change that leaves it in that state is not merged

#### Scenario: Comment-only ignore file

- **WHEN** `.gitleaksignore` holds only comments
- **THEN** the Secret scan gives the same result as without the file

### Requirement: A False positive is recorded as a rule-scoped pattern

A False positive SHALL be recorded in `.gitleaks.toml` as one `[[allowlists]]` entry: `targetRules` naming the one rule that matched, a regex on the captured value (or on the whole match, with `regexTarget = "match"`), and a `description` stating why it is not a credential. A False positive SHALL NOT be recorded as a fingerprint, as an inline comment, or keyed on a line or a commit.

#### Scenario: Recorded False positive moves

- **WHEN** code containing a recorded False positive moves to another line or file
- **THEN** the Secret scan still skips it

#### Scenario: Real token for the same rule

- **WHEN** a commit adds a real-looking token that the same rule matches and the recorded pattern does not
- **THEN** the Secret scan still finds it

#### Scenario: Entry for another rule

- **WHEN** another rule matches the text a recorded False positive describes
- **THEN** the Secret scan still finds that match, because the entry names one rule

### Requirement: A path in a False positive entry narrows the regex

An entry MAY name a path to narrow its regex, and SHALL NOT name a path in place of the regex. An entry that names a path SHALL set `condition = "AND"`, because without it gitleaks skips every match of the rule in that path.

#### Scenario: Path narrows the regex

- **WHEN** an entry names a path and a regex with `condition = "AND"`, and the file at that path holds a second match of the same rule that the regex does not match
- **THEN** the Secret scan still reports the second match

### Requirement: A real credential is revoked and recorded as a Revoked secret

A real credential found in history SHALL be revoked and rotated at its provider. Its commit fingerprint SHALL be added to `.gitleaksignore` under a comment line giving the revocation date, the provider and the reason. A fingerprint without the commit SHALL NOT be added. History SHALL NOT be rewritten. The credential SHALL NOT be recorded as a False positive.

#### Scenario: Leaked credential

- **WHEN** the Secret scan finds a real credential in a commit already pushed
- **THEN** the credential is revoked and rotated
- **AND** its commit fingerprint, `<commit>:<file>:<rule>:<line>`, is added to `.gitleaksignore` under a line `# revoked YYYY-MM-DD: <provider, reason>`

#### Scenario: Same credential added again

- **WHEN** a new commit adds a credential that is already recorded as a Revoked secret
- **THEN** the Secret scan finds it, because the fingerprint names a different commit

#### Scenario: Fingerprint without the commit

- **WHEN** a change adds a `.gitleaksignore` line of the form `<file>:<rule>:<line>`, with no commit
- **THEN** the line does not meet this requirement, because it skips that line of that file in every commit

#### Scenario: Private repository

- **WHEN** a real credential is found while the repository is private
- **THEN** it is still revoked, rotated and recorded, and history is not rewritten

### Requirement: A Revoked secret needs a squash merge

The pull request that records a Revoked secret SHALL also remove the credential from the files, and SHALL be merged as a squash merge, never as a rebase merge.

#### Scenario: Squash merge

- **WHEN** a pull request whose commits added a credential records it as a Revoked secret, removes it from the files and is merged as a squash merge
- **THEN** the commit that reaches `main` adds no credential, and the next Secret scan of `main` passes

#### Scenario: Rebase merge

- **WHEN** such a pull request is merged as a rebase merge
- **THEN** the commit that added the credential is replayed on `main` under a new id that the fingerprint does not name
- **AND** the next Secret scan of `main` fails

### Requirement: The Secret scan is documented

`README.md` SHALL give the command that runs the Secret scan by hand as CI runs it, and SHALL say how to tell a False positive from a real credential, how to record each, and that a real credential is revoked and rotated and history is never rewritten. `AGENTS.md` SHALL state for agents where the Secret scan runs, that inline allow comments have no effect, and which file takes which exception.

#### Scenario: Developer meets a finding

- **WHEN** a hook or the `main` check blocks a change with a Secret scan finding
- **THEN** README tells the developer how to tell a False positive from a real credential and how to record each

#### Scenario: By-hand command

- **WHEN** a contributor runs the documented command in a clone with mise installed
- **THEN** the pinned gitleaks scans the full history of `HEAD` with the flags the CI scan uses

#### Scenario: Agent meets a finding

- **WHEN** a hook blocks an agent's commit with a Secret scan finding
- **THEN** `AGENTS.md` tells it that an inline allow comment has no effect, that a real credential is reported to the owner and never recorded as a False positive, and which file takes which exception
