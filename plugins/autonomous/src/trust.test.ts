import { describe, expect, it } from "vitest";
import { isTrustedAuthor } from "./trust.ts";

const noBot = () => false;
const asBot = (login: string) => login === "coderabbitai[bot]";

describe("isTrustedAuthor", () => {
    it.each(["OWNER", "MEMBER", "COLLABORATOR"])("trusts %s", (association) => {
        expect(isTrustedAuthor({ login: "ana", association }, noBot)).toBe(true);
    });

    it.each(["CONTRIBUTOR", "NONE", "FIRST_TIMER", "FIRST_TIME_CONTRIBUTOR", "MANNEQUIN"])(
        "does not trust %s",
        (association) => {
            expect(isTrustedAuthor({ login: "eve", association }, noBot)).toBe(false);
        },
    );

    it("does not trust an absent association", () => {
        expect(isTrustedAuthor({ login: "eve", association: null }, noBot)).toBe(false);
    });

    it("trusts a configured review bot by login, whatever its association", () => {
        for (const association of ["NONE", "CONTRIBUTOR", null]) {
            expect(isTrustedAuthor({ login: "coderabbitai[bot]", association }, asBot)).toBe(true);
        }
    });
});
