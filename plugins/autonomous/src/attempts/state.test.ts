import { mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { attemptId } from "./record.ts";
import {
    ADVICE_SCHEMA,
    advicePath,
    attemptDir,
    capturePath,
    LAUNCH_SCHEMA,
    launchPath,
    listRecords,
    nextAttempt,
    parseRecord,
    promptPath,
    readRecord,
    receivedRecommendationPath,
    recommendationPath,
    recordPath,
    resolveStateDir,
    resultPath,
    writeJsonAtomic,
    writeRecord,
} from "./state.ts";
import type { AttemptRecord } from "./record.ts";
import { record, tempState as temporaryState } from "./test-fixtures.ts";

let state: string;

const recordFile = (r: AttemptRecord): Record<string, unknown> => {
    const copy = structuredClone(r) as unknown as Record<string, unknown>;
    delete copy.named;
    delete copy.advice;
    return copy;
};

beforeEach(() => {
    state = temporaryState();
});

afterEach(async () => {
    await rm(state, { recursive: true, force: true });
});

describe("resolveStateDir", () => {
    it("prefers AUTONOMOUS_STATE, then XDG_STATE_HOME, then HOME", () => {
        const all = { AUTONOMOUS_STATE: "/a", XDG_STATE_HOME: "/x", HOME: "/h" };
        expect(resolveStateDir(all)).toBe("/a");
        expect(resolveStateDir({ XDG_STATE_HOME: "/x", HOME: "/h" })).toBe("/x/autonomous");
        expect(resolveStateDir({ HOME: "/h" })).toBe("/h/.local/state/autonomous");
    });

    it("ignores empty values", () => {
        const env = { AUTONOMOUS_STATE: "", XDG_STATE_HOME: "", HOME: "/h" };
        expect(resolveStateDir(env)).toBe("/h/.local/state/autonomous");
    });
});

describe("attempt paths", () => {
    it("nests a Linear id by source, task, stage and number", () => {
        const dir = attemptDir("/s", "linear:DOT-109:test:1");
        expect(dir).toBe("/s/attempts/linear/DOT-109/test/1");
        expect(recordPath(dir)).toBe("/s/attempts/linear/DOT-109/test/1/record.json");
        expect(promptPath(dir)).toBe("/s/attempts/linear/DOT-109/test/1/prompt.md");
        expect(resultPath(dir)).toBe("/s/attempts/linear/DOT-109/test/1/result.json");
        expect(capturePath(dir)).toBe("/s/attempts/linear/DOT-109/test/1/capture.txt");
    });

    it("nests a GitHub id one directory deeper", () => {
        expect(attemptDir("/s", "github:owner/name#12:test:1")).toBe(
            "/s/attempts/github/owner/name#12/test/1",
        );
    });

    it("throws on a malformed id", () => {
        expect(() => attemptDir("/s", "linear::test:1")).toThrow("malformed attempt id");
    });
});

describe("writeJsonAtomic", () => {
    it("creates the directory and leaves no temporary file", async () => {
        const file = join(state, "a", "b", "x.json");
        await writeJsonAtomic(file, { n: 1 });
        expect(await readdir(join(state, "a", "b"))).toEqual(["x.json"]);
    });
});

describe("records", () => {
    it("reads back a written record equal", async () => {
        const written = record({
            observed: {
                status: "Idle",
                state: "open",
                needsHuman: true,
                at: "2026-10-17T13:00:00Z",
            },
            cleanup: { pending: true, error: "aoe remove failed" },
            retained: { at: "2026-10-17T13:00:00Z", reason: "several sessions" },
        });
        await writeRecord(state, written);
        const file = recordPath(attemptDir(state, written.id));
        expect(await readRecord(file)).toEqual(written);
    });

    it("reads back a GitHub record", async () => {
        const written = record({
            id: "github:owner/name#12:test:1",
            task: { source: "github", id: "owner/name#12", title: "Fix" },
            session: null,
        });
        await writeRecord(state, written);
        expect(await listRecords(state)).toEqual([written]);
    });

    it("names the file for a malformed record", async () => {
        const dir = attemptDir(state, "linear:DOT-109:test:1");
        await mkdir(dir, { recursive: true });
        const file = recordPath(dir);

        await writeFile(file, "{ nope");
        await expect(readRecord(file)).rejects.toThrow(`${file} is not valid JSON`);

        await writeFile(file, JSON.stringify({ ...recordFile(record()), extra: 1 }));
        await expect(readRecord(file)).rejects.toThrow(`${file} does not match`);

        await expect(readRecord(join(dir, "missing.json"))).rejects.toThrow(
            join(dir, "missing.json"),
        );
    });

    it("lists a malformed record as an Error", async () => {
        const dir = attemptDir(state, "linear:DOT-109:test:1");
        await mkdir(dir, { recursive: true });
        await writeFile(recordPath(dir), "[]");
        await expect(listRecords(state)).rejects.toThrow(recordPath(dir));
    });

    it("lists records sorted by id, and none for a missing directory", async () => {
        expect(await listRecords(join(state, "absent"))).toEqual([]);
        expect(await listRecords(state)).toEqual([]);
        const second = record({ id: "linear:DOT-109:test:2", attempt: 2 });
        const first = record();
        await writeRecord(state, second);
        await writeRecord(state, first);
        expect((await listRecords(state)).map((r) => r.id)).toEqual([first.id, second.id]);
    });
});

describe("the record scan", () => {
    const put = async (relative: string, content: string): Promise<string> => {
        const file = join(state, "attempts", relative);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, content);
        return file;
    };
    const valid = (id: string): string => {
        const [source = "", task = "", stage = "", n = "1"] = id.split(":", 4);
        const stored = record({
            id: id as AttemptRecord["id"],
            task: { source: source as "beads", id: task, title: "Title" },
            stage: stage as "qa",
            attempt: Number(n),
        });
        return JSON.stringify(recordFile(stored));
    };
    const ids = async (): Promise<string[]> => (await listRecords(state)).map((r) => r.id);
    const failure = async (): Promise<Error> => {
        const error = await listRecords(state).then(
            () => null,
            (error_: unknown) => error_,
        );
        expect(error).toBeInstanceOf(Error);
        return error as Error;
    };

    it("ignores a malformed record among a session's working files, in the incident's shape", async () => {
        await put("beads/x/qa/1/scratch/state/attempts/beads/x/qa/1/record.json", "{ nope");
        await put("beads/x/qa/1/record.json", valid("beads:x:qa:1"));
        expect(await ids()).toEqual(["beads:x:qa:1"]);
    });

    it("does not list a valid record below an attempt's directory", async () => {
        await put("beads/x/qa/1/record.json", valid("beads:x:qa:1"));
        await put("beads/x/qa/1/scratch/beads/y/qa/1/record.json", valid("beads:y:qa:1"));
        expect(await ids()).toEqual(["beads:x:qa:1"]);
    });

    it("does not follow a symbolic link to a directory outside the attempts", async () => {
        await put("beads/x/qa/1/record.json", valid("beads:x:qa:1"));
        const outside = join(state, "outside");
        await mkdir(outside, { recursive: true });
        await writeFile(join(outside, "record.json"), valid("beads:x:qa:2"));
        await symlink(outside, join(state, "attempts", "beads", "x", "qa", "2"), "dir");
        expect(await ids()).toEqual(["beads:x:qa:1"]);
    });

    it("skips a record off the attempt's shape", async () => {
        await put("beads/x/record.json", "{ nope");
        await put("beads/x/qa/notes/record.json", "{ nope");
        await put("beads/x/qa/0/record.json", "{ nope");
        await put("beads/x/qa/01/record.json", "{ nope");
        await put("backup/x/qa/1/record.json", "{ nope");
        expect(await ids()).toEqual([]);
    });

    it("lists a GitHub record, whose task id takes two levels", async () => {
        await put("github/owner/name#12/qa/1/record.json", valid("github:owner/name#12:qa:1"));
        expect(await ids()).toEqual(["github:owner/name#12:qa:1"]);
    });

    it("reads a record of a stage this version does not declare, and rejects it", async () => {
        const file = await put("beads/x/review/1/record.json", valid("beads:x:review:1"));
        await expect(listRecords(state)).rejects.toThrow(file);
    });

    it("reads a record.json that is a directory, and rejects it naming the file", async () => {
        const file = join(state, "attempts", "beads", "x", "qa", "1", "record.json");
        await mkdir(file, { recursive: true });
        await expect(listRecords(state)).rejects.toThrow(file);
    });

    it("reads every record, then names the first unreadable in path order and counts the rest", async () => {
        const second = await put("beads/b/qa/1/record.json", "[]");
        const first = await put("beads/a/qa/1/record.json", "[]");
        const third = await put("linear/c/qa/1/record.json", "[]");
        await put("beads/d/qa/1/record.json", valid("beads:d:qa:1"));
        const error = await failure();
        expect(error.message).toContain(first);
        expect(error.message).not.toContain(second);
        expect(error.message).not.toContain(third);
        expect(error.message).toMatch(/; 2 more attempt records cannot be read$/);
        expect((error.cause as Error).message).toContain(first);
        expect((await failure()).message).toBe(error.message);
    });

    it("counts one other unreadable record in the singular", async () => {
        const first = await put("beads/a/qa/1/record.json", "[]");
        await put("beads/b/qa/1/record.json", "[]");
        const error = await failure();
        expect(error.message).toContain(first);
        expect(error.message).toMatch(/; 1 more attempt record cannot be read$/);
    });

    it("gives the message of readRecord itself for one unreadable record", async () => {
        const file = await put("beads/a/qa/1/record.json", "[]");
        const own = await readRecord(file).then(
            () => "",
            (error: Error) => error.message,
        );
        expect((await failure()).message).toBe(own);
    });
});

describe("parseRecord", () => {
    const parse = (change: (r: Record<string, unknown>) => void): (() => unknown) => {
        const copy = recordFile(record());
        change(copy);
        return () => parseRecord(copy);
    };

    it("accepts the fixture", () => {
        expect(parseRecord(recordFile(record()))).toEqual(record({ named: null }));
    });

    it("rejects a wrong schema, an unknown state or stage and an id that disagrees", () => {
        expect(parse((r) => (r.schema = "v2"))).toThrow("$.schema");
        expect(parse((r) => (r.state = "running"))).toThrow("$.state");
        expect(parse((r) => (r.stage = "grill"))).toThrow("$.stage must be one of");
        expect(parse((r) => (r.id = "linear:DOT-109:test:2"))).toThrow("$.id must equal");
        expect(parse((r) => (r.attempt = 0))).toThrow("$.attempt");
    });

    it.each(["code-review", "qa", "external-review", "wrap-up", "ready-to-merge"] as const)(
        "reads a record of the declared stage %s, whether or not it has an implementation",
        (stage) => {
            const declared = record({ id: `linear:DOT-109:${stage}:1`, stage });
            expect(parseRecord(recordFile(declared))).toEqual({ ...declared, named: null });
        },
    );

    it("rejects unknown keys, missing fields and bad nested values", () => {
        expect(parse((r) => (r.extra = 1))).toThrow("$.extra");
        expect(parse((r) => delete r.taken)).toThrow("$.taken");
        expect(parse((r) => delete r.session)).toThrow("$.session");
        expect(parse((r) => (r.history = [{ state: "nope", at: "x" }]))).toThrow("$.history[0]");
        expect(parse((r) => (r.cleanup = { pending: false, error: "x" }))).toThrow(
            "$.cleanup.pending",
        );
        expect(parse((r) => ((r.task as { extra?: 1 }).extra = 1))).toThrow("$.task.extra");
    });
});

describe("parseRecord: agent arguments", () => {
    const ARGS = ["--model", "opus", "--effort", "high"];

    const raw = (change: (r: Record<string, unknown>) => void): Record<string, unknown> => {
        const copy = recordFile(record());
        change(copy);
        return copy;
    };

    it("Older record: a record without the key parses with agentArgs null", () => {
        const older = raw((r) => delete r.agentArgs);

        expect(parseRecord(older)).toEqual(record({ agentArgs: null, named: null }));
    });

    it("round-trips a record holding the arguments, through the file", async () => {
        const written = record({ agentArgs: ARGS });
        await writeRecord(state, written);

        expect(parseRecord(recordFile(written))).toEqual({ ...written, named: null });
        expect(await readRecord(recordPath(attemptDir(state, written.id)))).toEqual(written);
    });

    it("rejects an element that is not a string, naming the path", () => {
        const bad = raw((r) => (r.agentArgs = ["--model", 3]));

        expect(() => parseRecord(bad)).toThrow("$.agentArgs[1] must be a string");
    });
});

describe("parseRecord: the launch kind", () => {
    const raw = (change: (r: Record<string, unknown>) => void): Record<string, unknown> => {
        const copy = recordFile(record());
        change(copy);
        return copy;
    };

    it("Older record: a record file parses with named null", () => {
        expect(parseRecord(raw(() => undefined))).toEqual(record({ named: null }));
    });

    // An earlier build rejects the key, so record.json must never carry it.
    it.each([true, false, null])("rejects named %s inside the record file", (value) => {
        const bad = raw((r) => (r.named = value));

        expect(() => parseRecord(bad)).toThrow("$.named is not a recognised field");
    });
});

describe("writeRecord and readRecord: the launch file", () => {
    const write = async (written: ReturnType<typeof record>): Promise<string> => {
        await writeRecord(state, written);
        return attemptDir(state, written.id);
    };
    const keysOf = async (file: string): Promise<string[]> =>
        Object.keys(JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>);
    const doesFileExist = async (file: string): Promise<boolean> =>
        readFile(file).then(
            () => true,
            () => false,
        );

    it.each([true, false, null])("never writes named %s into the record file", async (value) => {
        const dir = await write(record({ named: value }));

        expect(await keysOf(recordPath(dir))).not.toContain("named");
    });

    it.each([true, false])(
        "writes named %s to the launch file, and reads it back",
        async (value) => {
            const written = record({ named: value });
            const dir = await write(written);

            expect(JSON.parse(await readFile(launchPath(dir), "utf8"))).toEqual({
                schema: LAUNCH_SCHEMA,
                named: value,
                pendingAt: written.history[0]!.at,
            });
            expect(await readRecord(recordPath(dir))).toEqual(written);
            expect(await listRecords(state)).toEqual([written]);
        },
    );

    it("Older record: writes no launch file for named null, and reads it back as null", async () => {
        const written = record({ named: null });
        const dir = await write(written);

        expect(await doesFileExist(launchPath(dir))).toBe(false);
        expect(await readRecord(recordPath(dir))).toEqual(written);
    });

    it("keeps the launch kind through a later write, as when the attempt finishes", async () => {
        const dir = await write(record({ named: true }));
        const finished = record({ named: true, state: "completed" });
        await writeRecord(state, finished);

        expect(await readRecord(recordPath(dir))).toEqual(finished);
        expect(await keysOf(recordPath(dir))).not.toContain("named");
    });

    // QA finding x2: a leftover launch file beside a record written after a rollback.
    it("reads named null when the launch file names another record's first state", async () => {
        const dir = await write(record({ named: null }));
        const other = { schema: LAUNCH_SCHEMA, named: true, pendingAt: "2026-10-17T11:00:00.000Z" };
        await writeFile(launchPath(dir), JSON.stringify(other));

        expect((await readRecord(recordPath(dir))).named).toBeNull();
    });

    const PENDING_AT = record().history[0]!.at;

    it.each([
        [
            "a value that is not a boolean",
            { schema: LAUNCH_SCHEMA, named: "yes", pendingAt: PENDING_AT },
            "$.named must be a boolean",
        ],
        [
            "an unknown key",
            { schema: LAUNCH_SCHEMA, named: true, pendingAt: PENDING_AT, by: "x" },
            "$.by is not a recognised field",
        ],
        [
            "another schema",
            { schema: "autonomous.launch.v0", named: true, pendingAt: PENDING_AT },
            `$.schema must be ${LAUNCH_SCHEMA}`,
        ],
        ["no record time", { schema: LAUNCH_SCHEMA, named: true }, "$.pendingAt"],
        [
            "a record time that is not a time",
            { schema: LAUNCH_SCHEMA, named: true, pendingAt: "yesterday" },
            "$.pendingAt",
        ],
    ])("rejects a launch file with %s, naming the file", async (_, content, message) => {
        const dir = await write(record({ named: null }));
        await writeFile(launchPath(dir), JSON.stringify(content));

        await expect(readRecord(recordPath(dir))).rejects.toThrow(
            `launch file ${launchPath(dir)} does not match ${LAUNCH_SCHEMA}: ${message}`,
        );
    });
});

describe("writeRecord and readRecord: the advice file", () => {
    const ADVICE: NonNullable<AttemptRecord["advice"]> = {
        model: "sonnet",
        effort: "high",
        origin: "fallback",
        reason: null,
        error: "claude: timed out after 60000 ms",
        inputs: { tasks: null, diff: { lines: 420, files: 12 }, errors: ["reading x: failed"] },
    };
    // record.json's keys as a build without session advice accepts them.
    const EARLIER_KEYS = [
        "schema",
        "id",
        "task",
        "stage",
        "attempt",
        "state",
        "history",
        "taken",
        "workspace",
        "session",
        "observed",
        "cleanup",
        "retained",
        "agentArgs",
    ];
    const PENDING_AT = record().history[0]!.at;
    const write = async (written: AttemptRecord): Promise<string> => {
        await writeRecord(state, written);
        return attemptDir(state, written.id);
    };
    const doesFileExist = async (file: string): Promise<boolean> =>
        readFile(file).then(
            () => true,
            () => false,
        );

    it("round-trips the advice through its file, bound to the record's first state", async () => {
        const written = record({ advice: ADVICE });
        const dir = await write(written);

        expect(JSON.parse(await readFile(advicePath(dir), "utf8"))).toEqual({
            schema: ADVICE_SCHEMA,
            pendingAt: PENDING_AT,
            ...ADVICE,
        });
        expect(await readRecord(recordPath(dir))).toEqual(written);
        expect(await listRecords(state)).toEqual([written]);
    });

    it("keeps the advice through a later write, as when the attempt finishes", async () => {
        const dir = await write(record({ advice: ADVICE }));
        const finished = record({ advice: ADVICE, state: "completed" });
        await writeRecord(state, finished);

        expect(await readRecord(recordPath(dir))).toEqual(finished);
    });

    it("Earlier version: record.json holds no advice key, and only the keys an earlier build accepts", async () => {
        const dir = await write(record({ advice: ADVICE, agentArgs: ["--model", "sonnet"] }));
        const file = JSON.parse(await readFile(recordPath(dir), "utf8")) as Record<string, unknown>;

        expect(Object.keys(file)).not.toContain("advice");
        expect(EARLIER_KEYS).toEqual(expect.arrayContaining(Object.keys(file)));
        expect(parseRecord(file)).toMatchObject({ advice: null });
    });

    it("Older attempt: no advice file reads as no advice, and writes none", async () => {
        const written = record({ advice: null, agentArgs: ["--model", "opus"] });
        const dir = await write(written);

        expect(await doesFileExist(advicePath(dir))).toBe(false);
        expect(await readRecord(recordPath(dir))).toEqual(written);
    });

    it("reads no advice when the advice file names another record's first state", async () => {
        const dir = await write(record({ advice: null }));
        const other = { schema: ADVICE_SCHEMA, pendingAt: "2026-10-17T11:00:00.000Z", ...ADVICE };
        await writeFile(advicePath(dir), JSON.stringify(other));

        expect((await readRecord(recordPath(dir))).advice).toBeNull();
    });

    const file = (change: (advice: Record<string, unknown>) => void): Record<string, unknown> => {
        const content = structuredClone({
            schema: ADVICE_SCHEMA,
            pendingAt: PENDING_AT,
            ...ADVICE,
        }) as Record<string, unknown>;
        change(content);
        return content;
    };

    it.each([
        [
            "another schema",
            file((a) => (a.schema = "autonomous.advice.v0")),
            `$.schema must be ${ADVICE_SCHEMA}`,
        ],
        ["an unknown key", file((a) => (a.by = "x")), "$.by is not a recognised field"],
        ["no record time", file((a) => delete a.pendingAt), "$.pendingAt"],
        ["an unknown origin", file((a) => (a.origin = "guessed")), "$.origin"],
        ["a model that is not a string", file((a) => (a.model = 3)), "$.model"],
        ["no inputs", file((a) => delete a.inputs), "$.inputs"],
        [
            "a task count that is not a number",
            file(
                (a) =>
                    (a.inputs = { tasks: { total: "24", unchecked: 1 }, diff: null, errors: [] }),
            ),
            "$.inputs.tasks.total",
        ],
    ])("rejects an advice file with %s, naming the file", async (_, content, message) => {
        const dir = await write(record({ advice: null }));
        await writeFile(advicePath(dir), JSON.stringify(content));

        await expect(readRecord(recordPath(dir))).rejects.toThrow(
            `advice file ${advicePath(dir)} does not match ${ADVICE_SCHEMA}: ${message}`,
        );
    });

    it("rejects an advice file that is not JSON, naming the file", async () => {
        const dir = await write(record({ advice: null }));
        await writeFile(advicePath(dir), "{");

        await expect(readRecord(recordPath(dir))).rejects.toThrow(
            `advice file ${advicePath(dir)} does not match ${ADVICE_SCHEMA}`,
        );
    });
});

describe("the recommendation files", () => {
    it("sit at the top of the attempt's directory", () => {
        expect(recommendationPath("/a")).toBe("/a/recommendation.json");
        expect(receivedRecommendationPath("/a")).toBe("/a/received-recommendation.json");
    });

    it("does not stop listRecords reading every attempt when both are damaged", async () => {
        const written = [
            record(),
            record({
                id: "linear:DOT-109:test:2",
                attempt: 2,
            }),
        ];
        for (const attempt of written) {
            await writeRecord(state, attempt);
            const dir = attemptDir(state, attempt.id);
            await writeFile(recommendationPath(dir), "{ not json");
            // A directory, so that opening it at all would fail.
            await mkdir(receivedRecommendationPath(dir));
        }

        expect(await listRecords(state)).toEqual(written);
    });
});

describe("parseRecord: session manager", () => {
    const withManager = (manager: string): Record<string, unknown> => {
        const copy = recordFile(record());
        (copy.session as { manager: string }).manager = manager;
        return copy;
    };

    it("reads an existing record of Agent of Empires unchanged, through the file", async () => {
        const existing = record({ named: null });
        const dir = attemptDir(state, existing.id);
        await mkdir(dir, { recursive: true });
        await writeFile(recordPath(dir), JSON.stringify(recordFile(existing)));

        expect(existing.session?.manager).toBe("aoe");
        expect(await readRecord(recordPath(dir))).toEqual(existing);
    });

    it("accepts a record of Rex", () => {
        const rex = record({ session: { ...record().session!, manager: "rex" }, named: null });

        expect(parseRecord(withManager("rex"))).toEqual(rex);
    });

    it("rejects any other manager, naming the path", () => {
        expect(() => parseRecord(withManager("tmux"))).toThrow("$.session.manager");
    });
});

describe("parseRecord: session titleSource", () => {
    const withSource = (titleSource: string): Record<string, unknown> => {
        const copy = recordFile(record());
        (copy.session as { titleSource: string }).titleSource = titleSource;
        return copy;
    };

    it.each(["llm", "llm-retry", "fallback"])("accepts the source %s", (source) => {
        expect(parseRecord(withSource(source)).session?.titleSource).toBe(source);
    });

    it("rejects any other source, naming the path", () => {
        expect(() => parseRecord(withSource("retry"))).toThrow("$.session.titleSource");
    });
});

describe("nextAttempt", () => {
    it("is one past the highest of that task and stage", () => {
        const records = [
            record(),
            record({ id: "linear:DOT-109:test:2", attempt: 2 }),
            record({ id: "linear:DOT-109:proposal:7", stage: "proposal", attempt: 7 }),
            record({
                id: "beads:DOT-109:test:9",
                task: { source: "beads", id: "DOT-109", title: "x" },
                attempt: 9,
            }),
        ];
        const task = { source: "linear", id: "DOT-109" } as const;
        expect(nextAttempt(records, task, "test")).toBe(3);
        expect(nextAttempt(records, task, "proposal")).toBe(8);
        expect(nextAttempt(records, task, "grill-me")).toBe(1);
        expect(nextAttempt([], task, "test")).toBe(1);
        expect(attemptId(task, "test", 3)).toBe("linear:DOT-109:test:3");
    });
});
