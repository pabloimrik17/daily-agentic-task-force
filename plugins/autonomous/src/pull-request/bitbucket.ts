// The adapter of Bitbucket Cloud over `twg` (design D5 of choose-forge-per-repository). Every command
// names its workspace and its repository: `twg` never gets to take them from a checkout.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import type { Result } from "../result.ts";
import {
    array,
    boolean,
    choice,
    type Json,
    number,
    object,
    optional,
    ParseError,
    string,
} from "../validate.ts";
import { fromBitbucket, toBitbucket } from "./bitbucket-markers.ts";
import { twgError, wordsOf } from "./failures.ts";
import { type Answer, answerIn, type ForgeCalls } from "./forge-calls.ts";
import type { ForgeRepository } from "./forge.ts";
import { answeredBy, REVIEW_OPERATIONS } from "./operations.ts";
import type {
    CorePullRequests,
    ForgePullRequests,
    PullRequest,
    PullRequestLifecycle,
    PullRequestSummary,
} from "./port.ts";

const LIMIT = 100;

// Far more than one branch has: past it, the command does not go by `--page`.
const MAX_PAGES = 50;

// A pull request only moves from OPEN to another state. Asked for in this order, one that moves
// during a lookup is found again, and never missed.
const STATES = ["OPEN", "MERGED", "DECLINED", "SUPERSEDED"] as const;

type BitbucketState = (typeof STATES)[number];

const LIFECYCLES: Record<BitbucketState, PullRequestLifecycle> = {
    OPEN: "OPEN",
    MERGED: "MERGED",
    DECLINED: "CLOSED",
    SUPERSEDED: "CLOSED",
};

// The data of an answer that is whole. One that says it is partial never counts, however much it
// holds.
function dataIn<T>(read: (data: Json) => Answer<T>): (stdout: string) => Answer<T> {
    const readable = answerIn((json) => {
        const answer = object(json, "output");
        if (answer.ok !== true) {
            throw new ParseError("output.ok must be true");
        }
        const data = object(answer.data, "output.data");
        return answer.partial || data.partial
            ? { ok: false, error: "the answer is partial" }
            : read(data);
    });
    return (stdout) => {
        const said = twgError(stdout);
        return said === null ? readable(stdout) : { ok: false, error: wordsOf(said), said };
    };
}

function valueIn<T>(read: (data: Json) => T): (stdout: string) => Answer<T> {
    return dataIn((data) => ({ ok: true, value: read(data) }));
}

const accepted = valueIn(() => {});

function child(parent: Json, key: string, path: string): Json {
    return object(parent[key], `${path}.${key}`);
}

function branchOf(end: Json, path: string): string {
    return string(child(end, "branch", path), "name", `${path}.branch`);
}

function readPullRequest(json: Json, path: string): PullRequest {
    const html = child(child(json, "links", path), "html", `${path}.links`);
    return {
        number: number(json, "id", path),
        url: string(html, "href", `${path}.links.html`),
        title: string(json, "title", path),
    };
}

function readSummary(data: Json): PullRequestSummary {
    const path = "output.data";
    const commit = child(child(data, "source", path), "commit", `${path}.source`);
    return {
        state: LIFECYCLES[choice(data, "state", path, STATES)],
        draft: boolean(data, "draft", path),
        base: branchOf(child(data, "destination", path), `${path}.destination`),
        head: string(commit, "hash", `${path}.source.commit`),
    };
}

interface Listing {
    entries: { json: Json; path: string }[];
    size: number | undefined; // how many there are in every page together
    pageLength: number | undefined;
    more: boolean; // it names a next page
}

function readListing(data: Json): Listing {
    const path = "output.data";
    return {
        entries: array(data.values, `${path}.values`).map((value, index) => {
            const entry = `${path}.values[${index}]`;
            return { json: object(value, entry), path: entry };
        }),
        size: optional(data, "size", path, number),
        pageLength: optional(data, "pagelen", path, number),
        more: data.next !== undefined && data.next !== null,
    };
}

interface Lookup {
    fullName: string; // workspace/repository
    branch: string;
    state: BitbucketState;
}

// Whatever `--source` matched: the branch's exact name, in the repository itself. The repository of a
// deleted fork is null.
function isOwn({ json, path }: Listing["entries"][number], { fullName, branch }: Lookup): boolean {
    const at = `${path}.source`;
    const source = child(json, "source", path);
    const from =
        source.repository === null
            ? null
            : string(child(source, "repository", at), "full_name", `${at}.repository`);
    return branchOf(source, at) === branch && from?.toLowerCase() === fullName.toLowerCase();
}

interface Page {
    ids: number[];
    own: PullRequest[];
    last: boolean;
}

// One page after those that gave the pull requests `seen`. Every sign that the pages do not add up to
// the whole listing has to fail here, while the answer is read, to be a failed read.
function readPage(lookup: Lookup, page: number, seen: ReadonlySet<number>) {
    return (data: Json): Answer<Page> => {
        const { entries, size, more } = readListing(data);
        const ids = entries.map(({ json, path }) => {
            choice(json, "state", path, [lookup.state]);
            return number(json, "id", path);
        });
        const own = entries
            .filter((entry) => isOwn(entry, lookup))
            .map(({ json, path }) => readPullRequest(json, path));
        const total = seen.size + ids.length;
        // With no size, a page that names no next one proves nothing: `twg` may leave the name out.
        const last = !more && (size === undefined ? ids.length === 0 : total >= size);
        const problems: [boolean, string][] = [
            [new Set([...seen, ...ids]).size < total, "repeats a pull request already listed"],
            [!last && ids.length === 0, `is empty after ${total} of ${size ?? "more"}`],
            [!last && page === MAX_PAGES, "is not the last one yet"],
        ];
        const problem = problems.find(([holds]) => holds)?.[1];
        return problem === undefined
            ? { ok: true, value: { ids, own, last } }
            : { ok: false, error: `the listing cannot be read whole: page ${page} ${problem}` };
    };
}

// A page of comments cannot be asked for, so the one answer has to show that it is all of them.
function readComments(data: Json): Answer<string[]> {
    const { entries, size, pageLength, more } = readListing(data);
    const count = entries.length;
    const whole = !more && (size === undefined ? (pageLength ?? 0) > count : size === count);
    if (!whole) {
        const error = `the listing may be cut: it holds ${count} comments and no sign that they are all`;
        return { ok: false, error };
    }
    const general = entries
        .filter(({ json, path }) => !boolean(json, "deleted", path) && !json.inline)
        .map(({ json, path }) => ({
            id: number(json, "id", path),
            at: dateOf(json, path),
            text: string(child(json, "content", path), "raw", `${path}.content`),
        }))
        .toSorted((one, other) => one.at - other.at || one.id - other.id);
    return { ok: true, value: general.map(({ text }) => fromBitbucket(text)) };
}

function dateOf(json: Json, path: string): number {
    const at = Date.parse(string(json, "created_on", path));
    if (Number.isNaN(at)) {
        throw new ParseError(`${path}.created_on must be a date`);
    }
    return at;
}

// Runs `use` on a private file that holds the comment `file` as Bitbucket has to store it.
async function translated(
    file: string,
    use: (translation: string) => Promise<Result<void>>,
): Promise<Result<void>> {
    let directory: string | undefined;
    try {
        const text = toBitbucket(await readFile(file, "utf8"));
        directory = await mkdtemp(join(tmpdir(), "autonomous-comment-"));
        const translation = join(directory, "comment.md");
        await writeFile(translation, text, { mode: 0o600 });
        return await use(translation);
    } catch (error) {
        return { ok: false, error: `cannot prepare the comment: ${(error as Error).message}` };
    } finally {
        if (directory !== undefined) {
            // What is left behind changes nothing of what was posted.
            await rm(directory, { recursive: true, force: true }).catch(() => {});
        }
    }
}

const unsupported = answeredBy(REVIEW_OPERATIONS, (name) =>
    Promise.resolve({
        ok: false,
        error: `the operation \`${name}\` is not supported on Bitbucket yet`,
    }),
);

interface Place {
    directory: string; // where a relative path starts: `twg` runs elsewhere
    repository: ForgeRepository;
}

export function bitbucketPullRequests(
    { read, run }: ForgeCalls,
    { directory, repository }: Place,
): ForgePullRequests {
    const { owner, name } = repository;
    const label = (command: string) => `twg bitbucket ${command}`;
    const about = (command: string, ...flags: string[]) => {
        const named = ["bitbucket", ...command.split(" "), ...flags];
        const json = ["-o", "json", "--output-summary", "none"];
        return [...named, "--workspace", owner, "--repo", name, ...json];
    };
    const path = (file: string) => resolve(directory, file);

    const newest = async (
        branch: string,
        state: BitbucketState,
    ): Promise<Result<PullRequest | null>> => {
        const lookup = { fullName: `${owner}/${name}`, branch, state };
        const query = "pull-requests query";
        const seen = new Set<number>();
        const own: PullRequest[] = [];
        for (let page = 1; ; page++) {
            const flags = ["--source", branch, "--state", state, "--limit", String(LIMIT)];
            const listed = await read(
                label(`${query} --source ${branch} --state ${state}`),
                about(query, ...flags, "--page", String(page)),
                dataIn(readPage(lookup, page, seen)),
            );
            if (!listed.ok) {
                return listed;
            }
            listed.value.ids.forEach((id) => seen.add(id));
            own.push(...listed.value.own);
            if (listed.value.last) {
                const [first = null] = own.toSorted((one, other) => other.number - one.number);
                return { ok: true, value: first };
            }
        }
    };

    const update = (pullNumber: number, ...flags: string[]) => {
        const command = "pull-requests update";
        const args = about(command, "--pull-request", String(pullNumber), ...flags);
        return run(label(`${command} ${pullNumber}`), args, accepted);
    };

    const core: CorePullRequests = {
        defaultBranch: () =>
            read(
                label("repo get"),
                about("repo get"),
                valueIn((data) =>
                    string(
                        child(data, "mainbranch", "output.data"),
                        "name",
                        "output.data.mainbranch",
                    ),
                ),
            ),
        find: (branch) => newest(branch, "OPEN"),
        async findAny(branch) {
            let found: (PullRequest & { state: PullRequestLifecycle }) | null = null;
            for (const state of STATES) {
                const listed = await newest(branch, state);
                if (!listed.ok) {
                    return listed;
                }
                // The same one again has moved since, and its later state counts.
                if (listed.value !== null && listed.value.number >= (found?.number ?? 0)) {
                    found = { ...listed.value, state: LIFECYCLES[state] };
                }
            }
            return { ok: true, value: found };
        },
        summary(pullNumber) {
            const command = `pull-requests get ${pullNumber}`;
            return read(label(command), about(command), valueIn(readSummary));
        },
        open({ base, branch, title, bodyFile }) {
            const command = "pull-requests create";
            const ends = ["--draft", "--source", branch, "--dest", base];
            const content = ["--title", title, "--description-file", path(bodyFile)];
            return run(
                label(`${command} --source ${branch}`),
                about(command, ...ends, ...content),
                valueIn((data) => readPullRequest(data, "output.data")),
            );
        },
        edit(pullNumber, { title, bodyFile }) {
            const titled = title === undefined ? [] : ["--title", title];
            return update(pullNumber, ...titled, "--description-file", path(bodyFile));
        },
        ready: (pullNumber) => update(pullNumber, "--ready"),
        comment(pullNumber, file) {
            const command = "pull-requests comment create";
            const target = ["--pull-request", String(pullNumber), "--text-file"];
            return translated(path(file), (translation) =>
                run(
                    label(`${command} ${pullNumber}`),
                    about(command, ...target, translation),
                    accepted,
                ),
            );
        },
        comments(pullNumber) {
            const command = `pull-requests comment query ${pullNumber}`;
            const args = about(command, "--limit", String(LIMIT));
            return read(label(command), args, dataIn(readComments));
        },
    };
    return { ...core, ...unsupported };
}
