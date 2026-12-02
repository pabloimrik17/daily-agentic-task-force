// What the run's report announces of a QA attempt (spec qa-stage, "A QA skip still closes the
// stage", "A partial QA skip" and "The missing-tool rule"): a skip because something is missing,
// the scenarios it skipped and those it could not run, each naming what is missing or what stopped
// it. A skip because the change reaches no end user misses nothing, so it is not announced.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { plural } from "../label-triage/render.ts";
import { QA_FILE } from "./receipt.ts";
import { parseQaRecord, type QaRecord, type QaScenario, type Verdict } from "./record.ts";

function skipLine({ skip }: QaRecord): string[] {
    return skip?.reason === "not-runnable-here" && skip.missing !== undefined
        ? [`QA skip: ${skip.missing}`]
        : [];
}

// One line for the scenarios of a verdict, naming each distinct thing once.
function verdictLine(
    scenarios: readonly QaScenario[],
    verdict: Verdict,
    lead: string,
    named: (scenario: QaScenario) => string | undefined,
): string[] {
    const matching = scenarios.filter((scenario) => scenario.verdict === verdict);
    if (matching.length === 0) {
        return [];
    }
    const names = [...new Set(matching.map(named))].filter((name) => name !== undefined);
    const of = `${lead} ${matching.length} of ${plural(scenarios.length, "scenario")}`;
    return [names.length === 0 ? of : `${of}: ${names.join(", ")}`];
}

// Null when the record announces nothing.
function qaAnnouncement(record: QaRecord): string | null {
    const { scenarios } = record;
    const lines = [
        ...skipLine(record),
        ...verdictLine(scenarios, "skipped", "QA skipped", ({ missing }) => missing),
        ...verdictLine(scenarios, "not run", "QA did not run", ({ reason }) => reason),
    ];
    return lines.length === 0 ? null : lines.join("; ");
}

// The announcement of the attempt's `qa.json`; an absent or invalid record announces nothing.
export async function readQaAnnouncement(dir: string): Promise<string | null> {
    const file = join(dir, QA_FILE);
    let text: string;
    try {
        text = await readFile(file, "utf8");
    } catch {
        return null;
    }
    const read = parseQaRecord(text, file);
    return read.ok ? qaAnnouncement(read.value) : null;
}
