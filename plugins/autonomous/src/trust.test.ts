import { describe, expect, it } from "vitest";
import { isMarkerAuthor, isTrustedAuthor } from "./trust.ts";

const isNeverBot = () => false;
const isCoderabbitBot = (login: string) => login === "coderabbitai[bot]";

describe("isTrustedAuthor", () => {
    it.each(["OWNER", "MEMBER", "COLLABORATOR"])("trusts %s", (association) => {
        expect(isTrustedAuthor({ login: "ana", association }, isNeverBot)).toBe(true);
    });

    it.each(["CONTRIBUTOR", "NONE", "FIRST_TIMER", "FIRST_TIME_CONTRIBUTOR", "MANNEQUIN"])(
        "does not trust %s",
        (association) => {
            expect(isTrustedAuthor({ login: "eve", association }, isNeverBot)).toBe(false);
        },
    );

    it("does not trust an absent association", () => {
        expect(isTrustedAuthor({ login: "eve", association: null }, isNeverBot)).toBe(false);
    });

    it("trusts a configured review bot by login, whatever its association", () => {
        for (const association of ["NONE", "CONTRIBUTOR", null]) {
            expect(
                isTrustedAuthor({ login: "coderabbitai[bot]", association }, isCoderabbitBot),
            ).toBe(true);
        }
    });
});

const doesCount = (association: string | null, isOwn = false, login = "ana"): boolean =>
    isMarkerAuthor({ login, association, isOwn }, isCoderabbitBot);

describe("isMarkerAuthor", () => {
    it.each(["OWNER", "MEMBER", "COLLABORATOR"])("counts the marker of %s", (association) => {
        expect(doesCount(association)).toBe(true);
    });

    it.each(["CONTRIBUTOR", "NONE", null])("does not count the marker of %s", (association) => {
        expect(doesCount(association)).toBe(false);
    });

    it.each(["CONTRIBUTOR", "NONE", null])(
        "counts the marker of the reader's own account whose association is %s",
        (association) => {
            expect(doesCount(association, true)).toBe(true);
        },
    );

    it.each(["OWNER", "MEMBER", "COLLABORATOR", "CONTRIBUTOR", "NONE", null])(
        "does not count the marker of a configured review bot with %s",
        (association) => {
            expect(doesCount(association, false, "coderabbitai[bot]")).toBe(false);
        },
    );

    it("does not count a review bot's marker even when the bot is the reader", () => {
        expect(doesCount("OWNER", true, "coderabbitai[bot]")).toBe(false);
    });
});
