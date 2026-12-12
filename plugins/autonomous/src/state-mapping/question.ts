// The mapping questions (spec state-mapping, "What a mapping question holds" and "Customize asks
// one question per stage"), shaped like handoff questions so the command asks them with the same
// tool (design D6). Their text is multi-line: the asking tool shows it with its line breaks.

import type { StageMapping } from "../config.ts";
import { STAGE_ORDER, type StageLabel } from "../label-contract/contract.ts";
import type { HandoffOption, HandoffQuestion } from "../runner.ts";
import { CUSTOMIZE, LEAVE_UNCHANGED, PROPOSED } from "./answer.ts";
import type { MappingEntry, ReadScope } from "./read.ts";
import {
    type MappedSource,
    mappingId,
    scopeLabel,
    STATE_MAPPING,
    stageQuestionId,
} from "./scope.ts";

const MAX_HEADER = 12;

// The asking tool takes at most four questions in a round, and four options in a question; the
// rest of the scope questions wait for the next bootstrap.
const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 4;

// The two stage labels longer than a header.
const SHORT_STAGES: Partial<Record<StageLabel, string>> = {
    "external-review": "ext-review",
    "ready-to-merge": "ready-merge",
};

const STAGE_WIDTH = Math.max(...STAGE_ORDER.map((stage) => stage.length));

export interface MappingTarget {
    source: MappedSource;
    scope: string;
    offered: readonly string[];
    proposal: StageMapping;
    digest: string;
}

const UNCHANGED_OPTION: HandoffOption = {
    label: "Leave unchanged",
    value: LEAVE_UNCHANGED,
    description: "Map no stage: the state is never written, and the bootstrap does not ask again",
};

// A scope with a saved mapping, an empty one included, is not asked (design D8), nor is one
// that offers no state: there is nothing to map it to.
export function withQuestions(scopes: readonly ReadScope[]): {
    entries: MappingEntry[];
    questions: HandoffQuestion[];
} {
    const questions: HandoffQuestion[] = [];
    const entries = scopes.map(({ entry, proposal, digest }) => {
        const asked = entry.saved === null && entry.offered.length > 0;
        if (!asked || questions.length === MAX_QUESTIONS) {
            return entry;
        }
        const question = mappingQuestion({ ...entry, proposal, digest }, entry.name);
        questions.push(question);
        return { ...entry, question: question.id };
    });
    return { entries, questions };
}

function mappingQuestion(target: MappingTarget, name: string): HandoffQuestion {
    const table = STAGE_ORDER.map(
        (stage) => `${stage.padEnd(STAGE_WIDTH)}  →  ${target.proposal[stage] ?? "unchanged"}`,
    );
    return {
        id: mappingId(target.source, target.scope, target.digest),
        step: STATE_MAPPING,
        header: header(target.source, target.scope),
        question: [
            `Proposed from the order of ${name}'s own states:`,
            "",
            `${"Stage".padEnd(STAGE_WIDTH)}  →  State`,
            ...table,
            "",
            inventory(target),
            "",
            "To edit it, type through Other <stage>=<number or state name> pairs separated by spaces, or <stage>=none to leave a stage unchanged, for example implement=3 qa=none; a stage not named keeps the proposed state.",
        ].join("\n"),
        options: [
            { label: "Use this mapping", value: PROPOSED, description: "Save the table above" },
            {
                label: "Customize",
                value: CUSTOMIZE,
                description: "Choose the state of each stage, one question per stage",
            },
            UNCHANGED_OPTION,
            { label: "Later", value: null, description: "Ask again at the next bootstrap" },
        ],
        multiSelect: false,
    };
}

// The questions a `customize` answer leads to, in pipeline order.
export function stageQuestions(target: MappingTarget): HandoffQuestion[] {
    return STAGE_ORDER.map((stage) => {
        const proposed = target.proposal[stage] ?? null;
        return {
            id: stageQuestionId(target.source, target.scope, target.digest, stage),
            step: STATE_MAPPING,
            header: SHORT_STAGES[stage] ?? stage,
            question: [
                `When a ${scopeLabel(target.source, target.scope)} task enters ${stage}, move it to which state?`,
                `Proposed: ${proposed ?? "unchanged, no state of its phase"}.`,
                inventory(target),
                "Through Other: a number, a state name, or none to leave the state unchanged.",
            ].join("\n"),
            options: [
                ...stageOptions(target.offered, proposed),
                { ...UNCHANGED_OPTION, description: "The state is never written for this stage" },
            ],
            multiSelect: false,
        };
    });
}

// The proposed state, then its neighbours in tracker order, nearest first and the earlier one
// first; with no proposed state, the first offered states.
function stageOptions(offered: readonly string[], proposed: string | null): HandoffOption[] {
    const room = MAX_OPTIONS - 1;
    const at = proposed === null ? -1 : offered.indexOf(proposed);
    const states =
        at === -1
            ? offered.slice(0, room)
            : [...offered.keys()]
                  .sort((a, b) => Math.abs(a - at) - Math.abs(b - at) || a - b)
                  .slice(0, room)
                  .map((index) => offered[index] ?? "");
    return states.map((state) => ({
        label: state,
        value: state,
        description: state === proposed ? "The proposed state" : `Move it to ${state}`,
    }));
}

// "DOT states: 1 Backlog · 2 Todo · 3 In Progress · 4 In Review".
function inventory(target: MappingTarget): string {
    const numbered = target.offered.map((state, index) => `${index + 1} ${state}`).join(" · ");
    return `${scopeLabel(target.source, target.scope)} states: ${numbered === "" ? "none" : numbered}`;
}

// A team key too long for " states" stands alone, cut to fit.
function header(source: MappedSource, scope: string): string {
    const text = `${scopeLabel(source, scope)} states`;
    return text.length <= MAX_HEADER ? text : scope.slice(0, MAX_HEADER);
}

// Like a run's handoff, the questions travel as the last line, one JSON document the command
// reads back.
export function renderQuestionsLine(questions: readonly HandoffQuestion[]): string[] {
    return questions.length === 0 ? [] : [`mapping questions: ${JSON.stringify(questions)}`];
}
