// The Git commands on a pull request's branch that no forge owns. Every one names the directory with
// `-C`.

import { execCommand, type Exec } from "../exec.ts";
import type { Result } from "../result.ts";
import { EMPTY_COMMIT_SUBJECT, type GitOperations } from "./port.ts";
import { withoutUserInfo } from "./redact.ts";

// The commit and the push run the repository's hooks, and a pre-push hook can run a whole test
// suite. They share one budget, counted from the start of the process so that it also covers the
// tracker reads made before the port, and kept under the 600 s the run command gives the
// process. A slow hook is then reported by name instead of the process being killed.
const HOOKED_BUDGET_MS = 540_000;

const SECOND_MS = 1000;

// execFile reads a timeout of 0 as no timeout, so a spent budget still leaves one second.
const HOOKED_FLOOR_MS = SECOND_MS;

/** What a hooked command starting at `now` may take, in whole seconds, before `deadline`. */
export const hookedTimeoutMs = (deadline: number, now: number): number =>
    Math.max(Math.floor((deadline - now) / SECOND_MS) * SECOND_MS, HOOKED_FLOOR_MS);

export const hookedGit = (): Exec => {
    const deadline = performance.timeOrigin + HOOKED_BUDGET_MS;
    return async (args, input) =>
        execCommand("git", hookedTimeoutMs(deadline, Date.now()))(args, input);
};

interface GitExecs {
    git: Exec;
    hooked: Exec;
}

const run = async (exec: Exec, label: string, args: string[]): Promise<Result<string>> => {
    const result = await exec(args);
    return result.ok
        ? { ok: true, value: result.stdout }
        : { ok: false, error: `${label}: ${withoutUserInfo(result.error)}` };
};

const runVoid = async (exec: Exec, label: string, args: string[]): Promise<Result<void>> => {
    const result = await run(exec, label, args);
    return result.ok ? { ok: true, value: undefined } : result;
};

const parseCount = (label: string, stdout: string): Result<number> => {
    const text = stdout.trim();
    return /^\d+$/.test(text)
        ? { ok: true, value: Number(text) }
        : {
              ok: false,
              error: `${label}: unparseable output: ${JSON.stringify(text)} is not a count`,
          };
};

const parseLines = (stdout: string): string[] =>
    stdout
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");

const shortIds = (stdout: string): string[] =>
    parseLines(stdout)
        .filter((line) => !line.slice(line.indexOf(" ") + 1).startsWith(EMPTY_COMMIT_SUBJECT))
        .flatMap((line) => line.split(" ", 1));

// Around every fetch from `origin`, the one command here whose failure is one of the forge's.
type AroundFetch = (fetch: () => Promise<Result<void>>) => Promise<Result<void>>;

export const gitOperations = (
    { git, hooked }: GitExecs,
    directory: string,
    around: AroundFetch = async (fetch) => fetch(),
): GitOperations => {
    const inDirectory = ["-C", directory];
    const fetchBase = async (base: string): Promise<Result<void>> =>
        around(async () =>
            runVoid(git, `git fetch origin ${base}`, [...inDirectory, "fetch", "origin", base]),
        );

    return {
        async ahead(base): Promise<Result<number>> {
            const fetched = await fetchBase(base);
            if (!fetched.ok) {
                return fetched;
            }
            const label = `git rev-list --count origin/${base}..HEAD`;
            const args = [...inDirectory, "rev-list", "--count", `origin/${base}..HEAD`];
            const out = await run(git, label, args);
            return out.ok ? parseCount(label, out.value) : out;
        },
        async commitsSince(base, since): Promise<Result<string[]>> {
            const label = `git log --since=${since} origin/${base}..HEAD`;
            const args = [...inDirectory, "log", `--since=${since}`, "--format=%h %s"];
            const out = await run(git, label, [...args, `origin/${base}..HEAD`]);
            return out.ok ? { ok: true, value: shortIds(out.value) } : out;
        },
        async emptyCommit(message): Promise<Result<void>> {
            // `--only` with no path keeps whatever is staged out of the commit.
            const args = [...inDirectory, "commit", "--only", "--allow-empty", "-m", message];
            return runVoid(hooked, "git commit --allow-empty", args);
        },
        async push(branch): Promise<Result<void>> {
            const args = [...inDirectory, "push", "-u", "origin", branch];
            return runVoid(hooked, `git push -u origin ${branch}`, args);
        },
        fetchBase,
    };
};
