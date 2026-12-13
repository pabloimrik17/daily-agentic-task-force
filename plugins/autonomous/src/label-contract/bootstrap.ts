// Label bootstrap (spec label-contract, "Label bootstrap"). Unlike the triage
// step, one failing source does not stop the others.

import type { AutonomousConfig, ContractLabel, Source } from "../config.ts";
import type { Tracker, TrackerLabel, Trackers } from "../label-triage/trackers/tracker.ts";
import type { HandoffQuestion } from "../runner.ts";
import { renderQuestionsLine, withQuestions } from "../state-mapping/question.ts";
import { type MappingEntry, type ReadScope, readMappings } from "../state-mapping/read.ts";
import { describeMapping } from "../state-mapping/scope.ts";
import { COLOURS, LABELS } from "./contract.ts";

interface BootstrapLabel {
    scope: string;
    label: ContractLabel;
    status: "created" | "recoloured" | "present" | "failed";
    colour: string | null;
    expected: string | null;
    note: string | null;
}

interface BootstrapSource {
    source: Source;
    applicable: boolean;
    evaluable: boolean;
    reason: string | null;
    labels: BootstrapLabel[];
}

export interface BootstrapReport {
    schema: "autonomous.bootstrap.v1";
    startedAt: string;
    outcome: "advance" | "not-evaluable";
    sources: BootstrapSource[];
    // Absent, like the sources, when the configuration failed to load.
    mappings?: MappingEntry[];
    mappingQuestions?: HandoffQuestion[];
    // Present only when the configuration failed to load, leaving no sources.
    config?: { path: string; error: string };
}

const SOURCES: readonly Source[] = ["beads", "github", "linear"];

const NOT_APPLICABLE = "Beads needs no label creation: labels exist by use";

export async function bootstrapLabels(
    trackers: Trackers,
    config: AutonomousConfig,
    startedAt: Date,
): Promise<BootstrapReport> {
    const sources: BootstrapSource[] = [];
    const read: ReadScope[] = [];
    for (const source of SOURCES) {
        if (config.sources[source].enabled) {
            const labels = await bootstrapSource(trackers[source]);
            const mappings = await readMappings(trackers[source], config);
            sources.push(withStateError(labels, mappings.error));
            read.push(...mappings.scopes);
        }
    }
    const { entries, questions } = withQuestions(read);
    const complete = sources.every(
        (entry) => entry.evaluable && entry.labels.every((label) => label.status !== "failed"),
    );
    return {
        schema: "autonomous.bootstrap.v1",
        startedAt: startedAt.toISOString(),
        outcome: complete ? "advance" : "not-evaluable",
        sources,
        mappings: entries,
        mappingQuestions: questions,
    };
}

// A scope whose states cannot be read makes its source not evaluable.
function withStateError(entry: BootstrapSource, error: string | null): BootstrapSource {
    if (error === null) {
        return entry;
    }
    const reason = entry.evaluable ? error : `${entry.reason ?? ""}; ${error}`;
    return { ...entry, evaluable: false, reason };
}

// With --json a configuration that fails to load still yields one document,
// as it does inside the run report.
export function unconfiguredBootstrap(
    path: string,
    error: string,
    startedAt: Date,
): BootstrapReport {
    return {
        schema: "autonomous.bootstrap.v1",
        startedAt: startedAt.toISOString(),
        outcome: "not-evaluable",
        sources: [],
        config: { path, error },
    };
}

async function bootstrapSource(tracker: Tracker): Promise<BootstrapSource> {
    const base = { source: tracker.source, applicable: true, evaluable: true, reason: null };
    if (!tracker.createsLabels) {
        return { ...base, applicable: false, reason: NOT_APPLICABLE, labels: [] };
    }
    if (tracker.labelScopes.length === 0) {
        return { ...base, labels: [] };
    }
    const listed = await tracker.listLabels();
    if (!listed.ok) {
        return { ...base, evaluable: false, reason: listed.error, labels: [] };
    }
    const labels: BootstrapLabel[] = [];
    for (const scope of tracker.labelScopes) {
        for (const label of LABELS) {
            labels.push(...(await bootstrapLabel(tracker, listed.value, scope, label)));
        }
    }
    return { ...base, labels };
}

async function bootstrapLabel(
    tracker: Tracker,
    listed: TrackerLabel[],
    scope: string,
    label: ContractLabel,
): Promise<BootstrapLabel[]> {
    const existing = findExisting(tracker, listed, scope, label);
    if (!existing) {
        const variant = findCaseVariant(tracker, listed, scope, label);
        return [variant ? caseVariant(scope, label, variant) : await create(tracker, scope, label)];
    }
    const stale = sameName(tracker, listed, scope, label).filter((entry) =>
        hasOtherColour(entry, label),
    );
    const existingIsStale = stale.some((entry) => entry === existing);
    const reported: BootstrapLabel[] = existingIsStale ? [] : [present(label, existing)];
    for (const entry of stale) {
        reported.push(await recolour(tracker, entry, label, entry.colour));
    }
    return reported;
}

// Every listed label the bootstrap looks at for one contract label: on Linear the
// workspace and every team, whose labels are separate objects; on GitHub only the
// repository in scope.
function sameName(
    tracker: Tracker,
    listed: TrackerLabel[],
    scope: string,
    label: ContractLabel,
): TrackerLabel[] {
    return listed.filter((entry) => entry.name === label && looksAt(tracker, entry, scope));
}

function looksAt(tracker: Tracker, entry: TrackerLabel, scope: string): boolean {
    return tracker.source === "linear" || entry.scope === scope;
}

// A label that differs from the contract label only in case, where the bootstrap looks.
// Creating the contract label beside it would duplicate it on Linear and fail on GitHub,
// whose label names are case-insensitive.
function findCaseVariant(
    tracker: Tracker,
    listed: TrackerLabel[],
    scope: string,
    label: ContractLabel,
): TrackerLabel | undefined {
    return listed.find(
        (entry) =>
            entry.name !== label &&
            entry.name.toLowerCase() === label.toLowerCase() &&
            looksAt(tracker, entry, scope),
    );
}

function caseVariant(scope: string, label: ContractLabel, variant: TrackerLabel): BootstrapLabel {
    const note = `a label ${variant.name} differs only in case: rename it to ${label} by hand`;
    return { scope, label, status: "failed", colour: null, expected: null, note };
}

function hasOtherColour(
    entry: TrackerLabel,
    label: ContractLabel,
): entry is TrackerLabel & { colour: string } {
    return entry.colour !== null && entry.colour.toLowerCase() !== COLOURS[label];
}

// On Linear a same-name label in any team already exists for the contract, and a
// workspace label beside it would be a duplicate; GitHub labels are per repository.
function findExisting(
    tracker: Tracker,
    listed: TrackerLabel[],
    scope: string,
    label: ContractLabel,
): TrackerLabel | undefined {
    const inScope = listed.find((entry) => entry.scope === scope && entry.name === label);
    if (inScope || tracker.source !== "linear") {
        return inScope;
    }
    return listed.find((entry) => entry.name === label);
}

function present(label: ContractLabel, existing: TrackerLabel): BootstrapLabel {
    return {
        scope: existing.scope,
        label,
        status: "present",
        colour: existing.colour,
        expected: null,
        note: null,
    };
}

async function recolour(
    tracker: Tracker,
    existing: TrackerLabel,
    label: ContractLabel,
    old: string,
): Promise<BootstrapLabel> {
    const colour = COLOURS[label];
    const result = await tracker.recolourLabel(existing, colour);
    const base = { scope: existing.scope, label, expected: null };
    if (!result.ok) {
        return { ...base, status: "failed", colour: null, note: result.error };
    }
    return { ...base, status: "recoloured", colour, note: `was ${old}` };
}

async function create(
    tracker: Tracker,
    scope: string,
    label: ContractLabel,
): Promise<BootstrapLabel> {
    const colour = COLOURS[label];
    const result = await tracker.createLabel(scope, label, colour);
    if (!result.ok) {
        return { scope, label, status: "failed", colour: null, expected: null, note: result.error };
    }
    return { scope, label, status: "created", colour, expected: null, note: null };
}

export function renderBootstrapJson(report: BootstrapReport): string {
    return JSON.stringify(report, null, 2);
}

export function renderBootstrapText(report: BootstrapReport): string {
    const header = `label bootstrap — started ${report.startedAt}\noutcome: ${report.outcome}`;
    return [
        header,
        ...report.sources.flatMap(renderSource),
        ...(report.mappings ?? []).flatMap(renderMapping),
        ...renderQuestionsLine(report.mappingQuestions ?? []),
    ].join("\n");
}

// Not evaluable first: Beads creates no labels, yet its statuses can fail to read.
function renderSource(entry: BootstrapSource): string[] {
    const prefix = `  ${entry.source.padEnd(10)}`;
    if (!entry.evaluable) {
        return [`${prefix}not evaluable — ${entry.reason ?? ""}`];
    }
    if (!entry.applicable) {
        return [`${prefix}not applicable — ${entry.reason ?? ""}`];
    }
    const scopes = [...new Set(entry.labels.map((label) => label.scope))];
    if (scopes.length === 0) {
        return [`${prefix}no label scopes to bootstrap`];
    }
    return scopes.map((scope) => {
        const labels = entry.labels.filter((label) => label.scope === scope);
        return `${prefix}${scope}: ${renderScope(labels)}`;
    });
}

function renderScope(labels: BootstrapLabel[]): string {
    const statuses: readonly BootstrapLabel["status"][] = [
        "created",
        "recoloured",
        "present",
        "failed",
    ];
    return statuses
        .map((status) => {
            const items = labels.filter((label) => label.status === status).map(renderItem);
            return items.length === 0 ? null : `${status} ${items.join(", ")}`;
        })
        .filter((group) => group !== null)
        .join("; ");
}

function renderItem(label: BootstrapLabel): string {
    if (label.status === "failed" || label.status === "recoloured") {
        return `${label.label} (${label.note ?? ""})`;
    }
    return label.label;
}

function renderMapping(entry: MappingEntry): string[] {
    const offered = entry.offered.length === 0 ? "no state" : entry.offered.join(", ");
    const lines = [`  ${entry.name}: offers ${offered}; ${renderSaved(entry)}`];
    return entry.warning === null ? lines : [...lines, `  warning: ${entry.warning}`];
}

function renderSaved(entry: MappingEntry): string {
    if (entry.saved !== null) {
        return describeMapping(entry.saved);
    }
    if (entry.offered.length === 0) {
        return "no mapping, not asked: no state to offer";
    }
    return entry.question === null
        ? "no mapping, asked at a later bootstrap"
        : `no mapping, asked as ${entry.question}`;
}
