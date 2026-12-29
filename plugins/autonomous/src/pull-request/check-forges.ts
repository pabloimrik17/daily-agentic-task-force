// The forge check, run by hand on clones (design D10 of choose-forge-per-repository). It is no test
// file, so that neither the test run nor a hook reaches the network.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { AttemptId } from "../attempts/record.ts";
import { execCommand, type Exec } from "../exec.ts";
import { hasEntry, logbookMarker } from "../logbook/marker.ts";
import { READ_BACK_TRIES, readUntil, type Wait } from "../read-back.ts";
import type { Result } from "../result.ts";
import type { ForgeCause } from "./failures.ts";
import type { ForgeName, ForgeRepository } from "./forge.ts";
import { createForges, type Forges } from "./forges.ts";
import { hookedGit } from "./git-operations.ts";
import type { PullRequest, PullRequests } from "./port.ts";
import { withoutUserInfo } from "./redact.ts";

const USAGE =
    "usage: check-forges.ts [--writes <workspace>/<repository>] <directory> [<directory> ...]";

const FORGES: readonly ForgeName[] = ["github", "bitbucket"];

const FLAG_AND_VALUE = 2;

const WRONG_USAGE = 2;

const FIRST_ARGUMENT = 2; // after the runtime and the script

const HEADING = "Forge check";

// The machine is not set up for the forge, which says nothing of the adapter.
const NOT_RUN: ReadonlySet<ForgeCause> = new Set(["cli-missing", "cli-version", "login"]);

export interface CheckDependencies {
    forges: () => Forges; // a new one for each directory, so that no failure of another one shows
    git: Exec; // run with `-C <directory>`
    hooked: Exec; // the push runs the repository's hooks
    now: () => Date;
    wait?: Wait; // between the reads that follow a write
    stdout: (line: string) => void;
    stderr: (line: string) => void;
}

interface Request {
    directories: string[];
    writes: string | null; // the name of the throwaway repository
}

const invalidRequest = ({ directories, writes }: Request): string | null => {
    const unknown = directories.find((directory) => directory.startsWith("-"));
    const problems: [boolean, string][] = [
        [unknown !== undefined, `unknown or repeated flag: ${unknown}`],
        [writes !== null && !/^[^\s/]+\/[^\s/]+$/.test(writes), "--writes needs a full name"],
        [directories.length === 0, "no directory given"],
        [writes !== null && directories.length > 1, "--writes takes one directory"],
    ];
    return problems.find(([holds]) => holds)?.[1] ?? null;
};

const parse = (argv: readonly string[]): Result<Request> => {
    const at = argv.indexOf("--writes");
    const request: Request =
        at === -1
            ? { directories: [...argv], writes: null }
            : { directories: argv.toSpliced(at, FLAG_AND_VALUE), writes: argv[at + 1] ?? "" };
    const error = invalidRequest(request);
    return error === null ? { ok: true, value: request } : { ok: false, error };
};

type Verdict = { kind: "passed" } | { kind: "failed" } | { kind: "not run"; reason: string };

interface Checked {
    forge: ForgeName | null; // null: on no known forge
    verdict: Verdict;
}

class FailedStepError extends Error {
    override name = "FailedStepError";
}

type Step = <T>(name: string, act: () => Promise<Result<T>>) => Promise<T>;

const stepsTo =
    (print: (line: string) => void): Step =>
    async (name, act) => {
        const result = await act();
        if (!result.ok) {
            throw new FailedStepError(`${name}: ${result.error}`);
        }
        print(`  ok: ${name}`);
        return result.value;
    };

/** `read` once it holds what `isSettled` asks for; `missing` is the error when it never does. */
const readBack = async <T>(
    read: () => Promise<Result<T>>,
    isSettled: (value: T) => boolean,
    missing: string,
    wait?: Wait,
): Promise<Result<T>> => {
    const last = await readUntil(read, isSettled, wait);
    return !last.ok || isSettled(last.value)
        ? last
        : { ok: false, error: `${missing} (${READ_BACK_TRIES})` };
};

interface Site {
    directory: string;
    port: PullRequests;
    step: Step;
    stamp: string; // tells the names of this run from those of another
}

const checkReads = async ({ port, step, stamp }: Site): Promise<void> => {
    await step("read the default branch", async () => port.defaultBranch());
    await step("look up a branch that does not exist, in any state", async () => {
        // Git refuses a branch whose name ends so.
        const found = await port.findAny(`autonomous-forge-check-${stamp}.lock`);
        return found.ok && found.value !== null
            ? { ok: false, error: `it answers pull request #${found.value.number}` }
            : found;
    });
};

// What a failed check of the writes can leave behind.
interface Left {
    branch: string | null;
    pullRequest: PullRequest | null;
}

// What makes a revision name the tree of its commit.
const TREE_OF = "^{tree}";

const pushEmptyCommit = async (
    { git, hooked }: CheckDependencies,
    { directory, port, stamp }: Site,
    base: string,
    branch: string,
    left: Left,
): Promise<Result<void>> => {
    const tracking = `refs/remotes/origin/${base}`;
    const fetched = await port.fetchBase(`+refs/heads/${base}:${tracking}`);
    if (!fetched.ok) {
        return fetched;
    }
    // Neither the branch nor the files of the checkout change.
    const message = `chore: check the forge ${stamp}`;
    const commit = ["commit-tree", `${tracking}${TREE_OF}`, "-p", tracking, "-m", message];
    const made = await git(["-C", directory, ...commit]);
    if (!made.ok) {
        return { ok: false, error: made.error };
    }
    const refspec = `${made.stdout.trim()}:refs/heads/${branch}`;
    left.branch = branch;
    const pushed = await hooked(["-C", directory, "push", "origin", refspec]);
    return pushed.ok ? { ok: true, value: undefined } : { ok: false, error: pushed.error };
};

const checkWrites = async (
    dependencies: CheckDependencies,
    site: Site,
    files: string,
    left: Left,
): Promise<PullRequest> => {
    const { port, step, stamp } = site;
    const { wait } = dependencies;
    const branch = `autonomous-forge-check-${stamp}`;
    const attempt: AttemptId = `beads:forge-check-${stamp}:implement:1`;
    const title = `chore: check the forge ${stamp}`;
    const edited = `${title}, edited`;
    const [bodyFile, editedFile, commentFile] = [
        path.join(files, "body.md"),
        path.join(files, "edited.md"),
        path.join(files, "comment.md"),
    ];
    await writeFile(bodyFile, "Opened by the forge check.\n");
    await writeFile(editedFile, "Opened and edited by the forge check.\n");
    await writeFile(commentFile, `${logbookMarker(attempt)}\n### ${HEADING}\n\nA comment.\n`);

    const base = await step("read the default branch", async () => port.defaultBranch());
    await step("push a new branch with one empty commit", async () =>
        pushEmptyCommit(dependencies, site, base, branch, left),
    );
    const opened = await step("open a pull request", async () =>
        port.open({ base, branch, title, bodyFile }),
    );
    left.pullRequest = opened;
    const { number } = opened;
    const isOpened = (found: PullRequest | null): boolean => found?.number === number;
    const missed = `it does not answer pull request #${number}`;

    // Else a forge that ignored the draft would pass the last step.
    await step("read it as a draft", async () =>
        readBack(
            async () => port.summary(number),
            ({ draft }) => draft,
            "it is not a draft",
            wait,
        ),
    );
    await step("find it by its branch, the lookup of the open one", async () =>
        readBack(async () => port.find(branch), isOpened, missed, wait),
    );
    await step("find it by its branch, the lookup in any state", async () =>
        readBack(async () => port.findAny(branch), isOpened, missed, wait),
    );
    await step("edit the title and the description", async () =>
        port.edit(number, { title: edited, bodyFile: editedFile }),
    );
    await step("read the new title back", async () =>
        readBack(
            async () => port.find(branch),
            (found) => isOpened(found) && found?.title === edited,
            "the lookup of the open one does not give the new title",
            wait,
        ),
    );
    await step("comment with a marker", async () => port.comment(number, commentFile));
    await step("find the marker in the comments", async () =>
        readBack(
            async () => port.comments(number),
            (comments) => hasEntry(comments, attempt),
            "no comment starts with the marker",
            wait,
        ),
    );
    await step("mark it ready", async () => port.ready(number));
    await step("read it as ready", async () =>
        readBack(
            async () => port.summary(number),
            ({ draft }) => !draft,
            "it is still a draft",
            wait,
        ),
    );
    return opened;
};

const verdictOf = async (
    error: unknown,
    forges: Forges,
    site: Site,
    left: Left,
): Promise<Verdict> => {
    if (!(error instanceof FailedStepError)) {
        throw error;
    }
    const failure = await forges.failureOf(site.directory);
    // Once something may have been written, the check did run.
    return failure !== null && left.branch === null && NOT_RUN.has(failure.cause)
        ? { kind: "not run", reason: failure.reason }
        : { kind: "failed" };
};

const printLeft = ({ branch, pullRequest }: Left, print: (line: string) => void): void => {
    if (branch === null) {
        return;
    }

    const opened = pullRequest === null ? "" : ` and pull request ${pullRequest.url}`;
    print(`  what it may have left for you to close: branch ${branch}${opened}`);
};

const checkSite = async (
    dependencies: CheckDependencies,
    forges: Forges,
    site: Site,
    shouldWrite: boolean,
): Promise<Verdict> => {
    const left: Left = { branch: null, pullRequest: null };
    const print = dependencies.stdout;
    let files: string | undefined;
    try {
        if (!shouldWrite) {
            await checkReads(site);
            return { kind: "passed" };
        }
        files = await mkdtemp(path.join(tmpdir(), "autonomous-forge-check-"));
        const { url } = await checkWrites(dependencies, site, files, left);
        print(`  ${url}`);
        print(
            `  Look at its comment: it has to start with the heading "${HEADING}", with no text of the marker (autonomous:logbook) in sight.`,
        );
        print(`  The pull request and its branch ${left.branch} are left for you to close.`);
        return { kind: "passed" };
    } catch (error) {
        const verdict = await verdictOf(error, forges, site, left);
        const reason = verdict.kind === "not run" ? verdict.reason : (error as Error).message;
        print(`  ${verdict.kind}: ${reason}`);
        printLeft(left, print);
        return verdict;
    } finally {
        if (files !== undefined) {
            await rm(files, { recursive: true, force: true });
        }
    }
};

const nameOf = ({ owner, name }: ForgeRepository): string => `${owner}/${name}`;

const checkDirectory = async (
    dependencies: CheckDependencies,
    given: string,
    writes: string | null,
): Promise<Checked> => {
    const print = dependencies.stdout;
    const forges = dependencies.forges();
    const directory = path.resolve(given);
    const origin = await forges.resolve(directory);
    if (origin.kind !== "known") {
        print(given);
        print(`  failed: ${origin.kind === "unknown" ? origin.reason : origin.error}`);
        return { forge: null, verdict: { kind: "failed" } };
    }
    const { forge } = origin.repository;
    const name = nameOf(origin.repository);
    print(`${given} (${forges.traits(forge).label}, ${name})`);
    if (writes !== null && writes.toLowerCase() !== name.toLowerCase()) {
        print(`  failed: the names differ: --writes gives ${writes} and \`origin\` ${name}`);
        print("  nothing was written");
        return { forge, verdict: { kind: "failed" } };
    }
    const stamp = dependencies.now().toISOString().replaceAll(/\D/g, "");
    const port = forges.pullRequests(directory);
    const site = { directory, port, step: stepsTo(print), stamp };
    return { forge, verdict: await checkSite(dependencies, forges, site, writes !== null) };
};

const RANK: readonly Verdict["kind"][] = ["failed", "not run", "passed"];

const verdictFor = (forge: ForgeName, checked: readonly Checked[]): string => {
    const verdicts = checked.filter((one) => one.forge === forge).map(({ verdict }) => verdict);
    const worst = RANK.map((kind) => verdicts.find((verdict) => verdict.kind === kind)).find(
        (verdict) => verdict !== undefined,
    );
    if (worst === undefined) {
        return "not run: no repository given";
    }
    return worst.kind === "not run" ? `not run: ${worst.reason}` : worst.kind;
};

/** 0: every forge given passed or was not run; 1: something failed; 2: wrong usage. */
export const main = async (argv: readonly string[], given: CheckDependencies): Promise<number> => {
    const request = parse(argv);
    if (!request.ok) {
        given.stderr(`${withoutUserInfo(request.error)}\n${USAGE}`);
        return WRONG_USAGE;
    }
    const { directories, writes } = request.value;
    const print = (line: string): void => {
        given.stdout(withoutUserInfo(line.trimEnd().replaceAll(/\s*\n\s*/g, " ")));
    };
    const dependencies = { ...given, stdout: print };
    const checked: Checked[] = [];
    for (const directory of directories) {
        checked.push(await checkDirectory(dependencies, directory, writes));
    }
    const { traits } = dependencies.forges();
    for (const forge of FORGES) {
        print(`${traits(forge).label}: ${verdictFor(forge, checked)}`);
    }
    return checked.some(({ verdict }) => verdict.kind === "failed") ? 1 : 0;
};

if (import.meta.main) {
    const argv = process.argv.slice(FIRST_ARGUMENT);
    process.exitCode = await main(argv, {
        forges: () => createForges(),
        git: execCommand("git"),
        hooked: hookedGit(),
        now: () => new Date(),
        stdout: (line) => {
            process.stdout.write(`${line}\n`);
        },
        stderr: (line) => {
            process.stderr.write(`${line}\n`);
        },
    });
}
