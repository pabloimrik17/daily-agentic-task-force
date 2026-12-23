// The session recommendation (design D1, D2 of recommend-next-session-model-and-effort; spec
// session-recommendation): what a stage's session proposes for the session that comes next on its
// task. Persist mode checks it and `launch` hands it to the session advice, with this one parser.

import type { StageId } from "../stages/stage.ts";
import { isTransitionStage, transitionRow } from "../transition/table.ts";
import { type Json, object } from "../validate.ts";
import { ADVICE_EFFORTS, ADVICE_MODELS, normaliseReason } from "./advice.ts";

export const RECOMMENDATION_SCHEMA = "autonomous.recommendation.v1";

// Twice the judgement's: it carries what the session learnt. The prompts state the limit.
export const RECOMMENDATION_REASON_MAX = 600;

export interface Recommendation {
    stage: StageId; // of the session it is for
    model: string;
    effort: string;
    reason: string;
}

// Every fault of a file that is not a recommendation, so that one correction is enough.
type ParsedRecommendation = { ok: true; value: Recommendation } | { ok: false; faults: string[] };

const KEYS = ["schema", "stage", "model", "effort", "reason"];

// In UTF-16 units. JSON escapes one as up to six characters, and a fault has to stay short.
const QUOTE_MAX = 60;

// A reason made of these alone shows nothing, though it is not an empty string.
const UNSEEN = /^[\p{White_Space}\p{Default_Ignorable_Code_Point}]*$/u;

// The stages an attempt of `stage` may recommend for: its own, the one its transition leads to and,
// for a proposal that returns its task, `grill-me`.
export function recommendableStages(stage: StageId): StageId[] {
    const next = isTransitionStage(stage) ? transitionRow(stage).to : null;
    return [
        stage,
        ...(next === null ? [] : [next]),
        ...(stage === "proposal" ? (["grill-me"] as const) : []),
    ];
}

function cut(text: string, show: (kept: string) => string): string {
    if (text.length <= QUOTE_MAX) {
        return show(text);
    }
    // A code point above U+FFFF at the last kept unit is a surrogate pair across the cut.
    const end = (text.codePointAt(QUOTE_MAX - 1) ?? 0) > 0xffff ? QUOTE_MAX - 1 : QUOTE_MAX;
    return `${show(text.slice(0, end))}…`;
}

// Serialising a large or deep value is synchronous, so no time limit of a launch can interrupt it.
function quote(value: unknown): string {
    if (Array.isArray(value)) {
        return "an array";
    }
    if (typeof value === "string") {
        return cut(value, JSON.stringify);
    }
    return typeof value === "object" && value !== null ? "an object" : JSON.stringify(value);
}

function fault(root: Json, key: string, expected: string): string {
    const found = key in root ? `got ${quote(root[key])}` : "it is missing";
    return `$.${key} must be ${expected} (${found})`;
}

// The value of `key` when it is one of `allowed`; otherwise null, and a fault that names them.
function oneOf<T extends string>(
    root: Json,
    key: string,
    allowed: readonly T[],
    faults: string[],
): T | null {
    const found = allowed.find((value) => value === root[key]);
    if (found !== undefined) {
        return found;
    }
    const expected = allowed.length === 1 ? allowed.join("") : `one of ${allowed.join(", ")}`;
    faults.push(fault(root, key, expected));
    return null;
}

// `attemptStage` is the stage of the attempt that left the file. Reading the file is the caller's.
export function parseRecommendation(text: string, attemptStage: StageId): ParsedRecommendation {
    let root: Json;
    try {
        root = object(JSON.parse(text), "$");
    } catch (error) {
        const why = error instanceof SyntaxError ? "$ is not valid JSON: " : "";
        return { ok: false, faults: [`${why}${(error as Error).message}`] };
    }
    const faults = Object.keys(root)
        .filter((key) => !KEYS.includes(key))
        .map(
            (key) =>
                `$.${cut(key, String)} is not a recognised field: the fields are ${KEYS.join(", ")}`,
        );
    oneOf(root, "schema", [RECOMMENDATION_SCHEMA], faults);
    const stage = oneOf(root, "stage", recommendableStages(attemptStage), faults);
    const model = oneOf(root, "model", ADVICE_MODELS, faults);
    const effort = oneOf(root, "effort", ADVICE_EFFORTS, faults);
    const reason =
        typeof root.reason === "string"
            ? normaliseReason(root.reason, RECOMMENDATION_REASON_MAX)
            : "";
    if (UNSEEN.test(reason)) {
        faults.push(fault(root, "reason", "a non-empty string"));
    }
    if (faults.length > 0 || stage === null || model === null || effort === null) {
        return { ok: false, faults };
    }
    return { ok: true, value: { stage, model, effort, reason } };
}
