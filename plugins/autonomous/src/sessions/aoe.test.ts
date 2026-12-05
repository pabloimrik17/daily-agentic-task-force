import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import { aoeManager, mapStatus } from "./aoe.ts";
import type { SessionSpec } from "./manager.ts";

// Recorded from aoe 1.14.0 on 2026-10-17; paths shortened.
const ADD_STDOUT = `✓ Added session: auto 🧪 Fixture (X-1)
  Profile: main
  Path:    /private/tmp/scratchpad/wtfix/repo
  Group:   Daily agentic task force
  ID:      336c83018fca4d13

Next steps:
  aoe session start auto 🧪 Fixture (X-1)   # Start the session
  aoe                         # Open TUI and press Enter to attach
`;

const SHOW_AFTER_ADD = {
    id: "27f3be7f6a3a4f81",
    title: "auto 🧪 Fixture two (X-2)",
    path: "/private/tmp/scratchpad/wtfix/repo",
    group: "Daily agentic task force",
    tool: "claude",
    command: "",
    status: "error",
    profile: "main",
};

const SHOW_AFTER_START = {
    ...SHOW_AFTER_ADD,
    status: "running",
    agent_session_id: "4daf1b40-6249-4a25-bdd7-0a69bc77e342",
};

const LIST_ENTRY = {
    id: "336c83018fca4d13",
    title: "auto 🧪 Fixture (X-1)",
    path: "/private/tmp/scratchpad/wtfix/repo",
    group: "Daily agentic task force",
    tool: "claude",
    profile: "main",
    created_at: "2026-10-17T13:00:19.636246Z",
    workspace_repos: [],
};

const GROUPS = [
    { name: "Dotfiles", path: "Dotfiles", session_count: 18, children: [] },
    {
        name: "Monolab",
        path: "Monolab",
        session_count: 0,
        children: [{ name: "Qup", path: "Monolab/Qup", session_count: 1, children: [] }],
    },
    { name: "Daily agentic task force", path: "Daily agentic task force", children: [] },
];

const NOT_FOUND_ERROR = "aoe failed: Error: Session not found: 0000000000000000";

const NOT_FOUND: ExecResult = { ok: false, error: NOT_FOUND_ERROR };

const SPEC: SessionSpec = {
    path: "/repos/repo-worktrees/feature-X-1-fixture",
    title: "auto 🧪 Fixture (X-1)",
    project: "daily-agentic-task-force",
    attempt: "1",
    tool: "claude",
    binary: null,
    args: ["--model", "haiku"],
    instruction: "Read /state/attempts/linear/X-1/test/1/prompt.md and follow it.",
};

function fakeExec(handler: (args: string[]) => ExecResult): Exec & { calls: string[][] } {
    const calls: string[][] = [];
    const exec = (args: string[]) => {
        calls.push(args);
        return Promise.resolve(handler(args));
    };
    return Object.assign(exec, { calls });
}

function json(value: unknown): ExecResult {
    return { ok: true, stdout: JSON.stringify(value) };
}

function recorded(args: string[]): ExecResult {
    const command = args
        .filter((arg) => !arg.startsWith("-"))
        .slice(0, 2)
        .join(" ");
    if (args[0] === "add") {
        return { ok: true, stdout: ADD_STDOUT };
    }
    if (command.startsWith("session show")) {
        return json(SHOW_AFTER_START);
    }
    if (command.startsWith("session start")) {
        return { ok: true, stdout: "✓ Started session: auto 🧪 Fixture two (X-2)\n" };
    }
    if (command.startsWith("session capture")) {
        return { ok: true, stdout: "pane text\n" };
    }
    if (args[0] === "list") {
        return json([LIST_ENTRY]);
    }
    if (command.startsWith("group list")) {
        return json(GROUPS);
    }
    return { ok: true, stdout: "  Removed session: auto 🧪 Fixture (X-1) (from profile 'main')\n" };
}

async function everyCommand(profile: string | null): Promise<string[][]> {
    const exec = fakeExec(recorded);
    const manager = aoeManager(exec, profile);
    await manager.create(SPEC);
    await manager.start("336c83018fca4d13");
    await manager.observe("336c83018fca4d13");
    await manager.find({ path: "/nowhere/repo", title: SPEC.title, attempt: "1" });
    await manager.capture("336c83018fca4d13", 200);
    await manager.remove("336c83018fca4d13");
    return exec.calls;
}

describe("mapStatus (design D3)", () => {
    it.each([
        ["running", { state: "open", busy: true, needsHuman: false }],
        ["starting", { state: "open", busy: true, needsHuman: false }],
        ["creating", { state: "open", busy: true, needsHuman: false }],
        ["idle", { state: "open", busy: false, needsHuman: false }],
        ["unknown", { state: "open", busy: false, needsHuman: false }],
        ["waiting", { state: "open", busy: false, needsHuman: true }],
        ["stopped", { state: "exited", busy: false, needsHuman: false }],
        ["error", { state: "exited", busy: false, needsHuman: false }],
        ["deleting", { state: "exited", busy: false, needsHuman: false }],
    ])("maps %s through observe", async (status, mapped) => {
        const exec = fakeExec(() => json({ ...SHOW_AFTER_START, status }));
        const result = await aoeManager(exec, null).observe("27f3be7f6a3a4f81");

        expect(mapStatus(status)).toEqual(mapped);
        expect(result).toEqual({
            ok: true,
            value: { ...mapped, status, agentSessionId: "4daf1b40-6249-4a25-bdd7-0a69bc77e342" },
        });
    });

    it("treats a status it does not know as open and not busy, reported verbatim", async () => {
        const exec = fakeExec(() => json({ ...SHOW_AFTER_START, status: "hibernating" }));
        const result = await aoeManager(exec, null).observe("27f3be7f6a3a4f81");

        expect(result).toEqual({
            ok: true,
            value: {
                state: "open",
                status: "hibernating",
                busy: false,
                needsHuman: false,
                agentSessionId: "4daf1b40-6249-4a25-bdd7-0a69bc77e342",
            },
        });
    });
});

describe("aoeManager", () => {
    describe("create", () => {
        it("adds without --launch or --yolo, parses the ID line and confirms it", async () => {
            const exec = fakeExec(recorded);
            const result = await aoeManager(exec, null).create(SPEC);

            expect(result).toEqual({
                ok: true,
                value: {
                    id: "336c83018fca4d13",
                    group: "Daily agentic task force",
                },
            });
            expect(exec.calls).toEqual([
                ["group", "list", "--json"],
                [
                    "add",
                    SPEC.path,
                    "--title",
                    SPEC.title,
                    "--group",
                    "Daily agentic task force",
                    "--tool",
                    "claude",
                    "--trust-hooks",
                    "--extra-args",
                    "--model haiku 'Read /state/attempts/linear/X-1/test/1/prompt.md and follow it.'",
                ],
                ["session", "show", "336c83018fca4d13", "--json"],
            ]);
            expect(exec.calls.flat()).not.toContain("--yolo");
            expect(exec.calls.flat()).not.toContain("--launch");
        });

        it("passes the binary as --cmd-override and escapes the instruction's quote", async () => {
            const exec = fakeExec(recorded);
            await aoeManager(exec, null).create({
                ...SPEC,
                tool: "codex",
                binary: "/usr/local/bin/codex",
                args: ["-m", "gpt-6.1-sol"],
                instruction: "Read the task's prompt.md.",
            });

            expect(exec.calls[1]).toEqual([
                "add",
                SPEC.path,
                "--title",
                SPEC.title,
                "--group",
                "Daily agentic task force",
                "--tool",
                "codex",
                "--cmd-override",
                "/usr/local/bin/codex",
                "--trust-hooks",
                "--extra-args",
                "-m gpt-6.1-sol 'Read the task'\\''s prompt.md.'",
            ]);
        });

        it("is an error when the output carries no ID line", async () => {
            const exec = fakeExec((args) =>
                args[0] === "add"
                    ? { ok: true, stdout: "✓ Added session: auto 🧪 Fixture (X-1)\n" }
                    : recorded(args),
            );
            const result = await aoeManager(exec, null).create(SPEC);

            expect(result).toEqual({ ok: false, error: "aoe add: no ID line in output" });
            expect(exec.calls).toHaveLength(2);
        });

        it("is an error naming aoe add when the command fails", async () => {
            const exec = fakeExec((args) =>
                args[0] === "add"
                    ? { ok: false, error: "aoe timed out after 120 s" }
                    : recorded(args),
            );

            expect(await aoeManager(exec, null).create(SPEC)).toEqual({
                ok: false,
                error: "aoe add: aoe timed out after 120 s",
            });
        });

        it("stops before aoe add when the placement fails", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "aoe CLI not found on PATH" }));

            expect(await aoeManager(exec, null).create(SPEC)).toEqual({
                ok: false,
                error: "aoe group list --json: aoe CLI not found on PATH",
            });
            expect(exec.calls).toEqual([["group", "list", "--json"]]);
        });

        it("places the session in a nested group and returns it", async () => {
            const exec = fakeExec(recorded);
            const result = await aoeManager(exec, null).create({ ...SPEC, project: "qup" });

            expect(result).toEqual({
                ok: true,
                value: { id: "336c83018fca4d13", group: "Monolab/Qup" },
            });
            expect(exec.calls[1]?.[exec.calls[1].indexOf("--group") + 1]).toBe("Monolab/Qup");
        });

        it("is an error when the new id cannot be read back", async () => {
            const exec = fakeExec((args) => (args[0] === "session" ? NOT_FOUND : recorded(args)));
            const result = await aoeManager(exec, null).create(SPEC);

            expect(result).toEqual({
                ok: false,
                error: "aoe session show 336c83018fca4d13 --json: Session not found right after aoe add",
            });
        });

        it("is the show's error when the read-back fails otherwise", async () => {
            const exec = fakeExec((args) =>
                args[0] === "session" ? { ok: false, error: "aoe failed: boom" } : recorded(args),
            );

            expect(await aoeManager(exec, null).create(SPEC)).toEqual({
                ok: false,
                error: "aoe session show 336c83018fca4d13 --json: aoe failed: boom",
            });
        });
    });

    describe("start", () => {
        it("starts the session by id", async () => {
            const exec = fakeExec(recorded);

            expect(await aoeManager(exec, null).start("27f3be7f6a3a4f81")).toEqual({
                ok: true,
                value: undefined,
            });
            expect(exec.calls).toEqual([["session", "start", "27f3be7f6a3a4f81"]]);
        });
    });

    describe("observe", () => {
        it("reads a never-started session, which has no agent_session_id", async () => {
            const exec = fakeExec(() => json(SHOW_AFTER_ADD));
            const result = await aoeManager(exec, null).observe("27f3be7f6a3a4f81");

            expect(result).toEqual({
                ok: true,
                value: {
                    state: "exited",
                    status: "error",
                    busy: false,
                    needsHuman: false,
                    agentSessionId: null,
                },
            });
            expect(exec.calls).toEqual([["session", "show", "27f3be7f6a3a4f81", "--json"]]);
        });

        it("is gone when the session is not found", async () => {
            const exec = fakeExec(() => NOT_FOUND);

            expect(await aoeManager(exec, null).observe("0000000000000000")).toEqual({
                ok: true,
                value: {
                    state: "gone",
                    status: "not found",
                    busy: false,
                    needsHuman: false,
                    agentSessionId: null,
                },
            });
        });

        it("is an error naming the command on any other failure", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "aoe CLI not found on PATH" }));

            expect(await aoeManager(exec, null).observe("27f3be7f6a3a4f81")).toEqual({
                ok: false,
                error: "aoe session show 27f3be7f6a3a4f81 --json: aoe CLI not found on PATH",
            });
        });

        it("is an error naming the command when status is missing", async () => {
            const { status: _status, ...withoutStatus } = SHOW_AFTER_START;
            const exec = fakeExec(() => json(withoutStatus));

            expect(await aoeManager(exec, null).observe("27f3be7f6a3a4f81")).toEqual({
                ok: false,
                error: "aoe session show 27f3be7f6a3a4f81 --json: output does not match the expected shape: $.status must be a string",
            });
        });
    });

    describe("find", () => {
        const dirs: string[] = [];

        afterEach(async () => {
            await Promise.all(
                dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
            );
        });

        it("matches entries by realpath on both sides and by title", async () => {
            const root = await mkdtemp(join(tmpdir(), "aoe-test-"));
            dirs.push(root);
            const real = join(root, "repo");
            await mkdir(real);
            const link = join(root, "link");
            await symlink(real, link);
            const exec = fakeExec(() =>
                json([
                    { ...LIST_ENTRY, id: "1111111111111111", path: link },
                    { ...LIST_ENTRY, id: "2222222222222222", path: join(root, "other") },
                    { ...LIST_ENTRY, id: "3333333333333333", title: "by hand", path: real },
                    { ...LIST_ENTRY, id: "4444444444444444", path: real },
                ]),
            );

            const result = await aoeManager(exec, null).find({
                path: real,
                title: LIST_ENTRY.title,
                attempt: "1",
            });

            expect(result).toEqual({
                ok: true,
                value: [
                    { id: "1111111111111111", title: "auto 🧪 Fixture (X-1)" },
                    { id: "4444444444444444", title: "auto 🧪 Fixture (X-1)" },
                ],
            });
            expect(exec.calls).toEqual([["list", "--json"]]);
        });

        it("compares paths that do not exist as resolved", async () => {
            const exec = fakeExec(() => json([LIST_ENTRY]));

            expect(
                await aoeManager(exec, null).find({
                    path: "/private/tmp/scratchpad/wtfix/./repo/",
                    title: LIST_ENTRY.title,
                    attempt: "1",
                }),
            ).toEqual({
                ok: true,
                value: [{ id: "336c83018fca4d13", title: "auto 🧪 Fixture (X-1)" }],
            });
        });

        it("does not return a path match with another title", async () => {
            const exec = fakeExec(() => json([{ ...LIST_ENTRY, title: "by hand" }]));

            expect(
                await aoeManager(exec, null).find({
                    path: LIST_ENTRY.path,
                    title: "auto 🧪 Fixture two (X-2)",
                    attempt: "1",
                }),
            ).toEqual({ ok: true, value: [] });
        });

        it("is an error naming aoe list --json on a malformed entry", async () => {
            const exec = fakeExec(() => json([{ id: "336c83018fca4d13" }]));

            expect(
                await aoeManager(exec, null).find({ path: "/x", title: "t", attempt: "1" }),
            ).toEqual({
                ok: false,
                error: "aoe list --json: output does not match the expected shape: $[0].title must be a string",
            });
        });

        it("is an error naming aoe list --json on an entry without a path", async () => {
            const { path: _path, ...withoutPath } = LIST_ENTRY;
            const exec = fakeExec(() => json([withoutPath]));

            expect(
                await aoeManager(exec, null).find({ path: "/x", title: "t", attempt: "1" }),
            ).toEqual({
                ok: false,
                error: "aoe list --json: output does not match the expected shape: $[0].path must be a string",
            });
        });
    });

    describe("placement", () => {
        const place = async (project: string, groups: unknown = GROUPS) => {
            const exec = fakeExec(() => json(groups));
            return { result: await aoeManager(exec, null).placement(project), exec };
        };

        it("picks the group whose last segment matches the project", async () => {
            const { result, exec } = await place("daily-agentic-task-force");

            expect(result).toEqual({ ok: true, value: "Daily agentic task force" });
            expect(exec.calls).toEqual([["group", "list", "--json"]]);
        });

        it("picks a nested group by its last segment", async () => {
            expect((await place("qup")).result).toEqual({ ok: true, value: "Monolab/Qup" });
        });

        it("humanises the project name when no group matches", async () => {
            expect((await place("someNewRepo")).result).toEqual({
                ok: true,
                value: "Some new repo",
            });
            expect((await place("my_repo.name")).result).toEqual({
                ok: true,
                value: "My repo name",
            });
        });

        it("humanises the project name when several groups match", async () => {
            const groups = [
                { path: "Monolab/Qup", children: [] },
                { path: "Other/Qup", children: [] },
            ];

            expect((await place("qup", groups)).result).toEqual({ ok: true, value: "Qup" });
        });

        it("walks nested children", async () => {
            const groups = [{ path: "Monolab", children: [{ path: "Monolab/Qup/Api" }] }];

            expect((await place("api", groups)).result).toEqual({
                ok: true,
                value: "Monolab/Qup/Api",
            });
        });

        it("is an error naming aoe group list --json with the nested path", async () => {
            const { result } = await place("qup", [
                { path: "Monolab", children: [{ name: "Qup" }] },
            ]);

            expect(result).toEqual({
                ok: false,
                error: "aoe group list --json: output does not match the expected shape: $[0].children[0].path must be a string",
            });
        });

        it("is an error naming the command when the command fails", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "aoe CLI not found on PATH" }));

            expect(await aoeManager(exec, null).placement("qup")).toEqual({
                ok: false,
                error: "aoe group list --json: aoe CLI not found on PATH",
            });
        });
    });

    describe("capture", () => {
        it("returns the pane text as printed", async () => {
            const exec = fakeExec(recorded);

            expect(await aoeManager(exec, null).capture("27f3be7f6a3a4f81", 200)).toEqual({
                ok: true,
                value: "pane text\n",
            });
            expect(exec.calls).toEqual([
                ["session", "capture", "27f3be7f6a3a4f81", "-n", "200", "--strip-ansi"],
            ]);
        });

        it("is an error naming the command", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "aoe failed: no pane" }));

            expect(await aoeManager(exec, null).capture("27f3be7f6a3a4f81", 200)).toEqual({
                ok: false,
                error: "aoe session capture 27f3be7f6a3a4f81: aoe failed: no pane",
            });
        });
    });

    describe("remove", () => {
        it("purges and never deletes the worktree", async () => {
            const exec = fakeExec(recorded);

            expect(await aoeManager(exec, null).remove("336c83018fca4d13")).toEqual({
                ok: true,
                value: undefined,
            });
            expect(exec.calls).toEqual([["remove", "336c83018fca4d13", "--purge"]]);
            expect(exec.calls.flat()).not.toContain("--delete-worktree");
        });

        it("is an error naming the command", async () => {
            const exec = fakeExec(() => NOT_FOUND);

            expect(await aoeManager(exec, null).remove("0000000000000000")).toEqual({
                ok: false,
                error: `aoe remove 0000000000000000: ${NOT_FOUND_ERROR}`,
            });
        });
    });

    describe("profile", () => {
        it("passes --profile right after the leaf subcommand of every command", async () => {
            expect(await everyCommand("work")).toEqual([
                ["group", "list", "--profile", "work", "--json"],
                ["add", "--profile", "work", ...(await everyCommand(null))[1]!.slice(1)],
                ["session", "show", "--profile", "work", "336c83018fca4d13", "--json"],
                ["session", "start", "--profile", "work", "336c83018fca4d13"],
                ["session", "show", "--profile", "work", "336c83018fca4d13", "--json"],
                ["list", "--profile", "work", "--json"],
                [
                    "session",
                    "capture",
                    "--profile",
                    "work",
                    "336c83018fca4d13",
                    "-n",
                    "200",
                    "--strip-ansi",
                ],
                ["remove", "--profile", "work", "336c83018fca4d13", "--purge"],
            ]);
        });

        it("passes no profile flag anywhere when none is configured", async () => {
            const calls = await everyCommand(null);

            expect(calls).toHaveLength(8);
            expect(calls.flat()).not.toContain("--profile");
            expect(calls.flat()).not.toContain("profile");
            expect(calls.flat()).not.toContain("--yolo");
        });
    });
});
