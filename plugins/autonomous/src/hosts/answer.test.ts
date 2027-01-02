import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { noteUnpushed } from "../beads-push/record.ts";
import { selectContext } from "../select/test-fixtures.ts";
import { answerCompare } from "./answer-compare.ts";
import { answerDiscard } from "./answer-discard.ts";
import { answerLaunch } from "./answer-launch.ts";
import { answerStatus } from "./answer-status.ts";
import { answerTransition } from "./answer-transition.ts";
import { answerHostRequest } from "./answer.ts";
import type { AnsweringHost } from "./answering-host.ts";
import {
    answers,
    ATTEMPT,
    COMPARE,
    DISCARD,
    LAUNCH,
    LEAVE,
    LEFT,
    STATUS,
    status as statusAnswer,
} from "./request-fixtures.ts";
import { failedAnswer, type BeforeWrites, type HostRequest, type LaunchAnswer } from "./request.ts";

vi.mock("./answer-compare.ts");
vi.mock("./answer-discard.ts");
vi.mock("./answer-launch.ts");
vi.mock("./answer-status.ts");
vi.mock("./answer-transition.ts");

let state: string;
let lock: string;
let host: AnsweringHost;

beforeEach(() => {
    state = temporaryState();
    lock = join(state, "run.lock");
    host = {
        ctx: selectContext({ calls: [], readers: [], state }),
        now: () => new Date(),
        copyDir: "/unused/copy",
        openspecIn: () => async () => Promise.resolve({ ok: false, error: "unused" }),
    };
});

afterEach(async () => {
    vi.resetAllMocks();
    await rm(state, { recursive: true, force: true });
});

// As another live run would.
const holdLock = () => {
    writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: "2026-01-01T10:00:00Z" }));
};

const ask = async (request: HostRequest) => answerHostRequest(JSON.stringify(request), host);

describe("The host's run lock", () => {
    it.each([LAUNCH, DISCARD])(
        "Person's run on the host: $op does nothing and answers busy",
        async (request) => {
            holdLock();

            expect(await ask(request)).toEqual({
                schema: "autonomous.host-answer.v2",
                op: request.op,
                ok: true,
                outcome: "busy",
                beads: { unpushed: false },
            });
            expect(answerDiscard).not.toHaveBeenCalled();
            expect(answerLaunch).not.toHaveBeenCalled();
            expect(existsSync(lock)).toBe(true);
        },
    );

    it("Launch still running on the host: status answers without the lock, told that it does not hold it", async () => {
        holdLock();
        vi.mocked(answerStatus).mockResolvedValue(statusAnswer());

        expect(await ask(STATUS)).toEqual(statusAnswer());
        expect(vi.mocked(answerStatus).mock.calls).toEqual([[STATUS, host, false]]);
        expect(existsSync(lock)).toBe(true);
    });

    it("is held while status reads and writes attempts, and released after", async () => {
        const held: boolean[] = [];
        vi.mocked(answerStatus).mockImplementation(async (_request, _host, locked) => {
            held.push(locked, existsSync(lock));
            return Promise.resolve(statusAnswer());
        });

        await ask(STATUS);

        expect(held).toEqual([true, true]);
        expect(existsSync(lock)).toBe(false);
    });

    it("is held while discard writes an attempt, and released when it throws", async () => {
        const held: boolean[] = [];
        vi.mocked(answerDiscard).mockImplementation(async () => {
            held.push(existsSync(lock));
            return Promise.reject(new Error("no such record"));
        });

        expect(await ask(DISCARD)).toEqual(failedAnswer("discard", "no such record"));
        expect(held).toEqual([true]);
        expect(existsSync(lock)).toBe(false);
    });

    it("names its holder, for a run here that it refuses", async () => {
        const holders: unknown[] = [];
        const look = (op: HostRequest["op"]) => async () => {
            const { holder } = JSON.parse(readFileSync(lock, "utf8")) as { holder?: string };
            holders.push([op, holder]);
            return Promise.reject(new Error("looked"));
        };
        vi.mocked(answerStatus).mockImplementation(look("status"));
        vi.mocked(answerLaunch).mockImplementation(look("launch"));
        vi.mocked(answerDiscard).mockImplementation(look("discard"));

        for (const request of [STATUS, LAUNCH, DISCARD]) {
            await ask(request);
        }

        expect(holders).toEqual([
            ["status", "the loop of another machine"],
            ["launch", "the loop of another machine"],
            ["discard", "a discard"],
        ]);
    });

    it("does not stop transition nor compare", async () => {
        holdLock();
        vi.mocked(answerTransition).mockResolvedValue(failedAnswer("transition", "asked"));
        vi.mocked(answerCompare).mockResolvedValue(failedAnswer("compare", "asked"));

        expect(await ask(LEAVE)).toEqual(failedAnswer("transition", "asked"));
        expect(await ask(COMPARE)).toEqual(failedAnswer("compare", "asked"));
    });
});

describe("Beads writes to push", () => {
    const launched: BeforeWrites<LaunchAnswer> = {
        ...answers,
        op: "launch",
        outcome: "launched",
        attempt: { id: ATTEMPT, state: "started", session: "session-1" },
        warnings: [],
    };

    it("Launch on a host: says so when the launch made the first of them", async () => {
        vi.mocked(answerLaunch).mockImplementation(async () => {
            await noteUnpushed(state, new Date());
            return launched;
        });

        expect(await ask(LAUNCH)).toEqual({ ...launched, beads: { unpushed: true } });
    });

    it("says so after a transition, and after a discard that found the host busy", async () => {
        const { beads: _, ...left } = LEFT;
        vi.mocked(answerTransition).mockImplementation(async () => {
            await noteUnpushed(state, new Date());
            return left;
        });
        holdLock();

        expect(await ask(LEAVE)).toEqual({ ...left, beads: { unpushed: true } });
        expect(await ask(DISCARD)).toMatchObject({ outcome: "busy", beads: { unpushed: true } });
    });

    it("says nothing of them in a failure", async () => {
        await noteUnpushed(state, new Date());
        vi.mocked(answerLaunch).mockResolvedValue(failedAnswer("launch", "no space left"));

        expect(await ask(LAUNCH)).toEqual(failedAnswer("launch", "no space left"));
    });
});

describe("a request that is not carried out", () => {
    it("is malformed: answers so with no operation", async () => {
        const answer = await answerHostRequest('{"schema": ', host);

        expect(answer).toMatchObject({ op: null, ok: false });
        expect(!answer.ok && answer.reason).toContain("the request is malformed: not valid JSON");
    });

    it("has a schema this version does not read: names it and carries out nothing", async () => {
        const request = { ...STATUS, schema: "autonomous.host-request.v1" };

        expect(await answerHostRequest(JSON.stringify(request), host)).toEqual({
            schema: "autonomous.host-answer.v2",
            op: "status",
            ok: false,
            reason: "this version does not read autonomous.host-request.v1",
            unread: "autonomous.host-request.v1",
        });
        expect(answerStatus).not.toHaveBeenCalled();
        expect(existsSync(lock)).toBe(false);
    });

    it("is in a file that cannot be read: answers so, naming it", async () => {
        const file = join(state, "missing.json");

        const answer = await answerHostRequest(file, host);

        expect(answer).toMatchObject({ op: null, ok: false });
        expect(!answer.ok && answer.reason).toContain(file);
    });
});
