# Spec Delta

## MODIFIED Requirements

### Requirement: A lagging stage label

A task in `grill-me` or `proposal` SHALL have a lagging stage label when its branch, or the uncommitted changes of its workspace, change a file that is not a glossary, an ADR or an OpenSpec file, or when a pull request from its branch is ready for review or merged. Commits on its branch count from where it leaves its base branch.

#### Scenario: Code committed

- **WHEN** a task in `proposal` has a commit on its branch that changes `src/index.ts`
- **THEN** its stage label lags

#### Scenario: Code left uncommitted

- **WHEN** the workspace of a task in `proposal` has an uncommitted change to `src/index.ts`
- **THEN** its stage label lags

#### Scenario: Grill documentation only

- **WHEN** a task in `grill-me` has commits that change only `GLOSSARY.md` and `docs/adr/0014-x.md`, and a draft pull request
- **THEN** its stage label does not lag

#### Scenario: Partial proposal

- **WHEN** a task in `proposal` has commits that change only files under `openspec/changes/`
- **THEN** its stage label does not lag

#### Scenario: Pull request ready for review

- **WHEN** a pull request from the branch of a task in `grill-me` is ready for review
- **THEN** its stage label lags

#### Scenario: No branch

- **WHEN** a task in `proposal` has no branch and no workspace
- **THEN** its stage label does not lag

#### Scenario: Draft pull request into another branch

- **WHEN** the default branch is `main`, `develop` holds code that `main` lacks, and the branch of a task in `proposal` has a draft pull request into `develop` and one commit that changes only `docs/adr/0014-x.md`
- **THEN** its stage label does not lag
