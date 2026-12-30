import { describe, expect, it } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { emptyContext } from "../context/shared.ts";
import type { TaskContext } from "../context/types.ts";
import type { AuthoredComment } from "../label-triage/trackers/cli-json.ts";
import {
    LAST_DEFINITION_KEY,
    RETURN_REASON_KEY,
    type LastDefinition,
} from "../obsolescence/definition.ts";
import { headerOf } from "../persist/persist.ts";
import { workTask } from "../select/test-fixtures.ts";
import { briefingLines, briefingSections } from "./briefing-prompt.ts";
import { CONTEXT_KEY } from "./openspec-stage.ts";
import type { StageId, StagePromptInput } from "./stage.ts";
import { startedAttempt } from "./test-fixtures.ts";

const BRANCH = "feature/DOT-121-read-github-blockers";

interface Options {
    stage?: StageId;
    attempt?: number;
    context?: Partial<TaskContext>;
    returned?: LastDefinition["from"]; // where the returned task's last definition came from
}

const input = (options: Options = {}): StagePromptInput => {
    const { stage = "verify", attempt = 1, context, returned } = options;
    const id: AttemptId = `linear:DOT-121:${stage}:${attempt}`;
    const read = { ...emptyContext(), createdAt: "2026-11-15T10:00:00Z", ...context };
    return {
        attempt: startedAttempt(id, stage, attempt, BRANCH),
        task: workTask("linear", "DOT-121"),
        resultPath: "/state/result.json",
        context: {
            // Ready to merge reads no context.
            ...(stage !== "ready-to-merge" && { [CONTEXT_KEY]: JSON.stringify(read) }),
            ...(returned && {
                [RETURN_REASON_KEY]: "{}",
                [LAST_DEFINITION_KEY]: JSON.stringify({ from: returned }),
            }),
        },
    };
};

const summaryComment = (attempt: AttemptId): AuthoredComment => ({
    author: "demo-user",
    createdAt: "2026-11-20T10:00:00Z",
    body: `${headerOf(attempt)}\n\nThe summary.`,
});

const DETAILED =
    "- In at most 150 words, say where the task comes from and when it was created (2026-11-15), the problem it solves, and what is already decided.";
const SHORT =
    "- In two or three sentences and at most 60 words, say what the task is for and where it stands.";
const WITH_PULL_REQUEST =
    "- In two or three sentences and at most 60 words, say what the task is for, where it stands and what its pull request changes. Read the pull request for that first (`gh pr view`, `gh pr diff`), changing nothing on it; if you cannot read it, use its title and the description above.";

const isRepeated = (lines: readonly string[]): boolean =>
    lines.some((line) => line.startsWith("- This is another attempt at this stage for this task."));

describe("The briefing's versions", () => {
    it("Detailed: asks for the three points in at most 150 words, with the creation date", () => {
        const lines = briefingLines(input({ stage: "grill-me" }), "detailed");

        expect(lines).toContain(DETAILED);
        expect(lines.join("\n")).not.toContain("pull request changes");
    });

    it("Short: asks what the task is for and where it stands in at most 60 words", () => {
        const lines = briefingLines(input({ stage: "implement" }), "short");
        const text = lines.join("\n");

        expect(lines).toContain(SHORT);
        expect(text).not.toContain("150 words");
        expect(text).not.toContain("pull request changes");
        expect(text).not.toContain("gh pr");
        expect(text).not.toContain("2026-11-15");
    });

    it("Short with pull request: also asks what the pull request changes, read without changing it", () => {
        const lines = briefingLines(input({ stage: "ready-to-merge" }), "short with pull request");

        expect(lines).toContain(WITH_PULL_REQUEST);
        expect(lines).not.toContain(SHORT);
    });

    it("Unreadable date: asks for the three points and names no creation date", () => {
        const lines = briefingLines(input({ context: { createdAt: "soon" } }), "detailed");

        expect(lines).toContain(DETAILED.replace(" (2026-11-15)", ""));
    });
});

describe("The briefing's rules", () => {
    const text = briefingLines(input(), "short").join("\n");

    it("names the moment: the first request, not the start, and only once", () => {
        expect(text).toContain("Before you first ask the human for anything");
        expect(text).toContain("at the top of the first message that asks them for anything");
        expect(text).toContain("such as a plan, a finding triage or the finished result");
        expect(text).toContain(
            "Do not give it at the start of the session, and give it only once. If this session asks the human nothing, give none.",
        );
    });

    it("goes before a command that asks a question, and is not repeated", () => {
        expect(text).toContain("write the briefing in the session just before you run it");
        expect(text).toContain("If the command then asks nothing, do not repeat the briefing.");
    });

    it("is short enough before a command to reach the human as written", () => {
        const limit =
            "make that message the briefing alone, with no word on your own work, in two plain sentences of at most 12 words each: the first on what the task is for, the second on where it stands";
        const merge = input({ stage: "ready-to-merge" });

        expect(text).toContain(`${limit}, such as whether its pull request is still open. If`);
        expect(briefingLines(merge, "short with pull request").join("\n")).toContain(
            `${limit} and what its pull request changes. If`,
        );
    });

    it("Repeated stage: is three shorter sentences before a command, the third on what changed", () => {
        const lines = briefingLines(input({ attempt: 2 }), "short").join("\n");

        expect(lines).toContain(
            "in three plain sentences of at most 8 words each: the first on what the task is for, the second on where it stands, such as whether its pull request is still open, the third on what changed. If",
        );
        expect(lines).not.toContain("12 words");
    });

    it("Detailed: sets no such limit before a command", () => {
        const lines = briefingLines(input({ stage: "grill-me", attempt: 2 }), "detailed");

        expect(lines.join("\n")).not.toContain("words each");
        expect(lines.join("\n")).toContain(
            "there is no room for it afterwards. If the command then asks nothing",
        );
    });

    it("leaves out the stage and its questions, and is saved nowhere", () => {
        expect(text).toContain("Leave out what this stage does and what you will ask");
        expect(text).toContain(
            "in this session only: never in the task, the pull request or a file.",
        );
    });
});

describe("The briefing of a repeated stage", () => {
    it("Second attempt: asks for one more sentence beyond the limit", () => {
        const lines = briefingLines(input({ attempt: 2 }), "short");

        expect(isRepeated(lines)).toBe(true);
        expect(lines.join("\n")).toContain(
            "Add one sentence, beyond that limit, on what changed since the previous attempt",
        );
    });

    it("Stage repeated on another machine: a summary of the same stage counts at number 1", () => {
        const comments = [summaryComment("linear:DOT-121:verify:1")];

        expect(isRepeated(briefingLines(input({ context: { comments } }), "short"))).toBe(true);
    });

    it.each<AttemptId>(["linear:DOT-7:verify:1", "beads:DOT-121:verify:1"])(
        "First attempt: a summary of the same stage of another task does not count, %s",
        (attempt) => {
            const comments = [summaryComment(attempt)];

            expect(isRepeated(briefingLines(input({ context: { comments } }), "short"))).toBe(
                false,
            );
        },
    );

    it.each<[AttemptId, boolean]>([
        ["github:Example/Tidy-Notes#42:verify:1", true],
        ["github:Example/Tidy-Notes#7:verify:1", false],
    ])("GitHub ids are compared ignoring case: a summary of %s counts: %s", (attempt, counts) => {
        const base = input({ context: { comments: [summaryComment(attempt)] } });
        const task = {
            ...base.attempt.task,
            source: "github",
            id: "example/tidy-notes#42",
        } as const;
        const github = { ...base, attempt: { ...base.attempt, task } };

        expect(isRepeated(briefingLines(github, "short"))).toBe(counts);
    });

    it("First attempt: the case of a Linear id is not ignored", () => {
        const comments = [summaryComment("linear:dot-121:verify:1")];

        expect(isRepeated(briefingLines(input({ context: { comments } }), "short"))).toBe(false);
    });

    it("First attempt: a summary of another stage does not count", () => {
        const comments = [summaryComment("linear:DOT-121:implement:1")];

        expect(isRepeated(briefingLines(input({ context: { comments } }), "short"))).toBe(false);
    });

    it("First attempt: with no summary, does not ask for the sentence", () => {
        expect(isRepeated(briefingLines(input(), "short"))).toBe(false);
    });

    it("Returned to a grill it has been through: asks for the sentence", () => {
        const returned = input({ stage: "grill-me", returned: "grill" });

        expect(isRepeated(briefingLines(returned, "detailed"))).toBe(true);
    });

    it.each([1, 2])(
        "Returned without ever having been grilled, attempt %i: asks for its own sentence instead",
        (attempt) => {
            const lines = briefingLines(
                input({ stage: "grill-me", attempt, returned: "creation" }),
                "detailed",
            );

            expect(lines).toContain(
                "- The task was returned to this stage without ever having been grilled. Add one sentence, beyond that limit, on why it came back and what changed since it was filed.",
            );
            expect(isRepeated(lines)).toBe(false);
        },
    );
});

describe("The briefing's section", () => {
    it("HITL: one section titled Briefing with the version's lines, and none for AFK", () => {
        expect(briefingSections(input(), "HITL", "short")).toEqual([
            { title: "Briefing", lines: briefingLines(input(), "short") },
        ]);
        expect(briefingSections(input(), "AFK", "short")).toEqual([]);
    });
});
