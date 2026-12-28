// Browser steps (design D5, D10): print a collector's or an action's
// JavaScript, bound to this run's id, for Claude to pass to `javascript_tool`
// unchanged. The capture hook keeps the result only when it carries that id.

import { actionSource, collectorSource, type SourceResult } from "../browser/index.ts";
import { openRun } from "./shared.ts";
import { UsageError, type Step, type StepOutput, type StepTable } from "./types.ts";
import { rowMenuRefusal } from "./watchlist.ts";

const HOW =
    "Pass this source to `javascript_tool` unchanged, on its own, never inside `browser_batch`.";

function printed(result: SourceResult): StepOutput {
    if (!result.ok) {
        throw new UsageError(result.error);
    }
    return {
        markdown: ["```js", result.source, "```", "", HOW].join("\n"),
        directive: { kind: "done" },
    };
}

// eslint-disable-next-line @typescript-eslint/require-await -- a Step is async; this one only does synchronous work
const collector: Step = async (ctx, args) => {
    const [name] = args;
    if (name === undefined || args.length !== 1) {
        throw new UsageError("collector takes one collector name");
    }
    const opened = openRun(ctx);
    return opened.ok ? printed(collectorSource(name, opened.scope.run.runId)) : opened.output;
};

// eslint-disable-next-line @typescript-eslint/require-await -- a Step is async; this one only does synchronous work
const action: Step = async (ctx, args) => {
    const [name, ...rest] = args;
    if (name === undefined) {
        throw new UsageError("action takes an action name and its arguments");
    }
    const opened = openRun(ctx);
    if (!opened.ok) {
        return opened.output;
    }
    const source = actionSource(name, opened.scope.run.runId, rest);
    // A malformed row stays a usage error; a well-formed one must be the planned removal's.
    const refused =
        source.ok && name === "watchlist-row-menu" ? rowMenuRefusal(opened.scope, rest) : null;
    return refused ?? printed(source);
};

export const browserSteps: StepTable = {
    collector: { step: collector },
    action: { step: action },
};
