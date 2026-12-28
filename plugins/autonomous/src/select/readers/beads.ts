import type { BeadsConfig } from "../../config.ts";
import type { Exec } from "../../exec.ts";
import { task as beadsTask, listedStatuses } from "../../label-triage/trackers/beads.ts";
import { runJson } from "../../label-triage/trackers/cli-json.ts";
import { isLeftToFinish, MERGE_LABEL } from "../../merge/finish.ts";
import { array, number, object, optional, string, stringArray } from "../../validate.ts";
import type { WorkReader, WorkTask } from "../types.ts";

function parseListing(value: unknown) {
    return array(value, "$").map((item, index) => {
        const path = `$[${index}]`;
        const entry = object(item, path);
        return {
            task: beadsTask(entry, path),
            priority: `P${number(entry, "priority", path)}`,
            parent: optional(entry, "parent", path, string),
            bug: optional(entry, "issue_type", path, string) === "bug",
        };
    });
}

function parseBlocked(value: unknown): Map<string, string[]> {
    return new Map(
        array(value, "$").map((item, index) => {
            const path = `$[${index}]`;
            const entry = object(item, path);
            return [string(entry, "id", path), stringArray(entry, "blocked_by", path)];
        }),
    );
}

// The listing of every task is read for the child graph alone, so a malformed field of an
// unrelated closed task does not fail the read.
function parseGraph(value: unknown) {
    return array(value, "$").map((item, index) => {
        const path = `$[${index}]`;
        const entry = object(item, path);
        return {
            id: string(entry, "id", path),
            status: string(entry, "status", path),
            parent: optional(entry, "parent", path, string),
        };
    });
}

export function beadsWorkReader(exec: Exec, config: BeadsConfig): WorkReader {
    const visible = listedStatuses(config);
    // Blocked and deferred stay in the listing for the dependency and child graph only.
    const listing = listedStatuses(config, ["blocked", "deferred"]);
    return {
        source: "beads",
        async list() {
            const listed = await runJson(
                exec,
                "bd list --json",
                [
                    "-C",
                    config.directory,
                    "list",
                    "--json",
                    "--limit",
                    "0",
                    "--status",
                    listing.join(","),
                ],
                parseListing,
            );
            if (!listed.ok) return listed;
            const blocked = await runJson(
                exec,
                "bd blocked --json",
                ["-C", config.directory, "blocked", "--json"],
                parseBlocked,
            );
            if (!blocked.ok) return blocked;
            // A closed task is listed only while a finish after its merge is left to do.
            const unfinished = await runJson(
                exec,
                `bd list --status closed --label ${MERGE_LABEL} --json`,
                [
                    "-C",
                    config.directory,
                    "list",
                    "--json",
                    "--limit",
                    "0",
                    "--status",
                    "closed",
                    "--label",
                    MERGE_LABEL,
                ],
                parseListing,
            );
            if (!unfinished.ok) return unfinished;
            const tasks: WorkTask[] = [...listed.value, ...unfinished.value]
                .filter(({ task }) => visible.includes(task.status) || isLeftToFinish(task))
                .map(({ task, priority, parent, bug }) => ({
                    ...task,
                    priority,
                    bug,
                    url: null,
                    parent: parent === undefined ? null : { id: parent, url: null },
                    project: null,
                    repository: null,
                    blockedBy: blocked.value.get(task.id) ?? [],
                    blocks: [...blocked.value]
                        .filter(
                            ([id, blockers]) =>
                                blockers.includes(task.id) &&
                                listed.value.some(
                                    ({ task: other }) =>
                                        other.id === id && other.status !== "closed",
                                ),
                        )
                        .map(([id]) => id),
                    childCount: null,
                    children: listed.value
                        .filter(
                            (entry) => entry.parent === task.id && entry.task.status !== "closed",
                        )
                        .map((entry) => entry.task.id),
                }));
            return { ok: true, value: tasks };
        },
        // Closed children are not in the listing, so every task is listed once for all of them; the
        // open children come from the same response, so a child reopened since the listing is not
        // missed.
        async details(tasks) {
            if (tasks.length === 0) return { ok: true, value: [] };
            const command = "bd list --all --json";
            const all = await runJson(
                exec,
                command,
                ["-C", config.directory, "list", "--json", "--limit", "0", "--all"],
                parseGraph,
            );
            if (!all.ok) return all;
            const ids = new Set(all.value.map((entry) => entry.id));
            const missing = tasks.find((task) => !ids.has(task.id));
            if (missing !== undefined) {
                return {
                    ok: false,
                    error: `${command}: ${missing.id} is missing from the listing`,
                };
            }
            const detailed = tasks.map((task) => {
                const children = all.value.filter((entry) => entry.parent === task.id);
                return {
                    ...task,
                    children: children
                        .filter((child) => child.status !== "closed")
                        .map((child) => child.id),
                    childCount: children.length,
                    url: task.url ?? null,
                    parent: task.parent ?? null,
                };
            });
            return { ok: true, value: detailed };
        },
    };
}
