// Linear tracker (spec label-triage, "Read the open tasks"; label-contract,
// "Label bootstrap"): reads and writes through `linear` (schpet/linear-cli
// v4.0.0), across the whole workspace. Completed, canceled and Duplicate issues
// are dropped from the listing; a description is only available from
// `issue view`, and a viewed issue's state type from a read-only `linear api` query.

import type { LinearConfig } from "../../config.ts";
import type { Exec } from "../../exec.ts";
import { BUG_LABEL } from "../../label-contract/contract.ts";
import {
    array,
    isFieldTrue,
    number,
    object,
    optional,
    ParseError,
    string,
    type Json,
} from "../../validate.ts";
import { authoredComments, run, runJson, type AuthoredComment } from "./cli-json.ts";
import type {
    ReadTask,
    Tracker,
    TrackerLabel,
    TrackerResult,
    TrackerState,
    TrackerTask,
} from "./tracker.ts";

function isUnauthenticated(text: string): boolean {
    return text.includes("linear auth login") || text.includes("No API key configured");
}

export function mapExecError(command: string, error: string): string {
    return isUnauthenticated(error)
        ? `${command}: Linear CLI is not authenticated, run \`linear auth login\``
        : `${command}: ${error}`;
}

function labelNames(entry: Json, path: string): string[] {
    const labelsPath = `${path}.labels`;
    return array(entry.labels, labelsPath).map((item, index) => {
        const labelPath = `${labelsPath}[${index}]`;
        return string(object(item, labelPath), "name", labelPath);
    });
}

export function listedTask(entry: Json, path: string): { task: TrackerTask; type: string } {
    const statePath = `${path}.state`;
    const state = object(entry.state, statePath);
    const status = string(state, "name", statePath);
    const type = string(state, "type", statePath);
    return {
        task: {
            source: "linear",
            id: string(entry, "identifier", path),
            title: string(entry, "title", path),
            description: null,
            labels: labelNames(entry, path),
            status,
            updatedAt: string(entry, "updatedAt", path),
            closed: isExcluded(type, status),
        },
        type,
    };
}

export function isExcluded(type: string, status: string): boolean {
    return type === "completed" || type === "canceled" || status.toLowerCase() === "duplicate";
}

function parseTasks(value: unknown): TrackerTask[] {
    const entries = array(value, "$").map((item, index) =>
        listedTask(object(item, `$[${index}]`), `$[${index}]`),
    );
    return entries
        .filter(({ task, type }) => !isExcluded(type, task.status))
        .map(({ task }) => task);
}

export function nullableDescription(entry: Json, path: string): string | null {
    const value = entry.description;
    if (value === null || value === undefined) {
        return null;
    }
    if (typeof value !== "string") {
        throw new ParseError(`${path}.description must be a string or null`);
    }
    return value;
}

// `linear issue view --json` prints the state's name and colour but not its type, which
// `readTask` reads apart (STATE_TYPE_QUERY) to tell Done and Canceled.
function viewedTask(entry: Json, path: string): Omit<TrackerTask, "closed"> {
    const statePath = `${path}.state`;
    const state = object(entry.state, statePath);
    return {
        source: "linear",
        id: string(entry, "identifier", path),
        title: string(entry, "title", path),
        description: nullableDescription(entry, path),
        labels: labelNames(entry, path),
        status: string(state, "name", statePath),
        updatedAt: optional(entry, "updatedAt", path, string) ?? "",
    };
}

function parseViewedTask(value: unknown): Omit<TrackerTask, "closed"> {
    return viewedTask(object(value, "$"), "$");
}

const STATE_TYPE_QUERY = "query($id: String!) { issue(id: $id) { state { type } } }";

function parseStateType(value: unknown): string {
    const dataPath = "$.data";
    const issuePath = `${dataPath}.issue`;
    const statePath = `${issuePath}.state`;
    const data = object(object(value, "$").data, dataPath);
    const issue = object(data.issue, issuePath);
    return string(object(issue.state, statePath), "type", statePath);
}

async function readTask(exec: Exec, id: string): Promise<TrackerResult<ReadTask>> {
    const viewed = await runJson(
        exec,
        `linear issue view ${id}`,
        ["issue", "view", id, "--no-comments", "--json"],
        parseViewedTask,
        mapExecError,
    );
    if (!viewed.ok) {
        return viewed;
    }
    const type = await runJson(
        exec,
        `linear api issue --variable id=${id}`,
        ["api", STATE_TYPE_QUERY, "--variable", `id=${id}`],
        parseStateType,
        mapExecError,
    );
    if (!type.ok) {
        return type;
    }
    const isClosed = isExcluded(type.value, viewed.value.status);
    const isBug = viewed.value.labels.includes(BUG_LABEL);
    return { ok: true, value: { ...viewed.value, closed: isClosed, bug: isBug } };
}

const CLOSE_QUERY =
    "query($id: String!) { issue(id: $id) { state { name type } team { key states { nodes { name type position } } } } }";

interface CloseReading {
    closed: boolean;
    team: string;
    states: { name: string; type: string; position: number }[];
}

function teamStates(nodes: unknown[], path: string): CloseReading["states"] {
    return nodes.map((node, index) => {
        const nodePath = `${path}[${index}]`;
        const entry = object(node, nodePath);
        return {
            name: string(entry, "name", nodePath),
            type: string(entry, "type", nodePath),
            position: number(entry, "position", nodePath),
        };
    });
}

function firstOfType(states: CloseReading["states"], type: string): string | null {
    const found = states.filter((state) => state.type === type);
    found.sort((a, b) => a.position - b.position);
    return found[0]?.name ?? null;
}

function parseCloseReading(value: unknown): CloseReading {
    const issuePath = "$.data.issue";
    const issue = object(object(object(value, "$").data, "$.data").issue, issuePath);
    const statePath = `${issuePath}.state`;
    const state = object(issue.state, statePath);
    const teamPath = `${issuePath}.team`;
    const team = object(issue.team, teamPath);
    const statesPath = `${teamPath}.states`;
    const states = object(team.states, statesPath);
    return {
        closed: isExcluded(string(state, "type", statePath), string(state, "name", statePath)),
        team: string(team, "key", teamPath),
        states: teamStates(array(states.nodes, `${statesPath}.nodes`), `${statesPath}.nodes`),
    };
}

async function closeAs(
    exec: Exec,
    id: string,
    type: "completed" | "canceled",
): Promise<TrackerResult<void>> {
    const reading = await runJson(
        exec,
        `linear api issue --variable id=${id}`,
        ["api", CLOSE_QUERY, "--variable", `id=${id}`],
        parseCloseReading,
        mapExecError,
    );
    if (!reading.ok) {
        return reading;
    }
    if (reading.value.closed) {
        return { ok: true, value: undefined };
    }
    const state = firstOfType(reading.value.states, type);
    if (state === null) {
        return {
            ok: false,
            error: `linear api issue --variable id=${id}: the team ${reading.value.team} has no state of type ${type}`,
        };
    }
    return run(
        exec,
        `linear issue update ${id} --state ${state}`,
        ["issue", "update", id, "--state", state],
        mapExecError,
    );
}

// Reads the team's states by its key, never an issue's state: the plugin does not decide by a
// task's state. The API returns them unordered; position is the order Linear shows them in.
const TEAM_STATES_QUERY =
    "query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { states { nodes { name type position } } } } }";

const GIT_AUTOMATION_QUERY =
    "query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { gitAutomationStates { nodes { state { name } } } } } }";

// Linear's own "Duplicate" state has type duplicate in some workspaces and a plain type in others.
function isFinishedState(type: string, name: string): boolean {
    return isExcluded(type, name) || type === "duplicate";
}

function teamNode(value: unknown, key: string): Json {
    const teams = object(object(object(value, "$").data, "$.data").teams, "$.data.teams");
    const found = array(teams.nodes, "$.data.teams.nodes");
    if (found.length !== 1) {
        throw new ParseError(`$.data.teams.nodes must hold the team ${key}`);
    }
    return object(found[0], "$.data.teams.nodes[0]");
}

function parseTeamStates(key: string): (value: unknown) => TrackerState[] {
    return (value) => {
        const path = "$.data.teams.nodes[0].states";
        const nodes = array(object(teamNode(value, key).states, path).nodes, `${path}.nodes`);
        return teamStates(nodes, `${path}.nodes`)
            .sort((a, b) => a.position - b.position)
            .map(({ name, type }) => ({
                name,
                finished: isFinishedState(type, name),
                phase: type === "unstarted" || type === "started" ? type : null,
            }));
    };
}

function parseGitAutomation(key: string): (value: unknown) => string[] {
    return (value) => {
        const path = "$.data.teams.nodes[0].gitAutomationStates";
        const nodes = array(
            object(teamNode(value, key).gitAutomationStates, path).nodes,
            `${path}.nodes`,
        );
        // A rule with no target state moves nothing.
        const names = nodes.flatMap((node, index) => {
            const nodePath = `${path}.nodes[${index}]`;
            const state = object(node, nodePath).state;
            return state === null
                ? []
                : [string(object(state, `${nodePath}.state`), "name", nodePath)];
        });
        return [...new Set(names)];
    };
}

function parseTeamKeys(value: unknown): string[] {
    return array(value, "$").map((item, index) =>
        string(object(item, `$[${index}]`), "key", `$[${index}]`),
    );
}

const COMMENT_ACTORS = ["user", "externalUser", "botActor"];

// A comment is written by a user, an external user or a bot; the others are null.
function commentAuthor(entry: Json, path: string): string | null {
    const key = COMMENT_ACTORS.find(
        (actor) => typeof entry[actor] === "object" && entry[actor] !== null,
    );
    if (key === undefined) return null;
    const actor = object(entry[key], `${path}.${key}`);
    const name = actor.displayName ?? actor.name;
    return typeof name === "string" ? name : null;
}

function parseComments(value: unknown): AuthoredComment[] {
    const keys = { body: "body", createdAt: "createdAt" };
    return authoredComments(array(value, "$"), "$", keys, commentAuthor);
}

export async function readAuthoredComments(
    exec: Exec,
    id: string,
): Promise<TrackerResult<AuthoredComment[]>> {
    return runJson(
        exec,
        `linear issue comment list ${id}`,
        ["issue", "comment", "list", id, "--json"],
        parseComments,
        mapExecError,
    );
}

async function readComments(exec: Exec, id: string): Promise<TrackerResult<string[]>> {
    const read = await readAuthoredComments(exec, id);
    return read.ok ? { ok: true, value: read.value.map((comment) => comment.body) } : read;
}

function labelEntry(entry: Json, path: string): TrackerLabel {
    const color = string(entry, "color", path);
    const teamPath = `${path}.team`;
    const teamValue = entry.team;
    const scope =
        teamValue === null ? "workspace" : string(object(teamValue, teamPath), "key", teamPath);
    const id = optional(entry, "id", path, string);
    return {
        scope,
        name: string(entry, "name", path),
        colour: color.toLowerCase(),
        ...(id !== undefined && { id }),
    };
}

function parseLabels(value: unknown): TrackerLabel[] {
    return array(value, "$").map((item, index) =>
        labelEntry(object(item, `$[${index}]`), `$[${index}]`),
    );
}

// Label bootstrap, "recolour": the one write `linear label` has no command for.
const RECOLOUR_MUTATION =
    "mutation($id: String!, $color: String!) { issueLabelUpdate(id: $id, input: { color: $color }) { success } }";

function wasRecoloured(value: unknown): boolean {
    const path = "$.data.issueLabelUpdate";
    const data = object(object(value, "$").data, "$.data");
    return isFieldTrue(object(data.issueLabelUpdate, path), "success", path);
}

async function recolour(
    exec: Exec,
    label: TrackerLabel,
    colour: string,
): Promise<TrackerResult<void>> {
    if (label.id === undefined) {
        return {
            ok: false,
            error: `linear api issueLabelUpdate: label ${label.name} (scope ${label.scope}) has no id`,
        };
    }
    const command = `linear api issueLabelUpdate --variable id=${label.id} --variable color=${colour}`;
    const result = await runJson(
        exec,
        command,
        ["api", RECOLOUR_MUTATION, "--variable", `id=${label.id}`, "--variable", `color=${colour}`],
        wasRecoloured,
        mapExecError,
    );
    if (!result.ok) {
        return result;
    }
    return result.value
        ? { ok: true, value: undefined }
        : { ok: false, error: `${command}: Linear did not report success` };
}

export function linearTracker(exec: Exec, _config: LinearConfig): Tracker {
    return {
        source: "linear",
        labelScopes: ["workspace"],
        createsLabels: true,

        listTasks: async (): Promise<TrackerResult<TrackerTask[]>> =>
            runJson(
                exec,
                "linear issue query --all-teams",
                ["issue", "query", "--all-teams", "--limit", "all", "--json"],
                parseTasks,
                mapExecError,
            ),

        readTask: async (id: string): Promise<TrackerResult<ReadTask>> => readTask(exec, id),

        addLabel: async (id: string, label: string): Promise<TrackerResult<void>> =>
            run(
                exec,
                `linear issue update ${id} --add-label ${label}`,
                ["issue", "update", id, "--add-label", label],
                mapExecError,
            ),

        // Fails when the issue does not carry the label.
        removeLabel: async (id: string, label: string): Promise<TrackerResult<void>> =>
            run(
                exec,
                `linear issue update ${id} --remove-label ${label}`,
                ["issue", "update", id, "--remove-label", label],
                mapExecError,
            ),

        closeTask: async (id: string): Promise<TrackerResult<void>> =>
            closeAs(exec, id, "completed"),

        cancelTask: async (id: string, _reason: string): Promise<TrackerResult<void>> =>
            closeAs(exec, id, "canceled"),

        updateDescription: async (id: string, file: string): Promise<TrackerResult<void>> =>
            run(
                exec,
                `linear issue update ${id} --description-file ${file}`,
                ["issue", "update", id, "--description-file", file],
                mapExecError,
            ),

        addComment: async (id: string, file: string): Promise<TrackerResult<void>> =>
            run(
                exec,
                `linear issue comment add ${id} --body-file ${file}`,
                ["issue", "comment", "add", id, "--body-file", file],
                mapExecError,
            ),

        readComments: async (id: string): Promise<TrackerResult<string[]>> =>
            readComments(exec, id),

        listLabels: async (): Promise<TrackerResult<TrackerLabel[]>> =>
            runJson(
                exec,
                "linear label list --all",
                ["label", "list", "--all", "--json"],
                parseLabels,
                mapExecError,
            ),

        async createLabel(
            scope: string,
            name: string,
            colour: string,
        ): Promise<TrackerResult<void>> {
            if (scope !== "workspace") {
                return {
                    ok: false,
                    error: `linear label create: Linear labels are only created at workspace level, got scope "${scope}"`,
                };
            }
            return run(
                exec,
                `linear label create -n ${name} -c ${colour}`,
                ["label", "create", "-n", name, "-c", colour],
                mapExecError,
            );
        },

        recolourLabel: async (label: TrackerLabel, colour: string): Promise<TrackerResult<void>> =>
            recolour(exec, label, colour),

        listStateScopes: async (): Promise<TrackerResult<string[]>> =>
            runJson(
                exec,
                "linear team list",
                ["team", "list", "--json"],
                parseTeamKeys,
                mapExecError,
            ),

        readStates: async (scope: string): Promise<TrackerResult<TrackerState[]>> =>
            runJson(
                exec,
                `linear api teams --variable key=${scope}`,
                ["api", TEAM_STATES_QUERY, "--variable", `key=${scope}`],
                parseTeamStates(scope),
                mapExecError,
            ),

        writeState: async (id: string, state: string): Promise<TrackerResult<void>> =>
            run(
                exec,
                `linear issue update ${id} --state ${state}`,
                ["issue", "update", id, "--state", state],
                mapExecError,
            ),

        readGitAutomation: async (scope: string): Promise<TrackerResult<string[]>> =>
            runJson(
                exec,
                `linear api gitAutomationStates --variable key=${scope}`,
                ["api", GIT_AUTOMATION_QUERY, "--variable", `key=${scope}`],
                parseGitAutomation(scope),
                mapExecError,
            ),
    };
}
