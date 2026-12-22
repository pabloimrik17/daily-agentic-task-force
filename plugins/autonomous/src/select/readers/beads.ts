import type { BeadsConfig } from "../../config.ts";
import type { Exec } from "../../exec.ts";
import { listedStatuses, task as beadsTask } from "../../label-triage/trackers/beads.ts";
import { runJson } from "../../label-triage/trackers/cli-json.ts";
import { leftToFinish, MERGE_LABEL } from "../../merge/finish.ts";
import { array, number, object, optional, string, stringArray } from "../../validate.ts";
import { oneByOne, type WorkReader, type WorkTask } from "../types.ts";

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
                .filter(({ task }) => visible.includes(task.status) || leftToFinish(task))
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
        // Closed children are not in the listing, so every status is listed; the open children
        // come from the same response, so a child reopened since the listing is not missed.
        details(tasks) {
            return oneByOne(tasks, (task) =>
                runJson(
                    exec,
                    `bd list --parent ${task.id} --all --json`,
                    [
                        "-C",
                        config.directory,
                        "list",
                        "--json",
                        "--limit",
                        "0",
                        "--all",
                        "--parent",
                        task.id,
                    ],
                    (value) => {
                        const all = array(value, "$").map((item, index) =>
                            beadsTask(object(item, `$[${index}]`), `$[${index}]`),
                        );
                        return {
                            ...task,
                            children: all
                                .filter((child) => child.status !== "closed")
                                .map((child) => child.id),
                            childCount: all.length,
                            url: task.url ?? null,
                            parent: task.parent ?? null,
                        };
                    },
                ),
            );
        },
    };
}
