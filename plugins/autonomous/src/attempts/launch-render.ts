import type { StepResult } from "../runner.ts";
import { byReason } from "../select/render.ts";
import type { Excluded } from "../select/types.ts";
import { adviceArgs } from "../sessions/advice.ts";
import type { LaunchData } from "./launch.ts";

type Field = [name: string, value: string | null];

// The exclusion as the select step's report names it.
export function exclusionName(excluded: Excluded): string {
    return byReason([excluded])[0]?.name ?? excluded.reason;
}

export function renderLaunch(result: StepResult<LaunchData>): string {
    const fields = [...unitFields(result.data), ...launchFields(result.data)];
    return [
        `[${result.step}] ${result.outcome} (${result.tier})`,
        ...fields.flatMap(([name, value]) =>
            value === null ? [] : [`  ${name.padEnd(11)} ${value}`],
        ),
        "  reasons:",
        ...result.reasons.map((r) => `    - ${r}`),
    ].join("\n");
}

function unitFields({ task, stage, input, repository }: LaunchData): Field[] {
    return [
        ["task", task && `${task.source} → ${task.id} → ${task.title}`],
        ["stage", stage],
        ["input", input],
        ["repository", repository && `${repository.path} (from ${repository.inferredFrom})`],
    ];
}

function launchFields(data: LaunchData): Field[] {
    const { branch, manager, group, title, workspace, attempt, excluded } = data;
    const session = data.agentArgs && renderSession(data.agentArgs, data.advice);
    return [
        ["branch", branch],
        ["manager", manager],
        ["group", group],
        ["title", title && renderTitle(title)],
        ["recommended", data.recommendation && renderRecommendation(data.recommendation)],
        ["session", session],
        [
            "workspace",
            workspace && `${workspace.path} (${workspace.created ? "created" : "reused"})`,
        ],
        ["attempt", attempt && renderAttempt(attempt)],
        ["excluded", excluded && exclusionName(excluded)],
    ];
}

function renderTitle(title: NonNullable<LaunchData["title"]>): string {
    const source = title.error === null ? title.source : `${title.source}: ${title.error}`;
    return `${title.value} (${source})`;
}

// Design D8: the arguments, then where they came from: the reason of an advised pair, the error of
// a fallback, the origin alone otherwise; nothing for a stage with no advice.
function renderSession(agentArgs: string[], advice: LaunchData["advice"]): string {
    const args = agentArgs.length === 0 ? "no flags" : agentArgs.join(" ");
    if (advice === null) {
        return args;
    }
    const detail = advice.origin === "fallback" ? advice.error : advice.reason;
    return `${args} (${advice.origin}${detail === null ? "" : `: ${detail}`})`;
}

// The recommended pair as the session's arguments, to compare with the line below it.
function renderRecommendation(recommendation: NonNullable<LaunchData["recommendation"]>): string {
    const { from, reason } = recommendation;
    return `${adviceArgs(recommendation).join(" ")} (${from}: ${reason})`;
}

function renderAttempt(attempt: NonNullable<LaunchData["attempt"]>): string {
    const session = attempt.session === null ? "no session" : `session ${attempt.session}`;
    return `${attempt.id} ${attempt.state}, ${session}`;
}
