# Answers of `twg` for the Bitbucket adapter

No `twg` was available, so nothing here was recorded. The field names inside the resources follow Bitbucket's REST schema, and the envelope follows the public description of `twg`'s JSON output. A fixture is **recorded** (taken from a real run), **described** (copied from what `twg help describe` gives) or **synthetic** (written by hand).

| Fixture                          | Kind      |
| -------------------------------- | --------- |
| `repo-get.json`                  | synthetic |
| `pr-query-empty.json`            | synthetic |
| `pr-query-open-draft.json`       | synthetic |
| `pr-query-merged.json`           | synthetic |
| `pr-query-declined.json`         | synthetic |
| `pr-query-superseded.json`       | synthetic |
| `pr-query-fork-and-similar.json` | synthetic |
| `pr-query-page-1.json`           | synthetic |
| `pr-query-page-2.json`           | synthetic |
| `pr-query-partial-empty.json`    | synthetic |
| `pr-get-draft.json`              | synthetic |
| `pr-create.json`                 | synthetic |
| `comments.json`                  | synthetic |
| `comments-cut.json`              | synthetic |
| `error-auth-required.json`       | synthetic |
| `error-not-found.json`           | synthetic |
| `error-server.json`              | synthetic |
| `error-rate-limit.json`          | synthetic |
| `version.txt`                    | synthetic |

## Facts still assumed

- `--state OPEN` lists drafts.
- A missing `next` with a matching `size` marks the last page.
- Whether `pull-requests create` adds the repository's default reviewers. Bitbucket's documentation says that it adds them to every new pull request, and no flag of `twg` to avoid it is known. `pr-create.json` has none.
- A listing is under `data.values`, with `page`, `pagelen`, `size` and `next` beside it.
- The largest `--limit` is 100.
- The text of `twg --version`.
- The envelope of a successful answer is `{ "ok": true, "data": ... }`.
- A partial answer has `"partial": true` beside `ok`.
- `pull-requests update` and `comment create` take the pull request as `--pull-request <id>`; `get` and `comment query` take it with no flag. Two public tools that call `twg` do it this way.
- `pull-requests query` with a workspace and a repository lists that repository, with no `--scope`, and only the state asked for.
- Every comment has `deleted`, and only one on a line of the diff has `inline`.
- `source.commit.hash` may be an abbreviated hash, as it is in these files.
- The codes and kinds of the errors, except `AUTH_REQUIRED`, and their HTTP status: as a number in `error.statusCode`, or in the message, as `HTTP 429` or `API error: 429`. The files here give it only in the message. The exit codes are not part of these files.

## Replacing a fixture with a recorded one

1. Run the command against a throwaway repository with `-o json --output-summary none`.
2. Replace every workspace and owner with `acme` or `someone`, every repository with `widgets`, `scratch` or `gadgets`, every account and display name with `someone`, every e-mail address with one at `example.com`, and the URLs to match. Remove avatar links and account identifiers.
3. Read every title, description and comment by hand: `fixtures.test.ts` cannot recognise a real name in free text.
4. Keep what the tests rely on (branch `feature/x-1`, ids, states), and change its kind in the table to recorded.
