import { describe, expect, it } from "vitest";
import { isTrustedAuthor } from "./trust.ts";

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
