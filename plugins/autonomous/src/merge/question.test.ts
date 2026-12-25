import { describe, expect, it } from "vitest";

import type { ReadyToMergeContext } from "../stages/ready-to-merge/read.ts";
import { mergeQuestion } from "./question.ts";

const TASK = {
    source: "linear",
    id: "DOT-121",
    title: "Ready to merge stage",
    labels: ["personal", "HITL", "ready-to-merge"],
};

const FACTS: ReadyToMergeContext = {
    pullRequest: {
        number: 130,
        url: "https://github.com/demo/repo/pull/130",
        title: "feat(autonomous): add the ready to merge stage (DOT-186)",
        state: "OPEN",
        head: "4f2a9c1",
    },
    change: null,
};

describe("The merge question", () => {
    it("Options: Merge with the value merge@4f2a9c1 and Later with the value later, and nothing else", () => {
        expect(mergeQuestion(TASK, FACTS, "squash")).toEqual({
            question: [
                'linear DOT-121 "Ready to merge stage": pull request #130 is ready to merge: its checks passed and its review threads are resolved. Merge it?',
                "Pull request: https://github.com/demo/repo/pull/130",
                "Head commit: 4f2a9c1",
                "Labels: [personal, HITL, ready-to-merge]",
            ].join("\n"),
            options: [
                {
                    label: "Merge",
                    value: "merge@4f2a9c1",
                    description: "Merge pull request #130 by squash on 4f2a9c1",
                },
                {
                    label: "Later",
                    value: "later",
                    description: "Leave the task in ready-to-merge and ask again later",
                },
            ],
            multiSelect: false,
        });
    });

    it("Asked for an AFK task: the same question as for a task carrying HITL", () => {
        const afk = { ...TASK, labels: ["personal", "AFK", "ready-to-merge"] };
        const asked = mergeQuestion(afk, FACTS, "squash");
        const hitl = mergeQuestion(TASK, FACTS, "squash");
        expect(asked.options).toEqual(hitl.options);
        expect(asked.question.replace("AFK", "HITL")).toBe(hitl.question);
    });

    it("names the configured merge method in the Merge option", () => {
        const [merge] = mergeQuestion(TASK, FACTS, "rebase").options;
        expect(merge?.description).toBe("Merge pull request #130 by rebase on 4f2a9c1");
    });
});

describe("What the prerequisites read reaches the question", () => {
    it("Change not archived: the question says the change is not archived and lists the two tasks", () => {
        const facts: ReadyToMergeContext = {
            ...FACTS,
            change: {
                name: "add-ready-to-merge-stage",
                archived: false,
                dir: "openspec/changes/add-ready-to-merge-stage",
                unchecked: ["9.1 Write the README section", "10.3 Real merge"],
            },
        };
        expect(mergeQuestion(TASK, facts, "squash").question.split("\n").slice(4)).toEqual([
            "OpenSpec change add-ready-to-merge-stage: not archived",
            "2 unchecked tasks:",
            "  - 9.1 Write the README section",
            "  - 10.3 Real merge",
        ]);
    });

    it("an archived change with every task checked is said archived, with no task list", () => {
        const facts: ReadyToMergeContext = {
            ...FACTS,
            change: {
                name: "add-ready-to-merge-stage",
                archived: true,
                dir: "openspec/changes/archive/2026-11-29-add-ready-to-merge-stage",
                unchecked: [],
            },
        };
        expect(mergeQuestion(TASK, facts, "squash").question.split("\n").slice(4)).toEqual([
            "OpenSpec change add-ready-to-merge-stage: archived",
        ]);
    });

    it("Branch without a change: the question says nothing about a change", () => {
        const { question } = mergeQuestion(TASK, FACTS, "squash");
        expect(question).not.toContain("OpenSpec");
        expect(question).not.toContain("change");
    });
});
