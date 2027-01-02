// Beads tracker (spec label-triage, "Read the open tasks"): reads and writes
// through `bd`'s own CLI (v1.3.0). Beads has no label objects and no label
// colours — labels exist by use — so `listLabels` synthesises `TrackerLabel`s
// with a null colour, and `createLabel` and `recolourLabel` always refuse.

import type { BeadsConfig } from "../../config.ts";
import type { Exec } from "../../exec.ts";
import {
    array,
    object,
    optional,
    ParseError,
    string,
    stringArray,
    type Json,
} from "../../validate.ts";
import { commentBodies, run, runJson } from "./cli-json.ts";
import type {
    ReadTask,
    StatePhase,
    Tracker,
    TrackerLabel,
    TrackerResult,
    TrackerState,
    TrackerTask,
} from "./tracker.ts";

// A status the mapping names keeps its tasks visible: dropping them would make the state decide.
export function listedStatuses(config: BeadsConfig, base: string[] = []): string[] {
    return [...new Set(["open", "in_progress", ...base, ...Object.values(config.states ?? {})])];
}

export function task(entry: Json, path: string): TrackerTask {
    const status = string(entry, "status", path);
    return {
        source: "beads",
        id: string(entry, "id", path),
        title: string(entry, "title", path),
        description: optional(entry, "description", path, string) ?? "",
        labels: "labels" in entry ? stringArray(entry, "labels", path) : [],
        status,
        updatedAt: string(entry, "updated_at", path),
        closed: status === "closed",
    };
}

function parseTasks(value: unknown, statuses: string[]): TrackerTask[] {
    const items = array(value, "$");
    const tasks = items.map((item, index) => task(object(item, `$[${index}]`), `$[${index}]`));
    return tasks.filter((item) => statuses.includes(item.status));
}

function parseTask(value: unknown): ReadTask {
    const items = array(value, "$");
    if (items.length !== 1) {
        throw new ParseError("$ must hold exactly one element");
    }
    const entry = object(items[0], "$[0]");
    return {
        ...task(entry, "$[0]"),
        bug: optional(entry, "issue_type", "$[0]", string) === "bug",
    };
}

function labelEntry(entry: Json, path: string): TrackerLabel {
    return { scope: "beads", name: string(entry, "label", path), colour: null };
}

function parseLabels(value: unknown): TrackerLabel[] {
    const items = array(value, "$");
    return items.map((item, index) => labelEntry(object(item, `$[${index}]`), `$[${index}]`));
}

function parseComments(value: unknown): string[] {
    return commentBodies(array(value, "$"), "$", { body: "text", createdAt: "created_at" });
}

// Among the built-in statuses only open and in_progress carry a phase: blocked and hooked share
// in_progress's category, yet a stage is never meant to move a task to them. A custom status takes
// its category's.
const BUILT_IN_PHASES: Readonly<Record<string, StatePhase>> = {
    open: "unstarted",
    in_progress: "started",
};
const CATEGORY_PHASES: Readonly<Record<string, StatePhase>> = {
    active: "unstarted",
    wip: "started",
};

function phaseOf(key: string, name: string, category: string | undefined): StatePhase | null {
    const phase =
        key === "built_in_statuses" ? BUILT_IN_PHASES[name] : CATEGORY_PHASES[category ?? ""];
    return phase ?? null;
}

// Built-in and custom statuses come as separate lists of {name, category}; a legacy custom status
// has no category. Only closed and the done category are finished.
function parseStatuses(value: unknown): TrackerState[] {
    const root = object(value, "$");
    array(root.built_in_statuses, "$.built_in_statuses");
    return Object.entries(root)
        .filter(([, list]) => Array.isArray(list))
        .flatMap(([key, list]) =>
            (list as unknown[]).map((item, index) => {
                const path = `$.${key}[${index}]`;
                const entry = object(item, path);
                const name = string(entry, "name", path);
                const category = optional(entry, "category", path, string);
                return {
                    name,
                    finished: name === "closed" || category === "done",
                    phase: phaseOf(key, name, category),
                };
            }),
        );
}

// `bd close` may refuse a task that is already closed: that failure is a success once the
// task reads back closed; any other failure is reported as it came.
async function closeAs(
    exec: Exec,
    dir: string,
    id: string,
    reason: string | null,
): Promise<TrackerResult<void>> {
    const command = reason === null ? `bd close ${id}` : `bd close ${id} --reason ${reason}`;
    const args = reason === null ? ["close", id] : ["close", id, "--reason", reason];
    const closed = await run(exec, command, ["-C", dir, ...args]);
    if (closed.ok) {
        return closed;
    }
    const read = await runJson(
        exec,
        `bd show ${id} --json`,
        ["-C", dir, "show", id, "--json"],
        parseTask,
    );
    return read.ok && read.value.closed ? { ok: true, value: undefined } : closed;
}

export function beadsTracker(exec: Exec, config: BeadsConfig): Tracker {
    const dir = config.directory;
    const statuses = listedStatuses(config);

    return {
        source: "beads",
        labelScopes: [],
        createsLabels: false,

        listTasks: async (): Promise<TrackerResult<TrackerTask[]>> =>
            runJson(
                exec,
                "bd list --json",
                ["-C", dir, "list", "--json", "--limit", "0", "--status", statuses.join(",")],
                (value) => parseTasks(value, statuses),
            ),

        readTask: async (id: string): Promise<TrackerResult<ReadTask>> =>
            runJson(exec, `bd show ${id} --json`, ["-C", dir, "show", id, "--json"], parseTask),

        addLabel: async (id: string, label: string): Promise<TrackerResult<void>> =>
            run(exec, `bd label add ${id} ${label}`, ["-C", dir, "label", "add", id, label]),

        removeLabel: async (id: string, label: string): Promise<TrackerResult<void>> =>
            run(exec, `bd label remove ${id} ${label}`, ["-C", dir, "label", "remove", id, label]),

        closeTask: async (id: string): Promise<TrackerResult<void>> => closeAs(exec, dir, id, null),

        cancelTask: async (id: string, reason: string): Promise<TrackerResult<void>> =>
            closeAs(exec, dir, id, reason),

        listLabels: async (): Promise<TrackerResult<TrackerLabel[]>> =>
            runJson(
                exec,
                "bd label list-all --json",
                ["-C", dir, "label", "list-all", "--json"],
                parseLabels,
            ),

        updateDescription: async (id: string, file: string): Promise<TrackerResult<void>> =>
            run(exec, `bd update ${id} --body-file ${file}`, [
                "-C",
                dir,
                "update",
                id,
                "--body-file",
                file,
            ]),

        addComment: async (id: string, file: string): Promise<TrackerResult<void>> =>
            run(exec, `bd comments add ${id} -f ${file}`, [
                "-C",
                dir,
                "comments",
                "add",
                id,
                "-f",
                file,
            ]),

        readComments: async (id: string): Promise<TrackerResult<string[]>> =>
            runJson(
                exec,
                `bd comments ${id} --json`,
                ["-C", dir, "comments", id, "--json"],
                parseComments,
            ),

        // eslint-disable-next-line @typescript-eslint/require-await -- a Tracker method is async; this one answers without calling the tracker
        createLabel: async (): Promise<TrackerResult<void>> => ({
            ok: false,
            error: "Beads needs no label creation: labels exist by use",
        }),

        // eslint-disable-next-line @typescript-eslint/require-await -- a Tracker method is async; this one answers without calling the tracker
        recolourLabel: async (): Promise<TrackerResult<void>> => ({
            ok: false,
            error: "Beads has no label colours",
        }),

        // eslint-disable-next-line @typescript-eslint/require-await -- a Tracker method is async; this one answers without calling the tracker
        listStateScopes: async (): Promise<TrackerResult<string[]>> => ({
            ok: true,
            value: ["beads"],
        }),

        readStates: async (): Promise<TrackerResult<TrackerState[]>> =>
            runJson(exec, "bd statuses --json", ["-C", dir, "statuses", "--json"], parseStatuses),

        writeState: async (id: string, state: string): Promise<TrackerResult<void>> =>
            run(exec, `bd update ${id} --status ${state}`, [
                "-C",
                dir,
                "update",
                id,
                "--status",
                state,
            ]),

        // eslint-disable-next-line @typescript-eslint/require-await -- a Tracker method is async; this one answers without calling the tracker
        readGitAutomation: async (): Promise<TrackerResult<string[]>> => ({ ok: true, value: [] }),
    };
}
