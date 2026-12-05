// The flags a loop runs with, in one canonical order (spec autonomous-loop, "Recorded loop
// arguments", "Restart arguments"): what the loop records and what a restart starts it with.
// A task loop's --task follows the switches, so its restart keeps its task (design D8 of add-task-loop).

import type { RunArgs } from "../args.ts";

export type LoopFlags = Pick<
    RunArgs,
    "apply" | "force" | "json" | "grills" | "parallel" | "interval" | "sessionManager"
> & { task?: RunArgs["task"] }; // a task loop's (design D8 of add-task-loop)

export function loopFlags(args: LoopFlags): string[] {
    const switches = [
        args.apply ? ["--apply"] : [],
        args.force ? ["--force"] : [],
        args.json ? ["--json"] : [],
        args.task === undefined ? [] : ["--task", `${args.task.source}:${args.task.id}`],
    ];
    const valued = (
        [
            ["--grills", args.grills],
            ["--parallel", args.parallel],
            ["--interval", args.interval],
            ["--session-manager", args.sessionManager],
        ] as const
    ).flatMap(([flag, value]) => (value === undefined ? [] : [[flag, String(value)]]));
    return [...switches, ...valued].flat();
}
