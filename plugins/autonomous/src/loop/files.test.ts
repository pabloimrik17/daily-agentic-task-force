import { appendFile, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    appendLog,
    appendNotices,
    appendStuck,
    readLoopArgs,
    readLoopRoot,
    readNotices,
    readStuck,
    startFiles,
    writeLoopArgs,
    type StuckEntry,
} from "./files.ts";
import { taskLoopDir } from "./task-loops.ts";

describe("loop.stuck", () => {
    let state = "";

    beforeEach(async () => {
        state = await mkdtemp(join(tmpdir(), "loop-files-"));
    });

    afterEach(async () => {
        await rm(state, { recursive: true, force: true });
    });

    it("reads as empty when the file is missing", async () => {
        expect(await readStuck(state)).toEqual([]);
    });

    it("starts a new loop empty", async () => {
        await startFiles(state);
        await appendStuck(state, { task: "linear:DOT-1", exclusion: "needs-human", detail: "x" });
        await startFiles(state);

        expect(await readStuck(state)).toEqual([]);
    });

    it("round-trips appended entries", async () => {
        await startFiles(state);
        const first = { task: "linear:DOT-1", exclusion: "needs-human", detail: "a" };
        const second = { task: "beads:bd-2", exclusion: "no-launch", detail: "b\nc" };
        await appendStuck(state, first);
        await appendStuck(state, second);

        expect(await readStuck(state)).toEqual([first, second]);
    });

    it("round-trips a scope and still reads a line without one", async () => {
        await startFiles(state);
        const scoped: StuckEntry = {
            task: "linear:DOT-1",
            exclusion: "repository",
            detail: "a",
            scope: "work",
        };
        const unscoped = { task: "beads:bd-2", exclusion: "repository", detail: "b" };
        await appendStuck(state, scoped);
        await appendFile(join(state, "loop.stuck"), `${JSON.stringify(unscoped)}\n`);

        expect(await readStuck(state)).toEqual([scoped, unscoped]);
    });

    it("skips a damaged line and a line missing a field", async () => {
        await startFiles(state);
        const first = { task: "linear:DOT-1", exclusion: "needs-human", detail: "a" };
        const second = { task: "beads:bd-2", exclusion: "no-launch", detail: "b" };
        await appendStuck(state, first);
        await appendFile(join(state, "loop.stuck"), '{"task": "linear:DOT-9", "exclu\n');
        await appendFile(join(state, "loop.stuck"), '{"task":"linear:DOT-3","exclusion":"x"}\n');
        await appendFile(join(state, "loop.stuck"), "null\n");
        await appendStuck(state, second);

        expect(await readStuck(state)).toEqual([first, second]);
    });
});

describe("loop.notices", () => {
    let state = "";

    beforeEach(async () => {
        state = await mkdtemp(join(tmpdir(), "loop-files-"));
    });

    afterEach(async () => {
        await rm(state, { recursive: true, force: true });
    });

    it("keeps the earlier lines and adds the new ones in order", async () => {
        await startFiles(state);
        await appendNotices(state, ["10:40 ⏸ nothing to launch · next 10:50"]);
        await appendNotices(state, ["10:50 ▶ launched · next 11:00", "  ✔ linear:DOT-98 done"]);

        expect(await readNotices(state)).toEqual([
            "10:40 ⏸ nothing to launch · next 10:50",
            "10:50 ▶ launched · next 11:00",
            "  ✔ linear:DOT-98 done",
        ]);
    });

    it("replaces the file, so a reader never sees part of an iteration", async () => {
        await startFiles(state);
        const before = await stat(join(state, "loop.notices"));
        await appendNotices(state, ["10:40 ⏸ nothing to launch · next 10:50"]);
        const after = await stat(join(state, "loop.notices"));

        expect(after.ino).not.toBe(before.ino);
        expect(await readdir(state)).not.toContain("loop.notices.tmp");
    });

    it("writes the first lines when the file is missing, and nothing for no lines", async () => {
        await appendNotices(state, []);
        expect(await readdir(state)).toEqual([]);

        await appendNotices(state, ["11:02 ■ loop stopped: received SIGTERM"]);
        expect(await readNotices(state)).toEqual(["11:02 ■ loop stopped: received SIGTERM"]);
    });
});

describe("loop.args.json", () => {
    let state = "";

    beforeEach(async () => {
        state = await mkdtemp(join(tmpdir(), "loop-files-"));
    });

    afterEach(async () => {
        await rm(state, { recursive: true, force: true });
    });

    it("round-trips the flags as {args: [...]}, leaving no temporary file", async () => {
        await writeLoopArgs(state, ["--apply", "--parallel", "3"]);

        expect(JSON.parse(await readFile(join(state, "loop.args.json"), "utf8"))).toEqual({
            args: ["--apply", "--parallel", "3"],
        });
        expect(await readLoopArgs(state)).toEqual(["--apply", "--parallel", "3"]);
        expect(await readdir(state)).toEqual(["loop.args.json"]);
    });

    it("replaces the flags of an earlier loop", async () => {
        await writeLoopArgs(state, ["--apply", "--force", "--json"]);
        await writeLoopArgs(state, ["--apply"]);

        expect(await readLoopArgs(state)).toEqual(["--apply"]);
    });

    it("reads as null when the file is missing", async () => {
        expect(await readLoopArgs(state)).toBeNull();
    });

    it.each([
        ["damaged JSON", '{"args": ["--apply"'],
        ["null", "null"],
        ["no args", '{"flags": ["--apply"]}'],
        ["args not a list", '{"args": "--apply"}'],
        ["an arg not a string", '{"args": ["--parallel", 3]}'],
    ])("reads as null when the file holds %s", async (_, text) => {
        await writeFile(join(state, "loop.args.json"), text);

        expect(await readLoopArgs(state)).toBeNull();
    });

    it("reads the recorded root, and null when none is", async () => {
        await writeFile(
            join(state, "loop.args.json"),
            '{"args": ["--apply"], "root": "/copy/2.7.0"}',
        );
        expect(await readLoopRoot(state)).toBe("/copy/2.7.0");
    });

    it("reads the root as null when the file is missing", async () => {
        expect(await readLoopRoot(state)).toBeNull();
    });

    it.each([
        ["no root", '{"args": ["--apply"]}'],
        ["an empty root", '{"args": ["--apply"], "root": ""}'],
        ["a root that is not a string", '{"args": ["--apply"], "root": 3}'],
        ["damaged JSON", '{"root": "/copy'],
    ])("reads the root as null when the file holds %s", async (_, text) => {
        await writeFile(join(state, "loop.args.json"), text);

        expect(await readLoopRoot(state)).toBeNull();
    });
});

// Spec task-loop, "A task loop's files": the loop's files, kept in the task loop's directory.
describe("a task loop's files", () => {
    let state = "";
    let at = "";

    beforeEach(async () => {
        state = await mkdtemp(join(tmpdir(), "loop-files-"));
        at = taskLoopDir(state, { source: "linear", id: "DOT-120" });
    });

    afterEach(async () => {
        await rm(state, { recursive: true, force: true });
    });

    it("records its arguments with --task and its root, apart from the loop's", async () => {
        await writeLoopArgs(state, ["--apply"], "/copy/2.9.0");
        await startFiles(at);
        await writeLoopArgs(
            at,
            ["--apply", "--task", "linear:DOT-120", "--interval", "5"],
            "/copy/2.10.0",
        );
        expect(await readLoopArgs(at)).toEqual([
            "--apply",
            "--task",
            "linear:DOT-120",
            "--interval",
            "5",
        ]);
        expect(await readLoopRoot(at)).toBe("/copy/2.10.0");
        expect(await readLoopArgs(state)).toEqual(["--apply"]);
        expect(await readLoopRoot(state)).toBe("/copy/2.9.0");
    });

    it("starts the directory it is given when it does not exist yet", async () => {
        await startFiles(at);
        expect((await readdir(at)).toSorted()).toEqual(["loop.notices", "loop.stuck"]);
    });

    it("keeps its notices, log and stuck entries apart from the loop's", async () => {
        await startFiles(state);
        await startFiles(at);
        await appendNotices(at, ["11:02 ■ loop stopped: linear:DOT-120 is not an open task"]);
        await appendLog(at, "task loop");
        await appendStuck(at, { task: "linear:DOT-120", exclusion: "blocked", detail: "DOT-119" });
        expect(await readNotices(state)).toEqual([]);
        expect(await readStuck(state)).toEqual([]);
        expect(await readNotices(at)).toEqual([
            "11:02 ■ loop stopped: linear:DOT-120 is not an open task",
        ]);
        expect(await readStuck(at)).toHaveLength(1);
        expect(await readFile(join(at, "loop.log"), "utf8")).toBe("task loop\n");
        await expect(stat(join(state, "loop.log"))).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("reads as empty in a directory that does not exist yet", async () => {
        expect(await readNotices(at)).toEqual([]);
        expect(await readStuck(at)).toEqual([]);
        expect(await readLoopArgs(at)).toBeNull();
        expect(await readLoopRoot(at)).toBeNull();
    });
});
