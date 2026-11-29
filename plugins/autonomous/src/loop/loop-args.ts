// The flags a loop runs with, in one canonical order (spec autonomous-loop, "Recorded loop
// arguments", "Restart arguments"): what the loop records and what a restart starts it with.

import type { RunArgs } from "../args.ts";

export type LoopFlags = Pick<
    RunArgs,
    "apply" | "force" | "json" | "grills" | "parallel" | "interval"
>;

export function loopFlags(args: LoopFlags): string[] {
    const switches = [
        args.apply ? ["--apply"] : [],
        args.force ? ["--force"] : [],
        args.json ? ["--json"] : [],
    ];
    const valued = (
        [
            ["--grills", args.grills],
            ["--parallel", args.parallel],
            ["--interval", args.interval],
        ] as const
    ).flatMap(([flag, value]) => (value === undefined ? [] : [[flag, String(value)]]));
    return [...switches, ...valued].flat();
}
