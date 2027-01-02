// The pull request labels (design D1, D2, D4 and D8 of keep-pull-request-labels-in-step): for
// people only, so a failure is a warning and nothing here ever rejects.

import type { SourceRules } from "../config.ts";
import {
    BUG_LABEL,
    BY_AUTONOMOUS_LABEL,
    COLOURS,
    GROUPS,
    type ContractLabel,
} from "../label-contract/contract.ts";
import type { Result } from "../result.ts";
import type { PullRequests } from "./port.ts";

// Every other label of a pull request is left alone.
const PULL_REQUEST_LABELS: readonly ContractLabel[] = [
    ...GROUPS.autonomy,
    ...GROUPS.stage,
    BY_AUTONOMOUS_LABEL,
    BUG_LABEL,
];

const UPDATE_LIMIT_MS = 60_000;
const MS_PER_SECOND = 1000;

type LabelPort = Pick<
    PullRequests,
    "pullRequestLabels" | "repositoryLabels" | "createLabel" | "changeLabels"
>;

export interface LabelsUpdate {
    labels: ContractLabel[]; // the pull request labels it ends with; empty when they could not be read
    warnings: string[];
}

interface Update {
    step: string; // what is being done, for the warning of the limit
    expired: boolean;
    warnings: string[];
}

interface Addition {
    label: ContractLabel;
    name: string; // the repository's own spelling
}

const messageOf = (error: unknown): string =>
    Error.isError(error) ? error.message : String(error);

// GitHub compares label names without case.
const isSame = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export const labelsWarning = (step: string, error: string): string =>
    `warning: pull request labels: ${step}: ${error}`;

const only = (labels: readonly ContractLabel[]): readonly ContractLabel[] =>
    labels.length === 1 ? labels : [];

/** What the pull request of a task shows. `aliases` are those of the task's source. */
export const wantedLabels = (
    task: { labels: readonly string[]; bug: boolean },
    aliases: SourceRules["aliases"],
): ContractLabel[] => {
    const autonomy = GROUPS.autonomy.filter((label) => task.labels.includes(label));
    const aliased = GROUPS.autonomy.filter((label) =>
        aliases?.[label]?.some((alias) => task.labels.includes(alias)),
    );
    const wanted: ContractLabel[] = [
        ...only(autonomy.length === 0 ? aliased : autonomy),
        ...only(GROUPS.stage.filter((label) => task.labels.includes(label))),
        BY_AUTONOMOUS_LABEL,
    ];
    return task.bug ? [...wanted, BUG_LABEL] : wanted;
};

// One command: a failure or a thrown error becomes a warning that names the step.
const attempt = async <T>(
    update: Update,
    step: string,
    command: () => Promise<Result<T>>,
): Promise<Result<T>> => {
    if (update.expired) {
        return { ok: false, error: "the update timed out" };
    }
    update.step = step;
    let result: Result<T>;
    try {
        result = await command();
    } catch (error) {
        result = { ok: false, error: messageOf(error) };
    }
    if (!result.ok) {
        update.warnings.push(labelsWarning(step, result.error));
    }
    return result;
};

// The missing labels the repository has or lets the run create.
const availableLabels = async (
    port: LabelPort,
    update: Update,
    pullNumber: number,
    missing: readonly ContractLabel[],
): Promise<Addition[]> => {
    const listed = await attempt(
        update,
        `listing the repository's labels for #${pullNumber}`,
        async () => port.repositoryLabels(),
    );
    if (!listed.ok) {
        return [];
    }
    const available: Addition[] = [];
    for (const label of missing) {
        const name = listed.value.find((candidate) => isSame(candidate, label));
        if (name !== undefined) {
            available.push({ label, name });
            continue;
        }
        const created = await attempt(update, `creating ${label} for #${pullNumber}`, async () =>
            port.createLabel(label, COLOURS[label]),
        );
        if (created.ok) {
            available.push({ label, name: label });
        }
    }
    return available;
};

const contractLabelsOf = (names: readonly string[]): ContractLabel[] =>
    PULL_REQUEST_LABELS.filter((label) => names.some((name) => isSame(name, label)));

const bringInLine = async (
    port: LabelPort,
    update: Update,
    pullNumber: number,
    wanted: readonly ContractLabel[],
): Promise<ContractLabel[]> => {
    const read = await attempt(update, `reading the labels of #${pullNumber}`, async () =>
        port.pullRequestLabels(pullNumber),
    );
    if (!read.ok) {
        return [];
    }
    const shown = contractLabelsOf(read.value);
    const stale = shown.filter((label) => !wanted.includes(label));
    const missing = wanted.filter((label) => !shown.includes(label));
    const additions =
        missing.length === 0 ? [] : await availableLabels(port, update, pullNumber, missing);
    if (additions.length === 0 && stale.length === 0) {
        return shown;
    }
    const change = {
        add: additions.map(({ name }) => name),
        remove: read.value.filter((name) => stale.some((label) => isSame(name, label))),
    };
    const changed = await attempt(update, `changing the labels of #${pullNumber}`, async () =>
        port.changeLabels(pullNumber, change),
    );
    if (changed.ok) {
        return PULL_REQUEST_LABELS.filter(
            (label) =>
                additions.some((addition) => addition.label === label) ||
                (shown.includes(label) && !stale.includes(label)),
        );
    }
    // gh adds and removes in separate requests, so a failed change may be half made.
    const left = await attempt(
        update,
        `reading the labels of #${pullNumber} after the failed change`,
        async () => port.pullRequestLabels(pullNumber),
    );
    return left.ok ? contractLabelsOf(left.value) : [];
};

// The command still running when the limit passes ends by its own, and no other one starts. If it is
// the change, it may still land after that of a later moment and put an old stage back, until the
// next launch or stage change (accepted in design D8).
const withinLimit = async (
    limitMs: number,
    work: (update: Update) => Promise<ContractLabel[]>,
): Promise<LabelsUpdate> => {
    const update: Update = { step: "", expired: false, warnings: [] };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<LabelsUpdate>((resolve) => {
        timer = setTimeout(() => {
            update.expired = true;
            const late = labelsWarning(
                update.step,
                `the update timed out after ${limitMs / MS_PER_SECOND} s`,
            );
            resolve({ labels: [], warnings: [...update.warnings, late] });
        }, limitMs);
    });
    const done = async (): Promise<LabelsUpdate> => {
        const labels = await work(update);
        return { labels, warnings: update.warnings };
    };
    try {
        return await Promise.race([done(), limit]);
    } finally {
        clearTimeout(timer);
    }
};

/** Brings a pull request in line with the wanted labels. */
export const updateLabels = async (
    port: LabelPort,
    pullNumber: number,
    wanted: readonly ContractLabel[],
    limitMs = UPDATE_LIMIT_MS,
): Promise<LabelsUpdate> =>
    withinLimit(limitMs, async (update) => bringInLine(port, update, pullNumber, wanted));

/** The same for the open pull request of a branch; with none, nothing is done or said. */
export const updateBranchLabels = async (
    port: LabelPort & Pick<PullRequests, "find">,
    branch: string,
    wanted: readonly ContractLabel[],
    limitMs = UPDATE_LIMIT_MS,
): Promise<LabelsUpdate> =>
    withinLimit(limitMs, async (update) => {
        const found = await attempt(update, `finding the pull request of ${branch}`, async () =>
            port.find(branch),
        );
        return found.ok && found.value !== null
            ? bringInLine(port, update, found.value.number, wanted)
            : [];
    });
