import { rmSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { config } from "../label-triage/test-fixtures.ts";
import { renderMarker } from "../publish/markers.ts";
import type { Review, ReviewThread, ThreadComment } from "../pull-request/port.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import {
    ALL_PASSED,
    CONFIG,
    comment,
    externalReply,
    review,
    run,
    thread,
    wrapUpReply,
} from "../review-bots/test-fixtures.ts";
import { BRANCH, stateWithWorkspace } from "../transition/test-fixtures.ts";
import { selectCandidates } from "./candidates.ts";
import { fakePullRequests, type PullRequestFacts, workTask } from "./test-fixtures.ts";
import type { WorkTask } from "./types.ts";
import { reviewBotsCheck, wrapUpCheck } from "./wait.ts";

const failureOf = () => Promise.resolve(null);

const TASK = workTask("linear", "DOT-7", ["personal", "AFK", "wrap-up"]);
const ATTEMPT = "linear:DOT-7:wrap-up:";

const asked = (round: number, finding: string) =>
    renderMarker({ kind: "decision", attempt: `${ATTEMPT}${round}`, finding });

const answeredBy = (round: number, finding: string) =>
    renderMarker({ kind: "resolution", attempt: `${ATTEMPT}${round}`, finding, state: "answered" });

// The runner posts with the person's own account, so its comment has a trusted author.
const runner = (body: string): ThreadComment => comment("octocat", body, undefined, "OWNER");

const question = (round: number, finding: string): ThreadComment =>
    runner(`Fix it or defer it? Reply \`fix\` or \`defer\`.\n${asked(round, finding)}`);

const decision = (finding: string, ...replies: ThreadComment[]): ReviewThread =>
    thread([question(1, finding), ...replies]);

const reply = (association: string | undefined, author = "octocat", body = "fix"): ThreadComment =>
    comment(author, body, undefined, association);

describe("selectCandidates: waiting for your replies in decision threads", () => {
    const kept: string[] = [];

    afterEach(() => {
        for (const directory of kept.splice(0)) {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    async function evaluate(
        facts: PullRequestFacts,
        overrides: Partial<Parameters<typeof selectCandidates>[1]> = {},
        tasks: WorkTask[] = [TASK],
    ) {
        const made = await stateWithWorkspace({ source: TASK.source, id: TASK.id });
        kept.push(made.state, made.workspace);
        const calls: string[] = [];
        const result = await selectCandidates(tasks, {
            config: config(),
            details: (listed) => Promise.resolve({ ok: true, value: [...listed] }),
            stage: "wrap-up",
            wrapUp: wrapUpCheck({
                bots: CONFIG.bots,
                state: made.state,
                failureOf,
                pullRequests: fakePullRequests(calls, { checkRuns: ALL_PASSED, ...facts }),
            }),
            ...overrides,
        });
        return { result, calls };
    }

    const excludedAs = (detail: string) => ({
        ok: true,
        value: {
            candidates: [],
            excluded: [{ id: "DOT-7", reason: "waiting-for-replies", detail, stuck: false }],
        },
    });

    const kept_ = { ok: true, value: { candidates: [{ stage: "wrap-up" }], excluded: [] } };

    it("Decision threads without a reply: excludes the task with the count, not stuck, holding no slot", async () => {
        const threads = [decision("f1"), decision("f2")];
        const { result } = await evaluate(
            { threads },
            { full: { grill: false, work: true, merge: false } },
        );

        expect(result).toMatchObject(excludedAs("waiting for your replies in 2 decision threads"));
    });

    it("counts one decision thread in the singular", async () => {
        const { result } = await evaluate({ threads: [decision("f1")] });

        expect(result).toMatchObject(excludedAs("waiting for your replies in 1 decision thread"));
    });

    it.each(["OWNER", "MEMBER", "COLLABORATOR"])(
        "Reply from a trusted person: a %s's comment is a reply",
        async (association) => {
            const threads = [
                decision("f1", reply(association)),
                decision("f2", reply(association)),
            ];
            const { result } = await evaluate({ threads });

            expect(result).toMatchObject(kept_);
        },
    );

    it("Comment of the runner: its marked comment is no reply, though posted with the person's account", async () => {
        const threads = [decision("f1", runner(`Noted.\n${answeredBy(1, "f1")}`))];
        const { result } = await evaluate({ threads });

        expect(result).toMatchObject(excludedAs("waiting for your replies in 1 decision thread"));
    });

    it.each([
        ["CodeRabbit", reply("NONE", "coderabbitai[bot]")],
        ["CodeRabbit with an owner's association", reply("OWNER", "coderabbitai")],
        ["a contributor", reply("CONTRIBUTOR", "mallory")],
        ["a stranger", reply("NONE", "mallory")],
        ["an author with no association", reply(undefined, "mallory")],
    ])(
        "Comment of a review bot or of an untrusted author: %s is no reply",
        async (_name, other) => {
            const { result } = await evaluate({ threads: [decision("f1", other)] });

            expect(result).toMatchObject(
                excludedAs("waiting for your replies in 1 decision thread"),
            );
        },
    );

    it("Reply that starts with no option's word: counts as a reply", async () => {
        const { result } = await evaluate({
            threads: [decision("f1", reply("OWNER", "octocat", "what do you mean?"))],
        });

        expect(result).toMatchObject(kept_);
    });

    it("Supplied task: is not excluded, as no wait check is given", async () => {
        const { result, calls } = await evaluate(
            { threads: [decision("f1")] },
            { wrapUp: undefined },
        );

        expect(result).toMatchObject(kept_);
        expect(calls).toEqual([]);
    });

    it("reads a decision carried by a reply in a finding's thread", async () => {
        const finding = thread([comment("coderabbitai[bot]", "A finding."), question(1, "f1")]);
        const open = await evaluate({ threads: [finding] });
        const answered = await evaluate({
            threads: [thread([...finding.comments, reply("OWNER")])],
        });

        expect(open.result).toMatchObject(
            excludedAs("waiting for your replies in 1 decision thread"),
        );
        expect(answered.result).toMatchObject(kept_);
    });

    it("reads only the latest round that asked, and only open threads", async () => {
        const earlier = decision("f1", reply("OWNER")); // asked by round 1, answered
        const later = thread([question(2, "f2")]);
        const resolved = thread([question(2, "f3")], { resolved: true });
        const { result } = await evaluate({ threads: [earlier, later, resolved] });

        expect(result).toMatchObject(excludedAs("waiting for your replies in 1 decision thread"));
    });

    it("waits again when a later round asks in a thread that holds a reply", async () => {
        const asking = thread([
            question(1, "f1"),
            reply("OWNER", "octocat", "later"),
            question(2, "f1"),
        ]);
        const { result } = await evaluate({ threads: [asking] });

        expect(result).toMatchObject(excludedAs("waiting for your replies in 1 decision thread"));
    });

    it("ignores the decisions of another stage's attempt", async () => {
        const other = thread([
            runner(
                `Question.\n${renderMarker({ kind: "decision", attempt: "linear:DOT-7:qa:1", finding: "f1" })}`,
            ),
        ]);
        const { result } = await evaluate({ threads: [other] });

        expect(result).toMatchObject(kept_);
    });

    it("excludes a task whose pull request cannot be found, with the error", async () => {
        const { result } = await evaluate({ found: null });

        expect(result).toMatchObject(
            excludedAs(
                "waiting for your replies: the branch feature/DOT-110-implement-stage has no open pull request",
            ),
        );
    });

    it.each([
        ["review threads", "threads"],
        ["reviews", "reviews"],
        ["state", "state"],
        ["check runs", "checkRuns"],
    ] as const)(
        "excludes a task whose %s cannot be read, with the error, not stuck",
        async (what, read) => {
            const requested = review("octocat", "Needs work.", {
                state: "CHANGES_REQUESTED",
                association: "OWNER",
            });
            const { result } = await evaluate({
                reviews: [requested],
                failing: { [read]: "rate limited" },
            });

            expect(result).toMatchObject(
                excludedAs(
                    `waiting for your replies: cannot read the ${what} of pull request #12: rate limited`,
                ),
            );
        },
    );

    it("reads no pull request for a task in another stage", async () => {
        const implement = workTask("linear", "DOT-7", ["personal", "AFK", "implement"]);
        const { result, calls } = await evaluate({}, {}, [implement]);

        expect(result).toMatchObject({ ok: true, value: { candidates: [{ stage: "implement" }] } });
        expect(calls).toEqual([]);
    });

    describe("a task waiting for a person's review", () => {
        const answeredThread = (author = "octocat"): ReviewThread =>
            thread([
                comment(author, "Rename this.", undefined, "OWNER"),
                wrapUpReply(1, "t", "fixed", "fixed in def5678"),
            ]);

        const requested = (author = "octocat", association = "OWNER"): Review =>
            review(author, "Needs work.", { state: "CHANGES_REQUESTED", association });

        const waitingFor = (logins: string) => ({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        reason: "waiting-for-review",
                        detail: `waiting for a new review from ${logins}`,
                        stuck: false,
                    },
                ],
            },
        });

        it("Threads answered, request standing: excludes the task, not stuck, holding no slot", async () => {
            const { result } = await evaluate(
                { threads: [answeredThread()], reviews: [requested()] },
                { full: { grill: false, work: true, merge: false } },
            );

            expect(result).toMatchObject(waitingFor("octocat"));
        });

        it("names each person awaited", async () => {
            const { result } = await evaluate({
                threads: [answeredThread()],
                reviews: [requested(), requested("hubot", "MEMBER")],
            });

            expect(result).toMatchObject(waitingFor("octocat, hubot"));
        });

        it("New review: a later review that opens one more thread is not waited for", async () => {
            const fresh = thread([comment("octocat", "One more.", undefined, "OWNER")]);
            const { result } = await evaluate({
                threads: [answeredThread(), fresh],
                reviews: [
                    requested(),
                    review("octocat", "More.", { id: "r2", association: "OWNER" }),
                ],
            });

            expect(result).toMatchObject(kept_);
        });

        it("New review: a later review that requests nothing lifts the request", async () => {
            const { result } = await evaluate({
                threads: [answeredThread()],
                reviews: [
                    requested(),
                    review("octocat", "Fine.", {
                        id: "r2",
                        state: "APPROVED",
                        association: "OWNER",
                    }),
                ],
            });

            expect(result).toMatchObject(kept_);
        });

        it("Something else open: a failed check keeps the task a candidate", async () => {
            const { result } = await evaluate({
                threads: [answeredThread()],
                reviews: [requested()],
                checkRuns: [...ALL_PASSED, run("test", { conclusion: "failure" })],
            });

            expect(result).toMatchObject(kept_);
        });

        it.each(["DIRTY", "BEHIND"])(
            "Something else open: a %s pull request keeps it a candidate",
            async (mergeState) => {
                const { result } = await evaluate({
                    threads: [answeredThread()],
                    reviews: [requested()],
                    mergeState,
                });

                expect(result).toMatchObject(kept_);
            },
        );

        it("a review bot's request for changes, its threads answered, does not keep the task a candidate", async () => {
            const { result } = await evaluate({
                threads: [answeredThread()],
                reviews: [requested(), requested("coderabbitai", "NONE")],
            });

            expect(result).toMatchObject(waitingFor("octocat"));
        });

        it("a bot's thread answered by an external review reply is answered; a person's is open", async () => {
            const external = runner(externalReply(1, "f1", "refuted"));
            const bots = thread([comment("coderabbitai[bot]", "Rename."), external]);
            const person = thread([comment("hubot", "Rename.", undefined, "MEMBER"), external]);
            const reviews = [requested()];
            const answered = await evaluate({ threads: [answeredThread(), bots], reviews });
            const open = await evaluate({ threads: [answeredThread(), person], reviews });

            expect(answered.result).toMatchObject(waitingFor("octocat"));
            expect(open.result).toMatchObject(kept_);
        });

        it("a person's thread a wrap-up round answered is open while that person requests nothing", async () => {
            const other = thread([
                comment("hubot", "Rename.", undefined, "MEMBER"),
                wrapUpReply(1, "h", "fixed", "fixed in def5678"),
            ]);
            const { result } = await evaluate({
                threads: [answeredThread(), other],
                reviews: [requested()],
            });

            expect(result).toMatchObject(kept_);
        });

        it("an untrusted comment after a wrap-up reply does not reopen the thread", async () => {
            const noisy = thread([
                ...answeredThread().comments,
                comment("mallory", "+1", undefined, "NONE"),
            ]);
            const { result } = await evaluate({ threads: [noisy], reviews: [requested()] });

            expect(result).toMatchObject(waitingFor("octocat"));
        });

        it("Comment-only review: a later review that only comments leaves the task waiting", async () => {
            const { result } = await evaluate({
                threads: [answeredThread()],
                reviews: [
                    requested(),
                    review("octocat", "Thanks.", { id: "r2", association: "OWNER" }),
                ],
            });

            expect(result).toMatchObject(waitingFor("octocat"));
        });

        it("Something else open: a trusted thread nobody answered keeps it a candidate", async () => {
            const { result } = await evaluate({
                threads: [thread([comment("hubot", "Why?", undefined, "MEMBER")])],
                reviews: [requested()],
            });

            expect(result).toMatchObject(kept_);
        });

        it("Something else open: an unresolved thread of an untrusted author keeps it a candidate", async () => {
            const stranger = thread([comment("mallory", "Hi.", undefined, "NONE")]);
            const { result } = await evaluate({
                threads: [answeredThread(), stranger],
                reviews: [requested()],
            });

            expect(result).toMatchObject(kept_);
        });

        it("does not wait for an untrusted person's request", async () => {
            const { result } = await evaluate({ reviews: [requested("mallory", "NONE")] });

            expect(result).toMatchObject(kept_);
        });

        it("Supplied task: is not excluded, as no wait check is given", async () => {
            const { result } = await evaluate(
                { threads: [answeredThread()], reviews: [requested()] },
                { wrapUp: undefined },
            );

            expect(result).toMatchObject(kept_);
        });

        it("waits for replies first, reading nothing of the reviews", async () => {
            const { result, calls } = await evaluate({
                threads: [decision("f1")],
                reviews: [requested()],
            });

            expect(result).toMatchObject(
                excludedAs("waiting for your replies in 1 decision thread"),
            );
            expect(calls.filter((call) => call.startsWith("pr reviews"))).toEqual([]);
        });
    });
});

describe("selectCandidates: a task in wrap-up waiting for review bots", () => {
    const kept: string[] = [];

    afterEach(() => {
        for (const directory of kept.splice(0)) {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    async function evaluate(
        facts: PullRequestFacts,
        options: { apply?: boolean; wrapUp?: boolean } = {},
    ) {
        const made = await stateWithWorkspace(
            { source: TASK.source, id: TASK.id },
            { id: `${ATTEMPT}1`, stage: "wrap-up" },
        );
        kept.push(made.state, made.workspace);
        const calls: string[] = [];
        const pullRequests = fakePullRequests(calls, facts);
        const result = await selectCandidates([TASK], {
            config: config(),
            details: (listed) => Promise.resolve({ ok: true, value: [...listed] }),
            stage: "wrap-up",
            wait: reviewBotsCheck({
                config: CONFIG,
                state: made.state,
                pullRequests,
                failureOf,
                apply: options.apply ?? false,
                now: NOW,
            }),
            ...(options.wrapUp === true
                ? {
                      wrapUp: wrapUpCheck({
                          bots: CONFIG.bots,
                          state: made.state,
                          pullRequests,
                          failureOf,
                      }),
                  }
                : {}),
        });
        return { result, calls };
    }

    const startedAt = new Date(NOW.getTime() - 12 * 60_000).toISOString();
    const reviewing = [
        ...ALL_PASSED.slice(1),
        run("CodeRabbit", { status: "in_progress", startedAt }),
    ];

    it("Task in wrap-up: the pull request of its wrap-up attempt's branch is read, and a reviewing bot keeps it waiting", async () => {
        const { result, calls } = await evaluate({ checkRuns: reviewing });

        expect(result).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        id: "DOT-7",
                        reason: "waiting-for-review-bots",
                        stuck: false,
                        wait: {
                            draft: null,
                            reasons: ["coderabbit is reviewing, 18 minutes left"],
                        },
                    },
                ],
            },
        });
        expect(calls[0]).toBe(`pr find ${BRANCH}`);
    });

    it("is a candidate once its pull request is settled", async () => {
        const { result } = await evaluate({ checkRuns: ALL_PASSED });

        expect(result).toMatchObject({ ok: true, value: { candidates: [{ stage: "wrap-up" }] } });
    });

    it("Converted to a draft by hand: with --apply the pull request stays a draft, the wait names it", async () => {
        const { result, calls } = await evaluate(
            { checkRuns: ALL_PASSED, draft: true },
            { apply: true },
        );

        expect(result).toMatchObject({
            ok: true,
            value: {
                candidates: [],
                excluded: [
                    {
                        reason: "waiting-for-review-bots",
                        wait: { draft: "left-draft", reasons: ["the pull request is a draft"] },
                    },
                ],
            },
        });
        expect(calls.filter((call) => call.startsWith("pr ready"))).toEqual([]);
    });

    it("waits for a person's review before the review bots", async () => {
        const reviews = [
            review("octocat", "Needs work.", { state: "CHANGES_REQUESTED", association: "OWNER" }),
        ];
        const { result } = await evaluate({ checkRuns: reviewing, reviews }, { wrapUp: true });

        expect(result).toMatchObject({
            ok: true,
            value: { excluded: [{ reason: "waiting-for-review" }] },
        });
    });
});
