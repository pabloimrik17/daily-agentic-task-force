// The body of the QA comment, written by code from the record (spec qa-evidence, "The head of the QA
// comment", "Each scenario shows its steps, verdict and evidence", "Before and after side by side",
// "A mock QA wrote is declared", "Pre-existing findings are marked", "Flaky scenarios are marked", "A QA skip publishes a short
// comment" and "A partial QA skip says what was left out"; design D6). Evidence is referenced by
// its path relative to the attempt's directory: `gh pr comment --attach` rewrites each reference to
// the uploaded asset, so the layout is the mode's, never the session's. Every reference is a
// Markdown image, never HTML: gh rewrites only Markdown image and link nodes, so an `<img>` or an
// image inside an HTML table would keep its local path.

import { renderQaMarker } from "./marker.ts";
import {
    type FileEvidence,
    type QaEvidence,
    type QaMock,
    type QaRecord,
    type QaReplays,
    type QaScenario,
    type QaSkip,
    sameCommit,
    type SkipReason,
    type Verdict,
} from "./record.ts";

export interface QaCommentInput {
    record: QaRecord;
    attempt: string;
    digest: string; // of the exact qa.json bytes
    emoji: string; // the stage's
    stage?: string; // a `wrap-up` attempt's record is a replay, whose head says what it replays
}

// A file the body references, which the mode attaches in the one command that posts the comment.
export interface QaAttachment {
    path: string;
    scenario: string;
    kind: FileEvidence["kind"];
}

const VERDICT_LABELS: Readonly<Record<Verdict, string>> = {
    passed: "✅ passed",
    flaky: "🎲 flaky",
    failed: "❌ failed",
    "pre-existing": "⚠️ pre-existing",
    skipped: "⏭️ skipped",
    "not run": "➖ not run",
};

// Flaky, pre-existing and skipped are counted apart from the passed, the failed and the not run.
const COUNT_ORDER: readonly Verdict[] = [
    "passed",
    "flaky",
    "failed",
    "pre-existing",
    "skipped",
    "not run",
];

const SKIP_REASON_TEXT: Readonly<Record<SkipReason, string>> = {
    "no-end-user": "The change cannot reach its end user.",
    "not-runnable-here": "What the change reaches cannot be run on this machine.",
};

const SEPARATOR = " · ";

function isFile(evidence: QaEvidence): evidence is FileEvidence {
    return evidence.kind === "image" || evidence.kind === "gif" || evidence.kind === "video";
}

function isPicture(evidence: QaEvidence): evidence is FileEvidence {
    return evidence.kind === "image" || evidence.kind === "gif";
}

// The files the body expects attached, in the order of the record, each once.
export function qaAttachments(record: QaRecord): QaAttachment[] {
    const seen = new Set<string>();
    const found: QaAttachment[] = [];
    for (const scenario of record.scenarios) {
        for (const evidence of scenario.evidence.filter(isFile)) {
            if (!seen.has(evidence.path)) {
                seen.add(evidence.path);
                found.push({ path: evidence.path, scenario: scenario.id, kind: evidence.kind });
            }
        }
    }
    return found;
}

function short(commit: string): string {
    return commit.slice(0, 7);
}

function code(text: string): string {
    return `\`${text}\``;
}

// An image's alt text: one line, with the backslash, the brackets that would end its label, the
// pipe that would end a table cell and the angle brackets of markup escaped.
function altText(text: string): string {
    return text
        .replace(/\s+/gu, " ")
        .trim()
        .replace(/[\\[\]|<>]/gu, (mark) => `\\${mark}`);
}

// The destination gh reads as the path it attaches: bare, or in angle brackets when the path holds
// whitespace, which ends a bare one, or a parenthesis or an angle bracket, which can unbalance it.
export function destinationOf(path: string): string {
    return /[\s()<>]/u.test(path) ? `<${path.replace(/[\\<>]/gu, (mark) => `\\${mark}`)}>` : path;
}

function image(alt: string, path: string): string {
    return `![${alt}](${destinationOf(path)})`;
}

function cell(text: string): string {
    return text.replace(/\s+/gu, " ").replace(/\|/gu, "\\|");
}

function attemptNumber(attempt: string): string {
    return /:(\d+)$/u.exec(attempt)?.[1] ?? attempt;
}

// A scenario ran on the base when it declares so (spec "A scenario's captures match the commits
// it ran on"); a pre-existing one always does.
function ranOnBase(record: QaRecord): boolean {
    return record.scenarios.some((scenario) =>
        scenario.ranOn.some((commit) => sameCommit(commit, record.base)),
    );
}

function counts(scenarios: readonly QaScenario[]): string {
    return COUNT_ORDER.flatMap((verdict) => {
        const n = scenarios.filter((scenario) => scenario.verdict === verdict).length;
        return n === 0 ? [] : [`${n} ${verdict}`];
    }).join(SEPARATOR);
}

// Spec "A replay shows what changed since the QA": what the replay replays, when this is one.
function replayOf({ record, stage }: QaCommentInput): QaReplays | undefined {
    return stage === "wrap-up" ? record.replays : undefined;
}

function title({ record, attempt, emoji }: QaCommentInput, replay?: QaReplays): string {
    const kind =
        replay === undefined
            ? `QA${record.skip === undefined ? "" : " skip"}`
            : "wrap-up QA replay";
    return `### ${emoji} ${kind}${SEPARATOR}attempt ${attemptNumber(attempt)}`;
}

function head(input: QaCommentInput): string[] {
    const { record } = input;
    const replay = replayOf(input);
    const base = ranOnBase(record) ? [`base ${code(short(record.base))}`] : [];
    const tested = [
        `${replay === undefined ? "Commit tested" : "Replay ran on"} ${code(short(record.commit))}`,
        ...base,
    ];
    return [
        title(input, replay),
        "",
        tested.join(SEPARATOR),
        ...(replay === undefined
            ? []
            : [
                  "",
                  `Replays [the QA comment](${replay.comment}), which tested ${code(short(replay.commit))}`,
              ]),
        ...(record.skip === undefined ? ["", counts(record.scenarios)] : []),
    ];
}

// The later commits that changed a replayed scenario's behaviour, in its row and its part.
function changedIn({ changedBy = [] }: QaScenario): string {
    return changedBy.length === 0
        ? ""
        : `changed in ${changedBy.map((commit) => code(short(commit))).join(", ")}`;
}

function anchorOf(scenario: QaScenario): string {
    return `qa-${scenario.id}`;
}

// The first image or GIF, never a video, which plays only alone in its paragraph. A Markdown image
// takes no width, so the thumbnail shows at the size GitHub gives it.
function thumbnail(scenario: QaScenario): string {
    const picture = scenario.evidence.find(isPicture);
    if (picture !== undefined) {
        return image(altText(`${scenario.title}: ${picture.caption}`), picture.path);
    }
    return scenario.evidence.length === 0 ? "none" : `[evidence](#${anchorOf(scenario)})`;
}

function rowChange(scenario: QaScenario): string {
    const changed = changedIn(scenario);
    return changed === "" ? "" : `${SEPARATOR}${changed}`;
}

function table(scenarios: readonly QaScenario[]): string[] {
    return [
        "| Scenario | Verdict | Evidence |",
        "| --- | --- | --- |",
        ...scenarios.map(
            (scenario) =>
                `| ${cell(scenario.title)}${rowChange(scenario)} | ${VERDICT_LABELS[scenario.verdict]} | ${thumbnail(scenario)} |`,
        ),
    ];
}

function mockLine(mock: QaMock): string {
    if (!mock.writtenByQa) {
        return `Ran against the repository's mock ${code(mock.name)}.`;
    }
    const followUp =
        mock.followUp === undefined
            ? ""
            : ` Proposed follow-up task for a real one: ${mock.followUp}`;
    return `⚠️ ${mock.name} was a mock QA wrote and is not committed.${followUp}`;
}

// What a flaky scenario's repeats showed: every one of them passed.
function flakyLines({ repeats }: QaScenario): string[] {
    if (repeats === undefined) {
        return [];
    }
    const passed = repeats.runs - repeats.failed;
    return [
        `Flaky: a run failed, then ${passed} of ${repeats.runs} ${repeats.runs === 1 ? "repeat" : "repeats"} by another teammate passed, so its finding is refuted and it is not counted among the failed scenarios. The capture of the failing run is kept below.`,
    ];
}

function findingLines(scenario: QaScenario, record: QaRecord): string[] {
    const finding = scenario.finding;
    const lines: string[] = flakyLines(scenario);
    if (scenario.verdict === "pre-existing") {
        lines.push(
            `Pre-existing: it fails the same way on the base (${code(short(record.base))}), so it is not counted among the failed scenarios of this change.`,
        );
    }
    if (finding?.followUp !== undefined) {
        lines.push(`Proposed follow-up task: ${finding.followUp}`);
    }
    if (finding?.thread !== undefined) {
        lines.push(`Finding thread: ${finding.thread}`);
    }
    if (finding?.fix !== undefined) {
        lines.push(`Fixed in ${code(short(finding.fix))}.`);
    }
    return lines;
}

function noteLines(scenario: QaScenario, record: QaRecord): string[] {
    return [
        ...(scenario.reason === undefined ? [] : [`Reason: ${scenario.reason}`]),
        ...(scenario.missing === undefined ? [] : [`Missing: ${scenario.missing}`]),
        ...scenario.mocks.map(mockLine),
        ...findingLines(scenario, record),
    ];
}

const FAILING_RUN = "failing run";

function label(evidence: QaEvidence): string {
    const parts = [
        ...(evidence.failing === true ? [`**${FAILING_RUN}**`] : []),
        ...(evidence.role === undefined ? [] : [`**${evidence.role}**`]),
        ...(evidence.commit === undefined ? [] : [code(short(evidence.commit))]),
    ];
    return parts.length === 0 ? "" : `${parts.join(SEPARATOR)}: `;
}

function altOf(scenario: QaScenario, evidence: FileEvidence): string {
    const where = [
        evidence.failing === true ? FAILING_RUN : undefined,
        evidence.role,
        evidence.commit === undefined ? undefined : short(evidence.commit),
    ];
    const marks = where.filter((part) => part !== undefined).join(", ");
    return altText(`${scenario.title}${marks === "" ? "" : ` (${marks})`}: ${evidence.caption}`);
}

// The longest run of backticks of the text, so that the fence around it holds.
function fenceOf(text: string): string {
    const longest = Math.max(0, ...(text.match(/`+/gu) ?? []).map((run) => run.length));
    return "`".repeat(Math.max(3, longest + 1));
}

function textBlock(evidence: QaEvidence & { kind: "text" }): string[] {
    const fence = fenceOf(evidence.text);
    return [
        `${label(evidence)}${evidence.caption}`,
        "",
        fence,
        evidence.text.trimEnd(),
        fence,
        "",
        `Shown as text because no image of it could be made: ${code(evidence.missingTool)} was missing.`,
    ];
}

function evidenceBlock(scenario: QaScenario, evidence: QaEvidence): string[] {
    if (evidence.kind === "withheld") {
        return [
            `> Withheld ${label(evidence)}${evidence.caption}`,
            ">",
            `> It showed: ${evidence.description}`,
            ">",
            `> Not shown because: ${evidence.reason}`,
        ];
    }
    if (evidence.kind === "text") {
        return textBlock(evidence);
    }
    // Alone in its paragraph, so gh turns a video into the bare asset URL, which GitHub plays.
    return [
        `${label(evidence)}${evidence.caption}`,
        "",
        image(altOf(scenario, evidence), evidence.path),
    ];
}

function headerCell(evidence: FileEvidence): string {
    const failing = evidence.failing === true ? `${FAILING_RUN}${SEPARATOR}` : "";
    return cell(
        `${failing}${evidence.role}${SEPARATOR}${code(short(evidence.commit ?? ""))}: ${evidence.caption}`,
    );
}

// The two captures of one scenario side by side, in one row of a pipe table: before, then after,
// each headed by its role, its commit and its caption. gh reads the row as a paragraph and rewrites
// its images; it would rewrite none inside an HTML table.
function sideBySide(scenario: QaScenario, before: FileEvidence, after: FileEvidence): string[] {
    return [
        `| ${headerCell(before)} | ${headerCell(after)} |`,
        "| --- | --- |",
        `| ${image(altOf(scenario, before), before.path)} | ${image(altOf(scenario, after), after.path)} |`,
    ];
}

function evidenceBlocks(scenario: QaScenario): string[][] {
    const pictures = scenario.evidence.filter(isPicture);
    const befores = pictures.filter(({ role }) => role === "before");
    const afters = pictures.filter(({ role }) => role === "after");
    const pairs = befores
        .slice(0, afters.length)
        .map((before, index): [FileEvidence, FileEvidence] => [
            before,
            afters[index] as FileEvidence,
        ]);
    const paired = new Set<QaEvidence>(pairs.flat());
    return [
        ...pairs.map(([before, after]) => sideBySide(scenario, before, after)),
        ...scenario.evidence
            .filter((evidence) => !paired.has(evidence))
            .map((evidence) => evidenceBlock(scenario, evidence)),
    ];
}

function partChange(scenario: QaScenario): string[] {
    const changed = changedIn(scenario);
    return changed === "" ? [] : ["", `Behaviour ${changed} since the QA.`];
}

function scenarioPart(scenario: QaScenario, record: QaRecord): string {
    const notes = noteLines(scenario, record);
    const lines = [
        `<a name="${anchorOf(scenario)}"></a>`,
        "",
        `#### ${scenario.title}${SEPARATOR}${VERDICT_LABELS[scenario.verdict]}`,
        "",
        `Source: ${scenario.source}`,
        ...partChange(scenario),
        "",
        "Steps:",
        ...scenario.steps.map((step, index) => `${index + 1}. ${step}`),
        "",
        `Expected result: ${scenario.expected}`,
        ...(notes.length === 0 ? [] : ["", ...notes.flatMap((note) => [note, ""]).slice(0, -1)]),
        ...evidenceBlocks(scenario).flatMap((block) => ["", ...block]),
    ];
    return lines.join("\n");
}

function sections(record: QaRecord): string[] {
    const ran = record.scenarios.filter(({ verdict }) => verdict !== "skipped");
    const left = record.scenarios.filter(({ verdict }) => verdict === "skipped");
    const part = (scenario: QaScenario) => scenarioPart(scenario, record);
    return [
        ...(ran.length === 0 ? [] : ["### Scenarios", ...ran.map(part)]),
        ...(left.length === 0 ? [] : ["### Skipped scenarios", ...left.map(part)]),
    ];
}

function skipBody(skip: QaSkip): string[] {
    return [
        `Reason: ${SKIP_REASON_TEXT[skip.reason]}`,
        ...(skip.justification.length === 0
            ? []
            : [
                  "",
                  "Justification:",
                  ...skip.justification.map(({ file, why }) => `- ${code(file)}: ${why}`),
              ]),
        ...(skip.missing === undefined ? [] : ["", `Missing: ${skip.missing}`]),
    ];
}

export function qaCommentBody(input: QaCommentInput): string {
    const { record, attempt, digest } = input;
    const marker = renderQaMarker({ attempt, digest });
    if (record.skip !== undefined) {
        return [marker, ...head(input), "", ...skipBody(record.skip)].join("\n");
    }
    return [
        marker,
        ...head(input),
        "",
        ...table(record.scenarios),
        ...sections(record).flatMap((part) => ["", part]),
    ].join("\n");
}
