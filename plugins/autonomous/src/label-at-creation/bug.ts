import type { ConfigLoad, Source } from "../config.ts";
import { BUG_LABEL } from "../label-contract/contract.ts";
import { decide } from "../label-triage/decide.ts";

export interface CheckBug {
    source: Source;
    type?: string;
    labels: readonly string[];
}

// The creating agent's judgement that the task is a bug: its only label is `bug`.
export interface JudgedBug {
    confidence: number;
}

// What the user named: a bug, another type, or nothing the agent has not still to judge.
type Naming = { kind: "bug" | "other"; what: string } | { kind: "judge" };

// How each tracker marks a bug in the create call. Beads and GitHub have a type for it;
// Linear has only the `bug` label.
const MARKS: Record<Source, string> = {
    beads: "--type bug",
    github: "--type Bug",
    linear: "--label bug",
};

function naming({ type, labels }: CheckBug): Naming {
    if (type !== undefined) {
        const kind = type.toLowerCase() === BUG_LABEL ? "bug" : "other";
        return { kind, what: `type ${type}` };
    }
    return labels.includes(BUG_LABEL)
        ? { kind: "bug", what: `label ${BUG_LABEL}` }
        : { kind: "judge" };
}

export function prepareBug(input: CheckBug): string[] {
    const named = naming(input);
    return [named.kind === "judge" ? `bug: judge (${BUG_LABEL})` : `bug: named (${named.what})`];
}

// The reason to ask, or undefined when the judgement is confident enough. `decide` knows
// only the contract's groups, so a scope decision stands in: its one label is always valid,
// and only the threshold is compared.
function unsureReason(load: ConfigLoad, { confidence }: JudgedBug): string | undefined {
    if (!load.ok) {
        return "configuration unavailable";
    }
    const decision = decide(
        {
            source: "beads",
            taskId: "new",
            title: "",
            group: "scope",
            labels: ["work"],
            confidence,
            reason: "creating agent judgement",
            tier: "llm",
        },
        load.config.judgement.threshold,
        [],
    );
    return decision.status === "eligible" ? undefined : decision.reason;
}

export function decideBug(input: CheckBug, load: ConfigLoad, judged?: JudgedBug): string[] {
    const named = naming(input);
    if (named.kind === "bug") {
        return [`bug: ${MARKS[input.source]}`];
    }
    if (named.kind === "other" || judged === undefined) {
        return ["bug: none"];
    }
    const reason = unsureReason(load, judged);
    return reason === undefined
        ? [`bug: ${MARKS[input.source]}`]
        : ["bug: none", `ask bug: ${reason}; options bug, not a bug`];
}
