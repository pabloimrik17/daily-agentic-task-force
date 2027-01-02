import { listRecords } from "../attempts/state.ts";
import type { Exec, ExecResult } from "../exec.ts";
import { branchFor } from "./infer.ts";

export const TIP = "0ddba11".padEnd(40, "0");

// What `readBranch` asks of git, for a test that is about something else: each of `branches` is on
// this machine and on GitHub at `TIP`, checked out nowhere, and any other branch exists nowhere.
// `rest` answers every other command.
export function gitWithBranches(
    branches: () => readonly string[] | Promise<readonly string[]>,
    rest: Exec,
): Exec {
    const eachBranch = async (line: (name: string) => string) =>
        (await branches()).map((name) => `${line(name)}\n`).join("");
    const answers = new Map<string, (repository: string) => string | Promise<string>>([
        [
            "fetch --prune",
            () => eachBranch((name) => `= ${TIP} ${TIP} refs/remotes/origin/${name}`),
        ],
        [
            "for-each-ref --format=%(refname) %(objectname)",
            () => eachBranch((name) => `refs/heads/${name} ${TIP}`),
        ],
        [
            "worktree list",
            (repository) => `worktree ${repository}\0HEAD ${TIP}\0branch refs/heads/main\0\0`,
        ],
    ]);
    return async (args, input): Promise<ExecResult> => {
        const [, repository = "", ...command] = args;
        const answer = answers.get(command.slice(0, 2).join(" "));
        return answer === undefined
            ? rest(args, input)
            : { ok: true, stdout: await answer(repository) };
    };
}

// The branches those tasks have: the one each title derives, and those of the records in `state`.
export async function branchesOf(
    tasks: readonly { id: string; title: string }[],
    state?: string,
): Promise<string[]> {
    const records = state === undefined ? [] : await listRecords(state);
    return [...tasks.map(branchFor), ...records.map((record) => record.workspace.branch)];
}
