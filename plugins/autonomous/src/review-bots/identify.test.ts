import { describe, expect, it } from "vitest";

import { renderMarker } from "../publish/markers.ts";
import { posted } from "../publish/test-fixtures.ts";
import { isMarkerAuthor } from "../trust.ts";
import {
    bareLogin,
    botNamePredicate,
    botOf,
    botPredicate,
    externalReviewReply,
    roundReply,
} from "./identify.ts";
import { CONFIG } from "./test-fixtures.ts";

const isBot = botPredicate(CONFIG.bots);

describe("identify", () => {
    it("drops the `[bot]` suffix REST gives and GraphQL omits", () => {
        expect(bareLogin("coderabbitai[bot]")).toBe("coderabbitai");
        expect(bareLogin("coderabbitai")).toBe("coderabbitai");
    });

    it("finds a configured bot by its login, and no bot for a person", () => {
        expect(botOf("greptile-apps[bot]", CONFIG.bots)?.id).toBe("greptile");
        expect(botOf("someone", CONFIG.bots)).toBeNull();
    });

    // The port gives a user account and an author of unknown type the same bare login.
    it("finds no bot for a user account of its name, nor for an author of unknown type", () => {
        expect(botOf("greptile-apps", CONFIG.bots)).toBeNull();
        expect(isBot("greptile-apps")).toBe(false);
    });

    it("finds a bot configured without `[bot]` from either form of its login", () => {
        const bots = CONFIG.bots.map((bot) => ({ ...bot, login: bareLogin(bot.login) }));
        expect(botOf("greptile-apps", bots)?.id).toBe("greptile");
        expect(botOf("greptile-apps[bot]", bots)?.id).toBe("greptile");
        expect(botOf("someone", bots)).toBeNull();
    });

    it("takes either form of a configured bot's login for the bot where no type is known", () => {
        const isBotName = botNamePredicate(CONFIG.bots);
        expect(isBotName("greptile-apps")).toBe(true);
        expect(isBotName("greptile-apps[bot]")).toBe(true);
        expect(isBotName("someone")).toBe(false);
    });

    it("counts a marker of a user account of a bot's name only where the type is known", () => {
        const member = { association: "MEMBER", isOwn: false };
        const bot = { ...member, login: "greptile-apps[bot]" };
        const bare = { ...member, login: "greptile-apps" };
        expect(isMarkerAuthor(bot, isBot)).toBe(false);
        expect(isMarkerAuthor(bare, isBot)).toBe(true);
        expect(isMarkerAuthor(bare, botNamePredicate(CONFIG.bots))).toBe(false);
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
        for (const comment of [stranger, { ...reply, author: "coderabbitai[bot]" }]) {
            expect(roundReply(comment, isBot)).toBeNull();
            expect(externalReviewReply(comment, isBot)).toBeNull();
        }
        expect(externalReviewReply({ ...stranger, isOwn: true }, isBot)?.state).toBe("fixed");
    });
});
