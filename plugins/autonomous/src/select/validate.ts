// Validate the comparison in design D6's order; identity is the source/id pair. The scope needs no
// check: the candidates compared are all of one scope tier (design D5 of select-by-accepted-scopes).

import type { Candidate, SelectedUnit, SelectionAnswer } from "./types.ts";

export function validateSelection(
    answer: SelectionAnswer,
    candidates: readonly Candidate[],
): { ok: true; selected: SelectedUnit } | { ok: false; error: string } {
    const chosen = candidates.find(
        ({ task }) => task.source === answer.source && task.id === answer.id,
    );
    if (!chosen) {
        return { ok: false, error: `selection ${answer.source}:${answer.id} is not a candidate` };
    }
    const explanation = answer.explanation.trim();
    if (explanation === "") {
        return { ok: false, error: "selection explanation must be non-empty" };
    }
    return {
        ok: true,
        selected: {
            source: chosen.task.source,
            id: chosen.task.id,
            title: chosen.task.title,
            stage: chosen.stage,
            autonomy: chosen.autonomy,
            scope: chosen.scope,
            explanation,
        },
    };
}
