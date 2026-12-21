// The user configuration file (spec label-contract, "User configuration
// file"): per-user parts of the label contract live in one JSON file outside
// the plugin, validated strictly. A missing file, a missing required field, a
// mistyped field or an unknown field is an error naming the path, never a
// default. The one exception is the optional `sessions`, `workspace`,
// `naming`, `runner`, `review`, `merge`, `obsolescence`, `hosts`, `advice` and `teammates` blocks: a key absent from the file takes the shipped
// default, and the load records which keys did (design D13; review-team design D12).

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
    type ContractLabel,
    isContractLabel,
    isUngroupedLabel,
    isScope,
    isStageLabel,
    type Scope,
    type StageLabel,
} from "./label-contract/contract.ts";
import type { ExternalReviewConfig, ReviewBot } from "./review-bots/types.ts";
import {
    REVIEWER_IDS,
    type ReviewConfig,
    type ReviewerId,
    TIERS,
    type TeamRow,
    type TierThreshold,
} from "./review-team/types.ts";
import type { SessionTool } from "./sessions/manager.ts";
import { isSessionManagerName, SESSION_MANAGER_NAMES } from "./sessions/names.ts";
import type { SessionManagerName } from "./sessions/names.ts";
import {
    array,
    boolean,
    type Json,
    number,
    object,
    optional,
    ParseError,
    rejectUnknownKeys,
    string,
    stringArray,
} from "./validate.ts";

export const CONFIG_SCHEMA = "autonomous.config.v1";

export const EXAMPLE_PATH = join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "config.example.json",
);

export const DEFAULTS_PATH = join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "config.defaults.json",
);

export type { ContractLabel, Scope };
export type Source = "linear" | "beads" | "github";

export interface SourceRules {
    enabled: boolean;
    scope?: Scope;
    aliases?: Partial<Record<ContractLabel, string[]>>;
}

// A stage left out is unmapped; the values are the tracker's own state names.
export type StageMapping = Readonly<Partial<Record<StageLabel, string>>>;

export interface LinearConfig extends SourceRules {
    states?: Readonly<Record<string, StageMapping>>; // keyed by team key
}

export interface BeadsConfig extends SourceRules {
    directory: string;
    states?: StageMapping;
}

export interface GithubConfig extends SourceRules {
    repos: string[];
}

interface JudgementConfig {
    model: string;
    effort: string;
    threshold: number;
    cap: number;
    batch: number;
}

export interface SelectionConfig {
    model: string;
    effort: string;
}

interface SessionsConfig {
    tool: SessionTool;
    manager: SessionManagerName;
    profile: string | null; // the session manager's profile; null for its default
    binary: string | null; // the agent binary or wrapper; null for the tool's own
}

interface WorkspaceConfig {
    root: string; // `~` already expanded with HOME at load
}

type NamingConfig = SelectionConfig;

export type MergeMethod = "merge" | "squash" | "rebase";

interface MergeConfig {
    method: MergeMethod; // how a pull request is merged
    askAgainIterations: number; // iterations of the loop a task asked later waits
}

interface ObsolescenceConfig {
    fullJudgementAfterDays: number;
}

interface HostConfig {
    label: string; // a Rex host label; unique ignoring case
}

export interface RunnerConfig {
    grills: number; // grill slots: open attempts at the grill-me stage
    parallel: number; // work slots: open attempts at any stage other than grill-me and ready-to-merge
    merges: number; // merge slots: open attempts at the ready-to-merge stage
    intervalMinutes: number; // time between two iterations of the loop
    updateCheckMinutes: number; // time between two update checks of the loop; 0 turns them off
}

export const ADVISED_STAGES = [
    "grill-me",
    "proposal",
    "implement",
    "verify",
    "code-review",
    "qa",
    "external-review",
    "wrap-up",
    "ready-to-merge",
] as const;

export type AdvisedStage = (typeof ADVISED_STAGES)[number];

export interface AdviceConfig {
    enabled: boolean; // false turns the advice off: every session keeps its stage's default pair
    judge: SelectionConfig; // the model and effort of the judgement call
    stages: Record<AdvisedStage, { model: string; effort: string; pin: boolean }>;
}

export interface TeammatesConfig {
    codex: {
        mode: "auto" | "off"; // `off` never offers a Codex teammate
        minWeeklyRemainingPercent: number; // the weekly share that must remain, 0 to 100
    };
}

export interface AutonomousConfig {
    schema: "autonomous.config.v1";
    sources: { linear: LinearConfig; beads: BeadsConfig; github: GithubConfig };
    judgement: JudgementConfig;
    selection: SelectionConfig;
    sessions: SessionsConfig;
    workspace: WorkspaceConfig;
    naming: NamingConfig;
    runner: RunnerConfig;
    review: ReviewConfig;
    merge: MergeConfig;
    obsolescence: ObsolescenceConfig;
    hosts: readonly HostConfig[]; // the hosts the loop may dispatch to; empty by default
    advice: AdviceConfig;
    teammates: TeammatesConfig;
}

// The shipped values of the optional blocks, as the JSON file holds them.
interface ConfigDefaults {
    sessions: Json;
    workspace: Json;
    naming: Json;
    runner: Json;
    review: Json;
    merge: Json;
    obsolescence: Json;
    hosts: unknown;
    advice: Json;
    teammates: Json;
}

// `missing` marks the failure of a file that does not exist, for the one consumer that
// tolerates it (review-team design D12).
export type ConfigLoad =
    | { ok: true; path: string; config: AutonomousConfig; defaulted: string[] }
    | { ok: false; path: string; error: string; missing?: true };

export function resolveConfigPath(env: Record<string, string | undefined>): string {
    const override = env.AUTONOMOUS_CONFIG;
    if (override !== undefined && override !== "") {
        return override;
    }
    const home = env.HOME ?? homedir();
    return join(home, ".config", "autonomous", "config.json");
}

// `defaulted` lists the keys that took a shipped value, as dotted paths.
export function parseConfig(
    input: unknown,
    defaults: ConfigDefaults = SHIPPED_DEFAULTS,
    home: string = homedir(),
): { ok: true; value: AutonomousConfig; defaulted: string[] } | { ok: false; error: string } {
    try {
        return { ok: true, ...config(input, defaults, home) };
    } catch (error) {
        if (error instanceof ParseError) {
            return {
                ok: false,
                error: `configuration does not match ${CONFIG_SCHEMA}: ${error.message}`,
            };
        }
        throw error;
    }
}

export function loadConfig(
    env: Record<string, string | undefined>,
    readFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
): ConfigLoad {
    const path = resolveConfigPath(env);
    let raw: string;
    try {
        raw = readFile(path);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return {
                ok: false,
                path,
                missing: true,
                error: `configuration file not found at ${path}; create it from the example at ${EXAMPLE_PATH}`,
            };
        }
        return { ok: false, path, error: `${path}: ${(error as Error).message}` };
    }
    let json: unknown;
    try {
        json = JSON.parse(raw);
    } catch (error) {
        return { ok: false, path, error: `${path}: ${(error as Error).message}` };
    }
    const parsed = parseConfig(json, SHIPPED_DEFAULTS, env.HOME ?? homedir());
    if (!parsed.ok) {
        return { ok: false, path, error: `${path}: ${parsed.error}` };
    }
    return { ok: true, path, config: parsed.value, defaulted: parsed.defaulted };
}

function config(
    input: unknown,
    defaults: ConfigDefaults,
    home: string,
): { value: AutonomousConfig; defaulted: string[] } {
    const root = object(input, "$");
    rejectUnknownKeys(
        root,
        [
            "schema",
            "sources",
            "judgement",
            "selection",
            "sessions",
            "workspace",
            "naming",
            "runner",
            "review",
            "merge",
            "obsolescence",
            "hosts",
            "advice",
            "teammates",
        ],
        "$",
    );
    const schema = string(root, "schema", "$");
    if (schema !== CONFIG_SCHEMA) {
        throw new ParseError(`$.schema is "${schema}", expected "${CONFIG_SCHEMA}"`);
    }
    const sources = object(root.sources, "$.sources");
    rejectUnknownKeys(sources, ["linear", "beads", "github"], "$.sources");
    const { defaulted, ...optionalBlocks } = optionalConfig(root, defaults, home);
    return {
        value: {
            schema: CONFIG_SCHEMA,
            sources: {
                linear: linearConfig(
                    object(sources.linear, "$.sources.linear"),
                    "$.sources.linear",
                ),
                beads: beadsConfig(object(sources.beads, "$.sources.beads"), "$.sources.beads"),
                github: githubConfig(
                    object(sources.github, "$.sources.github"),
                    "$.sources.github",
                ),
            },
            judgement: judgementConfig(object(root.judgement, "$.judgement"), "$.judgement"),
            selection: selectionConfig(object(root.selection, "$.selection"), "$.selection"),
            ...optionalBlocks,
        },
        defaulted,
    };
}

const SESSIONS_KEYS = ["tool", "manager", "profile", "binary"];
const WORKSPACE_KEYS = ["root"];
const NAMING_KEYS = ["model", "effort"];
const RUNNER_KEYS = ["grills", "parallel", "merges", "intervalMinutes", "updateCheckMinutes"];
const MERGE_KEYS = ["method", "askAgainIterations"];
const OBSOLESCENCE_KEYS = ["fullJudgementAfterDays"];
const MERGE_METHODS: readonly string[] = ["merge", "squash", "rebase"];
const REVIEW_KEYS = ["tiers", "team", "security", "external"];
const ADVICE_KEYS = ["enabled", "judge", "stages"];
const ADVICE_STAGE_KEYS = ["model", "effort", "pin"];
const TEAMMATES_KEYS = ["codex"];
const TEAMMATES_CODEX_KEYS = ["mode", "minWeeklyRemainingPercent"];
const TEAMMATES_CODEX_MODES: readonly string[] = ["auto", "off"];
const EXTERNAL_KEYS = ["waitMinutes", "runMinutes", "answerWaitMinutes", "rounds", "bots"];

// Design D13. The filled values are validated afterwards, by the caller. `label` names the
// block in the list of defaulted keys.
function fill(
    given: Json,
    path: string,
    keys: readonly string[],
    shipped: Json,
    label: string,
    defaulted: string[],
): Json {
    rejectUnknownKeys(given, keys, path);
    const filled: Json = { ...given };
    for (const key of keys) {
        if (!(key in given)) {
            filled[key] = shipped[key];
            defaulted.push(`${label}.${key}`);
        }
    }
    return filled;
}

function overlay(
    root: Json,
    block: Exclude<keyof ConfigDefaults, "hosts">,
    keys: readonly string[],
    defaults: ConfigDefaults,
    defaulted: string[],
): Json {
    const path = `$.${block}`;
    const given = block in root ? object(root[block], path) : {};
    return fill(given, path, keys, defaults[block], block, defaulted);
}

// `review.external` fills key by key, so a file may set `bots` alone (spec review-bots,
// "Review bot settings"). When the block is absent the whole of it is already defaulted.
function overlayExternal(root: Json, review: Json, defaults: ConfigDefaults, defaulted: string[]) {
    const given = object(root.review, "$.review").external;
    if (given === undefined) {
        return review;
    }
    const path = "$.review.external";
    const shipped = object(defaults.review.external, path);
    const filled = fill(
        object(given, path),
        path,
        EXTERNAL_KEYS,
        shipped,
        "review.external",
        defaulted,
    );
    return { ...review, external: filled };
}

// `teammates.codex` fills key by key, so a file may set `mode` alone. An absent `codex` entry,
// like an absent block, is defaulted whole.
function overlayTeammates(root: Json, defaults: ConfigDefaults, defaulted: string[]): Json {
    const given = "teammates" in root ? object(root.teammates, "$.teammates") : {};
    rejectUnknownKeys(given, TEAMMATES_KEYS, "$.teammates");
    const path = "$.teammates.codex";
    const shipped = object(object(defaults.teammates, "$.teammates").codex, path);
    const codex = fill(
        "codex" in given ? object(given.codex, path) : {},
        path,
        TEAMMATES_CODEX_KEYS,
        shipped,
        "teammates.codex",
        defaulted,
    );
    return { codex };
}

// `advice.stages` fills stage by stage and each stage key by key, so a file may set
// `advice.stages.implement.pin` alone (design D3). An absent stage is defaulted whole.
function overlayAdviceStages(advice: Json, defaults: ConfigDefaults, defaulted: string[]): Json {
    const shipped = object(object(defaults.advice, "$.advice").stages, "$.advice.stages");
    const path = "$.advice.stages";
    const given = object(advice.stages, path);
    rejectUnknownKeys(given, ADVISED_STAGES, path);
    const filled: Json = {};
    for (const stage of ADVISED_STAGES) {
        if (stage in given) {
            filled[stage] = fill(
                object(given[stage], `${path}.${stage}`),
                `${path}.${stage}`,
                ADVICE_STAGE_KEYS,
                object(shipped[stage], `${path}.${stage}`),
                `advice.stages.${stage}`,
                defaulted,
            );
        } else {
            filled[stage] = shipped[stage];
            defaulted.push(`advice.stages.${stage}`);
        }
    }
    return { ...advice, stages: filled };
}

// `advice.judge` fills key by key like a stage entry, so a file may set `model` alone and keep
// the shipped effort (spec label-contract, "Configuration holds advice settings").
function overlayAdvice(root: Json, defaults: ConfigDefaults, defaulted: string[]): Json {
    const given = "advice" in root ? object(root.advice, "$.advice") : {};
    let filled = overlay(root, "advice", ADVICE_KEYS, defaults, defaulted);
    if ("judge" in given) {
        const path = "$.advice.judge";
        const shipped = object(object(defaults.advice, "$.advice").judge, path);
        const judge = fill(
            object(given.judge, path),
            path,
            NAMING_KEYS,
            shipped,
            "advice.judge",
            defaulted,
        );
        filled = { ...filled, judge };
    }
    return "stages" in given ? overlayAdviceStages(filled, defaults, defaulted) : filled;
}

function adviceConfig(entry: Json, path: string): AdviceConfig {
    const enabled = boolean(entry, "enabled", path);
    const judge = selectionConfig(object(entry.judge, `${path}.judge`), `${path}.judge`);
    const given = object(entry.stages, `${path}.stages`);
    const stages = {} as AdviceConfig["stages"];
    for (const stage of ADVISED_STAGES) {
        const stagePath = `${path}.stages.${stage}`;
        const value = object(given[stage], stagePath);
        stages[stage] = {
            ...modelSettings(value, stagePath),
            pin: boolean(value, "pin", stagePath),
        };
    }
    return { enabled, judge, stages };
}

function optionalConfig(
    root: Json,
    defaults: ConfigDefaults,
    home: string,
): Pick<
    AutonomousConfig,
    | "sessions"
    | "workspace"
    | "naming"
    | "runner"
    | "review"
    | "merge"
    | "obsolescence"
    | "hosts"
    | "advice"
    | "teammates"
> & {
    defaulted: string[];
} {
    const defaulted: string[] = [];
    const sessions = overlay(root, "sessions", SESSIONS_KEYS, defaults, defaulted);
    const workspace = overlay(root, "workspace", WORKSPACE_KEYS, defaults, defaulted);
    const naming = overlay(root, "naming", NAMING_KEYS, defaults, defaulted);
    const runner = overlay(root, "runner", RUNNER_KEYS, defaults, defaulted);
    const review = overlay(root, "review", REVIEW_KEYS, defaults, defaulted);
    const external = "review" in root ? overlayExternal(root, review, defaults, defaulted) : review;
    const merge = overlay(root, "merge", MERGE_KEYS, defaults, defaulted);
    const obsolescence = overlay(root, "obsolescence", OBSOLESCENCE_KEYS, defaults, defaulted);
    // An array does not overlay key by key: a list in the file replaces the shipped one whole.
    let hosts = root.hosts;
    if (!("hosts" in root)) {
        hosts = defaults.hosts;
        defaulted.push("hosts");
    }
    const advice = overlayAdvice(root, defaults, defaulted);
    const teammates = overlayTeammates(root, defaults, defaulted);
    return {
        sessions: sessionsConfig(sessions, "$.sessions"),
        workspace: workspaceConfig(workspace, "$.workspace", home),
        naming: modelSettings(naming, "$.naming"),
        runner: runnerConfig(runner, "$.runner"),
        review: reviewConfig(external, "$.review"),
        merge: mergeConfig(merge, "$.merge"),
        obsolescence: obsolescenceConfig(obsolescence, "$.obsolescence"),
        hosts: hostsConfig(hosts, "$.hosts"),
        advice: adviceConfig(advice, "$.advice"),
        teammates: teammatesConfig(teammates, "$.teammates"),
        defaulted,
    };
}

const SESSION_TOOLS: readonly string[] = ["claude", "codex"];

function isSessionTool(value: string): value is SessionTool {
    return SESSION_TOOLS.includes(value);
}

function nullableString(entry: Json, key: string, path: string): string | null {
    const value = entry[key];
    if (value === null) {
        return null;
    }
    if (typeof value !== "string") {
        throw new ParseError(`${path}.${key} must be a string or null`);
    }
    if (value === "") {
        throw new ParseError(`${path}.${key} must not be empty`);
    }
    return value;
}

function sessionsConfig(entry: Json, path: string): SessionsConfig {
    const tool = string(entry, "tool", path);
    if (!isSessionTool(tool)) {
        throw new ParseError(`${path}.tool must be "claude" or "codex"`);
    }
    const manager = string(entry, "manager", path);
    if (!isSessionManagerName(manager)) {
        const names = SESSION_MANAGER_NAMES.map((name) => `"${name}"`).join(" or ");
        throw new ParseError(`${path}.manager must be ${names}`);
    }
    return {
        tool,
        manager,
        profile: nullableString(entry, "profile", path),
        binary: nullableString(entry, "binary", path),
    };
}

function workspaceConfig(entry: Json, path: string, home: string): WorkspaceConfig {
    const root = string(entry, "root", path);
    if (root === "") {
        throw new ParseError(`${path}.root must not be empty`);
    }
    return { root: expandHome(root, home) };
}

function integerAtLeast(entry: Json, key: string, path: string, min: number): number {
    const value = number(entry, key, path);
    if (!Number.isInteger(value) || value < min) {
        throw new ParseError(`${path}.${key} must be an integer >= ${min}`);
    }
    return value;
}

function runnerConfig(entry: Json, path: string): RunnerConfig {
    return {
        grills: integerAtLeast(entry, "grills", path, 0),
        parallel: integerAtLeast(entry, "parallel", path, 0),
        merges: integerAtLeast(entry, "merges", path, 0),
        intervalMinutes: integerAtLeast(entry, "intervalMinutes", path, 1),
        updateCheckMinutes: integerAtLeast(entry, "updateCheckMinutes", path, 0),
    };
}

function teammatesConfig(entry: Json, path: string): TeammatesConfig {
    const codexPath = `${path}.codex`;
    const codex = object(entry.codex, codexPath);
    const share = number(codex, "minWeeklyRemainingPercent", codexPath);
    if (share < 0 || share > 100) {
        throw new ParseError(`${codexPath}.minWeeklyRemainingPercent must be between 0 and 100`);
    }
    return {
        codex: {
            mode: oneOf(codex, "mode", codexPath, TEAMMATES_CODEX_MODES) as "auto" | "off",
            minWeeklyRemainingPercent: share,
        },
    };
}

function mergeConfig(entry: Json, path: string): MergeConfig {
    return {
        method: oneOf(entry, "method", path, MERGE_METHODS) as MergeMethod,
        askAgainIterations: integerAtLeast(entry, "askAgainIterations", path, 1),
    };
}

function obsolescenceConfig(entry: Json, path: string): ObsolescenceConfig {
    return { fullJudgementAfterDays: integerAtLeast(entry, "fullJudgementAfterDays", path, 1) };
}

function hostsConfig(value: unknown, path: string): HostConfig[] {
    const seen = new Map<string, number>();
    return array(value, path).map((raw, index) => {
        const entryPath = `${path}[${index}]`;
        const entry = object(raw, entryPath);
        rejectUnknownKeys(entry, ["label"], entryPath);
        const label = string(entry, "label", entryPath);
        if (label === "") {
            throw new ParseError(`${entryPath}.label must not be empty`);
        }
        const key = label.toLowerCase();
        const first = seen.get(key);
        if (first !== undefined) {
            throw new ParseError(
                `${entryPath}.label repeats ${label} (already at ${path}[${first}].label)`,
            );
        }
        seen.set(key, index);
        return { label };
    });
}

export function expandHome(value: string, home: string): string {
    if (value === "~") {
        return home;
    }
    return value.startsWith("~/") ? join(home, value.slice(2)) : value;
}

// The defaults file ships with the plugin, so one that does not parse is a
// defect of the plugin, not user input: it throws.
function readDefaults(): ConfigDefaults {
    try {
        const root = object(JSON.parse(readFileSync(DEFAULTS_PATH, "utf8")), "$");
        rejectUnknownKeys(
            root,
            [
                "sessions",
                "workspace",
                "naming",
                "runner",
                "review",
                "merge",
                "obsolescence",
                "hosts",
                "advice",
                "teammates",
            ],
            "$",
        );
        const defaults = {
            sessions: object(root.sessions, "$.sessions"),
            workspace: object(root.workspace, "$.workspace"),
            naming: object(root.naming, "$.naming"),
            runner: object(root.runner, "$.runner"),
            review: object(root.review, "$.review"),
            merge: object(root.merge, "$.merge"),
            obsolescence: object(root.obsolescence, "$.obsolescence"),
            hosts: array(root.hosts, "$.hosts"),
            advice: object(root.advice, "$.advice"),
            teammates: object(root.teammates, "$.teammates"),
        };
        optionalConfig({}, defaults, "/");
        return defaults;
    } catch (error) {
        throw new Error(`${DEFAULTS_PATH}: ${(error as Error).message}`, { cause: error });
    }
}

function sourceRules(entry: Json, path: string): SourceRules {
    const enabled = boolean(entry, "enabled", path);
    const scope = optional(entry, "scope", path, scopeValue);
    const aliases = optional(entry, "aliases", path, aliasesValue);
    return {
        enabled,
        ...(scope === undefined ? {} : { scope }),
        ...(aliases === undefined ? {} : { aliases }),
    };
}

function scopeValue(parent: Json, key: string, path: string): Scope {
    const value = string(parent, key, path);
    if (!isScope(value)) {
        throw new ParseError(`${path}.${key} must be "work" or "personal"`);
    }
    return value;
}

function aliasesValue(
    parent: Json,
    key: string,
    path: string,
): Partial<Record<ContractLabel, string[]>> {
    const entry = object(parent[key], `${path}.${key}`);
    const aliasPath = `${path}.${key}`;
    const result: Partial<Record<ContractLabel, string[]>> = {};
    for (const label of Object.keys(entry)) {
        // A label outside the groups is set by a person or by the runner, never inferred,
        // so it has no aliases.
        if (!isContractLabel(label) || isUngroupedLabel(label)) {
            throw new ParseError(`${aliasPath}.${label} is not a recognised field`);
        }
        const values = stringArray(entry, label, aliasPath);
        for (const value of values) {
            if (value === "" || isContractLabel(value)) {
                throw new ParseError(
                    `${aliasPath}.${label} must hold legacy names, not contract labels`,
                );
            }
        }
        result[label] = values;
    }
    return result;
}

function stageMapping(value: unknown, path: string): StageMapping {
    const entry = object(value, path);
    const result: Partial<Record<StageLabel, string>> = {};
    for (const key of Object.keys(entry)) {
        if (!isStageLabel(key)) {
            throw new ParseError(`${path}.${key} is not a stage label`);
        }
        result[key] = nonEmpty(entry, key, path);
    }
    return result;
}

function linearStates(
    parent: Json,
    key: string,
    path: string,
): Readonly<Record<string, StageMapping>> {
    const teams = object(parent[key], `${path}.${key}`);
    return Object.fromEntries(
        Object.keys(teams).map((team) => [
            team,
            stageMapping(teams[team], `${path}.${key}.${team}`),
        ]),
    );
}

function beadsStates(parent: Json, key: string, path: string): StageMapping {
    const mapping = stageMapping(parent[key], `${path}.${key}`);
    for (const [stage, status] of Object.entries(mapping)) {
        if (status === "closed") {
            throw new ParseError(
                `${path}.${key}.${stage} is "closed", a finished status; a stage cannot map to it`,
            );
        }
    }
    return mapping;
}

function linearConfig(entry: Json, path: string): LinearConfig {
    rejectUnknownKeys(entry, ["enabled", "scope", "aliases", "states"], path);
    const states = optional(entry, "states", path, linearStates);
    return { ...sourceRules(entry, path), ...(states === undefined ? {} : { states }) };
}

function beadsConfig(entry: Json, path: string): BeadsConfig {
    rejectUnknownKeys(entry, ["enabled", "scope", "aliases", "directory", "states"], path);
    const rules = sourceRules(entry, path);
    const states = optional(entry, "states", path, beadsStates);
    const directory = string(entry, "directory", path);
    if (directory === "") {
        throw new ParseError(`${path}.directory must not be empty`);
    }
    return { ...rules, directory, ...(states === undefined ? {} : { states }) };
}

const REPO = /^[^/\s]+\/[^/\s]+$/;

function githubConfig(entry: Json, path: string): GithubConfig {
    rejectUnknownKeys(entry, ["enabled", "scope", "aliases", "repos"], path);
    const rules = sourceRules(entry, path);
    const repos = stringArray(entry, "repos", path);
    const invalid = repos.findIndex((repo) => !REPO.test(repo));
    if (invalid !== -1) {
        throw new ParseError(`${path}.repos[${invalid}] must be "owner/name"`);
    }
    return { ...rules, repos };
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

function modelSettings(entry: Json, path: string): SelectionConfig {
    const model = string(entry, "model", path);
    if (model === "") {
        throw new ParseError(`${path}.model must not be empty`);
    }
    const effort = string(entry, "effort", path);
    if (!EFFORTS.includes(effort)) {
        throw new ParseError(`${path}.effort must be one of ${EFFORTS.join(", ")}`);
    }
    return { model, effort };
}

function judgementConfig(entry: Json, path: string): JudgementConfig {
    rejectUnknownKeys(entry, ["model", "effort", "threshold", "cap", "batch"], path);
    const { model, effort } = modelSettings(entry, path);
    const threshold = number(entry, "threshold", path);
    if (threshold < 0 || threshold > 1) {
        throw new ParseError(`${path}.threshold must be between 0 and 1`);
    }
    const cap = number(entry, "cap", path);
    if (!Number.isInteger(cap) || cap < 0) {
        throw new ParseError(`${path}.cap must be an integer >= 0`);
    }
    const batch = number(entry, "batch", path);
    if (!Number.isInteger(batch) || batch < 1) {
        throw new ParseError(`${path}.batch must be an integer >= 1`);
    }
    return { model, effort, threshold, cap, batch };
}

function selectionConfig(entry: Json, path: string): SelectionConfig {
    rejectUnknownKeys(entry, ["model", "effort"], path);
    return modelSettings(entry, path);
}

const LEVELS = ["low", "medium", "high", "xhigh", "max"];
const ROW_KEYS = ["reviewer", "model", "effort", "level"];

// The `review` block (review-team design D12). `blockPath` is where it sits, so errors name
// the full path.
function reviewConfig(entry: Json, blockPath: string): ReviewConfig {
    rejectUnknownKeys(entry, REVIEW_KEYS, blockPath);
    return {
        tiers: tiersConfig(object(entry.tiers, `${blockPath}.tiers`), `${blockPath}.tiers`),
        team: teamConfig(object(entry.team, `${blockPath}.team`), `${blockPath}.team`),
        security: securityConfig(
            object(entry.security, `${blockPath}.security`),
            `${blockPath}.security`,
        ),
        external: externalConfig(
            object(entry.external, `${blockPath}.external`),
            `${blockPath}.external`,
        ),
    };
}

const BOT_KEYS = ["id", "login", "check", "mention"];

function externalConfig(entry: Json, path: string): ExternalReviewConfig {
    rejectUnknownKeys(entry, EXTERNAL_KEYS, path);
    return {
        waitMinutes: integerAtLeast(entry, "waitMinutes", path, 0),
        runMinutes: integerAtLeast(entry, "runMinutes", path, 0),
        answerWaitMinutes: integerAtLeast(entry, "answerWaitMinutes", path, 0),
        rounds: integerAtLeast(entry, "rounds", path, 1),
        bots: botsConfig(entry.bots, `${path}.bots`),
    };
}

function botsConfig(value: unknown, path: string): ReviewBot[] {
    const bots = array(value, path).map((bot, index) =>
        botConfig(object(bot, `${path}[${index}]`), `${path}[${index}]`),
    );
    bots.forEach((bot, index) => {
        const first = bots.findIndex((other) => other.id === bot.id);
        if (first !== index) {
            throw new ParseError(
                `${path}[${index}].id repeats ${bot.id} (already at ${path}[${first}])`,
            );
        }
    });
    return bots;
}

function botConfig(entry: Json, path: string): ReviewBot {
    rejectUnknownKeys(entry, BOT_KEYS, path);
    return {
        id: nonEmpty(entry, "id", path),
        login: nonEmpty(entry, "login", path),
        check: nonEmpty(entry, "check", path),
        mention: nullableString(entry, "mention", path),
    };
}

function tiersConfig(entry: Json, path: string): ReviewConfig["tiers"] {
    rejectUnknownKeys(entry, ["S", "M"], path);
    return {
        S: tierThreshold(object(entry.S, `${path}.S`), `${path}.S`),
        M: tierThreshold(object(entry.M, `${path}.M`), `${path}.M`),
    };
}

function tierThreshold(entry: Json, path: string): TierThreshold {
    rejectUnknownKeys(entry, ["maxLines", "maxFiles"], path);
    return {
        maxLines: integerAtLeast(entry, "maxLines", path, 1),
        maxFiles: integerAtLeast(entry, "maxFiles", path, 1),
    };
}

function teamConfig(entry: Json, path: string): ReviewConfig["team"] {
    rejectUnknownKeys(entry, TIERS, path);
    return {
        S: tierRows(entry.S, `${path}.S`),
        M: tierRows(entry.M, `${path}.M`),
        L: tierRows(entry.L, `${path}.L`),
    };
}

function tierRows(value: unknown, path: string): TeamRow[] {
    const rows = array(value, path);
    if (rows.length === 0) {
        throw new ParseError(`${path} must not be empty`);
    }
    const parsed = rows.map((row, index) =>
        teamRow(object(row, `${path}[${index}]`), `${path}[${index}]`),
    );
    rejectRepeatedReviewer(parsed, path);
    return parsed;
}

// Rows of one reviewer share its brief and its output file, so a tier may not repeat one.
function rejectRepeatedReviewer(rows: TeamRow[], path: string): void {
    rows.forEach((row, index) => {
        const first = rows.findIndex((other) => other.reviewer === row.reviewer);
        if (first !== index) {
            throw new ParseError(
                `${path}[${index}].reviewer repeats ${row.reviewer} (already at ${path}[${first}])`,
            );
        }
    });
}

function isReviewerId(value: string): value is ReviewerId {
    return (REVIEWER_IDS as readonly string[]).includes(value);
}

function oneOf(entry: Json, key: string, path: string, allowed: readonly string[]): string {
    const value = string(entry, key, path);
    if (!allowed.includes(value)) {
        throw new ParseError(`${path}.${key} must be one of ${allowed.join(", ")}`);
    }
    return value;
}

function effortOf(entry: Json, key: string, path: string): string {
    return oneOf(entry, key, path, EFFORTS);
}

function nonEmpty(entry: Json, key: string, path: string): string {
    const value = string(entry, key, path);
    if (value === "") {
        throw new ParseError(`${path}.${key} must not be empty`);
    }
    return value;
}

function teamRow(entry: Json, path: string): TeamRow {
    rejectUnknownKeys(entry, ROW_KEYS, path);
    const reviewer = string(entry, "reviewer", path);
    if (!isReviewerId(reviewer)) {
        throw new ParseError(`${path}.reviewer must be one of ${REVIEWER_IDS.join(", ")}`);
    }
    const model = optional(entry, "model", path, nonEmpty);
    const effort = optional(entry, "effort", path, effortOf);
    const level = optional(entry, "level", path, (parent, key, at) =>
        oneOf(parent, key, at, LEVELS),
    );
    return {
        reviewer,
        ...(model === undefined ? {} : { model }),
        ...(effort === undefined ? {} : { effort }),
        ...(level === undefined ? {} : { level }),
    };
}

function securityConfig(entry: Json, path: string): ReviewConfig["security"] {
    rejectUnknownKeys(entry, ["pathPatterns", "linePatterns", "model", "effort"], path);
    const model = optional(entry, "model", path, nonEmpty);
    const effort = optional(entry, "effort", path, effortOf);
    return {
        pathPatterns: patterns(entry, "pathPatterns", path),
        linePatterns: patterns(entry, "linePatterns", path),
        ...(model === undefined ? {} : { model }),
        ...(effort === undefined ? {} : { effort }),
    };
}

// An empty source matches everything, so it would put the security reviewer on every review.
function patterns(entry: Json, key: string, path: string): string[] {
    const sources = stringArray(entry, key, path);
    sources.forEach((source, index) => {
        if (source === "") {
            throw new ParseError(`${path}.${key}[${index}] must not be empty`);
        }
        try {
            new RegExp(source);
        } catch {
            throw new ParseError(`${path}.${key}[${index}] must be a valid regular expression`);
        }
    });
    return sources;
}

// The shipped `review` block, for a run with no configuration file.
export function shippedReview(): ReviewConfig {
    return reviewConfig(SHIPPED_DEFAULTS.review, "$.review");
}

// The shipped `advice` block, for a fixture that needs a whole configuration.
export function shippedAdvice(): AdviceConfig {
    return adviceConfig(SHIPPED_DEFAULTS.advice, "$.advice");
}

// Last, so every constant the validators read is initialised first.
const SHIPPED_DEFAULTS = readDefaults();
