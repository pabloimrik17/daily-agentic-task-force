import { execFileSync } from "node:child_process";

import { describe, expect, it } from "vitest";

import { CONFIG_SCHEMA, parseConfig, shippedAdvice } from "../config.ts";
import type { Exec, ExecResult } from "../exec.ts";
import { workTask } from "../select/test-fixtures.ts";
import { adviseSession } from "./advice.ts";
import { aoeManager } from "./aoe.ts";

const INSTRUCTION = "Read the prompt and follow it.";

function recordingExec(): Exec & { calls: string[][] } {
    const calls: string[][] = [];
    const exec = async (args: string[]): Promise<ExecResult> => {
        calls.push(args);
        if (args[0] === "add") {
            return Promise.resolve({ ok: true, stdout: "  ID:      336c83018fca4d13\n" });
        }
        if (args[0] === "group") {
            return Promise.resolve({ ok: true, stdout: "[]" });
        }
        return Promise.resolve({
            ok: true,
            stdout: JSON.stringify({ id: "336c83018fca4d13", status: "idle" }),
        });
    };
    return Object.assign(exec, { calls });
}

function configured(model: string) {
    const advice = shippedAdvice();
    const stages = {
        ...advice.stages,
        implement: { ...advice.stages.implement, model, pin: true },
    };
    return parseConfig({
        schema: CONFIG_SCHEMA,
        sources: {
            linear: { enabled: true, scope: "personal", aliases: {} },
            beads: { enabled: false, directory: "/path/to/repo", aliases: {} },
            github: { enabled: false, repos: [], scope: "personal" },
        },
        judgement: {
            model: "claude-sonnet-5",
            effort: "medium",
            threshold: 0.95,
            cap: 25,
            batch: 20,
        },
        selection: { model: "sonnet", effort: "high" },
        advice: { ...advice, stages },
    });
}

describe("a configured stage model through the AoE adapter", () => {
    it("reaches the session as the same arguments that the attempt records", async () => {
        const model = "my model";
        const parsed = configured(model);
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) {
            return;
        }
        const { agentArgs } = await adviseSession({
            stage: "implement",
            task: workTask("linear", "DOT-1", ["personal", "implement"], {}),
            config: parsed.value.advice,
            inputs: { tasks: null, diff: null, errors: [] },
            exec: async () => Promise.reject(new Error("never called when pinned")),
        });
        expect(agentArgs).toEqual(["--model", model, "--effort", "high"]);

        const exec = recordingExec();
        await aoeManager(exec, null).create({
            path: "/repo",
            title: "t",
            project: "repo",
            attempt: "1",
            tool: "claude",
            binary: null,
            args: agentArgs,
            instruction: INSTRUCTION,
        });
        const extra = exec.calls.find((call) => call[0] === "add")?.at(-1) ?? "";
        const words = execFileSync("sh", ["-c", String.raw`printf '%s\n' ${extra}`], {
            encoding: "utf8",
        })
            .split("\n")
            .slice(0, -1);

        expect(words).toEqual([...agentArgs, INSTRUCTION]);
    });
});
