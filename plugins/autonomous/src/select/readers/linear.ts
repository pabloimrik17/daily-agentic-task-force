import type { LinearConfig } from "../../config.ts";
import type { Exec } from "../../exec.ts";
import { runJson } from "../../label-triage/trackers/cli-json.ts";
import {
    isExcluded,
    listedTask,
    mapExecError,
    nullableDescription,
} from "../../label-triage/trackers/linear.ts";
import { BUG_LABEL } from "../../label-contract/contract.ts";
import { isLeftToFinish } from "../../merge/finish.ts";
import { array, number, object, ParseError, string, type Json } from "../../validate.ts";
import type { TaskLink, WorkReader, WorkTask } from "../types.ts";

// linear-cli v4.0.0's issue query reads one page of 100 inverse relations per issue and no
// more, so a full page may hide more. issue view reads every child.
const INVERSE_RELATIONS_CAP = 100;

// Every call has the CLI timeout, so a batch is small enough to end on a loaded machine.
const VIEW_BATCH = 40;

function isOpenState(type: string | undefined): boolean {
    return type !== "completed" && type !== "canceled";
}

interface ListedState {
    type: string;
    name: string;
}

// linear issue view gives a child's state name but not its type. A name that differs from the
// listed one means the state changed since the listing, so its type is unknown.
function isStillOpen(listed: ListedState | undefined, name: string): boolean {
    return listed === undefined || listed.name !== name || isOpenState(listed.type);
}

function blockers(entry: Json, path: string): string[] {
    const relationsPath = `${path}.inverseRelations`;
    const relations = array(entry.inverseRelations, relationsPath);
    if (relations.length >= INVERSE_RELATIONS_CAP) {
        throw new ParseError(
            `${relationsPath} has ${relations.length} entries, the most linear-cli returns; ` +
                "blockers may be missing",
        );
    }
    return relations.flatMap((item, index) => {
        const relationPath = `${relationsPath}[${index}]`;
        const relation = object(item, relationPath);
        if (string(relation, "type", relationPath) !== "blocks") return [];
        const issuePath = `${relationPath}.issue`;
        const issue = object(relation.issue, issuePath);
        const statePath = `${issuePath}.state`;
        const type = string(object(issue.state, statePath), "type", statePath);
        const id = string(issue, "identifier", issuePath);
        return isOpenState(type) ? [id] : [];
    });
}

function parseListing(value: unknown) {
    return array(value, "$").map((item, index) => {
        const path = `$[${index}]`;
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

// linear-cli 4.0.0 returns the parent as { identifier, title, state } with no url, so its url is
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
    entry: Json,
    path: string,
    task: WorkTask,
    states: ReadonlyMap<string, ListedState>,
): WorkTask {
    const children = array(entry.children, `${path}.children`).map((item, index) => {
        const childPath = `${path}.children[${index}]`;
        const child = object(item, childPath);
        const statePath = `${childPath}.state`;
        const name = string(object(child.state, statePath), "name", statePath);
        return { id: string(child, "identifier", childPath), name };
    });
    return {
        ...task,
        description: nullableDescription(entry, path),
        children: children
            .filter(({ id, name }) => isStillOpen(states.get(id), name))
            .map(({ id }) => id),
        childCount: children.length,
        project: projectName(entry, path),
        url: nullable(entry, "url", path),
        parent: parentLink(entry, path),
    };
}

// issue view prints an object for one issue and an array for several. Each task takes the entry
// with its identifier, whatever the order.
function parseViews(
    value: unknown,
    tasks: readonly WorkTask[],
    states: ReadonlyMap<string, ListedState>,
): WorkTask[] {
    const items = Array.isArray(value)
        ? value.map((item: unknown, index) => ({ item, path: `$[${index}]` }))
        : [{ item: value, path: "$" }];
    const views = new Map(
        items.map(({ item, path }) => {
            const entry = object(item, path);
            return [string(entry, "identifier", path), { entry, path }];
        }),
    );
    return tasks.map((task) => {
        const view = views.get(task.id);
        if (view === undefined) {
            throw new ParseError(`$ has no issue ${task.id}`);
        }
        return parseDetail(view.entry, view.path, task, states);
    });
}

export function linearWorkReader(exec: Exec, _config: LinearConfig): WorkReader {
    let states: ReadonlyMap<string, ListedState> = new Map();
    return {
        source: "linear",
        async list() {
            const result = await runJson(
                exec,
                "linear issue query --all-teams",
                ["issue", "query", "--all-teams", "--limit", "all", "--json"],
                parseListing,
                mapExecError,
            );
            if (!result.ok) return result;
            states = new Map(
                result.value.map(({ task, type }) => [task.id, { type, name: task.status }]),
            );
            // A closed task is kept only while a finish after its merge is left to do.
            const tasks: WorkTask[] = result.value
                .filter(({ task, type }) => !isExcluded(type, task.status) || isLeftToFinish(task))
                .map(({ task, priority, blockedBy }) => ({
                    ...task,
                    priority,
                    blockedBy,
                    children: null,
                    childCount: null,
                    project: null,
                    repository: null,
                    blocks: [],
                    bug: task.labels.includes(BUG_LABEL),
                }));
            for (const task of tasks) {
                task.blocks = tasks
                    .filter((other) => other.blockedBy.includes(task.id))
                    .map((other) => other.id);
            }
            return { ok: true, value: tasks };
        },
        async details(tasks) {
            const detailed: WorkTask[] = [];
            for (let start = 0; start < tasks.length; start += VIEW_BATCH) {
                const batch = tasks.slice(start, start + VIEW_BATCH);
                const viewed = await runJson(
                    exec,
                    "linear issue view",
                    ["issue", "view", ...batch.map(({ id }) => id), "--no-comments", "--json"],
                    (value) => parseViews(value, batch, states),
                    mapExecError,
                );
                if (!viewed.ok) return viewed;
                detailed.push(...viewed.value);
            }
            return { ok: true, value: detailed };
        },
    };
}
