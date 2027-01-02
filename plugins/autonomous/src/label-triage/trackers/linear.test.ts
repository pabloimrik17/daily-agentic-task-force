import { describe, expect, it } from "vitest";

import type { LinearConfig } from "../../config.ts";
import type { Exec, ExecResult } from "../../exec.ts";
import comments from "./fixtures/linear-comments.json";
import gitAutomation from "./fixtures/linear-git-automation.json";
import teamList from "./fixtures/linear-team-list.json";
import teamStates from "./fixtures/linear-team-states.json";
import { linearTracker, readAuthoredComments } from "./linear.ts";

const CONFIG: LinearConfig = { enabled: true };

function fakeExec(handler: (args: string[]) => ExecResult): Exec & { calls: string[][] } {
    const calls: string[][] = [];
    const exec = async (args: string[]) => {
        calls.push(args);
        return Promise.resolve(handler(args));
    };
    return Object.assign(exec, { calls });
}

function node(
    overrides: Partial<{ identifier: string; title: string; stateName: string; stateType: string }>,
) {
    return {
        identifier: overrides.identifier ?? "DOT-82",
        title: overrides.title ?? "some task",
        updatedAt: "2026-09-20T13:29:02Z",
        state: {
            id: "s1",
            name: overrides.stateName ?? "Triage",
            color: "#000",
            type: overrides.stateType ?? "triage",
            position: 0,
        },
        labels: [{ name: "bug", color: "#eb5757" }],
    };
}

describe("linearTracker", () => {
    describe("listTasks", () => {
        it("lists issues across all teams with the exact argv", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify([node({})]),
            }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.listTasks();

            expect(exec.calls).toEqual([
                ["issue", "query", "--all-teams", "--limit", "all", "--json"],
            ]);
            expect(result).toEqual({
                ok: true,
                value: [
                    {
                        source: "linear",
                        id: "DOT-82",
                        title: "some task",
                        description: null,
                        labels: ["bug"],
                        status: "Triage",
                        updatedAt: "2026-09-20T13:29:02Z",
                        closed: false,
                    },
                ],
            });
        });

        it("drops completed, canceled and Duplicate issues, keeping the rest", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify([
                    node({ identifier: "DOT-1", stateName: "Done", stateType: "completed" }),
                    node({ identifier: "DOT-2", stateName: "Canceled", stateType: "canceled" }),
                    node({
                        identifier: "DOT-3",
                        stateName: "Duplicate",
                        stateType: "unstarted",
                    }),
                    node({ identifier: "DOT-4", stateName: "duplicate", stateType: "backlog" }),
                    node({ identifier: "DOT-5", stateName: "Triage", stateType: "triage" }),
                    node({ identifier: "DOT-6", stateName: "Backlog", stateType: "backlog" }),
                    node({
                        identifier: "DOT-7",
                        stateName: "In Progress",
                        stateType: "started",
                    }),
                ]),
            }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.listTasks();

            expect(result.ok && result.value.map((task) => task.id)).toEqual([
                "DOT-5",
                "DOT-6",
                "DOT-7",
            ]);
        });

        it("reports the unauthenticated case naming Linear and linear auth login", async () => {
            const exec = fakeExec(() => ({
                ok: false,
                error: "linear failed: No API key configured. Set LINEAR_API_KEY, add api_key to .linear.toml, or run `linear auth login`.",
            }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.listTasks();

            expect(result).toEqual({
                ok: false,
                error: "linear issue query --all-teams: Linear CLI is not authenticated, run `linear auth login`",
            });
        });

        it("reports a missing CLI naming the command", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "linear CLI not found on PATH" }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.listTasks();

            expect(result).toEqual({
                ok: false,
                error: "linear issue query --all-teams: linear CLI not found on PATH",
            });
        });

        it("reports a timeout naming the command", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "linear timed out after 120 s" }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.listTasks();

            expect(result).toEqual({
                ok: false,
                error: "linear issue query --all-teams: linear timed out after 120 s",
            });
        });

        it("reports invalid JSON naming the command", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "not json" }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.listTasks();

            expect(result.ok).toBe(false);
            expect(!result.ok && result.error).toMatch(
                /^linear issue query --all-teams: output is not valid JSON: /,
            );
        });

        it("reports the wrong shape naming the command and the JSON path", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify({ nodes: [] }),
            }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.listTasks();

            expect(result).toEqual({
                ok: false,
                error: "linear issue query --all-teams: output does not match the expected shape: $ must be an array",
            });
        });
    });

    describe("readTask", () => {
        const VIEW = {
            identifier: "DOT-82",
            title: "some task",
            description: "the body",
            state: { name: "Triage", color: "#000" },
            labels: [{ name: "bug", color: "#eb5757" }],
        };

        function typeReply(type: string): string {
            return JSON.stringify({ data: { issue: { state: { type } } } });
        }

        function readExec(view: unknown, type: string) {
            return fakeExec((args) => ({
                ok: true,
                stdout: args[0] === "api" ? typeReply(type) : JSON.stringify(view),
            }));
        }

        it("reads one issue with the view, then the state type, with the exact argv", async () => {
            const exec = readExec(VIEW, "triage");
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.readTask("DOT-82");

            expect(exec.calls).toEqual([
                ["issue", "view", "DOT-82", "--no-comments", "--json"],
                [
                    "api",
                    "query($id: String!) { issue(id: $id) { state { type } } }",
                    "--variable",
                    "id=DOT-82",
                ],
            ]);
            expect(result).toEqual({
                ok: true,
                value: {
                    source: "linear",
                    id: "DOT-82",
                    title: "some task",
                    description: "the body",
                    labels: ["bug"],
                    status: "Triage",
                    updatedAt: "",
                    closed: false,
                    bug: true,
                },
            });
        });

        it.each([
            ["an issue labelled bug", true, [{ name: "bug" }]],
            ["an issue without the label", false, [{ name: "work" }]],
        ])("reads %s: bug is %s", async (_label, bug, labels) => {
            const exec = readExec({ ...VIEW, labels }, "triage");
            const result = await linearTracker(exec, CONFIG).readTask("DOT-82");

            expect(result).toMatchObject({ ok: true, value: { bug } });
        });

        it.each([
            ["an open task", { name: "In Progress", color: "#000" }, "started", false],
            ["a task in Done", { name: "Done", color: "#000" }, "completed", true],
            ["a task in Canceled", { name: "Canceled", color: "#000" }, "canceled", true],
            ["a task in Duplicate", { name: "Duplicate", color: "#000" }, "canceled", true],
            [
                "a task in Duplicate that is not canceled",
                { name: "Duplicate", color: "#000" },
                "unstarted",
                true,
            ],
            ["a task in duplicate, whatever the case", { name: "duplicate" }, "backlog", true],
            ["a task in Triage", { name: "Triage", color: "#000" }, "triage", false],
        ])("reads %s: closed is %s", async (_label, state, type, closed) => {
            const exec = readExec({ ...VIEW, state }, type);
            const result = await linearTracker(exec, CONFIG).readTask("DOT-82");

            expect(result.ok && result.value.closed).toBe(closed);
        });

        it("allows a null description", async () => {
            const exec = readExec({ ...VIEW, description: null }, "triage");
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.readTask("DOT-82");

            expect(result.ok && result.value.description).toBeNull();
        });

        it("fails naming the view command and skips the state type", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "linear failed: boom" }));
            const result = await linearTracker(exec, CONFIG).readTask("DOT-82");

            expect(exec.calls).toHaveLength(1);
            expect(result).toEqual({
                ok: false,
                error: "linear issue view DOT-82: linear failed: boom",
            });
        });

        it("fails naming the api command when the state type call exits non-zero", async () => {
            const exec = fakeExec((args) =>
                args[0] === "api"
                    ? { ok: false, error: "linear failed: boom" }
                    : { ok: true, stdout: JSON.stringify(VIEW) },
            );
            const result = await linearTracker(exec, CONFIG).readTask("DOT-82");

            expect(result).toEqual({
                ok: false,
                error: "linear api issue --variable id=DOT-82: linear failed: boom",
            });
        });

        it("reports the unauthenticated case from the api call", async () => {
            const exec = fakeExec((args) =>
                args[0] === "api"
                    ? { ok: false, error: "linear failed: No API key configured." }
                    : { ok: true, stdout: JSON.stringify(VIEW) },
            );
            const result = await linearTracker(exec, CONFIG).readTask("DOT-82");

            expect(result).toEqual({
                ok: false,
                error: "linear api issue --variable id=DOT-82: Linear CLI is not authenticated, run `linear auth login`",
            });
        });

        it.each([
            ["output that is not JSON", "not json", /^output is not valid JSON: /],
            [
                "an issue that is null",
                JSON.stringify({ data: { issue: null } }),
                /^output does not match the expected shape: \$\.data\.issue must be an object/,
            ],
            [
                "a state without a type",
                JSON.stringify({ data: { issue: { state: {} } } }),
                /^output does not match the expected shape: \$\.data\.issue\.state\.type/,
            ],
            [
                "a type that is not a string",
                JSON.stringify({ data: { issue: { state: { type: 3 } } } }),
                /^output does not match the expected shape: \$\.data\.issue\.state\.type/,
            ],
        ])("fails naming the api command for %s", async (_label, stdout, message) => {
            const exec = fakeExec((args) => ({
                ok: true,
                stdout: args[0] === "api" ? stdout : JSON.stringify(VIEW),
            }));
            const result = await linearTracker(exec, CONFIG).readTask("DOT-82");

            const prefix = "linear api issue --variable id=DOT-82: ";
            expect(!result.ok && result.error.startsWith(prefix)).toBe(true);
            expect(!result.ok && result.error.slice(prefix.length)).toMatch(message);
        });
    });

    describe("addLabel", () => {
        it("adds one label incrementally with the exact argv", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "" }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.addLabel("DOT-82", "work");

            expect(exec.calls).toEqual([["issue", "update", "DOT-82", "--add-label", "work"]]);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("maps the unauthenticated case naming linear auth login", async () => {
            const exec = fakeExec(() => ({
                ok: false,
                error: "linear failed: Run `linear auth login` to authenticate.",
            }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.addLabel("DOT-82", "work");

            expect(result).toEqual({
                ok: false,
                error: "linear issue update DOT-82 --add-label work: Linear CLI is not authenticated, run `linear auth login`",
            });
        });
    });

    describe("removeLabel", () => {
        it("removes one label incrementally with the exact argv", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "" }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.removeLabel("DOT-82", "taken");

            expect(exec.calls).toEqual([["issue", "update", "DOT-82", "--remove-label", "taken"]]);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("maps the unauthenticated case naming linear auth login", async () => {
            const exec = fakeExec(() => ({
                ok: false,
                error: "linear failed: Run `linear auth login` to authenticate.",
            }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.removeLabel("DOT-82", "taken");

            expect(result).toEqual({
                ok: false,
                error: "linear issue update DOT-82 --remove-label taken: Linear CLI is not authenticated, run `linear auth login`",
            });
        });
    });

    describe("updateDescription", () => {
        it("replaces the description from a file with the exact argv", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "" }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.updateDescription("DOT-82", "/state/a/d.md");

            expect(exec.calls).toEqual([
                ["issue", "update", "DOT-82", "--description-file", "/state/a/d.md"],
            ]);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("maps the unauthenticated case naming linear auth login", async () => {
            const exec = fakeExec(() => ({
                ok: false,
                error: "linear failed: Run `linear auth login` to authenticate.",
            }));
            const result = await linearTracker(exec, CONFIG).updateDescription("DOT-82", "/s/d.md");

            expect(result).toEqual({
                ok: false,
                error: "linear issue update DOT-82 --description-file /s/d.md: Linear CLI is not authenticated, run `linear auth login`",
            });
        });

        it("reports a CLI error naming the command", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "linear failed: boom" }));
            const result = await linearTracker(exec, CONFIG).updateDescription("DOT-82", "/s/d.md");

            expect(result).toEqual({
                ok: false,
                error: "linear issue update DOT-82 --description-file /s/d.md: linear failed: boom",
            });
        });
    });

    describe("addComment", () => {
        it("posts the comment from a file with the exact argv", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "" }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.addComment("DOT-82", "/state/a/c.md");

            expect(exec.calls).toEqual([
                ["issue", "comment", "add", "DOT-82", "--body-file", "/state/a/c.md"],
            ]);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("reports a CLI error naming the command", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "linear failed: boom" }));
            const result = await linearTracker(exec, CONFIG).addComment("DOT-82", "/s/c.md");

            expect(result).toEqual({
                ok: false,
                error: "linear issue comment add DOT-82 --body-file /s/c.md: linear failed: boom",
            });
        });
    });

    describe("readComments", () => {
        it("reads a recorded comment listing into bodies with the exact argv", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: JSON.stringify(comments) }));
            const result = await linearTracker(exec, CONFIG).readComments("DOT-82");

            expect(exec.calls).toEqual([["issue", "comment", "list", "DOT-82", "--json"]]);
            expect(result).toEqual({
                ok: true,
                value: ["First comment body.", "Second comment body.\n\nWith a second paragraph."],
            });
        });

        it("returns the bodies oldest first whatever order the CLI prints them in", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify([...comments].reverse()),
            }));
            const result = await linearTracker(exec, CONFIG).readComments("DOT-82");

            expect(result.ok && result.value[0]).toBe("First comment body.");
        });

        it("names each comment's author: the user, else the external user or the bot, else none", async () => {
            const [first, second] = comments;
            const nodes = [
                first,
                { ...second, user: null, externalUser: { name: "Outside Person" } },
                { ...second, id: "c3", user: null, botActor: { name: "A bot" } },
                { ...second, id: "c4", user: null },
            ];
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify(nodes),
            }));
            const result = await readAuthoredComments(exec, "DOT-82");

            expect(result.ok && result.value.map((comment) => comment.author)).toEqual([
                "example-user",
                "Outside Person",
                "A bot",
                null,
            ]);
        });

        it("reads an issue without comments as an empty list", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify([]),
            }));
            const result = await linearTracker(exec, CONFIG).readComments("DOT-82");

            expect(result).toEqual({ ok: true, value: [] });
        });

        it("fails naming the path when the listing is the old { nodes } object", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify({ nodes: comments, pageInfo: { hasNextPage: false } }),
            }));
            const result = await linearTracker(exec, CONFIG).readComments("DOT-82");

            expect(result).toEqual({
                ok: false,
                error: "linear issue comment list DOT-82: output does not match the expected shape: $ must be an array",
            });
        });

        it("maps the unauthenticated case naming linear auth login", async () => {
            const exec = fakeExec(() => ({
                ok: false,
                error: "linear failed: Run `linear auth login` to authenticate.",
            }));
            const result = await linearTracker(exec, CONFIG).readComments("DOT-82");

            expect(result).toEqual({
                ok: false,
                error: "linear issue comment list DOT-82: Linear CLI is not authenticated, run `linear auth login`",
            });
        });

        it("reports the wrong shape naming the command and the JSON path", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify([{ createdAt: "x" }]),
            }));
            const result = await linearTracker(exec, CONFIG).readComments("DOT-82");

            expect(result).toEqual({
                ok: false,
                error: "linear issue comment list DOT-82: output does not match the expected shape: $[0].body must be a string",
            });
        });
    });

    describe("listLabels", () => {
        it("lists labels with the exact argv, workspace and team scopes", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify([
                    { id: "l1", name: "AFK", description: "", color: "#5E6AD2", team: null },
                    {
                        id: "l2",
                        name: "bug",
                        description: "",
                        color: "#EB5757",
                        team: { key: "DOT", name: "Dot" },
                    },
                ]),
            }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.listLabels();

            expect(exec.calls).toEqual([["label", "list", "--all", "--json"]]);
            expect(result).toEqual({
                ok: true,
                value: [
                    { scope: "workspace", name: "AFK", colour: "#5e6ad2", id: "l1" },
                    { scope: "DOT", name: "bug", colour: "#eb5757", id: "l2" },
                ],
            });
        });

        it("fills the id of a workspace label and of a team label", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify([
                    { id: "uuid-1", name: "AFK", color: "#5e6ad2", team: null },
                    { id: "uuid-2", name: "AFK", color: "#5e6ad2", team: { key: "DOT" } },
                ]),
            }));
            const result = await linearTracker(exec, CONFIG).listLabels();

            expect(result.ok && result.value.map((label) => label.id)).toEqual([
                "uuid-1",
                "uuid-2",
            ]);
        });

        it("leaves the id absent when the listing carries none", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify([{ name: "AFK", color: "#5e6ad2", team: null }]),
            }));
            const result = await linearTracker(exec, CONFIG).listLabels();

            expect(result).toEqual({
                ok: true,
                value: [{ scope: "workspace", name: "AFK", colour: "#5e6ad2" }],
            });
        });

        it("reports an id that is not a string, naming the JSON path", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify([{ id: 7, name: "AFK", color: "#5e6ad2", team: null }]),
            }));
            const result = await linearTracker(exec, CONFIG).listLabels();

            expect(result).toEqual({
                ok: false,
                error: "linear label list --all: output does not match the expected shape: $[0].id must be a string",
            });
        });
    });

    describe("closeTask", () => {
        const QUERY =
            "query($id: String!) { issue(id: $id) { state { name type } team { key states { nodes { name type position } } } } }";
        const READ_COMMAND = "linear api issue --variable id=DOT-82";
        const TEAM_STATES = [
            { name: "Triage", type: "triage", position: 0 },
            { name: "Shipped", type: "completed", position: 5 },
            { name: "Done", type: "completed", position: 4 },
            { name: "Canceled", type: "canceled", position: 6 },
        ];

        function reading(state: { name: string; type: string }, states = TEAM_STATES): ExecResult {
            return {
                ok: true,
                stdout: JSON.stringify({
                    data: { issue: { state, team: { key: "DOT", states: { nodes: states } } } },
                }),
            };
        }

        it("reads the team's states, then moves the issue to its first completed state", async () => {
            const exec = fakeExec((args) =>
                args[0] === "api"
                    ? reading({ name: "In Review", type: "started" })
                    : { ok: true, stdout: "" },
            );
            const result = await linearTracker(exec, CONFIG).closeTask("DOT-82");

            expect(exec.calls).toEqual([
                ["api", QUERY, "--variable", "id=DOT-82"],
                ["issue", "update", "DOT-82", "--state", "Done"],
            ]);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("succeeds without updating an issue that is already completed", async () => {
            const exec = fakeExec(() => reading({ name: "Done", type: "completed" }));
            const result = await linearTracker(exec, CONFIG).closeTask("DOT-82");

            expect(exec.calls).toHaveLength(1);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("succeeds without updating an issue that is already canceled or a duplicate", async () => {
            for (const state of [
                { name: "Canceled", type: "canceled" },
                { name: "Duplicate", type: "unstarted" },
            ]) {
                const exec = fakeExec(() => reading(state));
                const result = await linearTracker(exec, CONFIG).closeTask("DOT-82");

                expect(exec.calls).toHaveLength(1);
                expect(result).toEqual({ ok: true, value: undefined });
            }
        });

        it("fails when the team has no completed state, without updating", async () => {
            const exec = fakeExec(() =>
                reading({ name: "In Review", type: "started" }, [TEAM_STATES[0]!]),
            );
            const result = await linearTracker(exec, CONFIG).closeTask("DOT-82");

            expect(exec.calls).toHaveLength(1);
            expect(result).toEqual({
                ok: false,
                error: `${READ_COMMAND}: the team DOT has no state of type completed`,
            });
        });

        it("reports a failed read naming its command", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "linear failed: boom" }));
            const result = await linearTracker(exec, CONFIG).closeTask("DOT-82");

            expect(result).toEqual({ ok: false, error: `${READ_COMMAND}: linear failed: boom` });
        });

        it("reports a reading of the wrong shape, naming the JSON path", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify({ data: { issue: null } }),
            }));
            const result = await linearTracker(exec, CONFIG).closeTask("DOT-82");

            expect(result).toEqual({
                ok: false,
                error: `${READ_COMMAND}: output does not match the expected shape: $.data.issue must be an object`,
            });
        });

        it("reports a failed update naming its command", async () => {
            const exec = fakeExec((args) =>
                args[0] === "api"
                    ? reading({ name: "In Review", type: "started" })
                    : { ok: false, error: "linear failed: boom" },
            );
            const result = await linearTracker(exec, CONFIG).closeTask("DOT-82");

            expect(result).toEqual({
                ok: false,
                error: "linear issue update DOT-82 --state Done: linear failed: boom",
            });
        });

        it("maps the unauthenticated case naming linear auth login", async () => {
            const exec = fakeExec(() => ({
                ok: false,
                error: "linear failed: Run `linear auth login` to authenticate.",
            }));
            const result = await linearTracker(exec, CONFIG).closeTask("DOT-82");

            expect(result).toEqual({
                ok: false,
                error: `${READ_COMMAND}: Linear CLI is not authenticated, run \`linear auth login\``,
            });
        });
    });

    describe("cancelTask", () => {
        const READ_COMMAND = "linear api issue --variable id=DOT-121";
        const STATES = [
            { name: "Triage", type: "triage", position: 0 },
            { name: "Done", type: "completed", position: 4 },
            { name: "Duplicate", type: "canceled", position: 7 },
            { name: "Canceled", type: "canceled", position: 6 },
        ];

        function reading(state: { name: string; type: string }, states = STATES): ExecResult {
            return {
                ok: true,
                stdout: JSON.stringify({
                    data: { issue: { state, team: { key: "DOT", states: { nodes: states } } } },
                }),
            };
        }

        it("Linear cancellation: moves the issue to the team's first canceled state", async () => {
            const exec = fakeExec((args) =>
                args[0] === "api"
                    ? reading({ name: "In Review", type: "started" })
                    : { ok: true, stdout: "" },
            );
            const result = await linearTracker(exec, CONFIG).cancelTask("DOT-121", "Not needed");

            expect(exec.calls.map((args) => args.slice(0, 1).concat(args.slice(2)))).toEqual([
                ["api", "--variable", "id=DOT-121"],
                ["issue", "DOT-121", "--state", "Canceled"],
            ]);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("No canceled state: names the team and updates nothing", async () => {
            const exec = fakeExec(() =>
                reading({ name: "In Review", type: "started" }, [STATES[1]!]),
            );
            const result = await linearTracker(exec, CONFIG).cancelTask("DOT-121", "Not needed");

            expect(exec.calls).toHaveLength(1);
            expect(result).toEqual({
                ok: false,
                error: `${READ_COMMAND}: the team DOT has no state of type canceled`,
            });
        });

        it("succeeds without updating an issue that is already closed", async () => {
            const exec = fakeExec(() => reading({ name: "Done", type: "completed" }));
            const result = await linearTracker(exec, CONFIG).cancelTask("DOT-121", "Not needed");

            expect(exec.calls).toHaveLength(1);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("reports a failed update naming its command", async () => {
            const exec = fakeExec((args) =>
                args[0] === "api"
                    ? reading({ name: "In Review", type: "started" })
                    : { ok: false, error: "linear failed: boom" },
            );
            const result = await linearTracker(exec, CONFIG).cancelTask("DOT-121", "Not needed");

            expect(result).toEqual({
                ok: false,
                error: "linear issue update DOT-121 --state Canceled: linear failed: boom",
            });
        });
    });

    describe("createLabel", () => {
        it("creates a workspace label with the exact argv", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "" }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.createLabel("workspace", "work", "#2f80ed");

            expect(exec.calls).toEqual([["label", "create", "-n", "work", "-c", "#2f80ed"]]);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("rejects a scope other than workspace without calling the CLI", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "" }));
            const tracker = linearTracker(exec, CONFIG);
            const result = await tracker.createLabel("DOT", "work", "#2f80ed");

            expect(exec.calls).toEqual([]);
            expect(result.ok).toBe(false);
            expect(!result.ok && result.error).toContain('scope "DOT"');
        });
    });

    describe("recolourLabel", () => {
        const LABEL = { scope: "workspace", name: "AFK", colour: "#000000", id: "uuid-1" };
        const MUTATION =
            "mutation($id: String!, $color: String!) { issueLabelUpdate(id: $id, input: { color: $color }) { success } }";
        const COMMAND = "linear api issueLabelUpdate --variable id=uuid-1 --variable color=#5e6ad2";

        it("updates the colour through linear api with the exact argv, keeping the #", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify({ data: { issueLabelUpdate: { success: true } } }),
            }));
            const result = await linearTracker(exec, CONFIG).recolourLabel(LABEL, "#5e6ad2");

            expect(exec.calls).toEqual([
                ["api", MUTATION, "--variable", "id=uuid-1", "--variable", "color=#5e6ad2"],
            ]);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("recolours a team label by its id as well", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify({ data: { issueLabelUpdate: { success: true } } }),
            }));
            const result = await linearTracker(exec, CONFIG).recolourLabel(
                { ...LABEL, scope: "DOT", id: "uuid-2" },
                "#eb5757",
            );

            expect(exec.calls[0]?.slice(2)).toEqual([
                "--variable",
                "id=uuid-2",
                "--variable",
                "color=#eb5757",
            ]);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("fails when the response reports success false", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify({ data: { issueLabelUpdate: { success: false } } }),
            }));
            const result = await linearTracker(exec, CONFIG).recolourLabel(LABEL, "#5e6ad2");

            expect(result).toEqual({
                ok: false,
                error: `${COMMAND}: Linear did not report success`,
            });
        });

        it("fails when the response carries no mutation result, naming the JSON path", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify({ errors: [{ message: "Entity not found" }], data: null }),
            }));
            const result = await linearTracker(exec, CONFIG).recolourLabel(LABEL, "#5e6ad2");

            expect(result).toEqual({
                ok: false,
                error: `${COMMAND}: output does not match the expected shape: $.data must be an object`,
            });
        });

        it("fails when the response is not valid JSON, naming the command", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "not json" }));
            const result = await linearTracker(exec, CONFIG).recolourLabel(LABEL, "#5e6ad2");

            expect(result.ok).toBe(false);
            expect(!result.ok && result.error).toMatch(
                new RegExp(`^${COMMAND}: output is not valid JSON: `),
            );
        });

        it("fails without running anything when the label has no id", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "{}" }));
            const result = await linearTracker(exec, CONFIG).recolourLabel(
                { scope: "workspace", name: "AFK", colour: "#000000" },
                "#5e6ad2",
            );

            expect(exec.calls).toEqual([]);
            expect(result).toEqual({
                ok: false,
                error: "linear api issueLabelUpdate: label AFK (scope workspace) has no id",
            });
        });

        it("maps the unauthenticated case naming linear auth login", async () => {
            const exec = fakeExec(() => ({
                ok: false,
                error: "linear failed: Run `linear auth login` to authenticate.",
            }));
            const result = await linearTracker(exec, CONFIG).recolourLabel(LABEL, "#5e6ad2");

            expect(result).toEqual({
                ok: false,
                error: `${COMMAND}: Linear CLI is not authenticated, run \`linear auth login\``,
            });
        });

        it("reports a CLI error naming the command", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "linear failed: boom" }));
            const result = await linearTracker(exec, CONFIG).recolourLabel(LABEL, "#5e6ad2");

            expect(result).toEqual({ ok: false, error: `${COMMAND}: linear failed: boom` });
        });
    });

    describe("state mapping", () => {
        it("Team DOT: lists the team keys from linear team list", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: JSON.stringify(teamList) }));
            const result = await linearTracker(exec, CONFIG).listStateScopes();

            expect(exec.calls).toEqual([["team", "list", "--json"]]);
            expect(result).toEqual({ ok: true, value: ["DOT", "OPS"] });
        });

        it("reads the team's states by key, in position order, flagging the finished ones", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: JSON.stringify(teamStates) }));
            const result = await linearTracker(exec, CONFIG).readStates("DOT");

            expect(exec.calls).toHaveLength(1);
            expect(exec.calls[0]?.slice(0, 1)).toEqual(["api"]);
            expect(exec.calls[0]?.slice(2)).toEqual(["--variable", "key=DOT"]);
            // The plugin never reads a task's state to decide anything.
            expect(exec.calls[0]?.[1]).not.toMatch(/issue\(/);
            expect(result).toEqual({
                ok: true,
                value: [
                    { name: "Backlog", finished: false, phase: null },
                    { name: "Todo", finished: false, phase: "unstarted" },
                    { name: "In Progress", finished: false, phase: "started" },
                    { name: "Done", finished: true, phase: null },
                    { name: "Canceled", finished: true, phase: null },
                    { name: "Duplicate", finished: true, phase: null },
                    { name: "In Review", finished: false, phase: "started" },
                ],
            });
        });

        it("treats a state named Duplicate as finished whatever its type", async () => {
            const states = [{ name: "Duplicate", type: "unstarted", position: 0 }];
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify({
                    data: { teams: { nodes: [{ states: { nodes: states } }] } },
                }),
            }));
            const result = await linearTracker(exec, CONFIG).readStates("DOT");

            expect(result).toEqual({
                ok: true,
                value: [{ name: "Duplicate", finished: true, phase: "unstarted" }],
            });
        });

        it("State the team lacks: refuses a key no team has, naming the command", async () => {
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify({ data: { teams: { nodes: [] } } }),
            }));
            const result = await linearTracker(exec, CONFIG).readStates("XYZ");

            expect(result.ok).toBe(false);
            expect(!result.ok && result.error).toContain("linear api teams --variable key=XYZ");
        });

        it("reports a failed read naming its command", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "linear failed: boom" }));
            const result = await linearTracker(exec, CONFIG).readStates("DOT");

            expect(result).toEqual({
                ok: false,
                error: "linear api teams --variable key=DOT: linear failed: boom",
            });
        });

        it("writes the state by name with linear issue update, once", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: "" }));
            const result = await linearTracker(exec, CONFIG).writeState("DOT-172", "In Review");

            expect(exec.calls).toEqual([["issue", "update", "DOT-172", "--state", "In Review"]]);
            expect(result).toEqual({ ok: true, value: undefined });
        });

        it("Linear refuses the state: the failed write names its command", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "linear failed: State not found" }));
            const result = await linearTracker(exec, CONFIG).writeState("DOT-172", "Nope");

            expect(result).toEqual({
                ok: false,
                error: "linear issue update DOT-172 --state Nope: linear failed: State not found",
            });
        });

        it("Automation on: reads the states one team's Git automation moves issues to", async () => {
            const exec = fakeExec(() => ({ ok: true, stdout: JSON.stringify(gitAutomation) }));
            const result = await linearTracker(exec, CONFIG).readGitAutomation("DOT");

            expect(exec.calls).toHaveLength(1);
            expect(exec.calls[0]?.slice(2)).toEqual(["--variable", "key=DOT"]);
            expect(result).toEqual({ ok: true, value: ["In Progress", "In Review", "Done"] });
        });

        it("skips an automation rule with no target state and repeated names", async () => {
            const nodes = [
                { state: null },
                { state: { name: "Todo" } },
                { state: { name: "Todo" } },
            ];
            const exec = fakeExec(() => ({
                ok: true,
                stdout: JSON.stringify({
                    data: { teams: { nodes: [{ gitAutomationStates: { nodes } }] } },
                }),
            }));
            const result = await linearTracker(exec, CONFIG).readGitAutomation("DOT");

            expect(result).toEqual({ ok: true, value: ["Todo"] });
        });

        it("reports an automation read that fails naming its command", async () => {
            const exec = fakeExec(() => ({ ok: false, error: "linear failed: boom" }));
            const result = await linearTracker(exec, CONFIG).readGitAutomation("DOT");

            expect(result).toEqual({
                ok: false,
                error: "linear api gitAutomationStates --variable key=DOT: linear failed: boom",
            });
        });
    });

    describe("tracker shape", () => {
        it("declares the workspace label scope and label creation", () => {
            const tracker = linearTracker(
                fakeExec(() => ({ ok: true, stdout: "" })),
                CONFIG,
            );
            expect(tracker.source).toBe("linear");
            expect(tracker.labelScopes).toEqual(["workspace"]);
            expect(tracker.createsLabels).toBe(true);
        });
    });
});
