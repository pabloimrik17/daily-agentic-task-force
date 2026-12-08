import { rmSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import type { TaskRef } from "../attempts/record.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { type GuardTools, guardsOnLeaving } from "./guards.ts";
import { CHANGE, stateInReview, type Work, workTools } from "./test-fixtures.ts";

const TASK: TaskRef = { source: "linear", id: "DOT-121" };

const ACTIVE = `openspec/changes/${CHANGE}/proposal.md\n`;

const ARCHIVED = `openspec/changes/archive/2026-12-03-${CHANGE}/proposal.md\n`;

// The fixture's quiet receipt is published at 2026-11-01T09:00:00Z; the archive commit comes after.
const ARCHIVE_HEAD = { sha: "a7c41fe", committedAt: "2026-11-01T10:00:00Z" };

const kept: string[] = [];

afterEach(() => {
    for (const directory of kept.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

// The pull request's head is the archive commit, pushed after the quiet round published.
function onArchiveHead(work: Work): GuardTools {
    const tools = workTools(work);
    return {
        ...tools,
        pullRequests: (path) => {
            const pullRequests = tools.pullRequests(path);
            return {
                ...pullRequests,
                state: async (number) => {
                    const read = await pullRequests.state(number);
                    return read.ok
                        ? { ok: true, value: { ...read.value, head: ARCHIVE_HEAD } }
                        : read;
                },
            } satisfies PullRequests;
        },
    };
}

describe("f1: a quiet receipt published before the archive push", () => {
    it("does not let the task leave wrap-up once the archive is pushed with no new round", async () => {
        const made = await stateInReview(TASK, { stage: "wrap-up", attempt: 1, quiet: true });
        kept.push(made.state, made.workspace);

        const before = await guardsOnLeaving(
            "wrap-up",
            TASK,
            made.state,
            workTools({ added: ACTIVE }),
        );
        expect(before).toEqual([
            `the change ${CHANGE} is not archived, and every task of it is checked; archive it with openspec archive before leaving wrap-up`,
        ]);

        const after = await guardsOnLeaving(
            "wrap-up",
            TASK,
            made.state,
            onArchiveHead({ added: ARCHIVED }),
        );

        // Grill comment 1: wrap-up's final check runs on the head that holds the archive.
        expect(after).not.toEqual([]);
    });
});
