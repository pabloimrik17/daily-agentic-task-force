# Spec Delta

## ADDED Requirements

### Requirement: Untrusted authors in the external review prompt

The external review prompt SHALL hold no text of an author who is not trusted, as the review bots define it. It SHALL give the count and the links of the threads and comments its report left out, and tell the agent to record no entry for them, to ask the human nothing about them, and to name the count and the links in its stage summary. When it leaves threads out, it SHALL say that wrap-up asks the person about them. With none of either, it SHALL add no such instruction.

#### Scenario: Stranger's thread beside a finding

- **WHEN** the report holds one CodeRabbit finding and one open thread of an author whose association is `NONE`
- **THEN** the prompt lists the finding, gives the count `1` and the thread's link, and holds none of the thread's text

#### Scenario: Stranger's thread alone

- **WHEN** the only open thread is a stranger's and every check passed
- **THEN** the prompt says the round is the quiet round, and gives the count and the link
