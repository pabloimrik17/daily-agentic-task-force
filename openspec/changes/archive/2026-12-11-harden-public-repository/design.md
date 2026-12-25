# Design

## Context

See proposal.md for why. The facts this design rests on, read on 2026-12-11:

- `gh api .../actions/permissions`: `enabled: true`, `allowed_actions: all`, `sha_pinning_required: false`.
- `gh api .../actions/permissions/workflow`: `default_workflow_permissions: read`, `can_approve_pull_request_reviews: true`.
- `gh api .../code-scanning/default-setup`: `state: not-configured`.
- Ruleset "Protected branches" (id 24019887) and "Branch integrity" (id 24260799) already match the `repository-settings` spec.
- Every `uses:` in the workflows and in `.github/actions/osv-scan` is pinned to a full SHA, except the `$/` self-repository references. The composite `fallow-rs/fallow` action pins its own `actions/cache` and `github/codeql-action/upload-sarif` by SHA. `pullfrog/pullfrog`, `jdx/mise-action`, `oven-sh/setup-bun`, `actions/checkout`, `googleapis/release-please-action` and `github/codeql-action/upload-sarif` are JavaScript actions, so they reference no further action.
- zizmor 1.32.0 (the version `mise.toml` pins) reports `concurrency-limits` with `--persona=pedantic` for exactly the six workflows without a group, and not for `release-please.yml`. Its JSON output names the audit in `.ident`.
- GitHub keeps at most one running and one pending run per concurrency group. A new run cancels the pending one, even with `cancel-in-progress: false`.

## Goals / Non-Goals

**Goals:**

- Every setting this change touches is applied, read back and recorded by the agent through `gh api`, with no human step.
- Each setting is reversible with one API call.

**Non-Goals:**

- No change to the rulesets, the workflow token, or the "Allow GitHub Actions to create and approve pull requests" setting.
- No fix of CodeQL's first alerts in this pull request.
- No concurrency check in the pre-commit hook.

## Decisions

### D1. Concurrency keys (agent)

Every key starts with `${{ github.workflow }}`, because a concurrency group is shared by the whole repository and the workflow names are unique.

| Workflow                         | Group suffix                                                | `cancel-in-progress`                          |
| -------------------------------- | ----------------------------------------------------------- | --------------------------------------------- |
| `ci.yml`                         | `${{ github.event.pull_request.number \|\| github.sha }}` | `${{ github.event_name == 'pull_request' }}` |
| `fallow.yml`                     | `${{ github.event.pull_request.number }}`                  | `true`                                        |
| `renovate-config-validator.yml`  | `${{ github.event.pull_request.number }}`                  | `true`                                        |
| `cve-scan.yml`                   | `${{ github.run_id }}`                                     | `false`                                       |
| `workflow-audit.yml`             | `${{ github.run_id }}`                                     | `false`                                       |
| `pullfrog.yml`                   | `${{ github.run_id }}`                                     | `false`                                       |
| `release-please.yml` (unchanged) | `release-please-${{ github.ref }}`                         | `false`                                       |

Pushes to `main` are keyed per commit, so every commit keeps its `main` status, including the fallow dead-code gate that only push runs execute. A shared `main` key with `cancel-in-progress: false` would still cancel the pending run of a middle commit. `cve-scan.yml` says "nothing cancels it", and each Pullfrog dispatch carries its own prompt, so those and the daily audit report are keyed per run: the group exists, and it never holds two runs.

Alternatives: one key per ref for every workflow (drops pending runs on `main`); `inputs.name` for Pullfrog (its meaning is Pullfrog's, and two runs may share it).

`pullfrog.yml` is generated. Its `concurrency` block carries the same "Not part of the generated Pullfrog file" note as its mise steps, so a regeneration keeps it.

### D2. The `main` check enforces the groups with zizmor's pedantic audit (agent)

A step "🔍 Check workflow concurrency", after "🔍 Audit workflows" in the `main` job and with `if: ${{ !cancelled() }}`, runs:

```bash
zizmor --offline --persona=pedantic --no-exit-codes --format json . > "$RUNNER_TEMP/zizmor-pedantic.json"
jq -r '.[] | select(.ident == "concurrency-limits") | "::error file=\(.locations[0].symbolic.key.Local.verbatim_path | ltrimstr("./")),title=concurrency-limits::Workflow has no concurrency group"' "$RUNNER_TEMP/zizmor-pedantic.json"
jq -e '[.[] | select(.ident == "concurrency-limits")] | length == 0' "$RUNNER_TEMP/zizmor-pedantic.json" > /dev/null
```

It reuses the zizmor the job already installs, adds no dependency, and keeps `.github/zizmor.yml` at its defaults. The other pedantic findings are ignored. The definition did not ask for a gate; without one, the next new workflow could silently lack a group.

Alternatives: a vitest test that parses the workflows (needs a YAML parser the root does not declare); review only.

### D3. Order of the live changes (agent)

1. The file changes land and the pull request's checks run green with the settings as they are.
2. Read the before state of all five endpoints.
3. Turn on `sha_pinning_required`: `PUT repos/{owner}/{repo}/actions/permissions` with `enabled: true`, `allowed_actions: "all"` and `sha_pinning_required: true`. Re-run the pull request's `ci` and `fallow` runs, and dispatch `cve-scan.yml` and `workflow-audit.yml` on the branch. All must pass.
4. Turn on CodeQL: `PATCH repos/{owner}/{repo}/code-scanning/default-setup` with `state: "configured"`, `languages: ["javascript-typescript", "actions"]` and `query_suite: "default"`. Wait until its first analysis completes. CodeQL runs after SHA pinning, so its first run also proves the two settings work together.
5. Read the after state of all five endpoints and post the comment.

### D4. Before-and-after record (agent)

One pull request comment, "Repository settings: before and after", with one block per endpoint: `actions/permissions`, `actions/permissions/workflow`, `code-scanning/default-setup`, `rulesets/24019887` and `rulesets/24260799`. Each block shows the raw `gh api` JSON before and after, so unchanged settings show as identical. The comment also lists the number of open CodeQL alerts after the first analysis, by severity.

### D5. README and AGENTS.md (agent)

README gains a "Repository settings" part under "Working on this repository", after the Workflow audit text: the licence, CodeQL reporting only, GitHub refusing unpinned actions, and the two rulesets. Its Security tab sentences (near the Workflow audit's daily report and "Dismissing an alert") name CodeQL next to zizmor and osv-scanner where they list what reports there. `AGENTS.md` adds the concurrency check to its `main` check paragraph. No glossary term is added: "concurrency group" is GitHub's own term.

## Assumptions

- The `LICENSE` year is 2026, the year of the repository's first commit (2026-09-03).
- The holder is written exactly as `owner.name` in `.claude-plugin/marketplace.json`.
- CodeQL's first alerts are recorded in the comment, not fixed here. If any is high or critical, the implementer files one follow-up task for them.
- Per-run concurrency keys satisfy "every workflow declares a concurrency group": the definition asks for a group and forbids cancelling release and scheduled runs, and does not ask that every group limit runs.
- The pre-commit hook stays as it is; the concurrency check runs in CI only.
- CodeQL's first analysis found two high `js/incomplete-sanitization` alerts; the follow-up task is agentic-task-hrzl. It carries `personal` and no autonomy label: the labelling helper asked for the autonomy, and no human answers in an AFK attempt, so `/autonomous:run --apply` triage decides it (agent).

## Deviations during implementation

- The concurrency check strips the leading `./` from zizmor's `verbatim_path` (`| ltrimstr("./")`) before it writes the `::error file=` annotation (agent). Reason: zizmor reports paths as `./.github/workflows/<file>`, and an annotation's `file` is a path from the repository root.
- README names CodeQL in its new "Repository settings" part only, not in the "Dismissing an alert" sentence (agent). Reason: no existing Security tab sentence lists what reports there, and that sentence says the `main` check still fails on a dismissed finding, which is not true of CodeQL, which only reports.

## Risks / Trade-offs

- [GitHub's SHA-pinning enforcement may reject the `$/` self-repository reference in `ci.yml` and `cve-scan.yml`] → Step 3 proves it on the pull request before the change merges. If GitHub rejects it, turn the setting back off with the same `PUT` and `sha_pinning_required: false`, record the result in the comment, and stop as blocked.
- [CodeQL default setup may not run under `sha_pinning_required`] → Step 4 waits for its first analysis. If it fails, turn CodeQL off with `state: "not-configured"` and stop as blocked.
- [A zizmor bump renames or drops `concurrency-limits`, so the step passes with no finding] → The Renovate pull request that bumps zizmor runs the step. Its implementer checks that a scratch workflow without a group still fails it.
- [Per-commit keys on `main` let several push runs run at once] → Pushes to `main` are rare here; each run is independent.
- [CodeQL adds checks to every pull request] → They are not required, so they never block a merge.

## Migration Plan

Settings take effect when applied, before the merge. Rollback, one call each:

- `gh api -X PUT repos/{owner}/{repo}/actions/permissions -F enabled=true -f allowed_actions=all -F sha_pinning_required=false`
- `gh api -X PATCH repos/{owner}/{repo}/code-scanning/default-setup -f state=not-configured`

`release-please.yml` runs only on pushes to `main`, so its first run under SHA pinning comes after the merge.
