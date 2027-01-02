// The `gh` reads a prompt gives its agent for a pull request's comments. Each chooses a comment by its
// author before it prints any text, so a stranger's never enters the session (design D6; spec
// qa-stage, "Earlier QA comments are told by their author too").

import { TRUSTED_ASSOCIATIONS } from "../trust.ts";

const codes = (values: readonly string[]): string =>
    values.map((value) => `\`${value}\``).join(", ");

export const TRUSTED_NAMES = `${codes(TRUSTED_ASSOCIATIONS.slice(0, -1))} or ${codes(TRUSTED_ASSOCIATIONS.slice(-1))}`;

export const botNames = codes;

const FIELDS = "url publishedAt authorAssociation viewerDidAuthor author { __typename login } body";

// An empty list stays a valid program, as `IN()` would not.
const among = (field: string, values: readonly string[]): string =>
    `${field} as $value | ${JSON.stringify(values)} | any(.[]; . == $value)`;

// The rule of `botOf` (review-bots/identify.ts): GraphQL names a bot without its `[bot]`, as it names a
// user account of the same login, and only the type tells them apart.
const BOT_NAMES =
    '(.author.login // "") as $login | (if .author.__typename == "Bot" then $login + "[bot]" else $login end) as $name';

const authorDefs = (bots: readonly string[]): string[] => [
    `def bot: ${BOT_NAMES} | ${JSON.stringify(bots)} | any(.[]; . == $name or . == $login);`,
    `def trusted: ${among(".authorAssociation", TRUSTED_ASSOCIATIONS)};`,
];

// A marker as a stage writes it: alone on its line, with a real attempt id. A comment that only
// mentions a marker is its author's, and is shown.
const ATTEMPT = "[a-z]+:[^ :=]+:[a-z-]+:[0-9]+";
const MARKER_LINE = String.raw`(^|\n)<!-- autonomous:(logbook ${ATTEMPT}|[a-z]+ v1 attempt=${ATTEMPT}( [a-z]+=[^ =]+)+) -->\r?(\n|$)`;

type Connection = "comments" | "reviews" | "reviewThreads";

// `gh`'s placeholders and GraphQL's own variables: plain strings, not template literals.
const REPOSITORY = "-F owner='{owner}' -F repo='{repo}'";
const QUERY_HEAD =
    "query($owner: String!, $repo: String!, $number: Int!, $endCursor: String) { repository(owner: $owner, name: $repo) { pullRequest(number: $number) { ";

const ghRead = (number: number, connection: Connection, nodes: string, filter: string): string =>
    `gh api graphql --paginate ${REPOSITORY} -F number=${number} -f query='${QUERY_HEAD}${connection}(first: 100, after: $endCursor) { pageInfo { hasNextPage endCursor } nodes { ${nodes} } } } } }' --jq "$read"'.data.repository.pullRequest.${connection}.nodes[] | ${filter}'`;

const script = (defs: readonly string[], reads: readonly string[]): string[] => [
    "```bash",
    `read='${defs.join(" ")}'`,
    ...reads,
    "```",
];

// The conversation's comments, the reviews' own text and the review threads. A review bot's comment
// and a stage's own are not printed at all; of one left out, only the link and the time.
export const humanRoundReads = (number: number, bots: readonly string[]): string[] =>
    script(
        [
            ...authorDefs(bots),
            `def staged: (trusted or .viewerDidAuthor) and (.body | test("${MARKER_LINE}"));`,
            'def shown: select((bot or staged or .body == "" or .publishedAt == null) | not) | if trusted then {url, publishedAt, author: .author.login, body} else {url, publishedAt, leftOut: true} end;',
        ],
        [
            ghRead(number, "comments", FIELDS, "shown"),
            ghRead(number, "reviews", FIELDS, "shown"),
            ghRead(
                number,
                "reviewThreads",
                `id path line starter: comments(first: 1) { nodes { ${FIELDS} } } comments(last: 100) { nodes { ${FIELDS} } }`,
                "{thread: .id, path, line, stranger: (.starter.nodes[0] | (bot or trusted or staged) | not), comments: [.comments.nodes[] | shown]} | select(.comments != [])",
            ),
        ],
    );

export const qaCommentRead = (number: number, bots: readonly string[]): string[] =>
    script(authorDefs(bots), [
        ghRead(
            number,
            "comments",
            FIELDS,
            'select((bot | not) and (trusted or .viewerDidAuthor) and (.body | startswith("<!-- autonomous:qa v1 "))) | {url, publishedAt, body}',
        ),
    ]);
