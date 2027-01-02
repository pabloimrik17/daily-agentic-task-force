// GitHub tracker (spec label-triage, "Read the open tasks"; label-contract,
// "Label bootstrap"): reads and writes through `gh` (v2.100.0), one configured
// repo at a time. A task id is `<owner/name>#<number>` so a write can be routed
// back to its repo.

import type { GithubConfig } from "../../config.ts";
import type { Exec } from "../../exec.ts";
import { array, object, ParseError, string, type Json } from "../../validate.ts";
import { commentBodies, run, runJson } from "./cli-json.ts";
import type {
    ReadTask,
    Tracker,
    TrackerLabel,
    TrackerResult,
    TrackerState,
    TrackerTask,
} from "./tracker.ts";

const GITHUB_NO_STATES = "GitHub has no state mapping: issue states are open and closed";

function labelNames(entry: Json, path: string): string[] {
    const items = array(entry.labels, `${path}.labels`);
    return items.map((item, index) => {
        const labelPath = `${path}.labels[${index}]`;
        return string(object(item, labelPath), "name", labelPath);
    });
}

export function listedIssue(repository: string, entry: Json, path: string): TrackerTask {
    const number = entry.number;
    if (typeof number !== "number" || !Number.isFinite(number)) {
        throw new ParseError(`${path}.number must be a finite number`);
    }
    const status = string(entry, "state", path);
    return {
        source: "github",
        id: `${repository}#${number}`,
        title: string(entry, "title", path),
        description: string(entry, "body", path),
        labels: labelNames(entry, path),
        status,
        updatedAt: string(entry, "updatedAt", path),
        closed: status === "CLOSED",
    };
}

function parseTasks(repository: string): (value: unknown) => TrackerTask[] {
    return (value) => {
        const items = array(value, "$");
        return items.map((item, index) =>
            listedIssue(repository, object(item, `$[${index}]`), `$[${index}]`),
        );
    };
}

const BUG_TYPE = "Bug";

// gh gives null for an issue without a type.
export function isBugType(entry: Json): boolean {
    const value = entry.issueType;
    return (
        value !== undefined &&
        value !== null &&
        string(object(value, "$.issueType"), "name", "$.issueType") === BUG_TYPE
    );
}

function parseTask(repository: string): (value: unknown) => ReadTask {
    return (value) => {
        const entry = object(value, "$");
        return { ...listedIssue(repository, entry, "$"), bug: isBugType(entry) };
    };
}

function parseComments(value: unknown): string[] {
    const items = array(object(value, "$").comments, "$.comments");
    return commentBodies(items, "$.comments", { body: "body", createdAt: "createdAt" });
}

function labelEntry(repository: string, entry: Json, path: string): TrackerLabel {
    const color = string(entry, "color", path);
    return {
        scope: repository,
        name: string(entry, "name", path),
        colour: `#${color.toLowerCase()}`,
    };
}

function parseLabels(repository: string): (value: unknown) => TrackerLabel[] {
    return (value) => {
        const items = array(value, "$");
        return items.map((item, index) =>
            labelEntry(repository, object(item, `$[${index}]`), `$[${index}]`),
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
    const repository = id.slice(0, hash);
    const number = id.slice(hash + 1);
    return repository === "" || number === "" || !/^\d+$/.test(number)
        ? { ok: false }
        : { ok: true, repo: repository, number };
}

async function editLabel(
    exec: Exec,
    id: string,
    flag: "--add-label" | "--remove-label",
    label: string,
): Promise<TrackerResult<void>> {
    const parsedId = parseTaskId(id);
    if (!parsedId.ok) {
        return { ok: false, error: `${id} is not a valid GitHub task id` };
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

async function onIssue<T>(
    id: string,
    act: (repository: string, number: string) => Promise<TrackerResult<T>>,
): Promise<TrackerResult<T>> {
    const parsedId = parseTaskId(id);
    return parsedId.ok
        ? act(parsedId.repo, parsedId.number)
        : Promise.resolve({ ok: false, error: `${id} is not a valid GitHub task id` });
}

export const LIST_FIELDS = "number,title,body,labels,updatedAt,state";
// issueType is not in the listing: the work reader adds its own tasks' type after detail.
const VIEW_FIELDS = `${LIST_FIELDS},issueType`;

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
    for (const repository of repos) {
        const command = `gh issue list --repo ${repository} ${filter.join(" ")} --json ${LIST_FIELDS}`;
        const result = withinListCap(
            command,
            await runJson(
                exec,
                command,
                [
                    "issue",
                    "list",
                    "--repo",
                    repository,
                    ...filter,
                    "--limit",
                    LIST_LIMIT,
                    "--json",
                    LIST_FIELDS,
                ],
                parseTasks(repository),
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

        listTasks: async (): Promise<TrackerResult<TrackerTask[]>> =>
            listIssues(exec, repos, ["--state", "open"]),

        async readTask(id: string): Promise<TrackerResult<ReadTask>> {
            const parsedId = parseTaskId(id);
            if (!parsedId.ok) {
                return { ok: false, error: `${id} is not a valid GitHub task id` };
            }
            const { repo, number } = parsedId;
            return runJson(
                exec,
                `gh issue view ${number} --repo ${repo} --json ${VIEW_FIELDS}`,
                ["issue", "view", number, "--repo", repo, "--json", VIEW_FIELDS],
                parseTask(repo),
            );
        },

        addLabel: async (id: string, label: string): Promise<TrackerResult<void>> =>
            editLabel(exec, id, "--add-label", label),

        removeLabel: async (id: string, label: string): Promise<TrackerResult<void>> =>
            editLabel(exec, id, "--remove-label", label),

        // `gh issue close` on a closed issue only says so and exits 0.
        closeTask: async (id: string): Promise<TrackerResult<void>> =>
            onIssue(id, async (repository, number) =>
                run(exec, `gh issue close ${number} --repo ${repository} --reason completed`, [
                    "issue",
                    "close",
                    number,
                    "--repo",
                    repository,
                    "--reason",
                    "completed",
                ]),
            ),

        // `gh issue close` on a closed issue only says so and exits 0.
        cancelTask: async (id: string, _reason: string): Promise<TrackerResult<void>> =>
            onIssue(id, async (repository, number) =>
                run(exec, `gh issue close ${number} --repo ${repository} --reason "not planned"`, [
                    "issue",
                    "close",
                    number,
                    "--repo",
                    repository,
                    "--reason",
                    "not planned",
                ]),
            ),

        updateDescription: async (id: string, file: string): Promise<TrackerResult<void>> =>
            onIssue(id, async (repository, number) =>
                run(exec, `gh issue edit ${number} --repo ${repository} --body-file ${file}`, [
                    "issue",
                    "edit",
                    number,
                    "--repo",
                    repository,
                    "--body-file",
                    file,
                ]),
            ),

        addComment: async (id: string, file: string): Promise<TrackerResult<void>> =>
            onIssue(id, async (repository, number) =>
                run(exec, `gh issue comment ${number} --repo ${repository} --body-file ${file}`, [
                    "issue",
                    "comment",
                    number,
                    "--repo",
                    repository,
                    "--body-file",
                    file,
                ]),
            ),

        readComments: async (id: string): Promise<TrackerResult<string[]>> =>
            onIssue(id, async (repository, number) =>
                runJson(
                    exec,
                    `gh issue view ${number} --repo ${repository} --json comments`,
                    ["issue", "view", number, "--repo", repository, "--json", "comments"],
                    parseComments,
                ),
            ),

        async listLabels(): Promise<TrackerResult<TrackerLabel[]>> {
            const labels: TrackerLabel[] = [];
            for (const repository of repos) {
                const command = `gh label list --repo ${repository} --json name,color`;
                const result = withinListCap(
                    command,
                    await runJson(
                        exec,
                        command,
                        [
                            "label",
                            "list",
                            "--repo",
                            repository,
                            "--json",
                            "name,color",
                            "--limit",
                            LIST_LIMIT,
                        ],
                        parseLabels(repository),
                    ),
                );
                if (!result.ok) {
                    return result;
                }
                labels.push(...result.value);
            }
            return { ok: true, value: labels };
        },

        async createLabel(
            scope: string,
            name: string,
            colour: string,
        ): Promise<TrackerResult<void>> {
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

        async recolourLabel(label: TrackerLabel, colour: string): Promise<TrackerResult<void>> {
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

        // eslint-disable-next-line @typescript-eslint/require-await -- a Tracker method is async; this one answers without calling the tracker
        listStateScopes: async (): Promise<TrackerResult<string[]>> => ({ ok: true, value: [] }),

        // eslint-disable-next-line @typescript-eslint/require-await -- a Tracker method is async; this one answers without calling the tracker
        readStates: async (): Promise<TrackerResult<TrackerState[]>> => ({
            ok: false,
            error: GITHUB_NO_STATES,
        }),

        // eslint-disable-next-line @typescript-eslint/require-await -- a Tracker method is async; this one answers without calling the tracker
        writeState: async (): Promise<TrackerResult<void>> => ({
            ok: false,
            error: GITHUB_NO_STATES,
        }),

        // eslint-disable-next-line @typescript-eslint/require-await -- a Tracker method is async; this one answers without calling the tracker
        readGitAutomation: async (): Promise<TrackerResult<string[]>> => ({ ok: true, value: [] }),
    };
}
