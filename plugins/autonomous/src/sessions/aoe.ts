// The Agent of Empires adapter (design D2, D3; spec stage-sessions, "Session
// identity", "Observed session state", "Session removal") over the `aoe` CLI
// (1.14.0). Every error names the aoe command that failed.

import { realpath } from "node:fs/promises";
import { resolve } from "node:path";

import { comparableName, humanise } from "../comparable-name.ts";
import { execCommand, type Exec } from "../exec.ts";
import { run, runJson } from "../label-triage/trackers/cli-json.ts";
import type { Result } from "../result.ts";
import { shellQuote } from "../shell-quote.ts";
import { array, object, string, type Json } from "../validate.ts";
import type {
    ListedSession,
    Observed,
    SessionManager,
    SessionManagerFactory,
    SessionQuery,
    SessionSpec,
} from "./manager.ts";

// `aoe add` prints the id indented and padded: "  ID:      336c83018fca4d13".
const ID_LINE = /^\s*ID:\s*([0-9a-f]{16})\s*$/m;

const NOT_FOUND = "Session not found";

type Mapped = Pick<Observed, "state" | "busy" | "needsHuman">;

const OPEN_BUSY: Mapped = { state: "open", busy: true, needsHuman: false };
const OPEN_IDLE: Mapped = { state: "open", busy: false, needsHuman: false };
const EXITED: Mapped = { state: "exited", busy: false, needsHuman: false };

// Design D3: AoE's status words reduced to the contract's vocabulary.
const STATUSES: ReadonlyMap<string, Mapped> = new Map([
    ["running", OPEN_BUSY],
    ["starting", OPEN_BUSY],
    ["creating", OPEN_BUSY],
    ["idle", OPEN_IDLE],
    ["unknown", OPEN_IDLE],
    ["waiting", { state: "open", busy: false, needsHuman: true }],
    ["stopped", EXITED],
    ["error", EXITED],
    ["deleting", EXITED],
]);

const GONE: Observed = {
    state: "gone",
    status: "not found",
    busy: false,
    needsHuman: false,
    agentSessionId: null,
};

// An unknown status word maps like `unknown`; the caller still reports it verbatim.
export function mapStatus(status: string): Mapped {
    return STATUSES.get(status) ?? OPEN_IDLE;
}

// AoE takes the profile per subcommand, right after the leaf subcommand.
function argv(profile: string | null, command: string[], rest: string[]): string[] {
    return profile === null ? [...command, ...rest] : [...command, "--profile", profile, ...rest];
}

function nullableString(entry: Json, key: string, path: string): string | null {
    return entry[key] === undefined || entry[key] === null ? null : string(entry, key, path);
}

function parseShow(value: unknown): Observed {
    const root = object(value, "$");
    const status = string(root, "status", "$");
    return {
        ...mapStatus(status),
        status,
        agentSessionId: nullableString(root, "agent_session_id", "$"),
    };
}

function parseList(value: unknown): (ListedSession & { title: string; path: string })[] {
    return array(value, "$").map((item, index) => {
        const entry = object(item, `$[${index}]`);
        return {
            id: string(entry, "id", `$[${index}]`),
            title: string(entry, "title", `$[${index}]`),
            path: string(entry, "path", `$[${index}]`),
        };
    });
}

function collectGroups(value: unknown, path: string, paths: string[]): void {
    array(value, path).forEach((item, index) => {
        const entry = object(item, `${path}[${index}]`);
        paths.push(string(entry, "path", `${path}[${index}]`));
        if (entry.children !== undefined) {
            collectGroups(entry.children, `${path}[${index}].children`, paths);
        }
    });
}

function parseGroups(value: unknown): string[] {
    const paths: string[] = [];
    collectGroups(value, "$", paths);
    return paths;
}

// Exactly one group whose last segment matches the project -> that group;
// none or several -> the humanised name, which `aoe add --group` creates.
function pickGroup(project: string, groups: readonly string[]): string {
    const target = comparableName(project);
    const matches = groups.filter(
        (group) => comparableName(group.split("/").at(-1) ?? group) === target,
    );
    const [only] = matches;
    return matches.length === 1 && only !== undefined ? only : humanise(project);
}

async function placement(
    exec: Exec,
    profile: string | null,
    project: string,
): Promise<Result<string>> {
    const groups = await runJson(
        exec,
        "aoe group list --json",
        argv(profile, ["group", "list"], ["--json"]),
        parseGroups,
    );
    return groups.ok ? { ok: true, value: pickGroup(project, groups.value) } : groups;
}

async function canonical(path: string): Promise<string> {
    try {
        return await realpath(path);
    } catch {
        return resolve(path);
    }
}

function createArgs(profile: string | null, spec: SessionSpec, group: string): string[] {
    const override = spec.binary === null ? [] : ["--cmd-override", spec.binary];
    const extra = [...spec.args.map(shellQuote), shellQuote(spec.instruction)].join(" ");
    return argv(
        profile,
        ["add"],
        [
            spec.path,
            "--title",
            spec.title,
            "--group",
            group,
            "--tool",
            spec.tool,
            ...override,
            "--trust-hooks",
            "--extra-args",
            extra,
        ],
    );
}

async function add(
    exec: Exec,
    profile: string | null,
    spec: SessionSpec,
    group: string,
): Promise<Result<string>> {
    const result = await exec(createArgs(profile, spec, group));
    if (!result.ok) {
        return { ok: false, error: `aoe add: ${result.error}` };
    }
    const id = ID_LINE.exec(result.stdout)?.[1];
    return id === undefined
        ? { ok: false, error: "aoe add: no ID line in output" }
        : { ok: true, value: id };
}

async function show(exec: Exec, profile: string | null, id: string): Promise<Result<Observed>> {
    const command = `aoe session show ${id} --json`;
    const result = await runJson(
        exec,
        command,
        argv(profile, ["session", "show"], [id, "--json"]),
        parseShow,
    );
    return !result.ok && result.error.includes(NOT_FOUND) ? { ok: true, value: GONE } : result;
}

async function create(
    exec: Exec,
    profile: string | null,
    spec: SessionSpec,
    placed: Result<string>,
): Promise<Result<{ id: string; group: string }>> {
    if (!placed.ok) {
        return placed;
    }
    const group = placed.value;
    const added = await add(exec, profile, spec, group);
    if (!added.ok) {
        return added;
    }
    const confirmed = await show(exec, profile, added.value);
    if (!confirmed.ok) {
        return confirmed;
    }
    if (confirmed.value.state === "gone") {
        return {
            ok: false,
            error: `aoe session show ${added.value} --json: ${NOT_FOUND} right after aoe add`,
        };
    }
    return { ok: true, value: { id: added.value, group } };
}

async function find(
    exec: Exec,
    profile: string | null,
    { path, title }: SessionQuery,
): Promise<Result<ListedSession[]>> {
    const listed = await runJson(
        exec,
        "aoe list --json",
        argv(profile, ["list"], ["--json"]),
        parseList,
    );
    if (!listed.ok) {
        return listed;
    }
    const target = await canonical(path);
    const found: ListedSession[] = [];
    for (const { id, title: entryTitle, path: entryPath } of listed.value) {
        if (entryTitle === title && (await canonical(entryPath)) === target) {
            found.push({ id });
        }
    }
    return { ok: true, value: found };
}

async function capture(
    exec: Exec,
    profile: string | null,
    id: string,
    lines: number,
): Promise<Result<string>> {
    const result = await exec(
        argv(profile, ["session", "capture"], [id, "-n", String(lines), "--strip-ansi"]),
    );
    return result.ok
        ? { ok: true, value: result.stdout }
        : { ok: false, error: `aoe session capture ${id}: ${result.error}` };
}

export function aoeManager(exec: Exec, profile: string | null): SessionManager {
    // The launch places the session just before it creates it: create takes that group, so a
    // launch lists AoE's groups once.
    const placed = new Map<string, string>();
    const place = async (project: string): Promise<Result<string>> => {
        const group = await placement(exec, profile, project);
        if (group.ok) {
            placed.set(project, group.value);
        }
        return group;
    };
    const take = async (project: string): Promise<Result<string>> => {
        const group = placed.get(project);
        placed.delete(project);
        return group === undefined
            ? placement(exec, profile, project)
            : Promise.resolve({ ok: true, value: group });
    };
    return {
        placement: place,
        create: async (spec) => create(exec, profile, spec, await take(spec.project)),
        start: async (id) =>
            run(exec, `aoe session start ${id}`, argv(profile, ["session", "start"], [id])),
        observe: async (id) => show(exec, profile, id),
        find: async (query) => find(exec, profile, query),
        capture: async (id, lines) => capture(exec, profile, id, lines),
        // `--purge`: AoE's trash keeps a removed session listed as `error`. Never
        // `--delete-worktree`: the workspace belongs to the workspace manager.
        remove: async (id) =>
            run(exec, `aoe remove ${id}`, argv(profile, ["remove"], [id, "--purge"])),
    };
}

export const aoeSessions: SessionManagerFactory = (config) =>
    aoeManager(execCommand("aoe"), config.sessions.profile);
