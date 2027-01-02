import { describe, expect, it } from "vitest";

import { parseArgs, USAGE, type RunArgs } from "./args.ts";
import { withoutImplementation } from "./stages/test-fixtures.ts";

const DEFAULTS: RunArgs = {
    task: undefined,
    stage: undefined,
    discard: undefined,
    releaseWorkspace: false,
    force: false,
    json: false,
    apply: false,
    bootstrapLabels: false,
    noHandoff: false,
    answers: [],
    transition: undefined,
    from: undefined,
    persist: undefined,
    pullRequest: undefined,
    title: undefined,
    log: undefined,
    publish: undefined,
    qaComment: undefined,
    loop: false,
    grills: undefined,
    parallel: undefined,
    interval: undefined,
    notices: undefined,
    triageQuestions: false,
    stopLoop: false,
    updateCheck: false,
    acceptHold: undefined,
    restartLoop: false,
    hostStatus: false,
};

const REQUIRE_LOOP = "--grills, --parallel and --interval require --loop or --restart-loop";
const LOOP_ONLY =
    "--loop can only be combined with --apply, --force, --json, --grills, --parallel, --interval, --session-manager and --task";
const NOTICES_ALONE = "--notices can only be combined with --task";
const ACCOUNT_REMOVED =
    "--account is no longer accepted: the run evaluates the account Claude Code is logged in as";

function accepted(overrides: Partial<RunArgs>) {
    return { ok: true, args: { ...DEFAULTS, ...overrides } };
}

describe("parseArgs", () => {
    it("defaults to cached read, text output, no apply, no bootstrap and a handoff", () => {
        expect(parseArgs([])).toEqual(accepted({}));
    });

    it("reads every flag", () => {
        expect(parseArgs(["--force", "--json", "--apply"])).toEqual(
            accepted({ force: true, json: true, apply: true }),
        );
    });

    it("reads --bootstrap-labels alone", () => {
        expect(parseArgs(["--bootstrap-labels"])).toEqual(accepted({ bootstrapLabels: true }));
    });

    it("reads --bootstrap-labels combined with --json", () => {
        expect(parseArgs(["--bootstrap-labels", "--json"])).toEqual(
            accepted({ bootstrapLabels: true, json: true }),
        );
    });

    it("reads --no-handoff alone", () => {
        expect(parseArgs(["--no-handoff"])).toEqual(accepted({ noHandoff: true }));
    });

    it("reads --no-handoff combined with every run flag", () => {
        expect(parseArgs(["--force", "--json", "--apply", "--no-handoff"])).toEqual(
            accepted({ force: true, json: true, apply: true, noHandoff: true }),
        );
    });

    it("reads one --answer with --apply", () => {
        expect(parseArgs(["--apply", "--answer", "label-triage:beads:X-12:autonomy=HITL"])).toEqual(
            accepted({
                apply: true,
                answers: [{ id: "label-triage:beads:X-12:autonomy", values: ["HITL"] }],
            }),
        );
    });

    it("reads repeated --answer with --apply --json, splitting at the first = and then at commas", () => {
        expect(
            parseArgs([
                "--answer",
                "label-triage:github:owner/repo#12:autonomy=HITL,grill-me",
                "--apply",
                "--answer",
                "label-triage:linear:DOT-104:scope=work",
                "--json",
                "--answer",
                "other:a=b=c",
            ]),
        ).toEqual(
            accepted({
                apply: true,
                json: true,
                answers: [
                    {
                        id: "label-triage:github:owner/repo#12:autonomy",
                        values: ["HITL", "grill-me"],
                    },
                    { id: "label-triage:linear:DOT-104:scope", values: ["work"] },
                    { id: "other:a", values: ["b=c"] },
                ],
            }),
        );
    });

    it("reads --task alone", () => {
        expect(parseArgs(["--task", "linear:DOT-109"])).toEqual(
            accepted({ task: { source: "linear", id: "DOT-109" } }),
        );
    });

    it("reads --task --stage, splitting at the first colon", () => {
        expect(parseArgs(["--task", "github:owner/repo#12", "--stage", "test"])).toEqual(
            accepted({ task: { source: "github", id: "owner/repo#12" }, stage: "test" }),
        );
    });

    it("reads --task with --force, --json, --apply and --no-handoff", () => {
        expect(
            parseArgs(["--task", "beads:X-12", "--force", "--json", "--apply", "--no-handoff"]),
        ).toEqual(
            accepted({
                task: { source: "beads", id: "X-12" },
                force: true,
                json: true,
                apply: true,
                noHandoff: true,
            }),
        );
    });

    it("reads --apply --transition", () => {
        expect(parseArgs(["--apply", "--transition", "linear:DOT-110"])).toEqual(
            accepted({ apply: true, transition: { source: "linear", id: "DOT-110" } }),
        );
    });

    it("reads --apply --transition with --json, splitting at the first colon", () => {
        expect(parseArgs(["--transition", "github:owner/repo#12", "--json", "--apply"])).toEqual(
            accepted({
                apply: true,
                json: true,
                transition: { source: "github", id: "owner/repo#12" },
            }),
        );
    });

    it("reads --apply --transition with --from and --json", () => {
        expect(
            parseArgs([
                "--apply",
                "--transition",
                "linear:DOT-110",
                "--from",
                "implement",
                "--json",
            ]),
        ).toEqual(
            accepted({
                apply: true,
                json: true,
                transition: { source: "linear", id: "DOT-110" },
                from: "implement",
            }),
        );
    });

    it("reads --apply --transition --from code-review", () => {
        expect(
            parseArgs(["--apply", "--transition", "linear:DOT-110", "--from", "code-review"]),
        ).toEqual(
            accepted({
                apply: true,
                transition: { source: "linear", id: "DOT-110" },
                from: "code-review",
            }),
        );
    });

    it("reads --apply --transition --from external-review", () => {
        expect(
            parseArgs(["--apply", "--transition", "linear:DOT-110", "--from", "external-review"]),
        ).toEqual(
            accepted({
                apply: true,
                transition: { source: "linear", id: "DOT-110" },
                from: "external-review",
            }),
        );
    });

    it("reads --apply --transition --from wrap-up", () => {
        expect(
            parseArgs(["--apply", "--transition", "linear:DOT-121", "--from", "wrap-up"]),
        ).toEqual(
            accepted({
                apply: true,
                transition: { source: "linear", id: "DOT-121" },
                from: "wrap-up",
            }),
        );
    });

    it("reads --apply --transition --from ready-to-merge", () => {
        expect(
            parseArgs(["--apply", "--transition", "linear:DOT-121", "--from", "ready-to-merge"]),
        ).toEqual(
            accepted({
                apply: true,
                transition: { source: "linear", id: "DOT-121" },
                from: "ready-to-merge",
            }),
        );
    });

    it("reads --apply --pull-request with and without --title and --json", () => {
        const id = "linear:DOT-121:grill-me:1";
        expect(parseArgs(["--apply", "--pull-request", id])).toEqual(
            accepted({ apply: true, pullRequest: id }),
        );
        expect(parseArgs(["--title", "Fix it", "--json", "--pull-request", id, "--apply"])).toEqual(
            accepted({ apply: true, json: true, pullRequest: id, title: "Fix it" }),
        );
    });

    it("reads --apply --log with and without --json", () => {
        const id = "linear:DOT-121:grill-me:1";
        expect(parseArgs(["--apply", "--log", id])).toEqual(accepted({ apply: true, log: id }));
        expect(parseArgs(["--log", id, "--json", "--apply"])).toEqual(
            accepted({ apply: true, json: true, log: id }),
        );
    });

    it("Publish mode: reads --apply --publish with and without --json", () => {
        const id = "linear:DOT-121:code-review:1";
        expect(parseArgs(["--apply", "--publish", id])).toEqual(
            accepted({ apply: true, publish: id }),
        );
        expect(parseArgs(["--publish", id, "--json", "--apply"])).toEqual(
            accepted({ apply: true, json: true, publish: id }),
        );
    });

    it("QA comment mode: reads --apply --qa-comment with and without --json", () => {
        const id = "linear:DOT-121:qa:1";
        expect(parseArgs(["--apply", "--qa-comment", id])).toEqual(
            accepted({ apply: true, qaComment: id }),
        );
        expect(parseArgs(["--qa-comment", id, "--json", "--apply"])).toEqual(
            accepted({ apply: true, json: true, qaComment: id }),
        );
    });

    it("reads --apply --persist", () => {
        expect(parseArgs(["--apply", "--persist", "linear:DOT-121:grill-me:1"])).toEqual(
            accepted({ apply: true, persist: "linear:DOT-121:grill-me:1" }),
        );
    });

    it("reads --apply --persist with --json in any order", () => {
        expect(
            parseArgs(["--persist", "beads:agentic-task-x1:grill-me:2", "--json", "--apply"]),
        ).toEqual(
            accepted({ apply: true, json: true, persist: "beads:agentic-task-x1:grill-me:2" }),
        );
    });

    it("reads --apply --discard with an attempt id or a task reference", () => {
        expect(parseArgs(["--apply", "--discard", "linear:DOT-109:test:1"])).toEqual(
            accepted({ apply: true, discard: "linear:DOT-109:test:1" }),
        );
        expect(parseArgs(["--discard", "linear:DOT-109", "--apply"])).toEqual(
            accepted({ apply: true, discard: "linear:DOT-109" }),
        );
    });

    it("reads --apply --discard with --json and --release-workspace", () => {
        expect(
            parseArgs(["--apply", "--discard", "beads:X-12", "--json", "--release-workspace"]),
        ).toEqual(
            accepted({
                apply: true,
                json: true,
                discard: "beads:X-12",
                releaseWorkspace: true,
            }),
        );
    });

    it.each([
        [["--verbose"], "unrecognised argument: --verbose"],
        [["claude"], "unrecognised argument: claude"],
        [["--bootstrap-labels", "--apply"], "--bootstrap-labels can only be combined with --json"],
        [["--bootstrap-labels", "--force"], "--bootstrap-labels can only be combined with --json"],
        [
            ["--json", "--bootstrap-labels", "--apply"],
            "--bootstrap-labels can only be combined with --json",
        ],
        [
            ["--bootstrap-labels", "--no-handoff"],
            "--no-handoff cannot be combined with --bootstrap-labels, --answer or --transition",
        ],
        [
            ["--apply", "--no-handoff", "--answer", "a:b=c"],
            "--no-handoff cannot be combined with --bootstrap-labels, --answer or --transition",
        ],
        [["--answer", "a:b=HITL"], "--answer requires --apply"],
        [["--json", "--answer", "a:b=HITL"], "--answer requires --apply"],
        [
            ["--apply", "--force", "--answer", "a:b=HITL"],
            "--answer can only be combined with --apply and --json",
        ],
        [
            ["--bootstrap-labels", "--answer", "a:b=HITL"],
            "--bootstrap-labels can only be combined with --json",
        ],
        [["--apply", "--answer"], "--answer requires <id>=<value>[,<value>]"],
        [["--apply", "--answer", "--json"], "--answer requires <id>=<value>[,<value>]"],
        [["--apply", "--answer", "a:b"], "--answer requires <id>=<value>[,<value>]"],
        [["--apply", "--answer", "=HITL"], "--answer =HITL has an empty id"],
        [["--apply", "--answer", "a:b="], "--answer a:b has an empty value"],
        [["--apply", "--answer", "a:b=HITL,"], "--answer a:b has an empty value"],
        [["--apply", "--answer", "a:b=,HITL"], "--answer a:b has an empty value"],
        [
            ["--apply", "--answer", "a:b=HITL", "--answer", "a:b=AFK"],
            "--answer given more than once for a:b",
        ],
        [["--task"], "--task requires <source>:<id>"],
        [["--task", "--json"], "--task requires <source>:<id>"],
        [["--task", "linear:A-1", "--task", "linear:A-2"], "--task given more than once"],
        [
            ["--task", "DOT-109"],
            "--task DOT-109 must be <source>:<id> with source linear, beads or github",
        ],
        [
            ["--task", "jira:DOT-109"],
            "--task jira:DOT-109 must be <source>:<id> with source linear, beads or github",
        ],
        [
            ["--task", "linear:"],
            "--task linear: must be <source>:<id> with source linear, beads or github",
        ],
        [["--task", "linear:A-1", "--stage"], "--stage requires a stage name"],
        [["--task", "linear:A-1", "--stage", "--json"], "--stage requires a stage name"],
        [["--task", "linear:A-1", "--stage", ""], "--stage requires a stage name"],
        [
            ["--task", "linear:A-1", "--stage", "test", "--stage", "other"],
            "--stage given more than once",
        ],
        [
            ["--task", "linear:A-1", "--stage", "merge-queue"],
            "--stage merge-queue is not a registered stage (test, grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up, ready-to-merge)",
        ],
        [["--stage", "test"], "--stage requires --task"],
        [
            ["--task", "linear:A-1", "--bootstrap-labels"],
            "--task cannot be combined with --bootstrap-labels, --answer, --discard or --transition",
        ],
        [
            ["--task", "linear:A-1", "--apply", "--answer", "a:b=HITL"],
            "--task cannot be combined with --bootstrap-labels, --answer, --discard or --transition",
        ],
        [
            ["--task", "linear:A-1", "--apply", "--discard", "linear:A-1"],
            "--task cannot be combined with --bootstrap-labels, --answer, --discard or --transition",
        ],
        [["--discard"], "--discard requires an attempt id or <source>:<id>"],
        [["--discard", "--apply"], "--discard requires an attempt id or <source>:<id>"],
        [["--discard", ""], "--discard requires an attempt id or <source>:<id>"],
        [
            ["--apply", "--discard", "beads:X-1", "--discard", "beads:X-2"],
            "--discard given more than once",
        ],
        [["--discard", "beads:X-1"], "--discard requires --apply"],
        [
            ["--apply", "--discard", "beads:X-1", "--force"],
            "--discard can only be combined with --apply, --json and --release-workspace",
        ],
        [
            ["--apply", "--discard", "beads:X-1", "--no-handoff"],
            "--discard can only be combined with --apply, --json and --release-workspace",
        ],
        [
            ["--apply", "--discard", "beads:X-1", "--answer", "a:b=HITL"],
            "--discard can only be combined with --apply, --json and --release-workspace",
        ],
        [["--stage", "test", "--apply", "--discard", "beads:X-1"], "--stage requires --task"],
        [["--apply", "--from", "verify"], "--from requires --transition"],
        [
            ["--apply", "--persist", "linear:DOT-121:verify:1", "--from", "verify"],
            "--from requires --transition",
        ],
        [["--apply", "--transition", "linear:DOT-110", "--from"], "--from requires a stage name"],
        [
            ["--apply", "--transition", "linear:DOT-110", "--from", "--json"],
            "--from requires a stage name",
        ],
        [
            ["--apply", "--transition", "linear:DOT-110", "--from", "merged"],
            "--from merged is not a stage a transition leaves (grill-me, proposal, implement, verify, code-review, qa, external-review, wrap-up, ready-to-merge)",
        ],
        [
            ["--apply", "--transition", "linear:DOT-110", "--from", "verify", "--from", "verify"],
            "--from given more than once",
        ],
        [["--transition"], "--transition requires <source>:<id>"],
        [["--apply", "--transition"], "--transition requires <source>:<id>"],
        [["--apply", "--transition", "--json"], "--transition requires <source>:<id>"],
        [
            ["--apply", "--transition", "linear:A-1", "--transition", "linear:A-2"],
            "--transition given more than once",
        ],
        [
            ["--apply", "--transition", "DOT-110"],
            "--transition DOT-110 must be <source>:<id> with source linear, beads or github",
        ],
        [
            ["--apply", "--transition", "jira:DOT-110"],
            "--transition jira:DOT-110 must be <source>:<id> with source linear, beads or github",
        ],
        [
            ["--apply", "--transition", "linear:"],
            "--transition linear: must be <source>:<id> with source linear, beads or github",
        ],
        [["--transition", "linear:DOT-110"], "--transition requires --apply"],
        [["--transition", "linear:DOT-110", "--json"], "--transition requires --apply"],
        [
            ["--apply", "--transition", "linear:DOT-110", "--no-handoff"],
            "--no-handoff cannot be combined with --bootstrap-labels, --answer or --transition",
        ],
        [
            ["--apply", "--transition", "linear:DOT-110", "--answer", "a:b=HITL"],
            "--transition can only be combined with --apply, --from and --json",
        ],
        [
            ["--apply", "--transition", "linear:DOT-110", "--task", "linear:DOT-111"],
            "--task cannot be combined with --bootstrap-labels, --answer, --discard or --transition",
        ],
        [
            [
                "--apply",
                "--transition",
                "linear:DOT-110",
                "--task",
                "linear:DOT-111",
                "--stage",
                "test",
            ],
            "--task cannot be combined with --bootstrap-labels, --answer, --discard or --transition",
        ],
        [
            ["--apply", "--transition", "linear:DOT-110", "--discard", "beads:X-1"],
            "--transition can only be combined with --apply, --from and --json",
        ],
        [
            ["--apply", "--transition", "linear:DOT-110", "--bootstrap-labels"],
            "--bootstrap-labels can only be combined with --json",
        ],
        [
            ["--apply", "--transition", "linear:DOT-110", "--force"],
            "--transition can only be combined with --apply, --from and --json",
        ],
        [
            ["--apply", "--transition", "linear:DOT-110", "--release-workspace"],
            "--transition can only be combined with --apply, --from and --json",
        ],
        [["--apply", "--persist"], "--persist requires an attempt id <source>:<task>:<stage>:<n>"],
        [
            ["--apply", "--persist", "--json"],
            "--persist requires an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121"],
            "--persist linear:DOT-121 must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me"],
            "--persist linear:DOT-121:grill-me must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me:0"],
            "--persist linear:DOT-121:grill-me:0 must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me:x"],
            "--persist linear:DOT-121:grill-me:x must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            ["--apply", "--persist", "jira:DOT-121:grill-me:1"],
            "--persist jira:DOT-121:grill-me:1 must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:review:1"],
            "--persist linear:DOT-121:review:1 must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            [
                "--apply",
                "--persist",
                "linear:DOT-121:grill-me:1",
                "--persist",
                "beads:X-1:grill-me:1",
            ],
            "--persist given more than once",
        ],
        [["--persist", "linear:DOT-121:grill-me:1"], "--persist requires --apply"],
        [["--persist", "linear:DOT-121:grill-me:1", "--json"], "--persist requires --apply"],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me:1", "--force"],
            "--persist can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me:1", "--no-handoff"],
            "--persist can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me:1", "--bootstrap-labels"],
            "--bootstrap-labels can only be combined with --json",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me:1", "--transition", "linear:DOT-121"],
            "--transition can only be combined with --apply, --from and --json",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me:1", "--answer", "a:b=HITL"],
            "--persist can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me:1", "--task", "linear:DOT-121"],
            "--persist can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me:1", "--discard", "beads:X-1"],
            "--persist can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--persist", "linear:DOT-121:grill-me:1", "--release-workspace"],
            "--persist can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--pull-request", "linear:DOT-121"],
            "--pull-request linear:DOT-121 must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            ["--apply", "--log", "linear:DOT-121:review:1"],
            "--log linear:DOT-121:review:1 must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            [
                "--apply",
                "--pull-request",
                "linear:DOT-121:grill-me:1",
                "--pull-request",
                "linear:DOT-121:grill-me:1",
            ],
            "--pull-request given more than once",
        ],
        [["--pull-request", "linear:DOT-121:grill-me:1"], "--pull-request requires --apply"],
        [["--log", "linear:DOT-121:grill-me:1"], "--log requires --apply"],
        [["--apply", "--title", "Fix it"], "--title requires --pull-request"],
        [
            ["--apply", "--pull-request", "linear:DOT-121:grill-me:1", "--title", "  "],
            "--title requires a title",
        ],
        [
            ["--apply", "--pull-request", "linear:DOT-121:grill-me:1", "--title", "--json"],
            "--title requires a title",
        ],
        [
            [
                "--apply",
                "--pull-request",
                "linear:DOT-121:grill-me:1",
                "--title",
                "a",
                "--title",
                "b",
            ],
            "--title given more than once",
        ],
        [
            [
                "--apply",
                "--pull-request",
                "linear:DOT-121:grill-me:1",
                "--persist",
                "linear:DOT-121:grill-me:1",
            ],
            "--persist can only be combined with --apply and --json",
        ],
        [
            [
                "--apply",
                "--pull-request",
                "linear:DOT-121:grill-me:1",
                "--transition",
                "linear:DOT-121",
            ],
            "--transition can only be combined with --apply, --from and --json",
        ],
        [
            ["--apply", "--pull-request", "linear:DOT-121:grill-me:1", "--discard", "beads:X-1"],
            "--pull-request can only be combined with --apply, --title and --json",
        ],
        [
            [
                "--apply",
                "--log",
                "linear:DOT-121:grill-me:1",
                "--pull-request",
                "linear:DOT-121:grill-me:1",
            ],
            "--pull-request can only be combined with --apply, --title and --json",
        ],
        [
            [
                "--apply",
                "--log",
                "linear:DOT-121:grill-me:1",
                "--persist",
                "linear:DOT-121:grill-me:1",
            ],
            "--persist can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--log", "linear:DOT-121:grill-me:1", "--title", "x"],
            "--title requires --pull-request",
        ],
        [["--release-workspace"], "--release-workspace requires --discard"],
        [["--apply", "--release-workspace"], "--release-workspace requires --discard"],
        [["--parallel", "3"], REQUIRE_LOOP],
        [["--apply", "--grills", "1"], REQUIRE_LOOP],
        [["--interval", "5"], REQUIRE_LOOP],
        [["--loop", "--no-handoff"], LOOP_ONLY],
        [["--loop", "--bootstrap-labels"], LOOP_ONLY],
        [["--loop", "--apply", "--answer", "a:b=HITL"], LOOP_ONLY],
        [["--loop", "--apply", "--discard", "beads:X-1"], LOOP_ONLY],
        [["--loop", "--apply", "--transition", "linear:DOT-121"], LOOP_ONLY],
        [["--loop", "--apply", "--persist", "linear:DOT-121:grill-me:1"], LOOP_ONLY],
        [["--loop", "--apply", "--pull-request", "linear:DOT-121:grill-me:1"], LOOP_ONLY],
        [["--loop", "--apply", "--log", "linear:DOT-121:grill-me:1"], LOOP_ONLY],
        [["--loop", "--interval", "0"], "--interval 0 must be an integer of 1 or more"],
        [["--loop", "--interval", "2.5"], "--interval requires an integer of 1 or more"],
        [["--loop", "--interval", "-3"], "--interval requires an integer of 1 or more"],
        [["--loop", "--interval", "soon"], "--interval requires an integer of 1 or more"],
        [["--loop", "--interval"], "--interval requires an integer of 1 or more"],
        [["--loop", "--interval", "--apply"], "--interval requires an integer of 1 or more"],
        [["--loop", "--parallel", "-1"], "--parallel requires an integer of 0 or more"],
        [["--loop", "--grills", "1.5"], "--grills requires an integer of 0 or more"],
        [["--loop", "--grills", "1", "--grills", "2"], "--grills given more than once"],
        [["--notices"], "--notices requires an integer of 0 or more"],
        [["--notices", "-1"], "--notices requires an integer of 0 or more"],
        [["--notices", "0", "--loop"], NOTICES_ALONE],
        [["--notices", "0", "--apply"], NOTICES_ALONE],
        [["--notices", "0", "--json"], NOTICES_ALONE],
        [["--notices", "0", "--force"], NOTICES_ALONE],
        [["--notices", "0", "--bootstrap-labels"], NOTICES_ALONE],
        [["--notices", "0", "--no-handoff"], NOTICES_ALONE],
        [["--notices", "0", "--loop", "--interval", "5"], NOTICES_ALONE],
        [["--apply", "--notices", "0", "--persist", "linear:DOT-121:grill-me:1"], NOTICES_ALONE],
        [["--apply", "--notices", "0", "--log", "linear:DOT-121:grill-me:1"], NOTICES_ALONE],
        [["--publish", "linear:DOT-121:code-review:1"], "--publish requires --apply"],
        [["--publish", "linear:DOT-121:code-review:1", "--json"], "--publish requires --apply"],
        [["--apply", "--publish"], "--publish requires an attempt id <source>:<task>:<stage>:<n>"],
        [
            ["--apply", "--publish", "linear:DOT-121"],
            "--publish linear:DOT-121 must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            [
                "--apply",
                "--publish",
                "linear:DOT-121:code-review:1",
                "--publish",
                "linear:DOT-121:code-review:1",
            ],
            "--publish given more than once",
        ],
        [
            ["--apply", "--publish", "linear:DOT-121:code-review:1", "--force"],
            "--publish can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--publish", "linear:DOT-121:code-review:1", "--discard", "beads:X-1"],
            "--publish can only be combined with --apply and --json",
        ],
        [
            [
                "--apply",
                "--publish",
                "linear:DOT-121:code-review:1",
                "--log",
                "linear:DOT-121:code-review:1",
            ],
            "--log can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--publish", "linear:DOT-121:code-review:1", "--title", "x"],
            "--title requires --pull-request",
        ],
        [["--loop", "--apply", "--publish", "linear:DOT-121:code-review:1"], LOOP_ONLY],
        [["--apply", "--notices", "0", "--publish", "linear:DOT-121:code-review:1"], NOTICES_ALONE],
        [["--qa-comment", "linear:DOT-121:qa:1"], "--qa-comment requires --apply"],
        [["--qa-comment", "linear:DOT-121:qa:1", "--json"], "--qa-comment requires --apply"],
        [
            ["--apply", "--qa-comment"],
            "--qa-comment requires an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            ["--apply", "--qa-comment", "DOT-121"],
            "--qa-comment DOT-121 must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            [
                "--apply",
                "--qa-comment",
                "linear:DOT-121:qa:1",
                "--qa-comment",
                "linear:DOT-121:qa:1",
            ],
            "--qa-comment given more than once",
        ],
        [
            ["--apply", "--qa-comment", "linear:DOT-121:qa:1", "--force"],
            "--qa-comment can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--qa-comment", "linear:DOT-121:qa:1", "--discard", "beads:X-1"],
            "--qa-comment can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--qa-comment", "linear:DOT-121:qa:1", "--publish", "linear:DOT-121:qa:1"],
            "--publish can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--qa-comment", "linear:DOT-121:qa:1", "--title", "x"],
            "--title requires --pull-request",
        ],
        [["--loop", "--apply", "--qa-comment", "linear:DOT-121:qa:1"], LOOP_ONLY],
        [["--apply", "--notices", "0", "--qa-comment", "linear:DOT-121:qa:1"], NOTICES_ALONE],
    ])("rejects %j", (argv, error) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error });
    });

    it("rejects --stage naming a declared stage with no implementation", () => {
        withoutImplementation("wrap-up");
        expect(parseArgs(["--task", "linear:A-1", "--stage", "wrap-up"])).toEqual({
            ok: false,
            error: "--stage wrap-up is not a registered stage (test, grill-me, proposal, implement, verify, code-review, qa, external-review, ready-to-merge)",
        });
    });
});

describe("parseArgs --account", () => {
    it.each([
        [["--account", "ana@example.com"]],
        [["--account"]],
        [["--account", "--json"]],
        [["--account", "a@example.com", "--account", "b@example.com"]],
        [["--loop", "--apply", "--account", "claude@1a2b3c4d"]],
        [["--task", "beads:agentic-task-2x0", "--account", "ana@example.com"]],
        [["--account", "ana@example.com", "--stage", "test"]],
        [["--bootstrap-labels", "--account", "ana@example.com"]],
        [["--apply", "--answer", "a:b=HITL", "--account", "ana@example.com"]],
        [["--apply", "--discard", "beads:X-1", "--account", "ana@example.com"]],
        [["--notices", "0", "--account", "ana@example.com"]],
        [["--stop-loop", "--account", "ana@example.com"]],
        [["--triage-questions", "--account", "ana@example.com"]],
        [["--parallel", "3", "--account", "ana@example.com"]],
    ])("rejects %j with the removal message", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: ACCOUNT_REMOVED });
    });

    it("leaves --account out of the usage text", () => {
        expect(USAGE).not.toContain("--account");
        expect(USAGE).not.toContain("provider-key");
    });
});

describe("parseArgs loop flags", () => {
    it("reads --loop alone as a dry iteration", () => {
        expect(parseArgs(["--loop"])).toEqual(accepted({ loop: true }));
    });

    it("reads --loop with every flag it accepts", () => {
        expect(
            parseArgs([
                "--loop",
                "--apply",
                "--force",
                "--json",
                "--grills",
                "0",
                "--parallel",
                "3",
                "--interval",
                "30",
            ]),
        ).toEqual(
            accepted({
                loop: true,
                apply: true,
                force: true,
                json: true,
                grills: 0,
                parallel: 3,
                interval: 30,
            }),
        );
    });

    it("accepts --force with --loop", () => {
        expect(parseArgs(["--loop", "--force"])).toEqual(accepted({ loop: true, force: true }));
    });

    it("accepts --grills 0 and --parallel 0", () => {
        expect(parseArgs(["--loop", "--grills", "0", "--parallel", "0"])).toEqual(
            accepted({ loop: true, grills: 0, parallel: 0 }),
        );
    });

    it("reads --notices alone", () => {
        expect(parseArgs(["--notices", "0"])).toEqual(accepted({ notices: 0 }));
        expect(parseArgs(["--notices", "12"])).toEqual(accepted({ notices: 12 }));
    });

    it("names the loop in the usage text", () => {
        expect(USAGE).toContain("/autonomous:loop [");
        expect(USAGE).not.toContain("/autonomous:run --loop");
        expect(USAGE).not.toContain("/autonomous:run --notices");
        expect(USAGE).toContain("--notices <n>");
    });
});

describe("parseArgs --triage-questions", () => {
    const TRIAGE_ONLY = "--triage-questions can only be combined with --json and --task";

    it("reads --triage-questions alone", () => {
        expect(parseArgs(["--triage-questions"])).toEqual(accepted({ triageQuestions: true }));
    });

    it("reads --triage-questions combined with --json", () => {
        expect(parseArgs(["--json", "--triage-questions"])).toEqual(
            accepted({ triageQuestions: true, json: true }),
        );
    });

    it.each([
        [["--triage-questions", "--apply"]],
        [["--triage-questions", "--force"]],
        [["--triage-questions", "--loop"]],
        [["--triage-questions", "--answer", "linear:DOT-1:scope=personal"]],
        [["--apply", "--triage-questions", "--answer", "linear:DOT-1:scope=personal"]],
        [["--triage-questions", "--no-handoff"]],
        [["--triage-questions", "--bootstrap-labels"]],
        [["--triage-questions", "--notices", "0"]],
        [["--triage-questions", "--stage", "grill-me", "--task", "linear:DOT-120"]],
        [["--apply", "--triage-questions", "--discard", "linear:DOT-120"]],
        [["--loop", "--triage-questions", "--grills", "1"]],
        [["--apply", "--transition", "linear:DOT-110", "--triage-questions"]],
    ])("rejects %j", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: TRIAGE_ONLY });
    });

    it("names the mode in the usage text", () => {
        expect(USAGE).toContain(
            "/autonomous:run --triage-questions [--task <source>:<id>] [--json]",
        );
    });
});

describe("parseArgs --triage-push", () => {
    const REQUIRE_APPLY = "--triage-push requires --apply";
    const PUSH_ONLY = "--triage-push can only be combined with --apply and --json";

    it("reads --apply --triage-push", () => {
        expect(parseArgs(["--apply", "--triage-push"])).toEqual(
            accepted({ apply: true, triagePush: true }),
        );
    });

    it("reads --apply --triage-push combined with --json", () => {
        expect(parseArgs(["--triage-push", "--json", "--apply"])).toEqual(
            accepted({ apply: true, json: true, triagePush: true }),
        );
    });

    it.each([[["--triage-push"]], [["--triage-push", "--json"]]])(
        "requires --apply: rejects %j",
        (argv) => {
            expect(parseArgs(argv)).toEqual({ ok: false, error: REQUIRE_APPLY });
        },
    );

    it.each([
        [["--apply", "--triage-push", "--force"]],
        [["--apply", "--triage-push", "--no-handoff"]],
        [["--apply", "--triage-push", "--session-manager", "rex"]],
        [["--apply", "--triage-push", "--task", "beads:X-1"]],
        [["--apply", "--triage-push", "--loop"]],
        [["--apply", "--triage-push", "--grills", "1", "--loop"]],
        [["--apply", "--triage-push", "--restart-loop"]],
        [["--apply", "--triage-push", "--triage-questions"]],
        [["--apply", "--triage-push", "--stop-loop"]],
        [["--apply", "--triage-push", "--update-check"]],
        [["--apply", "--triage-push", "--bootstrap-labels"]],
        [["--apply", "--triage-push", "--notices", "0"]],
        [["--apply", "--triage-push", "--answer", "label-triage:beads:X-1:autonomy=AFK"]],
        [["--apply", "--triage-push", "--state-mapping", "a=b"]],
        [["--apply", "--triage-push", "--discard", "beads:X-1"]],
        [["--apply", "--triage-push", "--transition", "beads:X-1"]],
        [["--apply", "--triage-push", "--persist", "beads:X-1:grill-me:1"]],
        [["--apply", "--triage-push", "--log", "beads:X-1:grill-me:1"]],
        [["--apply", "--triage-push", "--close", "beads:X-1:grill-me:1", "--as", "cancelled"]],
    ])("combines only with --apply and --json: rejects %j", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: PUSH_ONLY });
    });

    it("names the mode in the usage text", () => {
        expect(USAGE).toContain("/autonomous:run --apply --triage-push [--json]");
    });
});

describe("parseArgs --stop-loop", () => {
    const STOP_ALONE = "--stop-loop can only be combined with --task";

    it("reads --stop-loop alone", () => {
        expect(parseArgs(["--stop-loop"])).toEqual(accepted({ stopLoop: true }));
    });

    it.each([
        [["--stop-loop", "--apply"]],
        [["--stop-loop", "--json"]],
        [["--stop-loop", "--loop"]],
        [["--stop-loop", "--notices", "0"]],
        [["--notices", "0", "--stop-loop"]],
        [["--stop-loop", "--force"]],
        [["--stop-loop", "--triage-questions"]],
        [["--stop-loop", "--loop", "--interval", "5"]],
        [["--apply", "--stop-loop", "--persist", "linear:DOT-121:grill-me:1"]],
    ])("rejects %j", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: STOP_ALONE });
    });

    it("names the mode in the usage text", () => {
        expect(USAGE).toContain("run.ts --stop-loop");
    });
});

describe("parseArgs --update-check", () => {
    const UPDATE_ONLY =
        "--update-check can only be combined with --apply, --json and --accept-hold";
    const ACCEPT_NEEDS = "--accept-hold requires --update-check and --apply";

    it("reads --update-check alone", () => {
        expect(parseArgs(["--update-check"])).toEqual(accepted({ updateCheck: true }));
    });

    it("reads --update-check with --apply and --json", () => {
        expect(parseArgs(["--update-check", "--apply", "--json"])).toEqual(
            accepted({ updateCheck: true, apply: true, json: true }),
        );
    });

    it("reads --accept-hold with a list of ids", () => {
        expect(parseArgs(["--update-check", "--apply", "--accept-hold", "a,b"])).toEqual(
            accepted({ updateCheck: true, apply: true, acceptHold: ["a", "b"] }),
        );
    });

    it("reads --accept-hold with one id", () => {
        expect(parseArgs(["--accept-hold", "qa-stage", "--apply", "--update-check"])).toEqual(
            accepted({ updateCheck: true, apply: true, acceptHold: ["qa-stage"] }),
        );
    });

    it.each([
        [["--update-check", "--loop"]],
        [["--update-check", "--parallel", "2"]],
        [["--update-check", "--force"]],
        [["--update-check", "--restart-loop"]],
        [["--restart-loop", "--update-check"]],
        [["--update-check", "--notices", "0"]],
        [["--update-check", "--task", "linear:DOT-120"]],
        [["--update-check", "--no-handoff"]],
        [["--update-check", "--bootstrap-labels"]],
        [["--update-check", "--apply", "--answer", "a:b=HITL"]],
        [["--update-check", "--apply", "--discard", "beads:X-1"]],
        [["--update-check", "--apply", "--transition", "linear:DOT-121"]],
        [["--update-check", "--apply", "--persist", "linear:DOT-121:grill-me:1"]],
        [["--update-check", "--apply", "--pull-request", "linear:DOT-121:grill-me:1"]],
        [["--update-check", "--apply", "--log", "linear:DOT-121:grill-me:1"]],
        [["--update-check", "--apply", "--publish", "linear:DOT-121:code-review:1"]],
        [["--update-check", "--apply", "--qa-comment", "linear:DOT-121:qa:1"]],
    ])("rejects %j", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: UPDATE_ONLY });
    });

    it.each([
        [["--update-check", "--accept-hold", "qa-stage"]],
        [["--accept-hold", "qa-stage"]],
        [["--apply", "--accept-hold", "qa-stage"]],
        [["--update-check", "--json", "--accept-hold", "qa-stage"]],
    ])("rejects %j without --update-check and --apply", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: ACCEPT_NEEDS });
    });

    it.each([
        [["--update-check", "--apply", "--accept-hold"], "--accept-hold requires <id>[,<id>]..."],
        [
            ["--update-check", "--apply", "--accept-hold", "--json"],
            "--accept-hold requires <id>[,<id>]...",
        ],
        [
            ["--update-check", "--apply", "--accept-hold", ""],
            "--accept-hold requires <id>[,<id>]...",
        ],
        [
            ["--update-check", "--apply", "--accept-hold", "a,,b"],
            "--accept-hold a,,b has an empty id",
        ],
        [["--update-check", "--apply", "--accept-hold", "a,"], "--accept-hold a, has an empty id"],
        [
            ["--update-check", "--apply", "--accept-hold", "a", "--accept-hold", "b"],
            "--accept-hold given more than once",
        ],
    ])("rejects the value of %j", (argv, error) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error });
    });

    it.each([
        [["--stop-loop", "--update-check"], "--stop-loop can only be combined with --task"],
        [
            ["--triage-questions", "--update-check"],
            "--triage-questions can only be combined with --json and --task",
        ],
        [["--loop", "--update-check"], UPDATE_ONLY],
    ])("keeps the rule of the other mode for %j", (argv, error) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error });
    });

    it("names the mode in the usage text", () => {
        expect(USAGE).toContain(
            "run.ts --update-check [--apply [--accept-hold <id>[,<id>]...]] [--json]",
        );
    });
});

describe("parseArgs --restart-loop", () => {
    const RESTART_ONLY =
        "--restart-loop can only be combined with --apply, --force, --json, --grills, --parallel, --interval, --session-manager and --task";

    it("reads --restart-loop alone", () => {
        expect(parseArgs(["--restart-loop"])).toEqual(accepted({ restartLoop: true }));
    });

    it("reads --restart-loop with every flag it accepts", () => {
        expect(
            parseArgs([
                "--restart-loop",
                "--apply",
                "--force",
                "--json",
                "--grills",
                "1",
                "--parallel",
                "2",
                "--interval",
                "5",
            ]),
        ).toEqual(
            accepted({
                restartLoop: true,
                apply: true,
                force: true,
                json: true,
                grills: 1,
                parallel: 2,
                interval: 5,
            }),
        );
    });

    it("accepts a limit flag on a restart", () => {
        expect(parseArgs(["--restart-loop", "--parallel", "1"])).toEqual(
            accepted({ restartLoop: true, parallel: 1 }),
        );
    });

    it.each([
        [["--restart-loop", "--loop"]],
        [["--restart-loop", "--notices", "0"]],
        [["--restart-loop", "--no-handoff"]],
        [["--restart-loop", "--bootstrap-labels"]],
        [["--restart-loop", "--apply", "--answer", "a:b=HITL"]],
        [["--restart-loop", "--apply", "--discard", "beads:X-1"]],
        [["--restart-loop", "--apply", "--transition", "linear:DOT-121"]],
        [["--restart-loop", "--apply", "--persist", "linear:DOT-121:grill-me:1"]],
        [["--restart-loop", "--apply", "--pull-request", "linear:DOT-121:grill-me:1"]],
        [["--restart-loop", "--apply", "--log", "linear:DOT-121:grill-me:1"]],
        [["--restart-loop", "--apply", "--publish", "linear:DOT-121:code-review:1"]],
        [["--restart-loop", "--apply", "--qa-comment", "linear:DOT-121:qa:1"]],
    ])("rejects %j", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: RESTART_ONLY });
    });

    it.each([
        [["--stop-loop", "--restart-loop"], "--stop-loop can only be combined with --task"],
        [
            ["--triage-questions", "--restart-loop"],
            "--triage-questions can only be combined with --json and --task",
        ],
        [["--restart-loop", "--interval", "0"], "--interval 0 must be an integer of 1 or more"],
    ])("keeps the rule of the other mode for %j", (argv, error) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error });
    });

    it("names the mode in the usage text", () => {
        expect(USAGE).toContain(
            "run.ts --restart-loop [--apply] [--force] [--json] [--grills <n>] [--parallel <n>] [--interval <minutes>]",
        );
    });
});

describe("parseArgs the new flags on the other modes", () => {
    it.each([
        [["--loop", "--update-check"]],
        [["--loop", "--accept-hold", "a"]],
        [["--loop", "--restart-loop"]],
        [["--notices", "0", "--update-check"]],
        [["--notices", "0", "--restart-loop"]],
    ])("rejects %j", (argv) => {
        expect(parseArgs(argv).ok).toBe(false);
    });
});

describe("parseArgs close mode (spec autonomous-run, Close mode and Close preconditions)", () => {
    const id = "linear:DOT-121:grill-me:1";
    const link = "https://github.com/o/r/pull/7";

    it("reads --apply --close with --as, --reason and --link, with and without --json", () => {
        expect(
            parseArgs([
                "--apply",
                "--close",
                id,
                "--as",
                "done",
                "--reason",
                "Done",
                "--link",
                link,
            ]),
        ).toEqual(accepted({ apply: true, close: id, as: "done", reason: "Done", link }));
        expect(
            parseArgs(["--close", id, "--json", "--reason", "x", "--as", "cancelled", "--apply"]),
        ).toEqual(accepted({ apply: true, json: true, close: id, as: "cancelled", reason: "x" }));
    });

    it("Cancelled: takes --as cancelled without --link", () => {
        expect(parseArgs(["--apply", "--close", id, "--as", "cancelled", "--reason", "x"])).toEqual(
            accepted({ apply: true, close: id, as: "cancelled", reason: "x" }),
        );
    });

    it("Done without a link: a usage error naming --link", () => {
        const parsed = parseArgs(["--apply", "--close", id, "--as", "done", "--reason", "x"]);
        expect(parsed).toEqual({
            ok: false,
            error: "--as done requires --link: say where the work was done",
        });
    });

    it.each([
        [["--close", id, "--as", "cancelled", "--reason", "x"], "--close requires --apply"],
        [["--apply", "--close", id, "--reason", "x"], "--close requires --as done|cancelled"],
        [["--apply", "--close", id, "--as", "cancelled"], "--close requires --reason"],
        [
            ["--apply", "--close", id, "--as", "closed", "--reason", "x"],
            "--as closed must be done or cancelled",
        ],
        [["--apply", "--close", id, "--as"], "--as requires done or cancelled"],
        [["--apply", "--close", id, "--as", "done", "--reason"], "--reason requires a text"],
        [
            ["--apply", "--close", id, "--as", "cancelled", "--reason", " "],
            "--reason requires a text",
        ],
        [
            ["--apply", "--close", id, "--as", "done", "--reason", "x", "--link", "--json"],
            "--link requires a reference",
        ],
        [
            ["--apply", "--close", id, "--as", "done", "--as", "cancelled", "--reason", "x"],
            "--as given more than once",
        ],
        [
            ["--apply", "--close", id, "--as", "cancelled", "--reason", "x", "--reason", "y"],
            "--reason given more than once",
        ],
        [["--apply", "--close"], "--close requires an attempt id <source>:<task>:<stage>:<n>"],
        [
            ["--apply", "--close", "DOT-121", "--as", "cancelled", "--reason", "x"],
            "--close DOT-121 must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [
            ["--apply", "--as", "cancelled", "--reason", "x"],
            "--as, --reason and --link require --close",
        ],
        [["--apply", "--link", link], "--as, --reason and --link require --close"],
        [
            ["--apply", "--close", id, "--as", "cancelled", "--reason", "x", "--force"],
            "--close can only be combined with --apply, --as, --reason, --link and --json",
        ],
        [
            [
                "--apply",
                "--close",
                id,
                "--as",
                "cancelled",
                "--reason",
                "x",
                "--task",
                "linear:DOT-121",
            ],
            "--close can only be combined with --apply, --as, --reason, --link and --json",
        ],
    ])("rejects %j", (argv, error) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error });
    });

    it.each([
        [
            [
                "--apply",
                "--close",
                id,
                "--as",
                "cancelled",
                "--reason",
                "x",
                "--transition",
                "linear:DOT-121",
            ],
        ],
        [["--apply", "--close", id, "--as", "cancelled", "--reason", "x", "--persist", id]],
        [
            [
                "--apply",
                "--close",
                id,
                "--as",
                "cancelled",
                "--reason",
                "x",
                "--return",
                "linear:DOT-121:proposal:1",
            ],
        ],
        [["--loop", "--apply", "--close", id, "--as", "cancelled", "--reason", "x"]],
        [["--update-check", "--close", id, "--as", "cancelled", "--reason", "x"]],
    ])("rejects close mode with another mode: %j", (argv) => {
        expect(parseArgs(argv).ok).toBe(false);
    });

    it("names close mode in the usage text", () => {
        expect(USAGE).toContain(
            "/autonomous:run --apply --close <attempt-id> --as done|cancelled --reason <text> [--link <ref>] [--json]",
        );
    });
});

describe("parseArgs return mode (spec autonomous-run, Return mode)", () => {
    const id = "linear:DOT-121:proposal:1";

    it("reads --apply --return with and without --json", () => {
        expect(parseArgs(["--apply", "--return", id])).toEqual(
            accepted({ apply: true, return: id }),
        );
        expect(parseArgs(["--return", id, "--json", "--apply"])).toEqual(
            accepted({ apply: true, json: true, return: id }),
        );
    });

    it("Return with another mode: --transition is a usage error", () => {
        const parsed = parseArgs(["--apply", "--return", id, "--transition", "linear:DOT-121"]);
        expect(parsed.ok).toBe(false);
    });

    it.each([
        [["--return", id], "--return requires --apply"],
        [["--return", id, "--json"], "--return requires --apply"],
        [["--apply", "--return"], "--return requires an attempt id <source>:<task>:<stage>:<n>"],
        [
            ["--apply", "--return", "DOT-121"],
            "--return DOT-121 must be an attempt id <source>:<task>:<stage>:<n>",
        ],
        [["--apply", "--return", id, "--return", id], "--return given more than once"],
        [
            ["--apply", "--return", id, "--force"],
            "--return can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--return", id, "--task", "linear:DOT-121"],
            "--return can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--return", id, "--discard", "beads:X-1"],
            "--return can only be combined with --apply and --json",
        ],
        [["--apply", "--return", id, "--reason", "x"], "--as, --reason and --link require --close"],
        [["--loop", "--apply", "--return", id], LOOP_ONLY],
        [["--apply", "--notices", "0", "--return", id], NOTICES_ALONE],
    ])("rejects %j", (argv, error) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error });
    });

    it.each([
        [["--apply", "--return", id, "--persist", id]],
        [["--apply", "--return", id, "--log", id]],
        [["--apply", "--return", id, "--publish", id]],
        [["--apply", "--return", id, "--qa-comment", id]],
        [["--apply", "--return", id, "--pull-request", "linear:DOT-121"]],
        [["--apply", "--return", id, "--answer", "a:b=HITL"]],
    ])("rejects return mode with another mode: %j", (argv) => {
        expect(parseArgs(argv).ok).toBe(false);
    });

    it("names return mode in the usage text", () => {
        expect(USAGE).toContain("/autonomous:run --apply --return <attempt-id> [--json]");
    });
});

describe("parseArgs task loop flags", () => {
    const TASK = { source: "linear", id: "DOT-120" } as const;
    const NO_LIMITS = "--grills and --parallel cannot be combined with --task";
    const STOP_ALONE = "--stop-loop can only be combined with --task";

    it("reads --loop with a task and the flags a task loop accepts", () => {
        expect(
            parseArgs([
                "--loop",
                "--apply",
                "--task",
                "linear:DOT-120",
                "--interval",
                "5",
                "--force",
                "--json",
            ]),
        ).toEqual(
            accepted({
                loop: true,
                apply: true,
                force: true,
                json: true,
                interval: 5,
                task: TASK,
            }),
        );
    });

    it("reads --loop with a task alone as a dry iteration", () => {
        expect(parseArgs(["--loop", "--task", "linear:DOT-120"])).toEqual(
            accepted({ loop: true, task: TASK }),
        );
    });

    it.each([
        [["--loop", "--task", "linear:DOT-120", "--parallel", "2"]],
        [["--loop", "--task", "linear:DOT-120", "--grills", "1"]],
        [["--restart-loop", "--task", "linear:DOT-120", "--parallel", "1"]],
        [["--restart-loop", "--task", "linear:DOT-120", "--grills", "0"]],
    ])("rejects a slot limit with a task in %j", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: NO_LIMITS });
    });

    it("keeps the loop requirement of the limits without a loop", () => {
        expect(parseArgs(["--task", "linear:DOT-120", "--parallel", "2"])).toEqual({
            ok: false,
            error: REQUIRE_LOOP,
        });
    });

    it.each([
        [["--loop", "--task", "linear:DOT-120", "--stage", "implement"]],
        [["--loop", "--stage", "implement", "--task", "linear:DOT-120", "--apply"]],
    ])("rejects --stage with --loop in %j", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: LOOP_ONLY });
    });

    it("rejects --stage with --restart-loop", () => {
        expect(
            parseArgs(["--restart-loop", "--task", "linear:DOT-120", "--stage", "implement"]),
        ).toEqual({
            ok: false,
            error: "--restart-loop can only be combined with --apply, --force, --json, --grills, --parallel, --interval, --session-manager and --task",
        });
    });

    it("rejects the other modes' flags with a task loop", () => {
        expect(parseArgs(["--loop", "--task", "linear:DOT-120", "--no-handoff"])).toEqual({
            ok: false,
            error: LOOP_ONLY,
        });
        expect(
            parseArgs(["--loop", "--task", "linear:DOT-120", "--apply", "--discard", "beads:X-1"]),
        ).toEqual({
            ok: false,
            error: "--task cannot be combined with --bootstrap-labels, --answer, --discard or --transition",
        });
    });

    it("reads --restart-loop with a task and the flags it accepts", () => {
        expect(parseArgs(["--restart-loop", "--task", "linear:DOT-120"])).toEqual(
            accepted({ restartLoop: true, task: TASK }),
        );
        expect(
            parseArgs([
                "--restart-loop",
                "--apply",
                "--force",
                "--json",
                "--interval",
                "5",
                "--task",
                "linear:DOT-120",
            ]),
        ).toEqual(
            accepted({
                restartLoop: true,
                apply: true,
                force: true,
                json: true,
                interval: 5,
                task: TASK,
            }),
        );
    });

    it("reads --stop-loop with a task", () => {
        expect(parseArgs(["--stop-loop", "--task", "linear:DOT-120"])).toEqual(
            accepted({ stopLoop: true, task: TASK }),
        );
    });

    it.each([
        [["--stop-loop", "--task", "linear:DOT-120", "--apply"]],
        [["--stop-loop", "--task", "linear:DOT-120", "--json"]],
        [["--stop-loop", "--task", "linear:DOT-120", "--stage", "implement"]],
        [["--stop-loop", "--task", "linear:DOT-120", "--loop"]],
    ])("rejects another flag with --stop-loop and a task in %j", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: STOP_ALONE });
    });

    it("reads --notices with a task", () => {
        expect(parseArgs(["--notices", "7", "--task", "linear:DOT-120"])).toEqual(
            accepted({ notices: 7, task: TASK }),
        );
    });

    it.each([
        [["--notices", "0", "--task", "linear:DOT-120", "--json"]],
        [["--notices", "0", "--task", "linear:DOT-120", "--apply"]],
        [["--notices", "0", "--task", "linear:DOT-120", "--loop"]],
        [["--notices", "0", "--task", "linear:DOT-120", "--stage", "implement"]],
        [["--notices", "0", "--task", "linear:DOT-120", "--force"]],
    ])("rejects another flag with --notices and a task in %j", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: NOTICES_ALONE });
    });

    it("reads --triage-questions with a task and --json", () => {
        expect(parseArgs(["--triage-questions", "--task", "linear:DOT-120", "--json"])).toEqual(
            accepted({ triageQuestions: true, task: TASK, json: true }),
        );
        expect(parseArgs(["--triage-questions", "--task", "linear:DOT-120"])).toEqual(
            accepted({ triageQuestions: true, task: TASK }),
        );
    });

    it("rejects --apply with --triage-questions and a task", () => {
        expect(parseArgs(["--triage-questions", "--task", "linear:DOT-120", "--apply"])).toEqual({
            ok: false,
            error: "--triage-questions can only be combined with --json and --task",
        });
    });

    it("keeps --task out of the update check", () => {
        expect(parseArgs(["--update-check", "--task", "linear:DOT-120"]).ok).toBe(false);
    });

    it("names the task loop's forms in the usage text", () => {
        expect(USAGE).toContain(
            "/autonomous:loop --task <source>:<id> [--apply] [--force] [--json] [--interval <minutes>]",
        );
        expect(USAGE).toContain("run.ts --notices <n> [--task <source>:<id>]");
        expect(USAGE).toContain("run.ts --stop-loop [--task <source>:<id>]");
        expect(USAGE).toContain("[--session-manager <rex|aoe>] [--task <source>:<id>]");
    });
});

describe("parseArgs --session-manager", () => {
    it.each([
        [[], {}],
        [["--apply"], { apply: true }],
        [["--task", "linear:DOT-120", "--apply"], { task: { source: "linear", id: "DOT-120" } }],
        [["--task", "linear:DOT-120", "--stage", "implement"], {}],
        [["--loop", "--apply", "--grills", "1"], { loop: true, grills: 1 }],
        [["--loop", "--task", "linear:DOT-120", "--interval", "5"], { loop: true }],
        [["--restart-loop", "--apply"], { restartLoop: true }],
        [["--restart-loop", "--task", "linear:DOT-120"], { restartLoop: true }],
    ])("accepts the flag with %j", (argv, expected) => {
        const parsed = parseArgs([...argv, "--session-manager", "aoe"]);
        expect(parsed.ok).toBe(true);
        expect(parsed).toMatchObject({ args: { ...expected, sessionManager: "aoe" } });
    });

    it("reads both managers and leaves the field absent without the flag", () => {
        expect(parseArgs(["--session-manager", "rex"])).toEqual(
            accepted({ sessionManager: "rex" }),
        );
        expect(parseArgs([])).toEqual(accepted({}));
        expect(parseArgs([])).not.toHaveProperty("args.sessionManager");
    });

    it.each([
        [["--session-manager", "tmux"]],
        [["--session-manager", "Rex"]],
        [["--session-manager"]],
        [["--session-manager", "--apply"]],
        [["--session-manager", "rex", "--session-manager", "aoe"]],
    ])("rejects %j", (argv) => {
        expect(parseArgs(argv)).toMatchObject({ ok: false });
    });

    it("names the managers in the unknown value error", () => {
        expect(parseArgs(["--session-manager", "tmux"])).toEqual({
            ok: false,
            error: "--session-manager tmux is not a session manager (rex, aoe)",
        });
    });

    it.each([
        [["--apply", "--discard", "linear:DOT-120:implement:1"]],
        [["--stop-loop"]],
        [["--update-check"]],
        [["--update-check", "--apply"]],
        [["--bootstrap-labels"]],
        [["--triage-questions"]],
        [["--notices", "0"]],
        [["--apply", "--answer", "a:b=HITL"]],
        [["--apply", "--transition", "linear:DOT-121"]],
        [["--apply", "--persist", "linear:DOT-121:grill-me:1"]],
        [["--apply", "--pull-request", "linear:DOT-121:grill-me:1"]],
        [["--apply", "--log", "linear:DOT-121:grill-me:1"]],
        [["--apply", "--publish", "linear:DOT-121:code-review:1"]],
        [["--apply", "--qa-comment", "linear:DOT-121:qa:1"]],
        [["--apply", "--return", "linear:DOT-121:proposal:1"]],
        [
            [
                "--apply",
                "--close",
                "linear:DOT-121:grill-me:1",
                "--as",
                "cancelled",
                "--reason",
                "stale",
            ],
        ],
    ])("rejects the flag with %j", (argv) => {
        expect(parseArgs([...argv, "--session-manager", "rex"])).toMatchObject({ ok: false });
        expect(parseArgs(["--session-manager", "rex", ...argv])).toMatchObject({ ok: false });
    });

    it("lists the flag on every usage line of a mode that accepts it", () => {
        const lines = USAGE.split("\n");
        const accepting = lines.filter(
            (line) =>
                /\/autonomous:(?:run|loop)/.test(line) &&
                !/--(?:bootstrap-labels|triage-questions|triage-push|answer|state-mapping|discard|transition|persist|pull-request|log|publish|qa-comment|return|close)/.test(
                    line,
                ),
        );
        expect(accepting).toHaveLength(4);
        for (const line of [...accepting, ...lines.filter((l) => l.includes("--restart-loop"))]) {
            expect(line).toContain("--session-manager <rex|aoe>");
        }
        expect(lines.filter((l) => l.includes("--update-check")).join(",")).not.toContain(
            "--session-manager",
        );
    });
});

describe("parseArgs --state-mapping", () => {
    const DOT = "state-mapping:linear:DOT:0123456789";

    it("reads repeated --state-mapping with --apply --json, splitting at the first =", () => {
        expect(
            parseArgs([
                "--apply",
                "--state-mapping",
                `${DOT}=implement=3 code-review=4`,
                "--state-mapping",
                "state-mapping:beads:beads:abcdef0123=none",
                "--json",
            ]),
        ).toEqual(
            accepted({
                apply: true,
                json: true,
                stateMappings: [
                    { id: DOT, answer: "implement=3 code-review=4" },
                    { id: "state-mapping:beads:beads:abcdef0123", answer: "none" },
                ],
            }),
        );
    });

    it.each([
        [["--state-mapping", `${DOT}=implement=3`], "--state-mapping requires --apply"],
        [["--json", "--state-mapping", `${DOT}=implement=3`], "--state-mapping requires --apply"],
        [
            ["--apply", "--force", "--state-mapping", `${DOT}=implement=3`],
            "--state-mapping can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--state-mapping", `${DOT}=implement=3`, "--answer", "a:b=HITL"],
            "--state-mapping can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--state-mapping", `${DOT}=implement=3`, "--task", "linear:DOT-1"],
            "--state-mapping can only be combined with --apply and --json",
        ],
        [
            [
                "--apply",
                "--state-mapping",
                `${DOT}=implement=3`,
                "--persist",
                "linear:DOT-1:implement:1",
            ],
            "--state-mapping can only be combined with --apply and --json",
        ],
        [
            ["--apply", "--bootstrap-labels", "--state-mapping", `${DOT}=implement=3`],
            "--bootstrap-labels can only be combined with --json",
        ],
        [
            ["--apply", "--loop", "--state-mapping", `${DOT}=implement=3`],
            "--state-mapping can only be combined with --apply and --json",
        ],
        [["--apply", "--state-mapping"], "--state-mapping requires <id>=<answer>"],
        [["--apply", "--state-mapping", "--json"], "--state-mapping requires <id>=<answer>"],
        [["--apply", "--state-mapping", DOT], "--state-mapping requires <id>=<answer>"],
        [["--apply", "--state-mapping", `${DOT}=`], "--state-mapping requires <id>=<answer>"],
        [["--apply", "--state-mapping", "=implement=3"], "--state-mapping requires <id>=<answer>"],
        [
            ["--apply", "--state-mapping", `${DOT}=implement=3`, "--state-mapping", `${DOT}=qa=1`],
            `--state-mapping given more than once for ${DOT}`,
        ],
    ])("Without apply, or with another flag: rejects %j", (argv, error) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error });
    });

    it("lists state mapping mode in the usage message", () => {
        expect(USAGE).toContain(
            "/autonomous:run --apply --state-mapping <id>=<answer> [--state-mapping <id>=<answer>]... [--json]",
        );
    });
});

describe("parseArgs --host-status", () => {
    const HOST_STATUS_ALONE = "--host-status cannot be combined with any other flag";

    it("reads --host-status alone", () => {
        expect(parseArgs(["--host-status"])).toEqual(accepted({ hostStatus: true }));
    });

    it.each([
        [["--host-status", "--json"]],
        [["--host-status", "--apply"]],
        [["--host-status", "--force"]],
        [["--host-status", "--loop"]],
        [["--host-status", "--parallel", "2"]],
        [["--host-status", "--session-manager", "rex"]],
        [["--host-status", "--update-check"]],
        [["--update-check", "--apply", "--host-status"]],
        [["--host-status", "--restart-loop"]],
        [["--host-status", "--stop-loop"]],
        [["--host-status", "--notices", "0"]],
        [["--host-status", "--triage-questions"]],
        [["--host-status", "--bootstrap-labels"]],
        [["--host-status", "--no-handoff"]],
        [["--host-status", "--task", "linear:DOT-120"]],
        [["--host-status", "--task", "linear:DOT-120", "--stage", "grill-me"]],
        [["--host-status", "--apply", "--answer", "a:b=HITL"]],
        [["--host-status", "--apply", "--discard", "beads:X-1"]],
        [["--host-status", "--apply", "--transition", "linear:DOT-121"]],
        [["--host-status", "--apply", "--persist", "linear:DOT-121:grill-me:1"]],
        [["--host-status", "--apply", "--close", "linear:DOT-121:qa:1"]],
    ])("rejects %j", (argv) => {
        expect(parseArgs(argv)).toEqual({ ok: false, error: HOST_STATUS_ALONE });
    });

    it("names the mode in the usage text", () => {
        expect(USAGE).toContain("run.ts --host-status");
    });
});

describe("parseArgs --host-request", () => {
    const REQUEST = '{"schema":"autonomous.host-request.v2","op":"status"}';
    const ALONE = "--host-request cannot be combined with any other flag";

    it.each([REQUEST, "/tmp/request.json"])("reads %s alone, as given", (value) => {
        expect(parseArgs(["--host-request", value])).toEqual(accepted({ hostRequest: value }));
    });

    it.each([[["--host-request"]], [["--host-request", ""]], [["--host-request", "--apply"]]])(
        "requires a value: %j",
        (argv) => {
            expect(parseArgs(argv)).toEqual({
                ok: false,
                error: "--host-request requires a JSON request or a path to one",
            });
        },
    );

    it("is given once", () => {
        expect(parseArgs(["--host-request", REQUEST, "--host-request", REQUEST])).toEqual({
            ok: false,
            error: "--host-request given more than once",
        });
    });

    it.each([
        [["--apply"]],
        [["--json"]],
        [["--force"]],
        [["--loop"]],
        [["--task", "linear:DOT-9"]],
        [["--session-manager", "rex"]],
        [["--apply", "--discard", "linear:DOT-9"]],
        [["--update-check"]],
    ])("Combined with another flag: rejects it with %j", (others) => {
        expect(parseArgs(["--host-request", REQUEST, ...others])).toEqual({
            ok: false,
            error: ALONE,
        });
    });

    it("cannot be combined with --host-status", () => {
        expect(parseArgs(["--host-request", REQUEST, "--host-status"]).ok).toBe(false);
    });

    it("names the mode in the usage text", () => {
        expect(USAGE).toContain("run.ts --host-request <json|path>");
    });
});
