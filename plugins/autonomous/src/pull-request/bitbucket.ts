// The adapter of Bitbucket Cloud over `twg` (design D5 of choose-forge-per-repository). Every command
// names its workspace and its repository: `twg` never gets to take them from a checkout.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import type { Result } from "../result.ts";
import {
    array,
    choice,
    isFieldTrue,
    number,
    object,
    optional,
    ParseError,
    string,
    type Json,
} from "../validate.ts";
import { fromBitbucket, toBitbucket } from "./bitbucket-markers.ts";
import { twgError, wordsOf } from "./failures.ts";
import { answerIn, nothing, type Answer, type ForgeCalls } from "./forge-calls.ts";
import type { ForgeRepository } from "./forge.ts";
import { answeredBy, REVIEW_OPERATIONS } from "./operations.ts";
import type {
    CorePullRequests,
    ForgePullRequests,
    PullRequest,
    PullRequestLifecycle,
    PullRequestSummary,
} from "./port.ts";

// `twg` lowers it to 50, without a word.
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

const isPartial = (printed: string): boolean => {
    try {
        const { partial } = JSON.parse(printed) as { partial?: unknown };
        return Boolean(partial);
    } catch {
        return false;
    }
};

// What keeps an answer from counting, whatever else it holds and whatever its exit code: that it
// refuses, or that it is partial.
const refusalIn = (printed: string): (Answer<never> & { ok: false }) | null => {
    const said = twgError(printed);
    if (said !== null) {
        return { ok: false, error: wordsOf(said), said };
    }
    return isPartial(printed) ? { ok: false, error: "the answer is partial" } : null;
};

// A success prints the resource itself, with nothing around it that says so.
const dataIn = <T>(read: (data: Json) => Answer<T>): ((stdout: string) => Answer<T>) => {
    const readable = answerIn((json) => read(object(json, "output")));
    return (stdout) => refusalIn(stdout) ?? readable(stdout);
};

const valueIn = <T>(read: (data: Json) => T): ((stdout: string) => Answer<T>) =>
    dataIn((data) => ({ ok: true, value: read(data) }));

// What a write prints is not known yet, so its shape alone never tells one that was done as failed.
const accepted = (stdout: string): Answer<void> => refusalIn(stdout) ?? nothing();

const child = (parent: Json, key: string, path: string): Json =>
    object(parent[key], `${path}.${key}`);

const branchOf = (end: Json, path: string): string =>
    string(child(end, "branch", path), "name", `${path}.branch`);

const readPullRequest = (json: Json, path: string): PullRequest => {
    const html = child(child(json, "links", path), "html", `${path}.links`);
    return {
        number: number(json, "id", path),
        url: string(html, "href", `${path}.links.html`),
        title: string(json, "title", path),
    };
};

const readSummary = (data: Json): PullRequestSummary => {
    const path = "output";
    // Null, as its repository, once that repository is gone.
    const commit = child(child(data, "source", path), "commit", `${path}.source`);
    return {
        state: LIFECYCLES[choice(data, "state", path, STATES)],
        draft: isFieldTrue(data, "draft", path),
        base: branchOf(child(data, "destination", path), `${path}.destination`),
        head: string(commit, "hash", `${path}.source.commit`),
    };
};

interface Entry {
    json: Json;
    path: string;
}

const entriesIn = (data: Json, key: string): Entry[] =>
    array(data[key], `output.${key}`).map((value, index) => {
        const path = `output.${key}[${index}]`;
        return { json: object(value, path), path };
    });

interface Listing {
    entries: Entry[];
    size: number | undefined; // how many there are in every page together
    more: boolean; // it says that a page follows
}

const readListing = (data: Json): Listing => {
    const path = "output";
    return {
        entries: entriesIn(data, "values"),
        size: optional(data, "size", path, number),
        more: optional(data, "hasNextPage", path, isFieldTrue) === true,
    };
};

interface Lookup {
    fullName: string; // workspace/repository
    branch: string;
    state: BitbucketState;
}

// Whatever `--source` matched: the branch's exact name, in the repository itself. The repository of a
// deleted fork is null, and so is its commit.
const isOwn = ({ json, path }: Entry, { fullName, branch }: Lookup): boolean => {
    const at = `${path}.source`;
    const source = child(json, "source", path);
    const from =
        source.repository === null
            ? null
            : string(child(source, "repository", at), "full_name", `${at}.repository`);
    return branchOf(source, at) === branch && from?.toLowerCase() === fullName.toLowerCase();
};

interface Page {
    ids: number[];
    own: PullRequest[];
    last: boolean;
}

// One page after those that gave the pull requests `seen`. Every sign that the pages do not add up to
// the whole listing has to fail here, while the answer is read, to be a failed read.
const readPage =
    (lookup: Lookup, page: number, seen: ReadonlySet<number>) =>
    (data: Json): Answer<Page> => {
        const { entries, size, more } = readListing(data);
        const ids = entries.map(({ json, path }) => {
            choice(json, "state", path, [lookup.state]);
            return number(json, "id", path);
        });
        const own = entries
            .filter((entry) => isOwn(entry, lookup))
            .map(({ json, path }) => readPullRequest(json, path));
        const total = seen.size + ids.length;
        // With no size, a page that tells of no next one proves nothing: `twg` may leave that out.
        const isLast = !more && (size === undefined ? ids.length === 0 : total >= size);
        const distinct = new Set([...seen, ...ids]);
        const problems: [boolean, string][] = [
            [distinct.size < total, "repeats a pull request already listed"],
            [!isLast && ids.length === 0, `is empty after ${total} of ${size ?? "more"}`],
            [!isLast && page === MAX_PAGES, "is not the last one yet"],
        ];
        const problem = problems.find(([holds]) => holds)?.[1];
        return problem === undefined
            ? { ok: true, value: { ids, own, last: isLast } }
            : { ok: false, error: `the listing cannot be read whole: page ${page} ${problem}` };
    };

const dateOf = (json: Json, path: string): number => {
    const at = Date.parse(string(json, "created_on", path));
    if (Number.isNaN(at)) {
        throw new ParseError(`${path}.created_on must be a date`);
    }
    return at;
};

// Anything there but an empty list counts as a failure.
const hasFailedSection = ({ _failures = [] }: Json): boolean =>
    !Array.isArray(_failures) || _failures.length > 0;

// Why the comments of a pull request may not be all of them, or null. The count leaves out the
// deleted ones, which are in the list. A section that could not be read is empty, and nothing but
// `_failures` tells; which section that is cannot be told for sure, so an empty list never counts then.
const commentsProblem = (data: Json, listed: number, kept: number): string | null => {
    const count = number(data, "comment_count", "output");
    if (kept !== count) {
        return `it lists ${kept} and counts ${count}`;
    }
    return listed === 0 && hasFailedSection(data) ? "a section of the answer failed" : null;
};

const readComments = (data: Json): Answer<string[]> => {
    const entries = entriesIn(data, "_comments");
    const kept = entries.filter(({ json, path }) => !isFieldTrue(json, "deleted", path));
    const problem = commentsProblem(data, entries.length, kept.length);
    if (problem !== null) {
        return { ok: false, error: `the comments cannot be read whole: ${problem}` };
    }
    const general = kept
        .filter(({ json }) => !json.inline)
        .map(({ json, path }) => ({
            id: number(json, "id", path),
            at: dateOf(json, path),
            text: string(child(json, "content", path), "raw", `${path}.content`),
        }))
        .toSorted((one, other) => one.at - other.at || one.id - other.id);
    return { ok: true, value: general.map(({ text }) => fromBitbucket(text)) };
};

// Runs `use` on a private file that holds the comment `file` as Bitbucket has to store it.
const translated = async (
    file: string,
    use: (translation: string) => Promise<Result<void>>,
): Promise<Result<void>> => {
    let directory: string | undefined;
    try {
        const text = toBitbucket(await readFile(file, "utf8"));
        directory = await mkdtemp(nodePath.join(tmpdir(), "autonomous-comment-"));
        const translation = nodePath.join(directory, "comment.md");
        await writeFile(translation, text, { mode: 0o600 });
        return await use(translation);
    } catch (error) {
        return { ok: false, error: `cannot prepare the comment: ${(error as Error).message}` };
    } finally {
        if (directory !== undefined) {
            try {
                await rm(directory, { recursive: true, force: true });
            } catch {
                // What is left behind changes nothing of what was posted.
            }
        }
    }
};

const unsupported = answeredBy(REVIEW_OPERATIONS, (name) => ({
    ok: false,
    error: `the operation \`${name}\` is not supported on Bitbucket yet`,
}));

interface Place {
    directory: string; // where a relative path starts: `twg` runs elsewhere
    repository: ForgeRepository;
}

const label = (command: string): string => `twg bitbucket ${command}`;

export const bitbucketPullRequests = (
    { read, run }: ForgeCalls,
    { directory, repository }: Place,
): ForgePullRequests => {
    const { owner, name } = repository;
    const about = (command: string, ...flags: string[]): string[] => {
        const named = ["bitbucket", ...command.split(" "), ...flags];
        const json = ["-o", "json", "--output-summary", "none"];
        return [...named, "--workspace", owner, "--repo", name, ...json];
    };
    const path = (file: string): string => nodePath.resolve(directory, file);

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
            for (const id of listed.value.ids) {
                seen.add(id);
            }
            own.push(...listed.value.own);
            if (listed.value.last) {
                const [first = null] = own.toSorted((one, other) => other.number - one.number);
                return { ok: true, value: first };
            }
        }
    };

    const update = async (pullNumber: number, ...flags: string[]): Promise<Result<void>> => {
        const command = "pull-requests update";
        const args = about(command, "--pull-request", String(pullNumber), ...flags);
        return run(label(`${command} ${pullNumber}`), args, accepted);
    };

    const core: CorePullRequests = {
        defaultBranch: async () =>
            read(
                label("repo get"),
                about("repo get"),
                valueIn((data) =>
                    string(child(data, "mainbranch", "output"), "name", "output.mainbranch"),
                ),
            ),
        find: async (branch) => newest(branch, "OPEN"),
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
        async summary(pullNumber) {
            const command = `pull-requests get ${pullNumber}`;
            return read(label(command), about(command), valueIn(readSummary));
        },
        async open({ base, branch, title, bodyFile }) {
            const command = "pull-requests create";
            const ends = ["--draft", "--source", branch, "--dest", base];
            const content = ["--title", title, "--description-file", path(bodyFile)];
            return run(
                label(`${command} --source ${branch}`),
                about(command, ...ends, ...content),
                valueIn((data) => readPullRequest(data, "output")),
            );
        },
        async edit(pullNumber, { title, bodyFile }) {
            const titled = title === undefined ? [] : ["--title", title];
            return update(pullNumber, ...titled, "--description-file", path(bodyFile));
        },
        ready: async (pullNumber) => update(pullNumber, "--ready"),
        async comment(pullNumber, file) {
            const command = "pull-requests comment create";
            const target = ["--pull-request", String(pullNumber), "--text-file"];
            return translated(path(file), async (translation) =>
                run(
                    label(`${command} ${pullNumber}`),
                    about(command, ...target, translation),
                    accepted,
                ),
            );
        },
        async comments(pullNumber) {
            const command = `pull-requests get ${pullNumber}`;
            return read(label(command), about(command, "--comments"), dataIn(readComments));
        },
    };
    return { ...core, ...unsupported };
};
