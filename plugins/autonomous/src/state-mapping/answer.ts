// The answers to a mapping question (spec state-mapping, "How a mapping answer reads") and to
// its stage questions ("Customize asks one question per stage"), read against the question's
// numbered states and rejected whole on any error.

import type { StageMapping } from "../config.ts";
import { isStageLabel, STAGE_ORDER, type StageLabel } from "../label-contract/contract.ts";

// The values of the mapping question's options. None of them can be read as a pair.
export const PROPOSED = "proposed";
export const CUSTOMIZE = "customize";
export const LEAVE_UNCHANGED = "none";

// `mapping` null: customize, which saves nothing and leads to the stage questions.
export type ParsedAnswer =
    | { ok: true; mapping: StageMapping | null }
    | { ok: false; error: string };

export type ParsedStages =
    | { ok: true; mapping: StageMapping; unanswered: StageLabel[] }
    | { ok: false; error: string };

// A state, or null for a stage left unchanged.
type StateValue = { ok: true; state: string | null } | { ok: false; error: string };

export function parseMappingAnswer(
    answer: string,
    offered: readonly string[],
    proposal: StageMapping,
): ParsedAnswer {
    if (answer === PROPOSED) {
        return { ok: true, mapping: proposal };
    }
    if (answer === CUSTOMIZE) {
        return { ok: true, mapping: null };
    }
    if (answer === LEAVE_UNCHANGED) {
        return { ok: true, mapping: {} };
    }
    return parseEdit(answer, offered, proposal);
}

// A state name may hold spaces ("verify=in review"), so a pair ends only where the next
// `<stage>=` starts.
function parseEdit(
    answer: string,
    offered: readonly string[],
    proposal: StageMapping,
): ParsedAnswer {
    const chosen = new Map<StageLabel, string | null>(proposalEntries(proposal));
    const named = new Set<StageLabel>();
    for (const pair of answer.trim().split(/\s+(?=[^\s=]+=)/)) {
        const read = readPair(pair, offered);
        if (typeof read === "string") {
            return { ok: false, error: read };
        }
        if (named.has(read.stage)) {
            return { ok: false, error: `${read.stage} is given more than once` };
        }
        named.add(read.stage);
        chosen.set(read.stage, read.state);
    }
    return { ok: true, mapping: inStageOrder(chosen) };
}

function readPair(
    pair: string,
    offered: readonly string[],
): { stage: StageLabel; state: string | null } | string {
    const match = /^([^=\s]+)=(.+)$/.exec(pair);
    if (match === null) {
        return `"${pair}" is not a <stage>=<value> pair`;
    }
    const [, stage = "", value = ""] = match;
    if (!isStageLabel(stage)) {
        return `${stage} is not a stage label`;
    }
    const read = readStateValue(value, offered);
    return read.ok ? { stage, state: read.state } : read.error;
}

// The answers to a scope's stage questions; a stage with no answer takes the proposed state.
export function parseStageAnswers(
    answers: ReadonlyMap<StageLabel, string>,
    offered: readonly string[],
    proposal: StageMapping,
): ParsedStages {
    const chosen = new Map<StageLabel, string | null>(proposalEntries(proposal));
    const unanswered: StageLabel[] = [];
    for (const stage of STAGE_ORDER) {
        const answer = answers.get(stage);
        if (answer === undefined) {
            unanswered.push(stage);
            continue;
        }
        const read = readStateValue(answer, offered);
        if (!read.ok) {
            return { ok: false, error: `${stage}: ${read.error}` };
        }
        chosen.set(stage, read.state);
    }
    return { ok: true, mapping: inStageOrder(chosen), unanswered };
}

// A number of the numbered states, a state's name ignoring case, or `none`.
function readStateValue(value: string, offered: readonly string[]): StateValue {
    const text = value.trim();
    const range = `(1 to ${offered.length})`;
    if (text === LEAVE_UNCHANGED) {
        return { ok: true, state: null };
    }
    if (/^\d+$/.test(text)) {
        const state = /^[1-9]\d*$/.test(text) ? offered[Number(text) - 1] : undefined;
        return state === undefined
            ? { ok: false, error: `${text} is not one of the numbered states ${range}` }
            : { ok: true, state };
    }
    const state = offered.find((name) => name.toLowerCase() === text.toLowerCase());
    return state === undefined
        ? { ok: false, error: `"${text}" is neither a numbered state ${range} nor a state's name` }
        : { ok: true, state };
}

function proposalEntries(proposal: StageMapping): [StageLabel, string][] {
    return STAGE_ORDER.flatMap((stage) => {
        const state = proposal[stage];
        return state === undefined ? [] : [[stage, state]];
    });
}

// The file lists stages in their pipeline order, whatever order the answer gave.
function inStageOrder(chosen: ReadonlyMap<StageLabel, string | null>): StageMapping {
    return Object.fromEntries(
        STAGE_ORDER.flatMap((stage) => {
            const state = chosen.get(stage);
            return state === undefined || state === null ? [] : [[stage, state]];
        }),
    );
}
