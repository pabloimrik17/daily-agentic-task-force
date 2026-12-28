import type { Exec } from "../exec.ts";
import type { RunContext } from "../runner.ts";

// What an operation of a host request works with on the host that carries it out.
export interface AnsweringHost {
    ctx: RunContext; // of a run with --apply, no other flag and no step before it
    now: () => Date;
    copyDir: string; // the plugin directory of the copy that runs
    openspecIn: (directory: string) => Exec;
}
