# Spec Delta

## Purpose

Lets the autonomous runner work with repositories of several forges at once: it finds each repository's forge, asks only that forge about it, tells an empty answer from a failure, and names what a forge does not support.

## ADDED Requirements

### Requirement: The forge of a repository

The runner SHALL take the forge of a repository from the URL of its `origin` remote: GitHub for github.com and Bitbucket for bitbucket.org. The same URL SHALL give the owner or workspace and the repository name. It SHALL read HTTPS and SSH URLs, with or without a user name, a port or a final `.git`, and SHALL give the same answer from the repository and from any of its worktrees.

#### Scenario: GitHub over SSH

- **WHEN** `origin` is `git@github.com:acme/widgets.git`
- **THEN** the forge is GitHub, the owner `acme` and the repository `widgets`

#### Scenario: Bitbucket over HTTPS with a user name

- **WHEN** `origin` is `https://someone@bitbucket.org/acme/widgets.git`
- **THEN** the forge is Bitbucket, the workspace `acme` and the repository `widgets`

#### Scenario: No final .git

- **WHEN** `origin` is `ssh://git@bitbucket.org/acme/widgets`
- **THEN** the forge is Bitbucket, the workspace `acme` and the repository `widgets`

#### Scenario: Worktree

- **WHEN** the forge is resolved from a worktree of a Bitbucket repository
- **THEN** the answer is the one the repository gives

#### Scenario: Other remotes

- **WHEN** a repository has a Bitbucket `origin` and another remote on github.com
- **THEN** its forge is Bitbucket

### Requirement: SSH names of the same forge

The names under which github.com and bitbucket.org serve SSH on port 443 SHALL count as those forges. A host of an SSH URL that is not a known name SHALL be resolved through the SSH configuration of the machine before it counts as unknown, so an alias of github.com or bitbucket.org is the forge it points to.

#### Scenario: SSH over the HTTPS port

- **WHEN** `origin` is `ssh://git@ssh.github.com:443/acme/widgets.git`
- **THEN** the forge is GitHub, the owner `acme` and the repository `widgets`

#### Scenario: Alias in the SSH configuration

- **WHEN** `origin` is `git@github-work:acme/widgets.git` and the SSH configuration gives `github-work` the host name github.com
- **THEN** the forge is GitHub

#### Scenario: Host with no alias

- **WHEN** `origin` is `git@git.example.com:acme/widgets.git` and the SSH configuration says nothing of that host
- **THEN** the forge is unknown

### Requirement: A repository with no known forge

A repository whose `origin` is missing, names another host or cannot be read as a URL SHALL have no known forge. The runner SHALL run no forge command for it, and SHALL give a reason that names the repository, the `origin` remote and what is wrong with it. A `git` command that fails to read the remotes SHALL be a failed local read, not a missing `origin`.

#### Scenario: Another host

- **WHEN** `origin` is `https://gitlab.com/acme/widgets.git`
- **THEN** the reason names the repository, `origin` and gitlab.com, and says that only github.com and bitbucket.org are supported

#### Scenario: No origin

- **WHEN** the repository has no remote named `origin`
- **THEN** the reason says so, whatever the language of the installed `git`

#### Scenario: URL that cannot be read

- **WHEN** `origin` is a URL with no owner or no repository name
- **THEN** the reason says that the URL of `origin` cannot be read, without quoting it

#### Scenario: Git fails

- **WHEN** listing the remotes fails
- **THEN** the failure is that of a local Git read and is not reported as a missing `origin`

### Requirement: No credential in a message

No reason, report, notice, log line or comment of the runner SHALL show the user information of a remote URL: not a user name, a password or a token. This SHALL hold for the text of a failed `git`, `gh` or `twg` command that quotes a URL.

#### Scenario: Token in the remote

- **WHEN** `origin` is `https://user:s3cret@git.example.com/acme/widgets.git`
- **THEN** the reason names `git.example.com/acme/widgets` and holds neither `user` nor `s3cret`

#### Scenario: Token in an error

- **WHEN** a push fails and `git` prints a URL with a token in it
- **THEN** the reported error holds the URL without the token

### Requirement: Each repository is asked of its own forge

The runner SHALL run no `gh` command for a repository on Bitbucket and no `twg` command for a repository on GitHub, in every step and mode and in the review team. A `gh` command that reads or writes a GitHub issue as a task is the tracker's and not a forge command.

#### Scenario: Both forges in one selection

- **WHEN** a selection reads tasks of a GitHub and of a Bitbucket repository
- **THEN** every `gh` command runs for the first and every `twg` command names the second

#### Scenario: Review team on Bitbucket

- **WHEN** a review with no base given runs on a branch of a Bitbucket repository that has an open pull request
- **THEN** the base comes from that pull request, and no `gh` command runs

#### Scenario: GitHub issue about a Bitbucket repository

- **WHEN** the task is a GitHub issue and its repository is on Bitbucket
- **THEN** the issue is read with `gh`, and its pull request with `twg`

### Requirement: Bitbucket commands name their repository

Every `twg` command about a repository SHALL name its workspace and its repository, SHALL ask for JSON in full rather than a summary, and SHALL NOT depend on the directory it runs in or on the defaults of an agent session.

#### Scenario: Lookup

- **WHEN** the runner looks up a pull request of `acme/widgets`
- **THEN** the command names the workspace `acme` and the repository `widgets`, and asks for complete JSON

#### Scenario: Run from an agent session

- **WHEN** the environment asks `twg` for its agent defaults
- **THEN** the answer is still complete JSON on standard output

### Requirement: An empty answer is not a failure

A forge read SHALL answer that something does not exist only when the forge answered in full and listed nothing. A command that fails, an answer that is not the expected JSON, one marked as partial and one that may have been cut at a limit SHALL each be a failed read, and SHALL never be taken for "no pull request" or "no comment".

#### Scenario: No pull request

- **WHEN** the forge answers in full with an empty list
- **THEN** the branch has no pull request, and the read did not fail

#### Scenario: Partial answer

- **WHEN** `twg` exits 0 with an empty list and marks the answer as partial
- **THEN** the read failed

#### Scenario: Unexpected shape

- **WHEN** the answer is JSON without the list that was asked for
- **THEN** the read failed

#### Scenario: Listing of comments that is not whole

- **WHEN** a listing of comments does not hold as many as the forge counts
- **THEN** the read failed, and log mode publishes nothing

### Requirement: Finding the pull request of a branch

A lookup SHALL match the exact name of the source branch in the repository itself, never in a fork, and SHALL read every page. The lookup of the open pull request SHALL count drafts. The lookup in any state SHALL cover every state the forge has and answer with the newest pull request. A pull request that Bitbucket declined or superseded SHALL read as closed.

#### Scenario: Branch never pushed

- **WHEN** no pull request was ever opened from the branch of a task in `grill-me` on Bitbucket
- **THEN** the lookup answers that there is none, and the grill can launch

#### Scenario: Declined pull request

- **WHEN** the only pull request of the branch was declined on Bitbucket
- **THEN** the lookup of the open one finds none, and the lookup in any state finds it closed

#### Scenario: Draft

- **WHEN** the only open pull request of the branch is a draft, on either forge
- **THEN** the lookup of the open one finds it

#### Scenario: Similar name

- **WHEN** an open pull request comes from `feature/x-10` and the branch is `feature/x-1`
- **THEN** it is not the pull request of the branch

#### Scenario: Second page

- **WHEN** the pull request of the branch is on the second page of the listing
- **THEN** it is found

#### Scenario: Fork

- **WHEN** a pull request from a fork has the same branch name
- **THEN** it is not the pull request of the branch

### Requirement: Pull requests on Bitbucket

On Bitbucket the runner SHALL open a pull request as a draft against the default branch, edit its title and description, mark it ready, and add and read its general comments, oldest first. Deleted comments and those on a line of the diff SHALL NOT count as general comments. It SHALL set no reviewer, and SHALL NOT ask for the source branch to be closed on merge.

#### Scenario: Draft opened

- **WHEN** pull-request mode runs for a pushed branch of a Bitbucket repository with no open pull request
- **THEN** a draft pull request with the cover as its description is opened against the default branch, and the report gives its number and URL

#### Scenario: Description rewritten

- **WHEN** a later stage runs pull-request mode for the same branch
- **THEN** the same pull request gets the new cover, and no second one is opened

#### Scenario: Comments read

- **WHEN** a pull request has one general comment, one deleted comment and one on a line of the diff
- **THEN** reading its comments gives the general one alone

### Requirement: What a forge supports

GitHub SHALL support every stage. Bitbucket SHALL support `grill-me`, `proposal`, `implement` and `verify`. A task of any other stage in a Bitbucket repository SHALL fail its repository prerequisites with a reason that names the stage and says that it is not supported on Bitbucket yet. An operation that a forge does not support SHALL fail naming it, and SHALL run no command.

#### Scenario: Task from the grill to verification

- **WHEN** a task of a Bitbucket repository is launched in `grill-me`, `proposal`, `implement` and `verify`, one after another
- **THEN** each stage leaves its stage summary on the task and its logbook entry on the pull request, and the task ends with `code-review`

#### Scenario: Code review on Bitbucket

- **WHEN** a task in `code-review` belongs to a Bitbucket repository
- **THEN** it is excluded with the reason that `code-review` is not supported on Bitbucket yet, no session is launched, and its pull request is not read

#### Scenario: Ready to merge on Bitbucket

- **WHEN** a person moved a task of a Bitbucket repository to `ready-to-merge`
- **THEN** it is excluded the same way, and no lookup of a merged pull request runs

### Requirement: Hidden markers on every forge

A comment of the runner SHALL carry its hidden marker on every forge. The runner SHALL recognise the marker after the forge stored the comment, and the marker SHALL NOT show in the comment as the forge displays it. This SHALL hold for every kind of marker of the runner.

#### Scenario: Entry found again on Bitbucket

- **WHEN** log mode runs twice for one attempt in a Bitbucket repository
- **THEN** the second run finds the entry by its marker and publishes nothing

#### Scenario: Marker not shown

- **WHEN** a logbook entry is displayed on Bitbucket
- **THEN** it starts with its heading, and no text of the marker shows

#### Scenario: Another kind of marker

- **WHEN** a comment with a finding, resolution, decision, review or QA marker is stored on Bitbucket and read back
- **THEN** the runner reads the marker it wrote

### Requirement: Failure of a forge and of a repository

A failed forge read SHALL be a **forge failure** of one of two reaches. The whole forge: its CLI is missing or older than supported, has no valid login, cannot reach the network, gives no answer in time, is over a rate limit, or gets a server error. One repository: any other failure of a forge read, or of a fetch of its default branch from `origin`. The reason SHALL name the command and what to do when the runner knows it.

#### Scenario: CLI missing

- **WHEN** `twg` is not installed and a Bitbucket repository is read
- **THEN** the failure is of the whole of Bitbucket, and its reason names `twg`

#### Scenario: No login

- **WHEN** `twg` reports that it has no Bitbucket credentials
- **THEN** the failure is of the whole of Bitbucket, and its reason says to run `twg setup bitbucket`

#### Scenario: Repository not found

- **WHEN** GitHub answers that one repository does not exist or is not visible
- **THEN** the failure is of that repository alone

#### Scenario: Answer that cannot be read

- **WHEN** `twg` answers one repository with JSON of an unexpected shape
- **THEN** the failure is of that repository alone

#### Scenario: Branch missing on origin alone

- **WHEN** the branch of a task in `wrap-up` is not on `origin` and the default branch is fetched
- **THEN** the prerequisites of that task cannot be read, and the other tasks of the repository stay candidates

#### Scenario: Merge state still unknown

- **WHEN** GitHub has not computed the merge state of a pull request yet
- **THEN** it is not a forge failure

### Requirement: Supported version of twg

The runner SHALL support `twg` 1.6.2 or newer. An older one, or one whose version cannot be read, SHALL be a failure of the whole of Bitbucket that names the version found and the one needed, before any other `twg` command runs.

#### Scenario: Older version

- **WHEN** `twg` 1.5.0 is installed
- **THEN** the failure names 1.5.0 and 1.6.2, and no repository is read

#### Scenario: No Bitbucket repository

- **WHEN** a selection has tasks of GitHub repositories only
- **THEN** no `twg` command runs, and a missing `twg` is not reported

### Requirement: The forge check

The plugin SHALL ship a check, run by hand, that reads the default branch and looks up a branch that does not exist in each repository given to it. It SHALL write nothing unless asked to check the writes. For each forge it SHALL report passed, failed, or not run with the reason. A forge with no repository given, no CLI or no login SHALL be not run, never passed.

#### Scenario: Both forges

- **WHEN** the check gets a repository of each forge and both CLIs are signed in
- **THEN** it reports each forge as passed and writes nothing

#### Scenario: No credentials

- **WHEN** the check gets a Bitbucket repository and `twg` has no login
- **THEN** Bitbucket is reported as not run with the reason, and GitHub as it went

### Requirement: The check of the writes

The forge check SHALL check the writes only in a repository that the person names as a throwaway one, and only when that name is the one its `origin` gives. It SHALL open a draft pull request, find it by its branch, edit it, comment with a marker, find the marker again and mark the pull request ready, then report each step and the URL where the person can see that the marker does not show.

#### Scenario: Throwaway repository

- **WHEN** the check of the writes gets a clone of `acme/scratch` and the name `acme/scratch`
- **THEN** each write runs and is read back, except the description, which the check cannot read, and the report gives the pull request's URL

#### Scenario: Draft not found by its branch

- **WHEN** the draft is open and the lookup by its branch answers that there is none
- **THEN** the check fails and names the lookup

#### Scenario: Another repository

- **WHEN** it gets a clone of `acme/widgets` and the name `acme/scratch`
- **THEN** it writes nothing and says that the names differ
