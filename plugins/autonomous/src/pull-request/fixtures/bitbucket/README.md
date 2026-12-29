# Answers of `twg` for the Bitbucket adapter

The shapes were seen in `twg` 1.6.2, on reads of public repositories. Every value is invented, and the keys that the adapter does not read are left out, all but a few. A fixture is **seen** (the shape of a real answer), **derived** (a seen shape with something in it that was not seen) or **synthetic** (nobody has seen such an answer).

| Fixture                          | Kind      |
| -------------------------------- | --------- |
| `repo-get.json`                  | seen      |
| `pr-query-empty.json`            | seen      |
| `pr-query-open-draft.json`       | seen      |
| `pr-query-merged.json`           | seen      |
| `pr-query-declined.json`         | seen      |
| `pr-query-fork-and-similar.json` | derived   |
| `pr-query-page-1.json`           | seen      |
| `pr-query-page-2.json`           | seen      |
| `pr-query-superseded.json`       | derived   |
| `pr-query-partial-empty.json`    | derived   |
| `pr-get-draft.json`              | seen      |
| `pr-get-comments.json`           | seen      |
| `pr-create.json`                 | synthetic |
| `error-not-found.json`           | seen      |
| `error-rate-limit.json`          | derived   |
| `error-server.json`              | derived   |
| `error-auth-required.json`       | synthetic |
| `version.txt`                    | seen      |

## What was seen

- A success prints the resource itself: no envelope, no `ok` and no `data`. Only a failure has `"ok": false`, with its `error`.
- `pull-requests query` with `--page` prints `values`, `page`, `pagelen`, `size` and `hasNextPage`, and no `next`. A `--limit` above 50 is lowered to 50 without a word. A page past the last one has an empty `values`, the same `size` and exit code 0.
- Without `--page` it prints a bare list, with no sign of what it leaves out.
- The repository and the commit of a source are both `null` when the repository is gone.
- A commit hash has 12 characters.
- `pull-requests get` prints the pull request with `comment_count`, and `_comments` is empty, whatever the count, without `--comments`.
- With `--comments`, `_comments` is every comment, oldest first: those on a line of the diff, which alone have `inline`, and the deleted ones, whose text is empty. `comment_count` counts those that are not deleted. Both held on every pull request tried, up to 225 comments.
- A section of `pull-requests get` that cannot be read is empty, and `_failures` names it; the exit code is 0 and nothing says partial. It was seen for the commits only.
- `pull-requests comment query` prints a bare list, cut at `--limit` with no sign of it, so the adapter does not use it.
- `twg --version` prints the three numbers alone.
- A failed command prints its error as JSON on stdout and exits with 1; the status of HTTP is `error.statusCode`. An unknown flag prints nothing on stdout, and an invalid value exits with 2.
- A partial answer has `"partial": true` beside its data, and exit code 3. It was seen only in commands that the adapter does not run.

## What is still assumed

- **What the three writes print** (`pull-requests create`, `update` and `comment create`) is unknown until the check of the writes has run. The fixture and the fake `twg` print the bare resource that was written, and that is a guess.
- Whether `pull-requests create` adds the repository's default reviewers. Bitbucket's documentation says that it adds them to every new pull request, and no flag of `twg` to avoid it is known.
- A pull request that is superseded: none was seen.
- A partial answer with exit code 0.
- What `_failures` says when the comments themselves cannot be read, and whether `comment_count` still counts them.
- Whether a pending comment is listed or counted.
- The answers to a missing login, a rate limit and an error of the server: their codes, status and exit codes.

## Replacing a fixture with a recorded one

1. Run the command against a throwaway repository with `-o json --output-summary none`.
2. Replace every workspace and owner with `acme` or `someone`, every repository with `widgets`, `scratch` or `gadgets`, every account and display name with `someone`, every e-mail address with one at `example.com`, and the URLs to match. Remove avatar links and account identifiers.
3. Read every title, description and comment by hand: `fixtures.test.ts` cannot recognise a real name in free text.
4. Keep what the tests rely on (branch `feature/x-1`, ids, states), and change its kind in the table to seen.
