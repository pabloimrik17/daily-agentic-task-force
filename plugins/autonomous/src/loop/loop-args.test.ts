import { describe, expect, it } from "vitest";

import { loopFlags } from "./loop-args.ts";

describe("loopFlags", () => {
    it("records the switches, then the valued flags, in one order", () => {
        expect(
            loopFlags({
                apply: true,
                force: true,
                json: true,
                grills: 1,
                parallel: 2,
                interval: 5,
            }),
        ).toEqual([
            "--apply",
            "--force",
            "--json",
            "--grills",
            "1",
            "--parallel",
            "2",
            "--interval",
            "5",
        ]);
    });

    it("records nothing for a loop started with no flag", () => {
        expect(
            loopFlags({
                apply: false,
                force: false,
                json: false,
                grills: undefined,
                parallel: undefined,
                interval: undefined,
            }),
        ).toEqual([]);
    });

    it("records exactly what it records today for a loop started without --task", () => {
        const flags = {
            apply: true,
            force: false,
            json: true,
            grills: 0,
            parallel: undefined,
            interval: 30,
        };
        expect(loopFlags({ ...flags, task: undefined })).toEqual(loopFlags(flags));
        expect(loopFlags(flags)).toEqual([
            "--apply",
            "--json",
            "--grills",
            "0",
            "--interval",
            "30",
        ]);
    });

    it("records --task right after --json and before the valued flags", () => {
        expect(
            loopFlags({
                apply: true,
                force: true,
                json: true,
                grills: undefined,
                parallel: undefined,
                interval: 5,
                task: { source: "linear", id: "DOT-120" },
            }),
        ).toEqual(["--apply", "--force", "--json", "--task", "linear:DOT-120", "--interval", "5"]);
    });

    it("records --task alone for a dry task loop", () => {
        expect(
            loopFlags({
                apply: false,
                force: false,
                json: false,
                grills: undefined,
                parallel: undefined,
                interval: undefined,
                task: { source: "github", id: "org/repo#12" },
            }),
        ).toEqual(["--task", "github:org/repo#12"]);
    });

    it("records --session-manager after the existing valued flags", () => {
        expect(
            loopFlags({
                apply: true,
                force: false,
                json: false,
                grills: 1,
                parallel: undefined,
                interval: 5,
                sessionManager: "aoe",
            }),
        ).toEqual(["--apply", "--grills", "1", "--interval", "5", "--session-manager", "aoe"]);
    });

    it("records --session-manager of a task loop after --task", () => {
        expect(
            loopFlags({
                apply: true,
                force: false,
                json: false,
                grills: undefined,
                parallel: undefined,
                interval: undefined,
                sessionManager: "aoe",
                task: { source: "linear", id: "DOT-120" },
            }),
        ).toEqual(["--apply", "--task", "linear:DOT-120", "--session-manager", "aoe"]);
    });
});
