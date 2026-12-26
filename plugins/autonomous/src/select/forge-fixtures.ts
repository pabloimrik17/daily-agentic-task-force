// A workspace of repositories on several forges, over fake `git`, `gh` and `twg` commands: the
// forges are the real ones, so a test sees which commands a step ran.

import { mkdirSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import type { Source } from "../config.ts";
import type { Exec, ExecResult } from "../exec.ts";
import { laggingLabel } from "../obsolescence/lagging.ts";
import { createForges, type Forges } from "../pull-request/forges.ts";
import { fakeForgeExecs, fakeTwg } from "../pull-request/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import { notMet, type StageEnv, type StagePrerequisites } from "../stages/stage.ts";
import { workTask } from "./test-fixtures.ts";
import type { WorkTask } from "./types.ts";

export const ORIGINS = {
    widgets: "git@github.com:acme/widgets.git",
    gadgets: "git@github.com:acme/gadgets.git",
    scratch: "git@bitbucket.org:acme/scratch.git",
    sketch: "https://bitbucket.org/acme/sketch.git",
    elsewhere: "https://git.example.com/acme/elsewhere.git",
};

export const ghFailed = (stderr: string, code = 1): ExecResult => ({
    ok: false,
    error: `gh failed: ${stderr}`,
    failure: { kind: "exit", code, stdout: "", stderr },
});

export const NOT_FOUND = ghFailed("HTTP 404: Not Found");
export const OFFLINE = ghFailed("error connecting to api.github.com");
export const EMPTY_LIST: ExecResult = { ok: true, stdout: "[]" };

export interface ForgeAnswers {
    gh?: (repository: string, args: string[]) => ExecResult; // by the name of its directory
    twg?: (args: string[]) => ExecResult; // every command but `--version`
    git?: Exec; // every command that does not read the remotes
}

const PAGE = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] };

const DRAFT = {
    state: "OPEN",
    mergeStateStatus: "CLEAN",
    isDraft: true,
    isMergeQueueEnabled: false,
    baseRefName: "main",
    commits: {
        nodes: [{ commit: { oid: "a".repeat(40), committedDate: "2026-01-05T10:00:00Z" } }],
    },
    timelineItems: { nodes: [] },
    reviewThreads: PAGE,
    reviews: PAGE,
};

/** GitHub with one open draft and no check, which fails for good once the draft is marked ready. */
export function lostOnceReady(): ForgeAnswers {
    const json = (value: unknown): ExecResult => ({ ok: true, stdout: JSON.stringify(value) });
    const url = "https://github.com/acme/widgets/pull/7";
    let marked = false;
    return {
        gh(_, args) {
            if (marked) {
                return ghFailed("HTTP 502: Bad Gateway");
            }
            if (args[0] === "pr") {
                marked = args[1] === "ready";
                return json([{ number: 7, url, title: "T", isCrossRepository: false }]);
            }
            return args[1] === "graphql"
                ? json({ data: { repository: { pullRequest: DRAFT } } })
                : json({ total_count: 0, check_runs: [], check_suites: [] });
        },
    };
}

export interface ForgeWorkspace {
    root: string;
    path: (repository: string) => string;
    remove: () => Promise<void>;
    // New forges, as each run of the pipeline has, with the commands they run.
    forges: (answers?: ForgeAnswers) => { forges: Forges; gh: string[]; twg: string[] };
}

export const NO_ORIGIN = "no origin";

/**
 * One directory per repository, each with an OpenSpec root. Its origin is a URL, `NO_ORIGIN` for a
 * repository whose one remote has another name, or `null` for remotes that Git cannot read.
 */
export function forgeWorkspace(
    origins: Readonly<Record<string, string | null>> = ORIGINS,
): ForgeWorkspace {
    const root = mkdtempSync(join(tmpdir(), "forge-root-"));
    const path = (repository: string) => join(root, repository);
    const readable: Record<string, string> = {};
    for (const [name, url] of Object.entries(origins)) {
        mkdirSync(join(path(name), ".git"), { recursive: true });
        mkdirSync(join(path(name), "openspec"));
        if (url !== null) {
            readable[path(name)] = url;
        }
    }
    const forges = (answers: ForgeAnswers = {}) => {
        const gh: string[] = [];
        const twg: string[] = [];
        const empty = { defaultBranch: "main", pullRequests: [] };
        const bitbucket = fakeTwg({ "acme/scratch": empty, "acme/sketch": empty }).twg();
        const execs = fakeForgeExecs({
            origins: readable,
            git: answers.git ?? (() => Promise.resolve({ ok: true, stdout: "" })),
            gh: (directory) => (args) => {
                if (args[0] === "--version") {
                    return Promise.resolve({ ok: true, stdout: "gh version 2.99.0 (2026-12-01)" });
                }
                const repository = basename(directory);
                gh.push(`${repository}: ${args.slice(0, 2).join(" ")}`);
                return Promise.resolve(answers.gh?.(repository, args) ?? EMPTY_LIST);
            },
            twg: () => (args) => {
                if (args[0] === "--version") {
                    return bitbucket(args);
                }
                const repository = args[args.indexOf("--repo") + 1];
                twg.push(`${repository}: ${args.slice(1, 3).join(" ")}`);
                return answers.twg === undefined
                    ? bitbucket(args)
                    : Promise.resolve(answers.twg(args));
            },
        });
        const git: Exec = (args) => {
            const [, directory = "", command] = args;
            return command === "remote" && readable[directory] === NO_ORIGIN
                ? Promise.resolve({ ok: true, stdout: "upstream\n" })
                : execs.git(args);
        };
        return { forges: createForges({ ...execs, git }), gh, twg };
    };
    return { root, path, remove: () => rm(root, { recursive: true, force: true }), forges };
}

/** `base` on `forges`, with task contexts that no test reads. */
export function onForges(base: RunContext, forges: Forges): RunContext {
    const reader = (source: Source) => ({
        source,
        read: () => Promise.resolve({ ok: false as const, error: "unused" }),
    });
    const context = () => ({
        beads: reader("beads"),
        github: reader("github"),
        linear: reader("linear"),
    });
    return {
        ...base,
        io: { ...base.io, context, forges, pullRequests: forges.pullRequests },
    };
}

/** A Beads task whose label names its repository. */
export function taskIn(
    repository: string,
    id: string,
    labels: string[] = ["personal", "grill-me"],
    overrides: Partial<WorkTask> = {},
): WorkTask {
    return workTask("beads", id, [...labels, repository], overrides);
}

/** The prerequisites of a grill without its skills: what they read of Git and of the forge. */
export async function readsForge(env: StageEnv): Promise<StagePrerequisites> {
    const read = await laggingLabel(env, "grill-me");
    return read.ok ? { ok: true, context: {} } : notMet(read);
}
