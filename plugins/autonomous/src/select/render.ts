import { plural } from "../label-triage/render.ts";
import { timeFormatter } from "../loop/time.ts";
import type { StepResult } from "../runner.ts";
import type { BotStatus } from "../review-bots/classify.ts";
import { botStateText } from "../review-bots/render.ts";
import type {
    Excluded,
    Exclusion,
    MarkedReady,
    ReviewBotsWait,
    SelectData,
    SelectedUnit,
    SetAsideReason,
} from "./types.ts";

// The exclusions in the order they are checked (design D3), as the report names them.
const EXCLUSION_NAMES: Record<Exclusion, string> = {
    classification: "classification",
    "task-loop": "task loop",
    "open-attempt": "open attempt",
    taken: "taken",
    "triage-me": "triage-me",
    "no-loop": "no-loop",
    "unsupported-stage": "unsupported stage",
    blocked: "blocked",
    split: "split",
    "host-out": "its host is out",
    repository: "repository",
    "repository-prerequisites": "repository prerequisites",
    "forge-failure": "forge failure",
    "waiting-for-replies": "waiting for your replies",
    "waiting-for-review": "waiting for a review",
    "waiting-for-review-bots": "waiting for review bots",
    merged: "merged",
    "asked-later": "asked later",
    "no-host": "no host",
    "no-free-slot": "no free slot",
    "scope-not-accepted": "scope not accepted on this machine",
    prerequisites: "prerequisites",
    "unreadable-prerequisites": "unreadable prerequisites",
};

const EXCLUSIONS = Object.keys(EXCLUSION_NAMES) as Exclusion[];

// The excluded tasks grouped by reason, in D3's order, leaving out empty groups.
export function byReason(excluded: readonly Excluded[]): { name: string; tasks: Excluded[] }[] {
    return EXCLUSIONS.map((reason) => ({
        name: EXCLUSION_NAMES[reason],
        tasks: excluded.filter((task) => task.reason === reason),
    })).filter((group) => group.tasks.length > 0);
}

// The reason is given here alone: the tasks set aside for it are listed without one.
const renderForgeFailures = (failures: NonNullable<SelectData["forgeFailures"]>): string[] => {
    if (failures.length === 0) {
        return [];
    }
    return [
        `  forge failures: ${failures.length}`,
        ...failures.map(({ forge, repository, reason, count }) => {
            const reach = repository === null ? forge : `${forge} ${repository}`;
            return `    ${reach} → ${reason} → ${plural(count, "task")} set aside`;
        }),
    ];
};

export function renderSelect(result: StepResult<SelectData>): string {
    const {
        machineScope,
        selected,
        candidates,
        setAside,
        excluded,
        readyToClose,
        comparison,
        taskLoopsUnreadable = [],
        forgeFailures = [],
    } = result.data;
    const lines = [`[${result.step}] ${result.outcome} (${result.tier})`];

    if (machineScope !== null) {
        lines.push(`  machine scope  ${machineScope}`);
    }
    if (selected !== null) {
        lines.push(...renderSelected(selected));
    }
    lines.push(...renderCandidates("candidates", candidates));
    lines.push(...renderSetAside(setAside));
    lines.push(...renderStuck(excluded.filter((task) => task.stuck)));
    lines.push(
        ...renderExcluded(excluded.filter((task) => !task.stuck)),
        ...renderForgeFailures(forgeFailures),
    );
    if (readyToClose.length > 0) {
        lines.push(
            `  ready to close: ${plural(readyToClose.length, "task")}`,
            ...readyToClose.map((t) => `    ${t.source} → ${t.id} → ${t.title}`),
        );
    }
    lines.push(...taskLoopsUnreadable.map((entry) => `  unreadable task loop: ${entry}`));
    if (comparison !== null) {
        const { model, effort, host } = comparison;
        const where = host === undefined ? "" : ` on ${host}`;
        lines.push(`  comparison: ${model} (${effort})${where}`);
    }
    lines.push("  reasons:", ...result.reasons.map((r) => `    - ${r}`));
    return lines.join("\n");
}

function renderStuck(stuck: readonly Excluded[]): string[] {
    if (stuck.length === 0) {
        return [];
    }
    return [
        `  stuck: ${plural(stuck.length, "task")}`,
        ...stuck.flatMap((t) => [
            `    ${t.source} → ${t.id} → ${t.title} (${t.scope ?? "no scope"}, ${EXCLUSION_NAMES[t.reason]})${markedLine(t)}`,
            ...(t.detail === null ? [] : [`      ${t.detail}`]),
        ]),
    ];
}

function renderExcluded(excluded: readonly Excluded[]): string[] {
    if (excluded.length === 0) {
        return [];
    }
    return [
        `  excluded: ${plural(excluded.length, "task")}`,
        ...byReason(excluded).flatMap((group) => [
            `    ${group.name}: ${group.tasks.length}`,
            ...group.tasks.map(
                (t) => `      ${t.source} → ${t.id} → ${t.title}${explanation(t)}${markedLine(t)}`,
            ),
        ]),
    ];
}

// The exclusions whose detail follows the task's title in the report.
const NAMED_DETAIL: ReadonlySet<Exclusion> = new Set([
    "merged",
    "task-loop",
    "waiting-for-replies",
    "waiting-for-review",
    "host-out",
    "no-host",
]);

// What follows a task's title: the wait of external review, when an asked-later wait ends, how a
// merged task was or was not finished, the task loop that follows it, its open attempt
// on another host, or why no host takes it.
function explanation(task: Excluded): string {
    if (task.until !== undefined) {
        return ` → waits until ${timeFormatter()(new Date(task.until))}`;
    }
    const isNamed = task.elsewhere === true || NAMED_DETAIL.has(task.reason);
    return isNamed && task.detail !== null ? ` → ${task.detail}` : waitLine(task);
}

// The settled check's reasons name the bots still reviewing or waiting, with the minutes left, and
// the checks still running; the bots that are done are added here (spec review-bots, "The wait is
// reported").
function waitLine({ wait, host }: Excluded): string {
    if (wait === undefined) {
        return "";
    }
    const parts = [
        ...(wait.draft === "marked-ready" ? [MARKED_READY] : []),
        ...wait.reasons,
        ...wait.bots.flatMap(doneBot),
    ];
    const where = host === undefined ? "" : `${host}: `;
    return ` → ${where}${pullRequestName(wait)}${parts.join("; ")}`;
}

const MARKED_READY = "marked ready for review";

const pullRequestName = ({ pullRequest }: Pick<ReviewBotsWait, "pullRequest">) =>
    pullRequest === null ? "" : `pull request #${pullRequest.number}: `;

function markedLine({ markedReady }: { markedReady?: MarkedReady }): string {
    return markedReady === undefined
        ? ""
        : ` → ${markedReady.host}: ${pullRequestName(markedReady)}${MARKED_READY}`;
}

function doneBot({ bot, state }: BotStatus): string[] {
    return state.kind === "reported" || state.kind === "not-reviewing"
        ? [`${bot}: ${botStateText(state)}`]
        : [];
}

function renderCandidates(heading: string, list: SelectData["candidates"]): string[] {
    if (list.length === 0) {
        return [];
    }
    return [
        `  ${heading}: ${plural(list.length, "task")}`,
        ...list.map(
            (c) =>
                `    ${c.source} → ${c.id} → ${c.title} (${c.scope}, ${c.stage})${markedLine(c)}`,
        ),
    ];
}

const SET_ASIDE_NAMES: Record<SetAsideReason, string> = {
    "lower-scope-tier": "lower scope tier",
    "less-advanced-stage": "less advanced stage",
};

function renderSetAside(list: SelectData["setAside"]): string[] {
    if (list.length === 0) {
        return [];
    }
    return [
        `  set aside: ${plural(list.length, "task")}`,
        ...list.map(
            (c) =>
                `    ${c.source} → ${c.id} → ${c.title} (${c.scope}, ${c.stage}, ${SET_ASIDE_NAMES[c.reason]})${markedLine(c)}`,
        ),
    ];
}

function renderSelected(selected: SelectedUnit): string[] {
    return [
        `  selected  ${selected.source} → ${selected.id} → ${selected.title}`,
        `    stage        ${selected.stage}`,
        `    autonomy     ${selected.autonomy ?? "none"}`,
        `    scope        ${selected.scope}`,
        `    explanation  ${selected.explanation}`,
    ];
}
