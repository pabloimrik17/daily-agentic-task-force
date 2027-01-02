import { describe, expect, it } from "vitest";

import { renderMarker } from "../publish/markers.ts";
import { posted } from "../publish/test-fixtures.ts";
import { bareLogin, botOf, botPredicate, externalReviewReply, roundReply } from "./identify.ts";
import { CONFIG } from "./test-fixtures.ts";

const isBot = botPredicate(CONFIG.bots);

describe("identify", () => {
    it("drops the `[bot]` suffix REST gives and GraphQL omits", () => {
        expect(bareLogin("coderabbitai[bot]")).toBe("coderabbitai");
        expect(bareLogin("coderabbitai")).toBe("coderabbitai");
    });

    it("finds a configured bot from either form of its login, and no bot for a person", () => {
        expect(botOf("greptile-apps", CONFIG.bots)?.id).toBe("greptile");
        expect(botOf("greptile-apps[bot]", CONFIG.bots)?.id).toBe("greptile");
        expect(botOf("someone", CONFIG.bots)).toBeNull();
    });

    it("reads an external review's resolution marker, and no other stage's", () => {
        const marker = (stage: string) =>
            renderMarker({
                kind: "resolution",
                attempt: `linear:DOT-7:${stage}:2`,
                finding: "f1",
                state: "fixed",
            });
        expect(
            externalReviewReply(posted(`Status: fixed\n${marker("external-review")}`), isBot),
        ).toEqual({
            attempt: "linear:DOT-7:external-review:2",
            state: "fixed",
        });
        expect(externalReviewReply(posted(marker("code-review")), isBot)).toBeNull();
        expect(externalReviewReply(posted(marker("wrap-up")), isBot)).toBeNull();
    });

    it("reads a reply of an external review or a wrap-up round with the stage it names", () => {
        const marker = (stage: string) =>
            renderMarker({
                kind: "resolution",
                attempt: `linear:DOT-7:${stage}:2`,
                finding: "f1",
                state: "deferred",
            });
        expect(roundReply(posted(marker("wrap-up")), isBot)).toEqual({
            attempt: "linear:DOT-7:wrap-up:2",
            stage: "wrap-up",
            state: "deferred",
        });
        expect(roundReply(posted(marker("external-review")), isBot)?.stage).toBe("external-review");
        expect(roundReply(posted(marker("wrap-up")), isBot, ["external-review"])).toBeNull();
        expect(roundReply(posted(marker("qa")), isBot)).toBeNull();
    });

    it("reads no reply in a stranger's or a review bot's comment, and the reading account's without access", () => {
        const reply = posted(
            renderMarker({
                kind: "resolution",
                attempt: "linear:DOT-7:external-review:2",
                finding: "f1",
                state: "fixed",
            }),
        );
        const stranger = { ...reply, association: "NONE" };
        for (const comment of [stranger, { ...reply, author: "coderabbitai" }]) {
            expect(roundReply(comment, isBot)).toBeNull();
            expect(externalReviewReply(comment, isBot)).toBeNull();
        }
        expect(externalReviewReply({ ...stranger, isOwn: true }, isBot)?.state).toBe("fixed");
    });
});
