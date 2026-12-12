// The typed answer to a mapping question (spec state-mapping, "How a mapping answer
// reads"): `<stage>=<number>` pairs separated by spaces, rejected whole on any error.

import type { StageMapping } from "../config.ts";
import { isStageLabel, STAGE_ORDER, type StageLabel } from "../label-contract/contract.ts";

// The value of the "Leave unchanged" option: it cannot be read as a pair.
export const LEAVE_UNCHANGED = "none";

export type ParsedAnswer = { ok: true; mapping: StageMapping } | { ok: false; error: string };

export function parseMappingAnswer(answer: string, offered: readonly string[]): ParsedAnswer {
    if (answer === LEAVE_UNCHANGED) {
        return { ok: true, mapping: {} };
    }
    const pairs = answer.trim().split(/ +/);
    const chosen = new Map<StageLabel, string>();
    for (const pair of pairs) {
        const read = readPair(pair, offered);
        if (typeof read === "string") {
            return { ok: false, error: read };
        }
        if (chosen.has(read.stage)) {
            return { ok: false, error: `${read.stage} is given more than once` };
        }
        chosen.set(read.stage, read.state);
    }
    return { ok: true, mapping: inStageOrder(chosen) };
}

function readPair(
    pair: string,
    offered: readonly string[],
): { stage: StageLabel; state: string } | string {
    const match = /^([^=]+)=(\d+)$/.exec(pair);
    if (match === null) {
        return `"${pair}" is not a <stage>=<number> pair`;
    }
    const [, stage = "", number = ""] = match;
    if (!isStageLabel(stage)) {
        return `${stage} is not a stage label`;
    }
    const state = offered[Number(number) - 1];
    if (!/^[1-9]\d*$/.test(number) || state === undefined) {
        return `${number} is not one of the numbered states (1 to ${offered.length})`;
    }
    return { stage, state };
}

// The file lists stages in their pipeline order, whatever order the answer gave.
function inStageOrder(chosen: ReadonlyMap<StageLabel, string>): StageMapping {
    return Object.fromEntries(
        STAGE_ORDER.flatMap((stage) => {
            const state = chosen.get(stage);
            return state === undefined ? [] : [[stage, state]];
        }),
    );
}
