// The record of a QA, `qa.json` (spec qa-evidence, "The record of a QA" and "An invalid record
// publishes nothing"; design D6). The agent writes it; the QA comment mode refuses the whole record,
// naming every field at fault, before it uploads or posts anything. Only the rules that read the
// record itself live here: whether an evidence file exists, and how large it is, are the mode's to
// read and `limits.ts`'s to judge.

import { nonEmpty, oneLine } from "../review-team/schema.ts";
import {
    array,
    boolean,
    choice,
    type Json,
    number,
    object,
    optional,
    ParseError,
    string,
    stringArray,
} from "../validate.ts";
import { QA_EVIDENCE_DIR } from "./receipt.ts";

export const QA_SCHEMA = "autonomous.qa.v1";

const VERDICTS = ["passed", "flaky", "failed", "not run", "skipped", "pre-existing"] as const;
export type Verdict = (typeof VERDICTS)[number];

const EVIDENCE_KINDS = ["image", "gif", "video", "text", "withheld"] as const;
type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

const ROLES = ["before", "after"] as const;
type EvidenceRole = (typeof ROLES)[number];

// The two reasons of a QA skip (spec qa-stage): the change reaches no end user, or what it reaches
// cannot be run on this machine.
const SKIP_REASONS = ["no-end-user", "not-runnable-here"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

interface EvidenceBase {
    caption: string;
    commit?: string; // the commit the capture was taken on; required when it has a role
    role?: EvidenceRole;
    failing?: boolean; // a capture of a flaky scenario's failing run
}

export interface FileEvidence extends EvidenceBase {
    kind: "image" | "gif" | "video";
    path: string; // under evidence/, relative to the attempt's directory
}

// Evidence as text, only when no image of it could be made: the tool that was missing is named.
interface TextEvidence extends EvidenceBase {
    kind: "text";
    text: string;
    missingTool: string;
}

// A capture the verdict check refused: never uploaded, described in words with the reason.
interface WithheldEvidence extends EvidenceBase {
    kind: "withheld";
    description: string;
    reason: string;
}

export type QaEvidence = FileEvidence | TextEvidence | WithheldEvidence;

export interface QaMock {
    name: string;
    writtenByQa: boolean; // false for a mock the repository ships
    followUp?: string; // the proposed task for a real one
}

// The repeats of a flaky scenario's reproduction: how many ran and how many failed, which is none,
// since a repeat that fails makes the scenario `failed`.
export interface QaRepeats {
    runs: number;
    failed: number;
}

interface QaFinding {
    thread?: string; // the finding thread's URL
    followUp?: string; // the proposed follow-up task, for a pre-existing finding
    fix?: string; // the commit that fixed it
}

export interface QaScenario {
    id: string;
    changedBy?: string[]; // a replay only: the later commits that changed its behaviour
    title: string;
    source: string; // where it comes from: an acceptance criterion, the proposal, exploration
    steps: string[];
    expected: string;
    verdict: Verdict;
    ranOn: string[]; // every commit it ran on: the base, the head, a fixed head; none when not run
    reason?: string; // why a scenario was not run
    missing?: string; // what a skipped scenario needs
    evidence: QaEvidence[];
    mocks: QaMock[];
    finding?: QaFinding;
    repeats?: QaRepeats; // a flaky scenario only
}

export interface QaSkip {
    reason: SkipReason;
    justification: { file: string; why: string }[];
    missing?: string;
}

// What a replay (a wrap-up attempt's record, design D4) replays: the last QA comment before it, the
// QA's or an earlier replay's, and the commit that comment tested.
export interface QaReplays {
    comment: string; // the URL of that QA comment
    commit: string; // the commit it tested
}

export interface QaRecord {
    schema: typeof QA_SCHEMA;
    commit: string; // the commit tested; for a replay, the one it ran on
    base: string; // the merge base
    scenarios: QaScenario[]; // empty for a QA skip
    skip?: QaSkip;
    replays?: QaReplays; // a replay only
}

// `faults` holds one entry per fault; `error` is the same, led by the file.
export type QaRecordResult =
    | { ok: true; value: QaRecord }
    | { ok: false; error: string; faults: string[] };

type Faults = string[];
type Reader = (parent: Json, path: string, faults: Faults) => unknown;
type Readers = Readonly<Record<string, Reader>>;

const ID = /^[\w.-]+$/u;
const COMMIT = /^[0-9a-f]{7,40}$/u;
const HTTP_URL = /^https?:\/\/\S+$/u;

function fail(message: string): never {
    throw new ParseError(message);
}

function shaped(parent: Json, key: string, path: string, pattern: RegExp, what: string): string {
    const value = string(parent, key, path);
    return pattern.test(value)
        ? value
        : fail(`${path}.${key} must be ${what} (got ${JSON.stringify(value)})`);
}

function commitId(parent: Json, key: string, path: string): string {
    return shaped(parent, key, path, COMMIT, "a commit id");
}

// Two ids of one commit: a short id is a prefix of the full one.
export function sameCommit(left: string, right: string): boolean {
    return left.startsWith(right) || right.startsWith(left);
}

function commitIds(parent: Json, key: string, path: string): string[] {
    return stringArray(parent, key, path).map((value, index) =>
        COMMIT.test(value)
            ? value
            : fail(`${path}.${key}[${index}] must be a commit id (got ${JSON.stringify(value)})`),
    );
}

// A whole number, at least `least`.
function count(parent: Json, key: string, path: string, least: number): number {
    const value = number(parent, key, path);
    return Number.isInteger(value) && value >= least
        ? value
        : fail(`${path}.${key} must be a whole number of at least ${least} (got ${value})`);
}

function httpUrl(parent: Json, key: string, path: string): string {
    const value = shaped(parent, key, path, HTTP_URL, "a URL");
    return URL.canParse(value)
        ? value
        : fail(`${path}.${key} must be a URL (got ${JSON.stringify(value)})`);
}

// Runs one read, keeping its error so that every fault of the record is reported together.
function tried<T>(faults: Faults, read: () => T): T | undefined {
    try {
        return read();
    } catch (error) {
        if (!(error instanceof ParseError)) {
            throw error;
        }
        faults.push(error.message);
    }
    return undefined;
}

// Reads each field by itself, and names every field the object carries that the schema does not.
function readFields(parent: Json, path: string, readers: Readers, faults: Faults): Json {
    for (const key of Object.keys(parent).filter((name) => !(name in readers))) {
        faults.push(`${path}.${key} is not a recognised field`);
    }
    const fields: Json = {};
    for (const [key, read] of Object.entries(readers)) {
        const value = tried(faults, () => read(parent, path, faults));
        if (value !== undefined) {
            fields[key] = value;
        }
    }
    return fields;
}

// The object, or undefined when it or any of its fields is at fault (the faults are kept).
function readAs<T>(value: unknown, path: string, readers: Readers, faults: Faults): T | undefined {
    const parent = tried(faults, () => object(value, path));
    if (parent === undefined) {
        return undefined;
    }
    const before = faults.length;
    const fields = readFields(parent, path, readers, faults);
    return faults.length === before ? (fields as unknown as T) : undefined;
}

function items<T>(
    parent: Json,
    key: string,
    path: string,
    read: (value: unknown, path: string) => T | undefined,
): T[] {
    return array(parent[key], `${path}.${key}`)
        .map((value, index) => read(value, `${path}.${key}[${index}]`))
        .filter((value): value is T => value !== undefined);
}

// Spec "An invalid record publishes nothing": evidence is under the attempt's evidence directory,
// named relative to the attempt's directory.
function evidencePath(parent: Json, path: string): string {
    const value = nonEmpty(parent, "path", path);
    const prefix = `${QA_EVIDENCE_DIR}/`;
    const segments = value.slice(prefix.length).split("/");
    if (
        !value.startsWith(prefix) ||
        value.includes("\\") ||
        segments.some((segment) => ["", ".", ".."].includes(segment))
    ) {
        throw new ParseError(
            `${path}.path ${JSON.stringify(value)} is outside the evidence directory: it must be a relative path under ${prefix} with no ".." segment`,
        );
    }
    return value;
}

function role(parent: Json, path: string): EvidenceRole | undefined {
    const value = optional(parent, "role", path, (from, key, at) => choice(from, key, at, ROLES));
    if (value !== undefined && !("commit" in parent)) {
        throw new ParseError(`${path}.commit is required when ${path}.role is set`);
    }
    return value;
}

const EVIDENCE_COMMON: Readers = {
    kind: (parent, path) => choice(parent, "kind", path, EVIDENCE_KINDS),
    caption: (parent, path) => oneLine(parent, "caption", path),
    commit: (parent, path) => optional(parent, "commit", path, commitId),
    role,
    failing: (parent, path) => optional(parent, "failing", path, boolean),
};

const FILE_READERS: Readers = { ...EVIDENCE_COMMON, path: evidencePath };

const EVIDENCE_READERS: Readonly<Record<EvidenceKind, Readers>> = {
    image: FILE_READERS,
    gif: FILE_READERS,
    video: FILE_READERS,
    text: {
        ...EVIDENCE_COMMON,
        text: (parent, path) => nonEmpty(parent, "text", path),
        missingTool: (parent, path) => nonEmpty(parent, "missingTool", path),
    },
    // A withheld capture says what it showed and why it is not shown: both are required.
    withheld: {
        ...EVIDENCE_COMMON,
        description: (parent, path) => nonEmpty(parent, "description", path),
        reason: (parent, path) => nonEmpty(parent, "reason", path),
    },
};

function evidence(value: unknown, path: string, faults: Faults): QaEvidence | undefined {
    const kind = tried(faults, () => choice(object(value, path), "kind", path, EVIDENCE_KINDS));
    return kind === undefined
        ? undefined
        : readAs<QaEvidence>(value, path, EVIDENCE_READERS[kind], faults);
}

const MOCK_READERS: Readers = {
    name: (parent, path) => oneLine(parent, "name", path),
    writtenByQa: (parent, path) => boolean(parent, "writtenByQa", path),
    followUp: (parent, path) => optional(parent, "followUp", path, oneLine),
};

const REPEATS_READERS: Readers = {
    runs: (parent, path) => count(parent, "runs", path, 1),
    failed: (parent, path) => count(parent, "failed", path, 0),
};

const FINDING_READERS: Readers = {
    thread: (parent, path) => optional(parent, "thread", path, httpUrl),
    followUp: (parent, path) => optional(parent, "followUp", path, oneLine),
    fix: (parent, path) => optional(parent, "fix", path, commitId),
};

function steps(parent: Json, path: string): string[] {
    const values = stringArray(parent, "steps", path);
    if (values.length === 0) {
        throw new ParseError(`${path}.steps must hold at least one step`);
    }
    const empty = values.findIndex((step) => step.trim() === "");
    if (empty !== -1) {
        throw new ParseError(`${path}.steps[${empty}] must not be empty`);
    }
    return values;
}

const SCENARIO_READERS: Readers = {
    id: (parent, path) => shaped(parent, "id", path, ID, "made of [A-Za-z0-9._-]"),
    changedBy: (parent, path) => optional(parent, "changedBy", path, commitIds),
    title: (parent, path) => oneLine(parent, "title", path),
    source: (parent, path) => oneLine(parent, "source", path),
    steps,
    expected: (parent, path) => nonEmpty(parent, "expected", path),
    verdict: (parent, path) => choice(parent, "verdict", path, VERDICTS),
    ranOn: (parent, path) => commitIds(parent, "ranOn", path),
    reason: (parent, path) => optional(parent, "reason", path, nonEmpty),
    missing: (parent, path) => optional(parent, "missing", path, nonEmpty),
    evidence: (parent, path, faults) =>
        items(parent, "evidence", path, (value, at) => evidence(value, at, faults)),
    mocks: (parent, path, faults) =>
        items(parent, "mocks", path, (value, at) =>
            readAs<QaMock>(value, at, MOCK_READERS, faults),
        ),
    finding: (parent, path, faults) =>
        "finding" in parent
            ? readAs<QaFinding>(parent.finding, `${path}.finding`, FINDING_READERS, faults)
            : undefined,
    repeats: (parent, path, faults) =>
        "repeats" in parent
            ? readAs<QaRepeats>(parent.repeats, `${path}.repeats`, REPEATS_READERS, faults)
            : undefined,
};

const NEEDS_EVIDENCE: readonly Verdict[] = ["passed", "flaky", "failed", "pre-existing"];

type ScenarioRule = (scenario: QaScenario, path: string) => string | undefined;

// Spec "A flaky scenario's record holds its failing run and its repeats": a scenario that failed
// and passed every repeat of another teammate's reproduction keeps a capture of its failing run,
// counts its repeats and proposes a follow-up task. No other verdict carries either mark.
const FLAKY_RULES: readonly ScenarioRule[] = [
    (scenario, path) =>
        scenario.verdict === "flaky" && !scenario.evidence.some(({ failing }) => failing === true)
            ? `${path}.evidence holds no capture of the failing run: a flaky scenario keeps at least one, marked "failing": true`
            : undefined,
    (scenario, path) =>
        scenario.verdict === "flaky" && scenario.repeats === undefined
            ? `${path}.repeats is required for a flaky scenario: name how many repeats ran and how many of them failed`
            : undefined,
    (scenario, path) =>
        scenario.verdict === "flaky" && (scenario.repeats?.failed ?? 0) > 0
            ? `${path}.repeats.failed is ${scenario.repeats?.failed}: a repeat that fails makes the scenario failed, never flaky`
            : undefined,
    (scenario, path) =>
        scenario.verdict === "flaky" && scenario.finding?.followUp === undefined
            ? `${path}.finding.followUp is required for a flaky scenario: name the proposed follow-up task`
            : undefined,
    (scenario, path) =>
        scenario.verdict !== "flaky" && scenario.repeats !== undefined
            ? `${path}.repeats is only for a flaky scenario, and this one is ${scenario.verdict}`
            : undefined,
    (scenario, path) => {
        const marked = scenario.evidence.findIndex(({ failing }) => failing !== undefined);
        return scenario.verdict !== "flaky" && marked !== -1
            ? `${path}.evidence[${marked}].failing is only for a flaky scenario's failing run, and this one is ${scenario.verdict}`
            : undefined;
    },
];

// Spec "Every verdict has QA evidence" and "A partial QA skip": only not run and skipped may stand
// without evidence, and each says why. A flaky scenario has rules of its own. A pre-existing finding goes to a proposed follow-up task
// (spec qa-stage, "Findings split by where they fail").
const SCENARIO_RULES: readonly ScenarioRule[] = [
    (scenario, path) =>
        NEEDS_EVIDENCE.includes(scenario.verdict) && scenario.evidence.length === 0
            ? `${path}.verdict is ${scenario.verdict} with no QA evidence: a verdict without evidence counts as not run`
            : undefined,
    (scenario, path) =>
        scenario.verdict === "not run" && scenario.reason === undefined
            ? `${path}.reason is required for a scenario that was not run`
            : undefined,
    (scenario, path) =>
        scenario.verdict === "skipped" && scenario.missing === undefined
            ? `${path}.missing is required for a skipped scenario: name what is missing`
            : undefined,
    (scenario, path) =>
        scenario.verdict === "pre-existing" && scenario.finding?.followUp === undefined
            ? `${path}.finding.followUp is required for a pre-existing finding: name the proposed follow-up task`
            : undefined,
    ...FLAKY_RULES,
    (scenario, path) =>
        NEEDS_EVIDENCE.includes(scenario.verdict) && scenario.ranOn.length === 0
            ? `${path}.ranOn must name each commit a scenario that is ${scenario.verdict} ran on`
            : undefined,
    (scenario, path) =>
        !NEEDS_EVIDENCE.includes(scenario.verdict) && scenario.ranOn.length > 0
            ? `${path}.ranOn must be empty: a scenario that is ${scenario.verdict} ran on no commit`
            : undefined,
];

// Spec "A scenario's captures match the commits it ran on": one capture shows one commit, a run
// on the base is the "before" and a run on the head the "after", so that the mode builds the pair.
// A commit its fix superseded keeps its failing capture, whatever its role.
function undeclaredFaults(scenario: QaScenario, path: string): string[] {
    return scenario.evidence.flatMap(({ commit }, index) =>
        commit === undefined || scenario.ranOn.some((ran) => sameCommit(ran, commit))
            ? []
            : [
                  `${path}.evidence[${index}].commit ${commit} is not among the commits ${path}.ranOn names`,
              ],
    );
}

function capturedOn(scenario: QaScenario, commit: string, role?: EvidenceRole): boolean {
    return scenario.evidence.some(
        (item) =>
            item.commit !== undefined &&
            sameCommit(item.commit, commit) &&
            (role === undefined || item.role === role),
    );
}

function supersededByFix(scenario: QaScenario, commit: string): boolean {
    const fix = scenario.finding?.fix;
    return (
        fix !== undefined &&
        !sameCommit(fix, commit) &&
        scenario.ranOn.some((ran) => sameCommit(ran, fix))
    );
}

function headFaults(scenario: QaScenario, path: string, commit: string): string[] {
    if (supersededByFix(scenario, commit)) {
        return capturedOn(scenario, commit)
            ? []
            : [
                  `${path}.ranOn names ${commit}, which its fix superseded, but no capture was taken on it`,
              ];
    }
    return capturedOn(scenario, commit, "after")
        ? []
        : [
              `${path}.ranOn names the head-side commit ${commit}, but no capture with the role "after" was taken on it`,
          ];
}

function baseFaults(scenario: QaScenario, path: string, base: string): string[] {
    const onBase = scenario.ranOn.some((ran) => sameCommit(ran, base));
    if (!onBase) {
        return scenario.verdict === "pre-existing"
            ? [
                  `${path}.ranOn must name the base ${base}: a pre-existing scenario fails the same on it`,
              ]
            : [];
    }
    return capturedOn(scenario, base, "before")
        ? []
        : [
              `${path}.ranOn names the base ${base}, but no capture with the role "before" was taken on it: one capture shows one commit, and the base run is the before`,
          ];
}

// Design D9: a pre-existing failure shows on the base and on the head, so the head ran it too.
function headRunFaults(scenario: QaScenario, path: string, base: string): string[] {
    return scenario.verdict !== "pre-existing" ||
        scenario.ranOn.some((ran) => !sameCommit(ran, base))
        ? []
        : [
              `${path}.ranOn must name a head-side commit besides the base ${base}: a pre-existing scenario fails the same on the head`,
          ];
}

function runFaults(scenario: QaScenario, base: string): string[] {
    const path = `$.scenarios[${scenario.id}]`;
    return [
        ...baseFaults(scenario, path, base),
        ...headRunFaults(scenario, path, base),
        ...scenario.ranOn
            .filter((ran) => !sameCommit(ran, base))
            .flatMap((ran) => headFaults(scenario, path, ran)),
        ...undeclaredFaults(scenario, path),
    ];
}

// The scenario's path names its id when it has a usable one, so the report names the scenario.
function scenarioPath(value: unknown, fallback: string): string {
    const id = typeof value === "object" && value !== null ? (value as Json).id : undefined;
    return typeof id === "string" && ID.test(id) ? `$.scenarios[${id}]` : fallback;
}

function scenario(value: unknown, fallback: string, faults: Faults): QaScenario | undefined {
    const path = scenarioPath(value, fallback);
    const read = readAs<QaScenario>(value, path, SCENARIO_READERS, faults);
    if (read === undefined) {
        return undefined;
    }
    const broken = SCENARIO_RULES.map((rule) => rule(read, path)).filter(
        (fault): fault is string => fault !== undefined,
    );
    faults.push(...broken);
    return broken.length === 0 ? read : undefined;
}

const SKIP_READERS: Readers = {
    reason: (parent, path) => choice(parent, "reason", path, SKIP_REASONS),
    justification: (parent, path, faults) =>
        items(parent, "justification", path, (value, at) =>
            readAs(
                value,
                at,
                {
                    file: (from, where) => nonEmpty(from, "file", where),
                    why: (from, where) => nonEmpty(from, "why", where),
                },
                faults,
            ),
        ),
    missing: (parent, path) => optional(parent, "missing", path, nonEmpty),
};

// Spec "A QA skip publishes a short comment": a change that reaches no end user is justified file
// by file; what cannot be run here names what is missing.
function skipFaults(skip: QaSkip): string[] {
    if (skip.reason === "no-end-user" && skip.justification.length === 0) {
        return ["$.skip.justification must justify each file when the change reaches no end user"];
    }
    return skip.reason === "not-runnable-here" && skip.missing === undefined
        ? ["$.skip.missing is required when what the change reaches cannot be run here"]
        : [];
}

function duplicateIds(ids: readonly string[]): string[] {
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const id of ids) {
        (seen.has(id) ? twice : seen).add(id);
    }
    return [...twice].map((id) => `$.scenarios holds the id ${JSON.stringify(id)} more than once`);
}

// A QA skip holds no scenario that ran; a QA that ran holds at least one.
function shapeFaults(count: number, skipped: boolean): string[] {
    if (skipped) {
        return count === 0 ? [] : ["$.scenarios must be empty for a QA skip"];
    }
    return count === 0 ? ["$.scenarios must hold at least one scenario unless $.skip is set"] : [];
}

function idsOf(parent: Json): string[] {
    const raw: unknown[] = Array.isArray(parent.scenarios) ? parent.scenarios : [];
    return raw
        .map((entry) =>
            typeof entry === "object" && entry !== null ? (entry as Json).id : undefined,
        )
        .filter((id): id is string => typeof id === "string");
}

const NO_REPLAY =
    "a skipped replay publishes no QA comment: a replay record holds at least one replayed scenario and is no QA skip";

// Spec qa-evidence, "The record of a replay": a replay is no QA skip and holds no empty set of
// scenarios; it names the QA comment it replays, and for each scenario the later commits that
// changed its behaviour.
function replayFaults(parent: Json, scenarios: readonly QaScenario[]): string[] {
    if ("skip" in parent || (Array.isArray(parent.scenarios) && parent.scenarios.length === 0)) {
        return [NO_REPLAY];
    }
    return [
        ...("replays" in parent
            ? []
            : [
                  "$.replays is required for a replay: name the QA comment it replays and the commit that comment tested",
              ]),
        ...scenarios
            .filter(({ changedBy }) => (changedBy ?? []).length === 0)
            .map(
                ({ id }) =>
                    `$.scenarios[${id}].changedBy is required for a replayed scenario: name the later commits that changed its behaviour`,
            ),
    ];
}

// What a QA record's shape asks of its scenarios and its skip.
function shapeOf(parent: Json, skip: QaSkip | undefined): string[] {
    return [
        ...(Array.isArray(parent.scenarios)
            ? shapeFaults(parent.scenarios.length, "skip" in parent)
            : []),
        ...(skip === undefined ? [] : skipFaults(skip)),
    ];
}

// Read from the input itself, so that a fault in one scenario does not hide these.
function crossFaults(parent: Json, skip: QaSkip | undefined): string[] {
    return [...duplicateIds(idsOf(parent)), ...shapeOf(parent, skip)];
}

const REPLAYS_READERS: Readers = {
    comment: (parent, path) => httpUrl(parent, "comment", path),
    commit: (parent, path) => commitId(parent, "commit", path),
};

const RECORD_READERS: Readers = {
    schema: (parent, path) => choice(parent, "schema", path, [QA_SCHEMA]),
    commit: (parent, path) => commitId(parent, "commit", path),
    base: (parent, path) => commitId(parent, "base", path),
    scenarios: (parent, path, faults) =>
        items(parent, "scenarios", path, (value, at) => scenario(value, at, faults)),
    skip: (parent, path, faults) =>
        "skip" in parent
            ? readAs<QaSkip>(parent.skip, `${path}.skip`, SKIP_READERS, faults)
            : undefined,
    replays: (parent, path, faults) =>
        "replays" in parent
            ? readAs<QaReplays>(parent.replays, `${path}.replays`, REPLAYS_READERS, faults)
            : undefined,
};

function readRecord(input: unknown, faults: Faults, replay: boolean): QaRecord | undefined {
    const parent = tried(faults, () => object(input, "$"));
    if (parent === undefined) {
        return undefined;
    }
    const fields = readFields(parent, "$", RECORD_READERS, faults);
    const { base, scenarios = [] } = fields as Partial<QaRecord>;
    faults.push(
        ...(replay
            ? [...duplicateIds(idsOf(parent)), ...replayFaults(parent, scenarios)]
            : crossFaults(parent, fields.skip as QaSkip | undefined)),
    );
    if (base !== undefined) {
        faults.push(...scenarios.flatMap((scenario) => runFaults(scenario, base)));
    }
    return fields as unknown as QaRecord;
}

// `file` names the record in the error, which lists every fault found. `replay` holds the record
// to the rules of a wrap-up attempt's replay; without it a record may still carry the replay's
// fields, so that a guard reading any attempt's record accepts both.
export function parseQaRecord(text: string, file: string, replay = false): QaRecordResult {
    let input: unknown;
    try {
        input = JSON.parse(text);
    } catch (error) {
        const fault = `${file} is not valid JSON: ${(error as Error).message}`;
        return { ok: false, error: fault, faults: [fault] };
    }
    const faults: Faults = [];
    const value = readRecord(input, faults, replay);
    return value !== undefined && faults.length === 0
        ? { ok: true, value }
        : { ok: false, error: `${file} is invalid: ${faults.join("; ")}`, faults };
}
