// The briefing a session gives before its first request (spec session-briefing; design D1, D4,
// D6). Written once, so that no two stages word it apart.

import { parseAttemptId, taskKey, type TaskRef } from "../attempts/record.ts";
import type { TaskContext } from "../context/types.ts";
import { RETURN_REASON_KEY, summaryOf } from "../obsolescence/definition.ts";
import type { AutonomyLabel } from "../label-contract/contract.ts";
import { lastDefinitionOf } from "./obsolescence-prompt.ts";
import { CONTEXT_KEY, type Section } from "./openspec-stage.ts";
import type { StagePromptInput } from "./stage.ts";

type BriefingVersion = "detailed" | "short" | "short with pull request";

const comparableKey = ({ source, id }: TaskRef): string =>
    taskKey(source, source === "github" ? id.toLowerCase() : id);

// Of a comment's attempt id only the task is compared: two machines number apart, so the number may
// equal this one's. A GitHub task is compared ignoring case: GitHub ignores it in `owner/name`, and
// the id spells that as the machine's configuration does.
const isRepeatedStage = (
    { attempt, context }: StagePromptInput,
    read: TaskContext | null,
): boolean => {
    const { stage } = attempt;
    if (attempt.attempt > 1) {
        return true;
    }
    if (stage === "grill-me" && context[RETURN_REASON_KEY] !== undefined) {
        return true;
    }
    if (stage === "test" || stage === "ready-to-merge") {
        return false; // neither leaves a stage summary
    }
    return (
        read?.comments.some((comment) => {
            const summary = parseAttemptId(summaryOf(comment, stage) ?? "");
            return summary !== null && comparableKey(summary.task) === comparableKey(attempt.task);
        }) ?? false
    );
};

// The return's reason goes first: only a grill's context holds it, and only with a last definition.
const isReturnedUngrilled = ({ attempt, context }: StagePromptInput): boolean =>
    context[RETURN_REASON_KEY] !== undefined &&
    lastDefinitionOf(context, attempt.stage).from === "creation";

const repeatedSentence = (input: StagePromptInput): string =>
    isReturnedUngrilled(input)
        ? "The task was returned to this stage without ever having been grilled. Add one sentence, beyond that limit, on why it came back and what changed since it was filed."
        : "This is another attempt at this stage for this task. Add one sentence, beyond that limit, on what changed since the previous attempt, or since the task last left this stage. If you find no trace of it, say only that this is a new attempt.";

// An unreadable date is left out: it must not fail the launch.
const createdOn = (read: TaskContext | null): string => {
    const created = new Date(read?.createdAt ?? "");
    return Number.isNaN(created.getTime())
        ? ""
        : ` (${created.toISOString().slice(0, "YYYY-MM-DD".length)})`;
};

const SHORT = "In two or three sentences and at most 60 words, say what the task is for";

const content = (version: BriefingVersion, read: TaskContext | null): string => {
    if (version === "detailed") {
        return `In at most 150 words, say where the task comes from and when it was created${createdOn(read)}, the problem it solves, and what is already decided.`;
    }
    return version === "short"
        ? `${SHORT} and where it stands.`
        : `${SHORT}, where it stands and what its pull request changes. Read the pull request for that first (\`gh pr view\`, \`gh pr diff\`), changing nothing on it; if you cannot read it, use its title and the description above.`;
};

// The agent's longer texts right before a tool call can reach the human condensed, as a progress
// update, and points get lost; two or three short sentences mostly arrive as written. Not for the
// detailed version, whose points do not fit in so few words.
const beforeCommand = (version: BriefingVersion, isRepeated: boolean): string => {
    if (version === "detailed") {
        return "";
    }
    const second =
        version === "short"
            ? "where it stands, such as whether its pull request is still open"
            : "where it stands and what its pull request changes";
    const [size, third] = isRepeated
        ? ["three plain sentences of at most 8 words each", ", the third on what changed"]
        : ["two plain sentences of at most 12 words each", ""];
    return ` A text longer than a sentence or two written there can reach the human condensed, with points missing. So make that message the briefing alone, with no word on your own work, in ${size}: the first on what the task is for, the second on ${second}${third}.`;
};

export const briefingLines = (input: StagePromptInput, version: BriefingVersion): string[] => {
    const json = input.context[CONTEXT_KEY];
    // Absent for a stage that reads no context.
    const read = json === undefined ? null : (JSON.parse(json) as TaskContext);
    const isRepeated = isRepeatedStage(input, read);
    const points = [
        "Put it at the top of the first message that asks them for anything: a question, a choice, a confirmation, a failure for them to decide on, or a look at your work, such as a plan, a finding triage or the finished result. Do not give it at the start of the session, and give it only once. If this session asks the human nothing, give none.",
        `When that first request is a question a command or a tool asks for you, such as the one \`/autonomous:run --apply --transition\` hands off, write the briefing in the session just before you run it: there is no room for it afterwards.${beforeCommand(version, isRepeated)} If the command then asks nothing, do not repeat the briefing.`,
        content(version, read),
        ...(isRepeated ? [repeatedSentence(input)] : []),
        "Leave out what this stage does and what you will ask: the human knows the stages, and the request follows right below.",
        "Write it as plain text in this session only: never in the task, the pull request or a file.",
    ];
    return [
        "Before you first ask the human for anything, remind them of the task with a briefing: they filed it a while ago, and its id and title may not bring it back.",
        "",
        ...points.map((point) => `- ${point}`),
    ];
};

// Goes right after the section on working with the human; an `AFK` prompt stays without it.
export const briefingSections = (
    input: StagePromptInput,
    autonomy: AutonomyLabel,
    version: BriefingVersion,
): Section[] =>
    autonomy === "AFK" ? [] : [{ title: "Briefing", lines: briefingLines(input, version) }];
