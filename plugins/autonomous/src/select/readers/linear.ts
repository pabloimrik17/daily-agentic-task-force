import type { LinearConfig } from "../../config.ts";
import type { Exec } from "../../exec.ts";
import { runJson } from "../../label-triage/trackers/cli-json.ts";
import {
    isExcluded,
    listedTask,
    mapExecError,
    nullableDescription,
} from "../../label-triage/trackers/linear.ts";
import { leftToFinish } from "../../merge/finish.ts";
import { array, type Json, number, object, ParseError, string } from "../../validate.ts";
import type { TaskLink, WorkReader, WorkTask } from "../types.ts";

// linear-cli v2.6.0 requests these connections without pageInfo, so a full page may hide more.
const INVERSE_RELATIONS_CAP = 100;
const CHILDREN_CAP = 250;

function nodes(entry: Json, key: string, path: string, cap: number): unknown[] {
    const list = array(object(entry[key], `${path}.${key}`).nodes, `${path}.${key}.nodes`);
    if (list.length >= cap) {
        throw new ParseError(
            `${path}.${key} has ${list.length} nodes, the most linear-cli returns; ` +
                `${key === "children" ? "children" : "blockers"} may be missing`,
        );
    }
    return list;
}

function openState(type: string | undefined): boolean {
    return type !== "completed" && type !== "canceled";
}

interface ListedState {
    type: string;
    name: string;
}

// linear issue view gives a child's state name but not its type. A name that differs from the
// listed one means the state changed since the listing, so its type is unknown.
function stillOpen(listed: ListedState | undefined, name: string): boolean {
    return listed === undefined || listed.name !== name || openState(listed.type);
}

function blockers(entry: Json, path: string): string[] {
    return nodes(entry, "inverseRelations", path, INVERSE_RELATIONS_CAP).flatMap((item, index) => {
        const relationPath = `${path}.inverseRelations.nodes[${index}]`;
        const relation = object(item, relationPath);
        if (string(relation, "type", relationPath) !== "blocks") return [];
        const issuePath = `${relationPath}.issue`;
        const issue = object(relation.issue, issuePath);
        const statePath = `${issuePath}.state`;
        const type = string(object(issue.state, statePath), "type", statePath);
        const id = string(issue, "identifier", issuePath);
        return openState(type) ? [id] : [];
    });
}

function parseListing(value: unknown) {
    const root = object(value, "$");
    return array(root.nodes, "$.nodes").map((item, index) => {
        const path = `$.nodes[${index}]`;
        const entry = object(item, path);
        const listed = listedTask(entry, path);
        return {
            ...listed,
            priority:
                number(entry, "priority", path) === 0 ? null : string(entry, "priorityLabel", path),
            // A closed issue reaches selection only for the merged-by-hand rule, which reads no
            // relations, so they are neither read nor capped.
            blockedBy: isExcluded(listed.type, listed.task.status) ? [] : blockers(entry, path),
        };
    });
}

function projectName(entry: Json, path: string): string | null {
    const value = entry.project;
    if (value === undefined || value === null) return null;
    const projectPath = `${path}.project`;
    return string(object(value, projectPath), "name", projectPath);
}

function nullable(entry: Json, key: string, path: string): string | null {
    const value = entry[key];
    return value === undefined || value === null ? null : string(entry, key, path);
}

// linear-cli 2.6.0 returns the parent as { identifier, title, state } with no url, so its url is
// null unless a later CLI adds one.
function parentLink(entry: Json, path: string): TaskLink | null {
    const value = entry.parent;
    if (value === undefined || value === null) return null;
    const parentPath = `${path}.parent`;
    const parent = object(value, parentPath);
    return {
        id: string(parent, "identifier", parentPath),
        url: nullable(parent, "url", parentPath),
    };
}

function parseDetail(
    value: unknown,
    task: WorkTask,
    states: ReadonlyMap<string, ListedState>,
): WorkTask {
    const entry = object(value, "$");
    const children = nodes(entry, "children", "$", CHILDREN_CAP).map((item, index) => {
        const path = `$.children.nodes[${index}]`;
        const child = object(item, path);
        const name = string(object(child.state, `${path}.state`), "name", `${path}.state`);
        return { id: string(child, "identifier", path), name };
    });
    return {
        ...task,
        description: nullableDescription(entry, "$"),
        children: children
            .filter(({ id, name }) => stillOpen(states.get(id), name))
            .map(({ id }) => id),
        childCount: children.length,
        project: projectName(entry, "$"),
        url: nullable(entry, "url", "$"),
        parent: parentLink(entry, "$"),
    };
}

export function linearWorkReader(exec: Exec, _config: LinearConfig): WorkReader {
    let states: ReadonlyMap<string, ListedState> = new Map();
    return {
        source: "linear",
        async list() {
            const result = await runJson(
                exec,
                "linear issue query --all-teams",
                ["issue", "query", "--all-teams", "--limit", "0", "--json"],
                parseListing,
                mapExecError,
            );
            if (!result.ok) return result;
            states = new Map(
                result.value.map(({ task, type }) => [task.id, { type, name: task.status }]),
            );
            // A closed task is kept only while a finish after its merge is left to do.
            const tasks: WorkTask[] = result.value
                .filter(({ task, type }) => !isExcluded(type, task.status) || leftToFinish(task))
                .map(({ task, priority, blockedBy }) => ({
                    ...task,
                    priority,
                    blockedBy,
                    children: null,
                    childCount: null,
                    project: null,
                    repository: null,
                    blocks: [],
                }));
            for (const task of tasks) {
                task.blocks = tasks
                    .filter((other) => other.blockedBy?.includes(task.id))
                    .map((other) => other.id);
            }
            return { ok: true, value: tasks };
        },
        detail(task) {
            return runJson(
                exec,
                `linear issue view ${task.id}`,
                ["issue", "view", task.id, "--no-comments", "--json"],
                (value) => parseDetail(value, task, states),
                mapExecError,
            );
        },
    };
}
