import { parseAttemptId, parseTaskRef, type AttemptId, type TaskRef } from "./attempts/record.ts";
import type { Source } from "./config.ts";
import {
    isSessionManagerName,
    SESSION_MANAGER_NAMES,
    type SessionManagerName,
} from "./sessions/names.ts";
import { STAGES } from "./stages/registry.ts";
import { isStageId, type StageId } from "./stages/stage.ts";
import { isTransitionStage, TRANSITION_STAGES, type TransitionStage } from "./transition/table.ts";

// One answer passed back to a question of a handoff: the question's id and the
// option values chosen for it (design D3).
export interface Answer {
    id: string;
    values: string[];
}

// The answer text is kept verbatim.
export interface MappingAnswer {
    id: string;
    answer: string;
}

export type CloseAs = "done" | "cancelled";

const CLOSE_AS: readonly CloseAs[] = ["done", "cancelled"];

export interface RunArgs {
    task: { source: Source; id: string } | undefined; // also scopes a task loop and its notices, stop and restart
    stage: StageId | undefined; // only with --task, never with --loop or --restart-loop
    discard: string | undefined; // an attempt id or <source>:<id>
    releaseWorkspace: boolean;
    force: boolean;
    json: boolean;
    apply: boolean;
    bootstrapLabels: boolean;
    noHandoff: boolean;
    answers: Answer[];
    transition: { source: Source; id: string } | undefined;
    from: TransitionStage | undefined; // only with --transition
    persist: AttemptId | undefined;
    pullRequest: AttemptId | undefined;
    title: string | undefined;
    log: AttemptId | undefined;
    publish: AttemptId | undefined;
    qaComment: AttemptId | undefined;
    loop: boolean;
    grills: number | undefined; // only with --loop or --restart-loop, never with --task
    parallel: number | undefined; // only with --loop or --restart-loop, never with --task
    interval: number | undefined; // minutes; only with --loop or --restart-loop
    sessionManager?: SessionManagerName; // only with a run, --task, --loop or --restart-loop
    notices: number | undefined; // the count of notices already shown; combinable with --task only
    triageQuestions: boolean; // combinable with --json and --task only
    // Optional, so the argument sets built before the triage push existed stay whole.
    triagePush?: boolean; // only with --apply, combinable with --json only
    stopLoop: boolean; // combinable with --task only
    updateCheck: boolean; // combinable with --apply, --json and --accept-hold
    acceptHold: string[] | undefined; // hold ids; only with --update-check --apply
    restartLoop: boolean; // combinable with --apply, --force, --json, --task and the loop limits
    hostStatus?: boolean; // combinable with no other flag
    hostRequest?: string | undefined; // the request's JSON or a path to it; combinable with no other flag
    stateMappings?: MappingAnswer[] | undefined; // only with --apply and --json
    // Optional, so the argument sets built before return and close mode existed stay whole.
    return?: AttemptId | undefined;
    close?: AttemptId | undefined;
    // The three below only with --close.
    as?: CloseAs | undefined;
    reason?: string | undefined;
    link?: string | undefined;
}

export type ParseArgsResult = { ok: true; args: RunArgs } | { ok: false; error: string };

export const USAGE = [
    "Usage: /autonomous:run [--force] [--json] [--apply] [--no-handoff] [--session-manager <rex|aoe>]",
    "       /autonomous:run --bootstrap-labels [--json]",
    "       /autonomous:run --triage-questions [--task <source>:<id>] [--json]",
    "       /autonomous:run --apply --triage-push [--json]",
    "       /autonomous:run --apply --answer <id>=<value>[,<value>]... [--json]",
    "       /autonomous:run --apply --state-mapping <id>=<answer> [--state-mapping <id>=<answer>]... [--json]",
    "       /autonomous:run --task <source>:<id> [--stage <stage>] [--force] [--json] [--apply] [--no-handoff] [--session-manager <rex|aoe>]",
    "       /autonomous:run --apply --discard <attempt-id|source:id> [--release-workspace] [--json]",
    "       /autonomous:run --apply --transition <source>:<task> [--from <stage>] [--json]",
    "       /autonomous:run --apply --persist <attempt-id> [--json]",
    "       /autonomous:run --apply --pull-request <attempt-id> [--title <title>] [--json]",
    "       /autonomous:run --apply --log <attempt-id> [--json]",
    "       /autonomous:run --apply --publish <attempt-id> [--json]",
    "       /autonomous:run --apply --qa-comment <attempt-id> [--json]",
    "       /autonomous:run --apply --return <attempt-id> [--json]",
    "       /autonomous:run --apply --close <attempt-id> --as done|cancelled --reason <text> [--link <ref>] [--json]",
    "       /autonomous:loop [--force] [--json] [--apply] [--grills <n>] [--parallel <n>] [--interval <minutes>] [--session-manager <rex|aoe>]",
    "       /autonomous:loop --task <source>:<id> [--apply] [--force] [--json] [--interval <minutes>] [--session-manager <rex|aoe>]",
    "       bun plugins/autonomous/src/run.ts --notices <n> [--task <source>:<id>]",
    "       bun plugins/autonomous/src/run.ts --stop-loop [--task <source>:<id>]",
    "       bun plugins/autonomous/src/run.ts --update-check [--apply [--accept-hold <id>[,<id>]...]] [--json]",
    "       bun plugins/autonomous/src/run.ts --host-status",
    "       bun plugins/autonomous/src/run.ts --host-request <json|path>",
    "       bun plugins/autonomous/src/run.ts --restart-loop [--apply] [--force] [--json] [--grills <n>] [--parallel <n>] [--interval <minutes>] [--session-manager <rex|aoe>] [--task <source>:<id>]",
].join("\n");

const ACCOUNT_REMOVED =
    "--account is no longer accepted: the run evaluates the account Claude Code is logged in as";
const ANSWER_SHAPE = "--answer requires <id>=<value>[,<value>]";
const MAPPING_SHAPE = "--state-mapping requires <id>=<answer>";
const ATTEMPT_ID_SHAPE = "<source>:<task>:<stage>:<n>";

const SWITCHES = new Map<string, (args: RunArgs) => void>([
    ["--force", (args) => (args.force = true)],
    ["--json", (args) => (args.json = true)],
    ["--apply", (args) => (args.apply = true)],
    ["--bootstrap-labels", (args) => (args.bootstrapLabels = true)],
    ["--no-handoff", (args) => (args.noHandoff = true)],
    ["--release-workspace", (args) => (args.releaseWorkspace = true)],
    ["--loop", (args) => (args.loop = true)],
    ["--triage-questions", (args) => (args.triageQuestions = true)],
    ["--triage-push", (args) => (args.triagePush = true)],
    ["--stop-loop", (args) => (args.stopLoop = true)],
    ["--update-check", (args) => (args.updateCheck = true)],
    ["--restart-loop", (args) => (args.restartLoop = true)],
    ["--host-status", (args) => (args.hostStatus = true)],
]);

// Flags that take the next argument as their value.
const VALUED = new Map<string, (args: RunArgs, value: string | undefined) => string | null>([
    ["--account", () => ACCOUNT_REMOVED],
    ["--answer", readAnswer],
    ["--state-mapping", readStateMapping],
    ["--task", readTask],
    ["--stage", readStage],
    ["--discard", readDiscard],
    ["--transition", readTransition],
    ["--from", readFrom],
    ["--persist", readPersist],
    ["--pull-request", readPullRequest],
    ["--title", readTitle],
    ["--log", readLog],
    ["--publish", readPublish],
    ["--qa-comment", readQaComment],
    ["--return", readReturn],
    ["--close", readClose],
    ["--as", readAs],
    ["--reason", readReason],
    ["--link", readLink],
    ["--accept-hold", readAcceptHold],
    ["--grills", integer("--grills", "grills", 0)],
    ["--parallel", integer("--parallel", "parallel", 0)],
    ["--interval", integer("--interval", "interval", 1)],
    ["--session-manager", readSessionManager],
    ["--notices", integer("--notices", "notices", 0)],
    ["--host-request", readHostRequest],
]);

export function parseArgs(argv: readonly string[]): ParseArgsResult {
    const args: RunArgs = {
        task: undefined,
        stage: undefined,
        discard: undefined,
        releaseWorkspace: false,
        force: false,
        json: false,
        apply: false,
        bootstrapLabels: false,
        noHandoff: false,
        answers: [],
        transition: undefined,
        from: undefined,
        persist: undefined,
        pullRequest: undefined,
        title: undefined,
        log: undefined,
        publish: undefined,
        qaComment: undefined,
        loop: false,
        grills: undefined,
        parallel: undefined,
        interval: undefined,
        notices: undefined,
        triageQuestions: false,
        stopLoop: false,
        updateCheck: false,
        acceptHold: undefined,
        restartLoop: false,
        hostStatus: false,
        hostRequest: undefined,
        stateMappings: undefined,
        return: undefined,
        close: undefined,
        as: undefined,
        reason: undefined,
        link: undefined,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i] ?? "";
        const toggle = SWITCHES.get(arg);
        if (toggle !== undefined) {
            toggle(args);
            continue;
        }
        const read = VALUED.get(arg);
        const error =
            read === undefined ? `unrecognised argument: ${arg}` : read(args, argv[i + 1]);
        if (error !== null) {
            return { ok: false, error };
        }
        i++;
    }
    const error = combinationError(args);
    return error === null ? { ok: true, args } : { ok: false, error };
}

type IntegerKey = "grills" | "parallel" | "interval" | "notices";

// A flag whose value is a whole number of at least `min`, written in digits.
function integer(flag: string, key: IntegerKey, min: number) {
    return (args: RunArgs, value: string | undefined): string | null => {
        if (value === undefined || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
            return `${flag} requires an integer of ${min} or more`;
        }
        if (Number(value) < min) {
            return `${flag} ${value} must be an integer of ${min} or more`;
        }
        if (args[key] !== undefined) {
            return `${flag} given more than once`;
        }
        args[key] = Number(value);
        return null;
    };
}

function readSessionManager(args: RunArgs, value: string | undefined): string | null {
    if (value === undefined || value === "" || value.startsWith("--")) {
        return "--session-manager requires rex or aoe";
    }
    if (args.sessionManager !== undefined) {
        return "--session-manager given more than once";
    }
    if (!isSessionManagerName(value)) {
        return `--session-manager ${value} is not a session manager (${SESSION_MANAGER_NAMES.join(", ")})`;
    }
    args.sessionManager = value;
    return null;
}

function readAnswer(args: RunArgs, value: string | undefined): string | null {
    const parsed = parseAnswer(value);
    if (!parsed.ok) {
        return parsed.error;
    }
    if (args.answers.some((answer) => answer.id === parsed.answer.id)) {
        return `--answer given more than once for ${parsed.answer.id}`;
    }
    args.answers.push(parsed.answer);
    return null;
}

// Split at the first `=`: the answer itself holds `<stage>=<value>` pairs.
function readStateMapping(args: RunArgs, value: string | undefined): string | null {
    if (value === undefined || value.startsWith("--")) {
        return MAPPING_SHAPE;
    }
    const equals = value.indexOf("=");
    if (equals < 1 || equals === value.length - 1) {
        return MAPPING_SHAPE;
    }
    const id = value.slice(0, equals);
    const given = args.stateMappings ?? [];
    if (given.some((mapping) => mapping.id === id)) {
        return `--state-mapping given more than once for ${id}`;
    }
    args.stateMappings = [...given, { id, answer: value.slice(equals + 1) }];
    return null;
}

function readTask(args: RunArgs, value: string | undefined): string | null {
    const read = readTaskRef("--task", args.task, value);
    if (!read.ok) {
        return read.error;
    }
    args.task = read.ref;
    return null;
}

function readTransition(args: RunArgs, value: string | undefined): string | null {
    const read = readTaskRef("--transition", args.transition, value);
    if (!read.ok) {
        return read.error;
    }
    args.transition = read.ref;
    return null;
}

// The stage the caller expects the task to leave, so a second run cannot leave the next one.
function readFrom(args: RunArgs, value: string | undefined): string | null {
    if (value === undefined || value === "" || value.startsWith("--")) {
        return "--from requires a stage name";
    }
    if (args.from !== undefined) {
        return "--from given more than once";
    }
    if (!isTransitionStage(value)) {
        return `--from ${value} is not a stage a transition leaves (${TRANSITION_STAGES.join(", ")})`;
    }
    args.from = value;
    return null;
}

function readPersist(args: RunArgs, value: string | undefined): string | null {
    const read = readAttemptFlag("--persist", args.persist, value);
    if (!read.ok) {
        return read.error;
    }
    args.persist = read.id;
    return null;
}

function readPullRequest(args: RunArgs, value: string | undefined): string | null {
    const read = readAttemptFlag("--pull-request", args.pullRequest, value);
    if (!read.ok) {
        return read.error;
    }
    args.pullRequest = read.id;
    return null;
}

function readLog(args: RunArgs, value: string | undefined): string | null {
    const read = readAttemptFlag("--log", args.log, value);
    if (!read.ok) {
        return read.error;
    }
    args.log = read.id;
    return null;
}

function readPublish(args: RunArgs, value: string | undefined): string | null {
    const read = readAttemptFlag("--publish", args.publish, value);
    if (!read.ok) {
        return read.error;
    }
    args.publish = read.id;
    return null;
}

function readQaComment(args: RunArgs, value: string | undefined): string | null {
    const read = readAttemptFlag("--qa-comment", args.qaComment, value);
    if (!read.ok) {
        return read.error;
    }
    args.qaComment = read.id;
    return null;
}

function readReturn(args: RunArgs, value: string | undefined): string | null {
    const read = readAttemptFlag("--return", args.return, value);
    if (!read.ok) {
        return read.error;
    }
    args.return = read.id;
    return null;
}

function readClose(args: RunArgs, value: string | undefined): string | null {
    const read = readAttemptFlag("--close", args.close, value);
    if (!read.ok) {
        return read.error;
    }
    args.close = read.id;
    return null;
}

function readAs(args: RunArgs, value: string | undefined): string | null {
    if (value === undefined || value.startsWith("--")) {
        return `--as requires ${CLOSE_AS.join(" or ")}`;
    }
    if (args.as !== undefined) {
        return "--as given more than once";
    }
    const as = CLOSE_AS.find((outcome) => outcome === value);
    if (as === undefined) {
        return `--as ${value} must be ${CLOSE_AS.join(" or ")}`;
    }
    args.as = as;
    return null;
}

function readReason(args: RunArgs, value: string | undefined): string | null {
    const read = readText("--reason", "a text", args.reason, value);
    if (read.ok) {
        args.reason = read.text;
    }
    return read.ok ? null : read.error;
}

function readLink(args: RunArgs, value: string | undefined): string | null {
    const read = readText("--link", "a reference", args.link, value);
    if (read.ok) {
        args.link = read.text;
    }
    return read.ok ? null : read.error;
}

function readText(
    flag: string,
    what: string,
    current: string | undefined,
    value: string | undefined,
): { ok: true; text: string } | { ok: false; error: string } {
    if (value === undefined || value.trim() === "" || value.startsWith("--")) {
        return { ok: false, error: `${flag} requires ${what}` };
    }
    if (current !== undefined) {
        return { ok: false, error: `${flag} given more than once` };
    }
    return { ok: true, text: value };
}

function readAttemptFlag(
    flag: string,
    current: AttemptId | undefined,
    value: string | undefined,
): { ok: true; id: AttemptId } | { ok: false; error: string } {
    if (value === undefined || value.startsWith("--")) {
        return { ok: false, error: `${flag} requires an attempt id ${ATTEMPT_ID_SHAPE}` };
    }
    if (current !== undefined) {
        return { ok: false, error: `${flag} given more than once` };
    }
    const parsed = parseAttemptId(value);
    return parsed === null
        ? { ok: false, error: `${flag} ${value} must be an attempt id ${ATTEMPT_ID_SHAPE}` }
        : { ok: true, id: parsed.id };
}

function readAcceptHold(args: RunArgs, value: string | undefined): string | null {
    if (value === undefined || value === "" || value.startsWith("--")) {
        return "--accept-hold requires <id>[,<id>]...";
    }
    if (args.acceptHold !== undefined) {
        return "--accept-hold given more than once";
    }
    const ids = value.split(",");
    if (ids.includes("")) {
        return `--accept-hold ${value} has an empty id`;
    }
    args.acceptHold = ids;
    return null;
}

// Whether it can be read is the answer's to say, not a usage error.
function readHostRequest(args: RunArgs, value: string | undefined): string | null {
    const read = readText(
        "--host-request",
        "a JSON request or a path to one",
        args.hostRequest,
        value,
    );
    if (read.ok) {
        args.hostRequest = read.text;
    }
    return read.ok ? null : read.error;
}

function readTitle(args: RunArgs, value: string | undefined): string | null {
    if (value === undefined || value.trim() === "" || value.startsWith("--")) {
        return "--title requires a title";
    }
    if (args.title !== undefined) {
        return "--title given more than once";
    }
    args.title = value;
    return null;
}

function readTaskRef(
    flag: string,
    current: TaskRef | undefined,
    value: string | undefined,
): { ok: true; ref: TaskRef } | { ok: false; error: string } {
    if (value === undefined || value.startsWith("--")) {
        return { ok: false, error: `${flag} requires <source>:<id>` };
    }
    if (current !== undefined) {
        return { ok: false, error: `${flag} given more than once` };
    }
    const ref = parseTaskRef(value);
    if (ref === null) {
        return {
            ok: false,
            error: `${flag} ${value} must be <source>:<id> with source linear, beads or github`,
        };
    }
    return { ok: true, ref };
}

// The stage must be registered, so a typo is a usage error before any tracker is touched.
function readStage(args: RunArgs, value: string | undefined): string | null {
    if (value === undefined || value === "" || value.startsWith("--")) {
        return "--stage requires a stage name";
    }
    if (args.stage !== undefined) {
        return "--stage given more than once";
    }
    if (!isStageId(value) || !STAGES.has(value)) {
        return `--stage ${value} is not a registered stage (${[...STAGES.keys()].join(", ")})`;
    }
    args.stage = value;
    return null;
}

// Kept as a string: discard mode resolves it to an attempt or to a task's attempts.
function readDiscard(args: RunArgs, value: string | undefined): string | null {
    if (value === undefined || value === "" || value.startsWith("--")) {
        return "--discard requires an attempt id or <source>:<id>";
    }
    if (args.discard !== undefined) {
        return "--discard given more than once";
    }
    args.discard = value;
    return null;
}

const isAnswering = (args: RunArgs) => args.answers.length > 0;
const isMapping = (args: RunArgs) => args.stateMappings !== undefined;
const isTransitioning = (args: RunArgs) => args.transition !== undefined;
const isPersisting = (args: RunArgs) => args.persist !== undefined;
const isPullRequesting = (args: RunArgs) => args.pullRequest !== undefined;
const isLogging = (args: RunArgs) => args.log !== undefined;
const isPublishing = (args: RunArgs) => args.publish !== undefined;
const isQaCommenting = (args: RunArgs) => args.qaComment !== undefined;
const isReturning = (args: RunArgs) => args.return !== undefined;
const isClosing = (args: RunArgs) => args.close !== undefined;
const hasCloseFlags = (args: RunArgs) =>
    [args.as, args.reason, args.link].some((value) => value !== undefined);
const isForcing = (args: RunArgs) => args.force;
const hasLimitFlags = (args: RunArgs) =>
    [args.grills, args.parallel, args.interval].some((value) => value !== undefined);
const isUpdateCheck = (args: RunArgs) => args.updateCheck || args.acceptHold !== undefined;

// Every flag of the run, task and attempt modes but --task, which neither loop mode nor the
// update check accepts. --task is the one they share with the task loop (design D8 of add-task-loop).
const hasRunFlags = (args: RunArgs) =>
    [
        args.noHandoff,
        args.bootstrapLabels,
        isAnswering(args),
        isMapping(args),
        args.stage !== undefined,
        args.discard !== undefined,
        args.releaseWorkspace,
        isTransitioning(args),
        args.from !== undefined,
        isPersisting(args),
        isPullRequesting(args),
        args.title !== undefined,
        isLogging(args),
        isPublishing(args),
        isQaCommenting(args),
        isReturning(args),
        isClosing(args),
        hasCloseFlags(args),
    ].some(Boolean);

const hasTaskFlags = (args: RunArgs) => args.task !== undefined || hasRunFlags(args);

// Every mode flag that a loop does not accept, --task aside.
const hasModeFlags = (args: RunArgs) =>
    [hasRunFlags(args), isUpdateCheck(args), args.restartLoop].some(Boolean);

// Every flag other than --json and --task, for the modes that accept only those.
const hasFlagsOtherThanJson = (args: RunArgs) =>
    [
        args.apply,
        args.sessionManager !== undefined,
        args.loop,
        args.notices !== undefined,
        hasLimitFlags(args),
        isForcing(args),
        hasModeFlags(args),
    ].some(Boolean);

// Every flag other than --apply, --json and --accept-hold, for the update check.
const hasFlagsOtherThanUpdate = (args: RunArgs) =>
    [
        isForcing(args),
        args.loop,
        args.notices !== undefined,
        args.sessionManager !== undefined,
        hasLimitFlags(args),
        args.restartLoop,
        hasTaskFlags(args),
    ].some(Boolean);

// Every flag other than --apply, --force, --json, --task and the loop limits, for the restart.
const hasFlagsOtherThanRestart = (args: RunArgs) =>
    [args.loop, args.notices !== undefined, isUpdateCheck(args), hasRunFlags(args)].some(Boolean);

// Every flag other than --apply and --json, for the modes that accept only those.
const hasOtherFlags = (args: RunArgs) =>
    [
        isForcing(args),
        args.sessionManager !== undefined,
        args.noHandoff,
        args.bootstrapLabels,
        isAnswering(args),
        args.task !== undefined,
        args.stage !== undefined,
        args.discard !== undefined,
        args.releaseWorkspace,
    ].some(Boolean);

const hasOtherModes = (args: RunArgs, ...modes: ((args: RunArgs) => boolean)[]) =>
    [
        isTransitioning,
        isPersisting,
        isPullRequesting,
        isLogging,
        isPublishing,
        isQaCommenting,
        isReturning,
        isClosing,
        isMapping,
    ]
        .filter((mode) => !modes.includes(mode))
        .some((mode) => mode(args));

const hasFlagsOtherThanMapping = (args: RunArgs) =>
    [
        hasOtherFlags(args),
        hasOtherModes(args, isMapping),
        args.title !== undefined,
        args.loop,
        args.notices !== undefined,
        hasLimitFlags(args),
        isUpdateCheck(args),
        args.restartLoop,
        args.triageQuestions,
        args.stopLoop,
    ].some(Boolean);

// Whether the flag was given: a switch turned on, a value read, or a list that is not empty.
const isGiven = (value: unknown) =>
    value !== undefined && value !== false && !(Array.isArray(value) && value.length === 0);

// Any flag but the given one, for the modes that take no other.
const hasFlagOtherThan = (args: RunArgs, own: keyof RunArgs) =>
    Object.entries(args).some(([flag, value]) => flag !== own && isGiven(value));

// Every flag other than --apply and --json, for the triage push.
const hasFlagOtherThanTriagePush = (args: RunArgs) =>
    [
        hasOtherFlags(args),
        hasOtherModes(args),
        args.title !== undefined,
        args.from !== undefined,
        hasCloseFlags(args),
        args.loop,
        args.notices !== undefined,
        hasLimitFlags(args),
        isUpdateCheck(args),
        args.restartLoop,
        args.triageQuestions,
        args.stopLoop,
    ].some(Boolean);

// Flag combinations that are usage errors, checked in order.
const COMBINATIONS: readonly (readonly [(args: RunArgs) => boolean, string])[] = [
    [(args) => args.triagePush === true && !args.apply, "--triage-push requires --apply"],
    [
        (args) => args.triagePush === true && hasFlagOtherThanTriagePush(args),
        "--triage-push can only be combined with --apply and --json",
    ],
    [
        (args) => args.hostStatus === true && hasFlagOtherThan(args, "hostStatus"),
        "--host-status cannot be combined with any other flag",
    ],
    [
        (args) => args.hostRequest !== undefined && hasFlagOtherThan(args, "hostRequest"),
        "--host-request cannot be combined with any other flag",
    ],
    [
        (args) =>
            args.stopLoop && (args.json || args.triageQuestions || hasFlagsOtherThanJson(args)),
        "--stop-loop can only be combined with --task",
    ],
    [
        (args) => args.triageQuestions && hasFlagsOtherThanJson(args),
        "--triage-questions can only be combined with --json and --task",
    ],
    [
        (args) =>
            args.noHandoff && (args.bootstrapLabels || isAnswering(args) || isTransitioning(args)),
        "--no-handoff cannot be combined with --bootstrap-labels, --answer or --transition",
    ],
    [
        (args) =>
            args.bootstrapLabels &&
            (isForcing(args) ||
                args.apply ||
                isAnswering(args) ||
                args.sessionManager !== undefined),
        "--bootstrap-labels can only be combined with --json",
    ],
    [(args) => isAnswering(args) && !args.apply, "--answer requires --apply"],
    [
        (args) => isAnswering(args) && (isForcing(args) || args.sessionManager !== undefined),
        "--answer can only be combined with --apply and --json",
    ],
    [(args) => isMapping(args) && !args.apply, "--state-mapping requires --apply"],
    [
        (args) => isMapping(args) && hasFlagsOtherThanMapping(args),
        "--state-mapping can only be combined with --apply and --json",
    ],
    [(args) => args.stage !== undefined && args.task === undefined, "--stage requires --task"],
    [
        (args) =>
            args.task !== undefined &&
            (args.bootstrapLabels ||
                isAnswering(args) ||
                args.discard !== undefined ||
                isTransitioning(args)),
        "--task cannot be combined with --bootstrap-labels, --answer, --discard or --transition",
    ],
    [(args) => args.discard !== undefined && !args.apply, "--discard requires --apply"],
    [
        (args) =>
            args.discard !== undefined &&
            (isForcing(args) ||
                args.noHandoff ||
                args.bootstrapLabels ||
                isAnswering(args) ||
                args.sessionManager !== undefined),
        "--discard can only be combined with --apply, --json and --release-workspace",
    ],
    [(args) => args.from !== undefined && !isTransitioning(args), "--from requires --transition"],
    [(args) => isTransitioning(args) && !args.apply, "--transition requires --apply"],
    [
        (args) =>
            isTransitioning(args) && (hasOtherFlags(args) || hasOtherModes(args, isTransitioning)),
        "--transition can only be combined with --apply, --from and --json",
    ],
    [(args) => isPersisting(args) && !args.apply, "--persist requires --apply"],
    [
        (args) => isPersisting(args) && (hasOtherFlags(args) || hasOtherModes(args, isPersisting)),
        "--persist can only be combined with --apply and --json",
    ],
    [(args) => isPullRequesting(args) && !args.apply, "--pull-request requires --apply"],
    [
        (args) =>
            isPullRequesting(args) &&
            (hasOtherFlags(args) || hasOtherModes(args, isPullRequesting)),
        "--pull-request can only be combined with --apply, --title and --json",
    ],
    [
        (args) => args.title !== undefined && !isPullRequesting(args),
        "--title requires --pull-request",
    ],
    [(args) => isLogging(args) && !args.apply, "--log requires --apply"],
    [
        (args) =>
            isLogging(args) &&
            (hasOtherFlags(args) || args.title !== undefined || hasOtherModes(args, isLogging)),
        "--log can only be combined with --apply and --json",
    ],
    [(args) => isPublishing(args) && !args.apply, "--publish requires --apply"],
    [
        (args) =>
            isPublishing(args) &&
            (hasOtherFlags(args) || args.title !== undefined || hasOtherModes(args, isPublishing)),
        "--publish can only be combined with --apply and --json",
    ],
    [(args) => isQaCommenting(args) && !args.apply, "--qa-comment requires --apply"],
    [
        (args) =>
            isQaCommenting(args) &&
            (hasOtherFlags(args) ||
                args.title !== undefined ||
                hasOtherModes(args, isQaCommenting)),
        "--qa-comment can only be combined with --apply and --json",
    ],
    [
        (args) => hasCloseFlags(args) && !isClosing(args),
        "--as, --reason and --link require --close",
    ],
    [(args) => isReturning(args) && !args.apply, "--return requires --apply"],
    [
        (args) =>
            isReturning(args) &&
            (hasOtherFlags(args) || args.title !== undefined || hasOtherModes(args, isReturning)),
        "--return can only be combined with --apply and --json",
    ],
    [(args) => isClosing(args) && !args.apply, "--close requires --apply"],
    [
        (args) =>
            isClosing(args) &&
            (hasOtherFlags(args) || args.title !== undefined || hasOtherModes(args, isClosing)),
        "--close can only be combined with --apply, --as, --reason, --link and --json",
    ],
    [(args) => isClosing(args) && args.as === undefined, "--close requires --as done|cancelled"],
    [(args) => isClosing(args) && args.reason === undefined, "--close requires --reason"],
    [
        (args) => args.as === "done" && args.link === undefined,
        "--as done requires --link: say where the work was done",
    ],
    [
        (args) => args.releaseWorkspace && args.discard === undefined,
        "--release-workspace requires --discard",
    ],
    [
        (args) => args.acceptHold !== undefined && !(args.updateCheck && args.apply),
        "--accept-hold requires --update-check and --apply",
    ],
    [
        (args) => isUpdateCheck(args) && hasFlagsOtherThanUpdate(args),
        "--update-check can only be combined with --apply, --json and --accept-hold",
    ],
    [
        (args) => args.restartLoop && hasFlagsOtherThanRestart(args),
        "--restart-loop can only be combined with --apply, --force, --json, --grills, --parallel, --interval, --session-manager and --task",
    ],
    [
        (args) => hasLimitFlags(args) && !args.loop && !args.restartLoop,
        "--grills, --parallel and --interval require --loop or --restart-loop",
    ],
    [
        (args) =>
            args.task !== undefined && (args.grills !== undefined || args.parallel !== undefined),
        "--grills and --parallel cannot be combined with --task",
    ],
    [
        (args) => args.loop && hasModeFlags(args),
        "--loop can only be combined with --apply, --force, --json, --grills, --parallel, --interval, --session-manager and --task",
    ],
    [
        (args) =>
            args.notices !== undefined &&
            (args.loop ||
                args.apply ||
                args.json ||
                hasLimitFlags(args) ||
                isForcing(args) ||
                args.sessionManager !== undefined ||
                hasModeFlags(args)),
        "--notices can only be combined with --task",
    ],
];

function combinationError(args: RunArgs): string | null {
    return COMBINATIONS.find(([broken]) => broken(args))?.[1] ?? null;
}

function parseAnswer(
    raw: string | undefined,
): { ok: true; answer: Answer } | { ok: false; error: string } {
    if (raw === undefined || raw.startsWith("--")) {
        return { ok: false, error: ANSWER_SHAPE };
    }
    const equals = raw.indexOf("=");
    if (equals === -1) {
        return { ok: false, error: ANSWER_SHAPE };
    }
    const id = raw.slice(0, equals);
    if (id === "") {
        return { ok: false, error: `--answer ${raw} has an empty id` };
    }
    const values = raw.slice(equals + 1).split(",");
    return values.includes("")
        ? { ok: false, error: `--answer ${id} has an empty value` }
        : { ok: true, answer: { id, values } };
}
