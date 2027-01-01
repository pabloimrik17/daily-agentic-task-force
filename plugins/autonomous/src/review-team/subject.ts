// The subject of a review (spec review-team, "The subject of a review"; design
// D5): committed work from the merge base with the base to HEAD. The base is
// the one given, else the open pull request's, else the default branch when
// there is no open pull request. A failed read or fetch stops the subject, as
// another base would review other work.
// Every git call runs in the repository: the caller binds the Exec to it.

import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { basename, isAbsolute, join, relative, sep } from "node:path";

import type { Exec, ExecResult } from "../exec.ts";
import { sleep, type Wait } from "../loop/signals.ts";
import { fetchBranches } from "../pull-request/base.ts";
import type { Result } from "../result.ts";
import type { Subject } from "./types.ts";

interface SubjectDependencies {
    git: Exec;
    gh: Exec;
    repoRoot: string;
    leaveOut?: string; // a path from the repository root that is not part of the tree's state
    wait?: Wait; // tests pass one that does not sleep
}

type Base = Pick<Subject, "base" | "baseSource">;

// What `gh pr view` says on a branch without a pull request (checked with gh 2.108.0).
const NO_PULL_REQUEST = "no pull requests found for branch";

// How exec.ts starts the error of a `gh` that ran and failed, unlike one that timed out or is missing.
const GH_FAILED = "gh failed: ";

// The same for `git`.
const GIT_FAILED = "git failed: ";

const FIRST_RETRY_DELAY_MS = 1000;
const SECOND_RETRY_DELAY_MS = 2000;

// How exec.ts starts the error of a `git` that exited with nothing on stderr: Node's text, which
// unlike git's is not translated. `git merge-base` does so when it finds no common commit.
const GIT_FAILED_SILENTLY = `${GIT_FAILED}Command failed`;

const BASE_HINT = "give a base with --base";

async function stdoutOf(exec: Exec, args: string[]): Promise<Result<string>> {
    const result = await exec(args);
    return result.ok ? { ok: true, value: result.stdout.trim() } : result;
}

// The base of the pull request `gh` printed, null when it is not open.
function openBase(stdout: string): Result<string | null> {
    try {
        const pr = JSON.parse(stdout) as { baseRefName?: unknown; state?: unknown } | null;
        const { baseRefName: base, state } = pr ?? {};
        if (typeof base === "string" && base !== "" && typeof state === "string" && state !== "") {
            return { ok: true, value: state === "OPEN" ? base : null };
        }
    } catch {
        // Reported below, with the output that lacks a field.
    }
    return { ok: false, error: `unexpected output: ${stdout.trim()}` };
}

const canRetry = (view: ExecResult): boolean =>
    !view.ok && view.error.startsWith(GH_FAILED) && !view.error.includes(NO_PULL_REQUEST);

// `gh pr view` exits 1 both when there is no pull request and when it fails, so only its message
// for the first counts as none. It is asked without a branch, which also finds the pull request of
// a fork checked out with `gh pr checkout`.
async function pullRequestBase(gh: Exec, wait: Wait = sleep): Promise<Result<string | null>> {
    const ask = async (): Promise<ExecResult> => gh(["pr", "view", "--json", "baseRefName,state"]);
    let view = await ask();
    for (const delay of [FIRST_RETRY_DELAY_MS, SECOND_RETRY_DELAY_MS]) {
        if (!canRetry(view)) {
            break;
        }
        await wait(delay);
        view = await ask();
    }
    if (view.ok) {
        return openBase(view.stdout);
    }
    return view.error.includes(NO_PULL_REQUEST) ? { ok: true, value: null } : view;
}

async function defaultBranch(git: Exec): Promise<Result<string>> {
    const head = await stdoutOf(git, ["symbolic-ref", "refs/remotes/origin/HEAD"]);
    return head.ok
        ? { ok: true, value: head.value.replace(/^refs\/remotes\/origin\//, "") }
        : { ok: false, error: `no base given, no open pull request, and ${head.error}` };
}

// `branch` is "HEAD" when none is checked out, and then there is no pull request to ask about.
const foundBase = async (
    { git, gh, wait }: SubjectDependencies,
    branch: string,
): Promise<Result<Base>> => {
    const viewed: Result<string | null> =
        branch === "HEAD" ? { ok: true, value: null } : await pullRequestBase(gh, wait);
    if (!viewed.ok) {
        return {
            ok: false,
            error: `cannot read the base branch of ${branch}: gh pr view: ${viewed.error}`,
        };
    }
    if (viewed.value !== null) {
        return { ok: true, value: { base: viewed.value, baseSource: "pull-request" } };
    }
    const fallback = await defaultBranch(git);
    return fallback.ok
        ? { ok: true, value: { base: fallback.value, baseSource: "default-branch" } }
        : fallback;
};

// A base the tool finds is fetched; a given one may be a commit or a local ref, and is not.
async function resolveBase(
    dependencies: SubjectDependencies,
    branch: string,
    given?: string,
): Promise<Result<Base>> {
    if (given !== undefined) {
        return { ok: true, value: { base: given, baseSource: "given" } };
    }
    const found = await foundBase(dependencies, branch);
    const fetched = found.ok
        ? await fetchBranches(dependencies.git, dependencies.repoRoot, [found.value.base])
        : found;
    return fetched.ok ? found : { ok: false, error: `${fetched.error}; ${BASE_HINT}` };
}

// A fetched base is compared with as its remote-tracking ref alone. A given one uses that ref
// when it exists, so a stale local branch does not move the merge base.
const comparedRef = async (git: Exec, { base, baseSource }: Base): Promise<string> => {
    if (baseSource !== "given") {
        return `origin/${base}`;
    }
    const remote = await git(["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${base}`]);
    return remote.ok ? `origin/${base}` : base;
};

// Whether leaving out the commits of `head` leaves `ref` with as many commits as before.
async function isUnrelated(git: Exec, ref: string, head: string): Promise<boolean> {
    const all = await stdoutOf(git, ["rev-list", "--count", ref]);
    const own = await stdoutOf(git, ["rev-list", "--count", ref, `^${head}`]);
    return all.ok && own.ok && all.value === own.value;
}

async function mergeBaseWith(git: Exec, base: Base, head: string): Promise<Result<string>> {
    const ref = await comparedRef(git, base);
    const mergeBase = await stdoutOf(git, ["merge-base", ref, head]);
    if (mergeBase.ok) {
        return mergeBase;
    }
    const { error } = mergeBase;
    if (ref === "" && error.startsWith(GIT_FAILED)) {
        return { ok: false, error: `the given base is empty: ${error}` };
    }
    // A `git` killed by a signal is silent too, so the histories are compared.
    if (error.startsWith(GIT_FAILED_SILENTLY) && (await isUnrelated(git, ref, head))) {
        return { ok: false, error: `HEAD and ${ref} have no commit in common` };
    }
    return { ok: false, error: `finding the merge base of HEAD and ${ref}: ${error}` };
}

// The path of `dir` from the repository root, when `dir` is inside the repository.
export function insideRepository(root: string, dir: string): string | undefined {
    const path = relative(root, dir);
    const isOutside = path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path);
    return path === "" || isOutside ? undefined : path;
}

// `literal`, so a directory name holding `*`, `?` or `[` is not read as a glob.
function pathspec(leaveOut?: string): string[] {
    return leaveOut === undefined ? [] : ["--", ".", `:(exclude,literal)${leaveOut}`];
}

// `leaveOut`: the report directory, written after the plan and never a change of the tree.
export async function gitStatus(git: Exec, leaveOut?: string): Promise<Result<string>> {
    // Explicit, so status.showUntrackedFiles=no cannot hide new files.
    const status = await git([
        "status",
        "--porcelain",
        "--untracked-files=normal",
        ...pathspec(leaveOut),
    ]);
    return status.ok ? { ok: true, value: status.stdout } : status;
}

// One untracked entry, read without following a link, so a dangling or retargeted link counts
// by its text.
function entryDigest(root: string, name: string): string {
    const path = join(root, name);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat === undefined) {
        return `gone\0${name}`;
    }
    if (stat.isSymbolicLink()) {
        return `link\0${name}\0${readlinkSync(path)}`;
    }
    if (stat.isFile()) {
        // eslint-disable-next-line no-bitwise -- file permission bits are a bit mask
        const mode = (stat.mode & 0o111) === 0 ? "-" : "x";
        const contents = createHash("sha256").update(readFileSync(path)).digest("hex");
        return `file\0${name}\0${mode}\0${contents}`;
    }
    return `other\0${name}`; // a nested repository, listed as `dir/`
}

// Hashed in Node: `git hash-object --stdin-paths` splits a name holding a newline and follows
// links.
function untrackedDigests(root: string, names: string): Result<string[]> {
    const digests: string[] = [];
    for (const name of names.split("\0").filter((entry) => entry !== "")) {
        try {
            digests.push(entryDigest(root, name));
        } catch (error) {
            return { ok: false, error: `could not read ${name}: ${(error as Error).message}` };
        }
    }
    return { ok: true, value: digests };
}

// A digest of the working tree's contents: the status line of a file already dirty at plan
// time stays the same when it is edited again, its contents do not.
export async function treeFingerprint(
    git: Exec,
    root: string,
    leaveOut?: string,
): Promise<Result<string>> {
    const diff = await git([
        "diff",
        "HEAD",
        "--binary",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        ...pathspec(leaveOut),
    ]);
    if (!diff.ok) {
        return diff;
    }
    const names = await git([
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
        ...pathspec(leaveOut),
    ]);
    if (!names.ok) {
        return names;
    }
    const digests = untrackedDigests(root, names.stdout);
    if (!digests.ok) {
        return digests;
    }
    const hash = createHash("sha256");
    for (const part of [diff.stdout, names.stdout, ...digests.value]) {
        hash.update(part).update("\0");
    }
    return { ok: true, value: hash.digest("hex") };
}

async function headState(
    git: Exec,
    leaveOut?: string,
): Promise<Result<Pick<Subject, "branch" | "head" | "dirty">>> {
    const branch = await stdoutOf(git, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (!branch.ok) {
        return branch;
    }
    const head = await stdoutOf(git, ["rev-parse", "HEAD"]);
    if (!head.ok) {
        return head;
    }
    const status = await gitStatus(git, leaveOut);
    if (!status.ok) {
        return status;
    }
    return {
        ok: true,
        value: { branch: branch.value, head: head.value, dirty: status.value.trim() !== "" },
    };
}

export async function resolveSubject(
    dependencies: SubjectDependencies,
    base?: string,
): Promise<Result<Subject>> {
    // One observation of HEAD: the merge base is derived from that commit.
    const state = await headState(dependencies.git, dependencies.leaveOut);
    if (!state.ok) {
        return state;
    }
    const resolved = await resolveBase(dependencies, state.value.branch, base);
    if (!resolved.ok) {
        return resolved;
    }
    const mergeBase = await mergeBaseWith(dependencies.git, resolved.value, state.value.head);
    if (!mergeBase.ok) {
        return mergeBase;
    }
    return {
        ok: true,
        value: {
            repo: basename(dependencies.repoRoot),
            branch: state.value.branch,
            ...resolved.value,
            mergeBase: mergeBase.value,
            head: state.value.head,
            dirty: state.value.dirty,
        },
    };
}
