// GitHub tracker (spec label-triage, "Read the open tasks"; label-contract,
// "Label bootstrap"): reads and writes through `gh` (v2.100.0), one configured
// repo at a time. A task id is `<owner/name>#<number>` so a write can be routed
// back to its repo.

import type { GithubConfig } from "../../config.ts";
import type { Exec } from "../../exec.ts";
import { array, type Json, object, ParseError, string } from "../../validate.ts";
import { commentBodies, run, runJson } from "./cli-json.ts";
import type { Tracker, TrackerLabel, TrackerResult, TrackerState, TrackerTask } from "./tracker.ts";

const GITHUB_NO_STATES = "GitHub has no state mapping: issue states are open and closed";

function labelNames(entry: Json, path: string): string[] {
    const items = array(entry.labels, `${path}.labels`);
    return items.map((item, index) => {
        const labelPath = `${path}.labels[${index}]`;
        return string(object(item, labelPath), "name", labelPath);
    });
}

export function listedIssue(repo: string, entry: Json, path: string): TrackerTask {
    const number = entry.number;
    if (typeof number !== "number" || !Number.isFinite(number)) {
        throw new ParseError(`${path}.number must be a finite number`);
    }
    const status = string(entry, "state", path);
    return {
        source: "github",
        id: `${repo}#${number}`,
        title: string(entry, "title", path),
        description: string(entry, "body", path),
        labels: labelNames(entry, path),
        status,
        updatedAt: string(entry, "updatedAt", path),
        closed: status === "CLOSED",
    };
}

function parseTasks(repo: string): (value: unknown) => TrackerTask[] {
    return (value) => {
        const items = array(value, "$");
        return items.map((item, index) =>
            listedIssue(repo, object(item, `$[${index}]`), `$[${index}]`),
        );
    };
}

function parseTask(repo: string): (value: unknown) => TrackerTask {
    return (value) => listedIssue(repo, object(value, "$"), "$");
}

function parseComments(value: unknown): string[] {
    const items = array(object(value, "$").comments, "$.comments");
    return commentBodies(items, "$.comments", { body: "body", createdAt: "createdAt" });
}

function labelEntry(repo: string, entry: Json, path: string): TrackerLabel {
    const color = string(entry, "color", path);
    return { scope: repo, name: string(entry, "name", path), colour: `#${color.toLowerCase()}` };
}

function parseLabels(repo: string): (value: unknown) => TrackerLabel[] {
    return (value) => {
        const items = array(value, "$");
        return items.map((item, index) =>
            labelEntry(repo, object(item, `$[${index}]`), `$[${index}]`),
        );
    };
}

function hexColour(colour: string): string {
    return colour.startsWith("#") ? colour.slice(1) : colour;
}

function parseTaskId(id: string): { ok: true; repo: string; number: string } | { ok: false } {
    const hash = id.lastIndexOf("#");
    if (hash === -1) {
        return { ok: false };
    }
    const repo = id.slice(0, hash);
    const number = id.slice(hash + 1);
    if (repo === "" || number === "" || !/^\d+$/.test(number)) {
        return { ok: false };
    }
    return { ok: true, repo, number };
}

function editLabel(
    exec: Exec,
    id: string,
    flag: "--add-label" | "--remove-label",
    label: string,
): Promise<TrackerResult<void>> {
    const parsedId = parseTaskId(id);
    if (!parsedId.ok) {
        return Promise.resolve({ ok: false, error: `${id} is not a valid GitHub task id` });
    }
    const { repo, number } = parsedId;
    return run(exec, `gh issue edit ${number} --repo ${repo} ${flag} ${label}`, [
        "issue",
        "edit",
        number,
        "--repo",
        repo,
        flag,
        label,
    ]);
}

function onIssue<T>(
    id: string,
    act: (repo: string, number: string) => Promise<TrackerResult<T>>,
): Promise<TrackerResult<T>> {
    const parsedId = parseTaskId(id);
    if (!parsedId.ok) {
        return Promise.resolve({ ok: false, error: `${id} is not a valid GitHub task id` });
    }
    return act(parsedId.repo, parsedId.number);
}

export const LIST_FIELDS = "number,title,body,labels,updatedAt,state";

// `gh` has no unlimited listing, so every list asks for one past the cap:
// getting that extra entry back means the listing would be incomplete.
const LIST_CAP = 1000;
export const LIST_LIMIT = String(LIST_CAP + 1);

export function withinListCap<T>(command: string, result: TrackerResult<T[]>): TrackerResult<T[]> {
    if (result.ok && result.value.length > LIST_CAP) {
        return {
            ok: false,
            error: `${command}: more than ${LIST_CAP} results; the listing would be incomplete`,
        };
    }
    return result;
}

// The issues of every repo that match the filter, such as `--state open`.
export async function listIssues(
    exec: Exec,
    repos: readonly string[],
    filter: readonly string[],
): Promise<TrackerResult<TrackerTask[]>> {
    const tasks: TrackerTask[] = [];
    for (const repo of repos) {
        const command = `gh issue list --repo ${repo} ${filter.join(" ")} --json ${LIST_FIELDS}`;
        const result = withinListCap(
            command,
            await runJson(
                exec,
                command,
                [
                    "issue",
                    "list",
                    "--repo",
                    repo,
                    ...filter,
                    "--limit",
                    LIST_LIMIT,
                    "--json",
                    LIST_FIELDS,
                ],
                parseTasks(repo),
            ),
        );
        if (!result.ok) {
            return result;
        }
        tasks.push(...result.value);
    }
    return { ok: true, value: tasks };
}

export function githubTracker(exec: Exec, config: GithubConfig): Tracker {
    const repos = config.repos;

    return {
        source: "github",
        labelScopes: repos,
        createsLabels: true,

        listTasks(): Promise<TrackerResult<TrackerTask[]>> {
            return listIssues(exec, repos, ["--state", "open"]);
        },

        readTask(id: string): Promise<TrackerResult<TrackerTask>> {
            const parsedId = parseTaskId(id);
            if (!parsedId.ok) {
                return Promise.resolve({ ok: false, error: `${id} is not a valid GitHub task id` });
            }
            const { repo, number } = parsedId;
            return runJson(
                exec,
                `gh issue view ${number} --repo ${repo} --json ${LIST_FIELDS}`,
                ["issue", "view", number, "--repo", repo, "--json", LIST_FIELDS],
                parseTask(repo),
            );
        },

        addLabel(id: string, label: string): Promise<TrackerResult<void>> {
            return editLabel(exec, id, "--add-label", label);
        },

        removeLabel(id: string, label: string): Promise<TrackerResult<void>> {
            return editLabel(exec, id, "--remove-label", label);
        },

        // `gh issue close` on a closed issue only says so and exits 0.
        closeTask(id: string): Promise<TrackerResult<void>> {
            return onIssue(id, (repo, number) =>
                run(exec, `gh issue close ${number} --repo ${repo} --reason completed`, [
                    "issue",
                    "close",
                    number,
                    "--repo",
                    repo,
                    "--reason",
                    "completed",
                ]),
            );
        },

        // `gh issue close` on a closed issue only says so and exits 0.
        cancelTask(id: string, _reason: string): Promise<TrackerResult<void>> {
            return onIssue(id, (repo, number) =>
                run(exec, `gh issue close ${number} --repo ${repo} --reason "not planned"`, [
                    "issue",
                    "close",
                    number,
                    "--repo",
                    repo,
                    "--reason",
                    "not planned",
                ]),
            );
        },

        updateDescription(id: string, file: string): Promise<TrackerResult<void>> {
            return onIssue(id, (repo, number) =>
                run(exec, `gh issue edit ${number} --repo ${repo} --body-file ${file}`, [
                    "issue",
                    "edit",
                    number,
                    "--repo",
                    repo,
                    "--body-file",
                    file,
                ]),
            );
        },

        addComment(id: string, file: string): Promise<TrackerResult<void>> {
            return onIssue(id, (repo, number) =>
                run(exec, `gh issue comment ${number} --repo ${repo} --body-file ${file}`, [
                    "issue",
                    "comment",
                    number,
                    "--repo",
                    repo,
                    "--body-file",
                    file,
                ]),
            );
        },

        readComments(id: string): Promise<TrackerResult<string[]>> {
            return onIssue(id, (repo, number) =>
                runJson(
                    exec,
                    `gh issue view ${number} --repo ${repo} --json comments`,
                    ["issue", "view", number, "--repo", repo, "--json", "comments"],
                    parseComments,
                ),
            );
        },

        async listLabels(): Promise<TrackerResult<TrackerLabel[]>> {
            const labels: TrackerLabel[] = [];
            for (const repo of repos) {
                const command = `gh label list --repo ${repo} --json name,color`;
                const result = withinListCap(
                    command,
                    await runJson(
                        exec,
                        command,
                        [
                            "label",
                            "list",
                            "--repo",
                            repo,
                            "--json",
                            "name,color",
                            "--limit",
                            LIST_LIMIT,
                        ],
                        parseLabels(repo),
                    ),
                );
                if (!result.ok) {
                    return result;
                }
                labels.push(...result.value);
            }
            return { ok: true, value: labels };
        },

        createLabel(scope: string, name: string, colour: string): Promise<TrackerResult<void>> {
            const hex = hexColour(colour);
            return run(exec, `gh label create ${name} --repo ${scope} --color ${hex}`, [
                "label",
                "create",
                name,
                "--repo",
                scope,
                "--color",
                hex,
            ]);
        },

        recolourLabel(label: TrackerLabel, colour: string): Promise<TrackerResult<void>> {
            const hex = hexColour(colour);
            return run(exec, `gh label edit ${label.name} --repo ${label.scope} --color ${hex}`, [
                "label",
                "edit",
                label.name,
                "--repo",
                label.scope,
                "--color",
                hex,
            ]);
        },

        listStateScopes(): Promise<TrackerResult<string[]>> {
            return Promise.resolve({ ok: true, value: [] });
        },

        readStates(): Promise<TrackerResult<TrackerState[]>> {
            return Promise.resolve({ ok: false, error: GITHUB_NO_STATES });
        },

        writeState(): Promise<TrackerResult<void>> {
            return Promise.resolve({ ok: false, error: GITHUB_NO_STATES });
        },

        readGitAutomation(): Promise<TrackerResult<string[]>> {
            return Promise.resolve({ ok: true, value: [] });
        },
    };
}
