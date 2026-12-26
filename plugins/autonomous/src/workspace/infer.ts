// Repository inference and the branch for a launched attempt: which git repository under the
// workspace root a task belongs to, and the branch its session gets.

import { readdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";

import { comparableName } from "../comparable-name.ts";
import { isContractLabel } from "../label-contract/contract.ts";
import type { WorkTask } from "../select/types.ts";

async function hasGit(directory: string): Promise<boolean> {
    try {
        await stat(join(directory, ".git")); // a worktree or submodule has a file, a clone a directory
        return true;
    } catch {
        return false;
    }
}

export async function listRepositories(root: string): Promise<string[]> {
    let entries;
    try {
        entries = await readdir(root, { withFileTypes: true });
    } catch (error) {
        throw new Error(`workspace root ${root} cannot be read: ${(error as Error).message}`, {
            cause: error,
        });
    }
    const found: string[] = [];
    for (const entry of entries) {
        const path = join(root, entry.name);
        if (entry.isDirectory() && (await hasGit(path))) {
            found.push(path);
        }
    }
    return found.sort();
}

export function repositorySignals(task: WorkTask): string[] {
    if (task.source === "github") {
        const name = task.repository?.split("/").at(-1);
        return name ? [name] : [];
    }
    if (task.source === "linear") {
        return task.project === null ? [] : [task.project];
    }
    return task.labels.filter((label) => !isContractLabel(label));
}

export type Inference =
    | { ok: true; repository: string; inferredFrom: string }
    | { ok: false; reason: string };

function matchesOf(repositories: readonly string[], signals: readonly string[]) {
    const matches: { repository: string; signal: string }[] = [];
    for (const repository of repositories) {
        const name = comparableName(basename(repository));
        const signal = signals.find((candidate) => comparableName(candidate) === name);
        if (signal !== undefined) {
            matches.push({ repository, signal });
        }
    }
    return matches;
}

export function inferRepository(task: WorkTask, repositories: readonly string[]): Inference {
    const signals = repositorySignals(task);
    const matches = matchesOf(repositories, signals);
    const [only] = matches;
    if (matches.length === 1 && only !== undefined) {
        return { ok: true, repository: only.repository, inferredFrom: only.signal };
    }
    if (matches.length === 0) {
        const listed = signals.length === 0 ? "none" : signals.join(", ");
        return {
            ok: false,
            reason: `no repository under the workspace root matches ${task.source} signals [${listed}]`,
        };
    }
    const named = matches.map((match) => `${match.repository} (${match.signal})`).join(", ");
    return { ok: false, reason: `several repositories match: ${named}` };
}

// What every branch of the task starts with, whatever its title was.
export function branchPrefix(id: string): string {
    return `feature/${id.replace(/[/#]/g, "-")}-`;
}

export function branchFor(task: { id: string; title: string }): string {
    const slug = task.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40)
        .replace(/-+$/, "");
    return `${branchPrefix(task.id)}${slug}`;
}
