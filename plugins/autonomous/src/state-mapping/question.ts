// The bootstrap's mapping questions (spec state-mapping, "What a mapping question holds"),
// shaped like handoff questions so the command asks them with the same tool (design D6).

import { STAGE_ORDER } from "../label-contract/contract.ts";
import type { HandoffQuestion } from "../runner.ts";
import { LEAVE_UNCHANGED } from "./answer.ts";
import type { MappingEntry } from "./read.ts";
import { mappingId, STATE_MAPPING } from "./scope.ts";

const MAX_HEADER = 12;

// The asking tool takes at most four questions in a round; the rest wait for the next bootstrap.
const MAX_QUESTIONS = 4;

// A scope with a saved mapping, an empty one included, is not asked (design D8).
export function withQuestions(entries: readonly MappingEntry[]): {
    entries: MappingEntry[];
    questions: HandoffQuestion[];
} {
    const questions: HandoffQuestion[] = [];
    const asked = entries.map((entry) => {
        if (entry.saved !== null || questions.length === MAX_QUESTIONS) {
            return entry;
        }
        const question = mappingQuestion(entry);
        questions.push(question);
        return { ...entry, question: question.id };
    });
    return { entries: asked, questions };
}

function mappingQuestion(entry: MappingEntry): HandoffQuestion {
    const states = entry.offered.map((state, index) => `${index + 1} ${state}`).join(", ");
    return {
        id: mappingId(entry.source, entry.scope, entry.offered),
        step: STATE_MAPPING,
        header: header(entry),
        question: [
            `Which state should each stage move a task of ${entry.name} to?`,
            `States: ${states === "" ? "none" : states}.`,
            `Stages: ${STAGE_ORDER.join(", ")}.`,
            "Type the answer through Other as <stage>=<number> pairs separated by spaces, for example implement=1; a stage left out leaves the state unchanged.",
        ].join(" "),
        options: [
            {
                label: "Leave unchanged",
                value: LEAVE_UNCHANGED,
                description:
                    "Map no stage: the state is never written, and the bootstrap does not ask again",
            },
            { label: "Later", value: null, description: "Ask again at the next bootstrap" },
        ],
        multiSelect: false,
    };
}

// A team key too long for " states" stands alone, cut to fit.
function header(entry: MappingEntry): string {
    const text = entry.source === "beads" ? "Beads states" : `${entry.scope} states`;
    return text.length <= MAX_HEADER ? text : entry.scope.slice(0, MAX_HEADER);
}
