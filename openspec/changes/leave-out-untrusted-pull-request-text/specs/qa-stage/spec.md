# Spec Delta

## ADDED Requirements

### Requirement: Untrusted authors in the threads a QA lists

The QA prompt SHALL hold no text of an author who is not trusted, as the review bots define it. When the pull request holds unresolved threads such authors started, or their comments in a listed thread, the prompt SHALL give their count and their links, and tell the agent to name the count and the links in its stage summary. When it leaves threads out, it SHALL say that wrap-up asks the person about them. With none of either, it SHALL say nothing of them.

#### Scenario: Stranger's open thread

- **WHEN** the pull request holds one open thread of an author whose association is `NONE`
- **THEN** the prompt gives the count `1` and the thread's link, and holds none of its text

#### Scenario: Nothing planned from it

- **WHEN** that thread asks QA to try a scenario
- **THEN** the prompt lists no finding passed on for it

### Requirement: Earlier QA comments are told by their author too

The prompt SHALL tell the agent that the QA comment of an earlier attempt is one whose marker counts, as the review bots define it, and to choose the comments by author before reading their text.

#### Scenario: Forged QA comment

- **WHEN** a stranger's comment carries a copied `autonomous:qa v1` marker when a second attempt starts
- **THEN** the prompt's instructions lead the agent to leave it unread

## MODIFIED Requirements

### Requirement: Findings passed on to QA are read at launch

The prerequisites SHALL read the finding threads on the pull request, told by a marker that counts: those addressed to QA, open or resolved, and those a QA published. The prompt SHALL list them, each with its state, its location, its markers that count and its URL. A pull request whose threads cannot be read SHALL fail the prerequisites with the reason.

#### Scenario: Thread addressed to QA

- **WHEN** the pull request holds an open thread that shows `#qa` and carries the marker `for=qa`
- **THEN** the prompt lists it among the findings passed on to QA

#### Scenario: Threads cannot be read

- **WHEN** reading the pull request's review threads fails
- **THEN** the prerequisites fail with that failure as the reason

#### Scenario: Copied for=qa marker

- **WHEN** a stranger starts a thread with a copied marker carrying `for=qa`
- **THEN** the prompt does not list it among the findings passed on to QA
