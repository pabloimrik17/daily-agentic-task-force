// The label contract (spec label-contract): the fixed set of labels, their
// grouping, colours and meanings, shared by detection, triage and bootstrap.

// The label values are declared once here; every other type and list of
// labels is derived from these.
const SCOPE_LABELS = ["work", "personal"] as const;
const AUTONOMY_LABELS = ["AFK", "HITL"] as const;
const STAGE_LABELS = [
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
export const TAKEN_LABEL = "taken";
export const TRIAGE_LABEL = "triage-me";
export const NO_LOOP_LABEL = "no-loop";
export const BUG_LABEL = "bug";
export const BY_AUTONOMOUS_LABEL = "by-autonomous";
// The labels outside every group: never required, never missing, never in conflict,
// and never given an alias.
const UNGROUPED_LABELS = [
    TAKEN_LABEL,
    TRIAGE_LABEL,
    NO_LOOP_LABEL,
    BUG_LABEL,
    BY_AUTONOMOUS_LABEL,
] as const;
const HIDDEN_FROM_JUDGES: ReadonlySet<string> = new Set([BUG_LABEL, BY_AUTONOMOUS_LABEL]);

export type Scope = (typeof SCOPE_LABELS)[number];
export type AutonomyLabel = (typeof AUTONOMY_LABELS)[number];
export type StageLabel = (typeof STAGE_LABELS)[number];
export type UngroupedLabel = (typeof UNGROUPED_LABELS)[number];
export type ContractLabel = Scope | AutonomyLabel | StageLabel | UngroupedLabel;

export type Group = "scope" | "autonomy" | "stage";
// The stage is left out: it follows the autonomy.
export type DecidedGroup = "scope" | "autonomy";
// `grill-me` as an autonomy decision means "decide the autonomy in a grill".
export type AutonomyDecision = AutonomyLabel | "grill-me";

export const LABELS: readonly ContractLabel[] = [
    ...SCOPE_LABELS,
    ...AUTONOMY_LABELS,
    ...STAGE_LABELS,
    ...UNGROUPED_LABELS,
];

export const GROUPS: Record<Group, readonly ContractLabel[]> = {
    scope: SCOPE_LABELS,
    autonomy: AUTONOMY_LABELS,
    stage: STAGE_LABELS,
};

// From the earliest stage to the most advanced.
export const STAGE_ORDER: readonly StageLabel[] = STAGE_LABELS;

export const DECIDED_GROUPS: readonly DecidedGroup[] = ["scope", "autonomy"];

export const COLOURS: Record<ContractLabel, string> = {
    AFK: "#5e6ad2",
    HITL: "#eb5757",
    "grill-me": "#f2994a",
    proposal: "#bb87fc",
    implement: "#26b5ce",
    verify: "#d6409f",
    "code-review": "#a3e635",
    qa: "#0d9488",
    "external-review": "#8b5e3c",
    "wrap-up": "#64748b",
    "ready-to-merge": "#15803d",
    work: "#2f80ed",
    personal: "#27ae60",
    taken: "#95a2b3",
    "triage-me": "#f2c94c",
    "no-loop": "#374151",
    bug: "#d73a4a",
    "by-autonomous": "#7c3aed",
};

export const MEANINGS: Record<ContractLabel, string> = {
    work: "Nazaries work.",
    personal: "The user's own work.",
    AFK: "An agent may advance the task without a human.",
    HITL: "An agent may advance the task, but a human intervenes during or at the end of each stage.",
    "grill-me": "The task must be refined with a human in a grill before anyone works on it.",
    proposal:
        "The task is ready for proposal preparation, its autonomy decided and any grill it needed over.",
    implement: "The task has a proposal and is ready to implement.",
    verify: "The task is implemented and ready to verify against its proposal.",
    "code-review": "The task is verified and ready for code review.",
    qa: "The task has passed code review and is ready for QA.",
    "external-review": "The task has passed every review stage and is ready for external review.",
    "wrap-up": "The task has passed external review and is ready for wrap-up.",
    "ready-to-merge": "The task is wrapped up and waits for a person to merge its pull request.",
    taken: "An agent or a person is advancing the task now; it is not selected until the label is removed.",
    "triage-me":
        "The task's scope or autonomy could not be decided without the human; it is neither judged again nor selected until the label is removed.",
    "no-loop":
        "A person chose that only a named launch starts the task's stages; selection never chooses it while the label is on.",
    bug: "The pull request, or on Linear the task, belongs to a bug task; no stage, triage or selection rule reads it.",
    "by-autonomous":
        "The runner has launched at least one attempt of the task and never removes the label; no stage, triage or selection rule reads it.",
};

export function isContractLabel(name: string): name is ContractLabel {
    return (LABELS as readonly string[]).includes(name);
}

export function isUngroupedLabel(name: string): name is UngroupedLabel {
    return (UNGROUPED_LABELS as readonly string[]).includes(name);
}

export function labelsForJudge(taskLabels: readonly string[]): string[] {
    return taskLabels.filter((label) => !HIDDEN_FROM_JUDGES.has(label));
}

export function isScope(value: string): value is Scope {
    return (SCOPE_LABELS as readonly string[]).includes(value);
}

export function isAutonomyLabel(value: string): value is AutonomyLabel {
    return (AUTONOMY_LABELS as readonly string[]).includes(value);
}

const AUTONOMY_EMOJIS: Record<AutonomyLabel, string> = { AFK: "🌴", HITL: "🙋" };

// The autonomy as titles show it; null is a task with no autonomy label.
export const autonomyEmoji = (label: AutonomyLabel | null): string =>
    label === null ? "❔" : AUTONOMY_EMOJIS[label];

export function isStageLabel(value: string): value is StageLabel {
    return (STAGE_LABELS as readonly string[]).includes(value);
}

export function hasStageLabel(taskLabels: readonly string[]): boolean {
    return taskLabels.some(isStageLabel);
}

export function isValidGroup(group: Group, labels: readonly string[]): boolean {
    return (
        labels.length === 1 &&
        labels.every((label) => (GROUPS[group] as readonly string[]).includes(label))
    );
}

export function optionsFor(
    group: DecidedGroup,
    taskLabels: readonly string[],
): readonly (Scope | AutonomyDecision)[] {
    if (group === "scope") {
        return SCOPE_LABELS;
    }
    return hasStageLabel(taskLabels) ? AUTONOMY_LABELS : [...AUTONOMY_LABELS, "grill-me"];
}

export function isValidDecision(
    group: Group,
    labels: readonly string[],
    taskLabels: readonly string[],
): boolean {
    if (group === "stage") {
        return isValidGroup(group, labels);
    }
    const [label] = labels;
    return (
        labels.length === 1 &&
        label !== undefined &&
        (optionsFor(group, taskLabels) as readonly string[]).includes(label)
    );
}
