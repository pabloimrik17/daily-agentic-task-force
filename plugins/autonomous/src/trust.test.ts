import { describe, expect, it } from "vitest";
import {
    isTrustedAuthor,
    judgeWriters,
    TRUSTED_TEXT,
    type Actor,
    type IssueWriters,
    type TextTrust,
    type Verdict,
} from "./trust.ts";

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

const person = (login: string): Actor => ({ login, type: "User" });
const AUTHOR = person("ana");
const OTHER = person("bob");
const BOT = { login: "robo", type: "Bot" };
const EARLY = "2026-12-30T19:30:47Z";
const LATE = "2026-12-30T19:30:58Z";

const NOT_TRUSTED_AUTHOR =
    "its author wrote it last and is not the repository's owner, a member or a collaborator";

const edit = (editor: Actor | null, lastEditedAt = EARLY): Partial<IssueWriters> => ({
    editor,
    lastEditedAt,
});

const rename = (actor: Actor | null, createdAt = EARLY): Partial<IssueWriters> => ({
    lastRename: { createdAt, actor },
});

const judge = (association: string | null, writers: Partial<IssueWriters> = {}): TextTrust =>
    judgeWriters({
        author: AUTHOR,
        association,
        lastEditedAt: null,
        editor: null,
        lastRename: null,
        ...writers,
    });

const trusted: Verdict = { trusted: true };
const not = (reason: string): Verdict => ({ trusted: false, reason });

describe("judgeWriters: trusted author", () => {
    it.each(["OWNER", "MEMBER", "COLLABORATOR"])("%s is trusted", (association) => {
        expect(judge(association)).toEqual(TRUSTED_TEXT);
    });

    it.each(["CONTRIBUTOR", "NONE", "MANNEQUIN", null])("%s is not", (association) => {
        expect(judge(association).authorTrusted).toBe(false);
    });

    it.each(["Bot", "Organization", "Mannequin", "EnterpriseUserAccount", "user"])(
        "a %s is not, whatever its association",
        (type) => {
            expect(judge("OWNER", { author: { login: "ana", type } })).toMatchObject({
                authorTrusted: false,
                description: { trusted: false },
                title: { trusted: false },
            });
        },
    );

    it("a deleted account is not, whatever its association", () => {
        const reason = "GitHub names no author for it";
        expect(judge("OWNER", { author: null })).toEqual({
            authorTrusted: false,
            description: not(reason),
            title: not(reason),
        });
    });
});

describe("judgeWriters: description", () => {
    it("Trusted author: trusted unedited, and edited by the author", () => {
        expect(judge("COLLABORATOR").description).toEqual(trusted);
        expect(judge("COLLABORATOR", edit(AUTHOR)).description).toEqual(trusted);
    });

    it.each(["NONE", "CONTRIBUTOR"])("Stranger, unedited: %s", (association) => {
        expect(judge(association).description).toEqual(not(NOT_TRUSTED_AUTHOR));
    });

    it("Stranger, edited by someone else", () => {
        expect(judge("NONE", edit(OTHER)).description).toEqual(trusted);
    });

    it("Stranger edits again", () => {
        expect(judge("NONE", edit(AUTHOR)).description).toEqual(not(NOT_TRUSTED_AUTHOR));
    });

    it("compares logins whatever their case", () => {
        expect(judge("NONE", edit(person("ANA"))).description).toEqual(not(NOT_TRUSTED_AUTHOR));
        expect(judge("NONE", rename(person("Ana"))).title).toEqual(not(NOT_TRUSTED_AUTHOR));
    });

    it.each(["OWNER", "NONE"])("Bot edits last: the author is %s", (association) => {
        expect(judge(association, edit(BOT)).description).toEqual(not("a bot edited it last"));
    });

    it("an account that is neither a person nor a bot edits last", () => {
        expect(judge("OWNER", edit({ login: "org", type: "Organization" })).description).toEqual(
            not("an account that is not a person edited it last"),
        );
    });

    it("Issue opened by a bot: not trusted until a person edits it", () => {
        expect(judge("NONE", { author: BOT }).description).toEqual(not("a bot wrote it last"));
        expect(judge("NONE", { author: BOT, ...edit(OTHER) }).description).toEqual(trusted);
    });

    it("Unknown last writer: not trusted, even when the author is the OWNER", () => {
        expect(judge("OWNER", edit(null)).description).toEqual(
            not("GitHub names no one for its last edit"),
        );
    });

    it("a deleted author's text edited by a person is trusted", () => {
        expect(judge("NONE", { author: null, ...edit(OTHER) })).toEqual({
            authorTrusted: false,
            description: trusted,
            title: trusted,
        });
    });
});

describe("judgeWriters: title", () => {
    it("Trusted author's title: trusted, whoever edited the description", () => {
        expect(judge("MEMBER").title).toEqual(trusted);
        expect(judge("OWNER", edit(BOT)).title).toEqual(trusted);
        expect(judge("OWNER", edit(null)).title).toEqual(trusted);
    });

    it("Stranger's title, description not approved", () => {
        expect(judge("NONE").title).toEqual(not(NOT_TRUSTED_AUTHOR));
    });

    it("Stranger's title unchanged since the approving edit", () => {
        expect(judge("NONE", edit(OTHER)).title).toEqual(trusted);
        expect(judge("NONE", { ...rename(AUTHOR, EARLY), ...edit(OTHER, LATE) }).title).toEqual(
            trusted,
        );
    });

    it("Stranger renames after the approving edit", () => {
        expect(judge("NONE", { ...edit(OTHER, EARLY), ...rename(AUTHOR, LATE) })).toEqual({
            authorTrusted: false,
            description: trusted,
            title: not(NOT_TRUSTED_AUTHOR),
        });
    });

    it("Renamed by someone else", () => {
        expect(judge("NONE", rename(OTHER))).toEqual({
            authorTrusted: false,
            description: not(NOT_TRUSTED_AUTHOR),
            title: trusted,
        });
    });

    it("Renamed last by a bot", () => {
        expect(judge("OWNER", rename(BOT)).title).toEqual(not("a bot renamed it last"));
        expect(judge("OWNER", { ...edit(AUTHOR, EARLY), ...rename(BOT, LATE) }).title).toEqual(
            not("a bot renamed it last"),
        );
    });

    it("Owner's issue renamed by a bot and grilled afterwards", () => {
        expect(judge("OWNER", { ...rename(BOT, EARLY), ...edit(AUTHOR, LATE) })).toEqual(
            TRUSTED_TEXT,
        );
    });

    it("Unknown last rename: trusted only after an edit that makes the description trusted", () => {
        const reason = "GitHub names no one for its last rename";
        expect(judge("OWNER", rename(null)).title).toEqual(not(reason));
        expect(judge("OWNER", { ...rename(null, EARLY), ...edit(AUTHOR, LATE) }).title).toEqual(
            trusted,
        );
    });

    it("an edit that leaves the description not trusted approves no title", () => {
        expect(judge("OWNER", { ...rename(BOT, EARLY), ...edit(BOT, LATE) }).title).toEqual(
            not("a bot renamed it last"),
        );
    });

    it.each([
        ["the stranger", AUTHOR, not(NOT_TRUSTED_AUTHOR)],
        ["a bot", BOT, not("a bot renamed it last")],
        ["no one named", null, not("GitHub names no one for its last rename")],
        ["someone else", OTHER, trusted],
    ])("a rename in the second of the approving edit, by %s", (_name, actor, title) => {
        expect(judge("NONE", { ...edit(OTHER, EARLY), ...rename(actor, EARLY) }).title).toEqual(
            title,
        );
    });

    it.each([
        ["an earlier rename in another zone", "2026-12-30T20:30:47+01:00", true],
        ["a later rename in another zone", "2026-12-30T18:30:49-01:00", false],
        ["an earlier rename in the same second", "2026-12-30T19:30:48.100Z", false],
    ])("compares instants, by the second: %s", (_name, renamedAt, isApproved) => {
        const edited = edit(OTHER, "2026-12-30T19:30:48.900Z");
        expect(judge("NONE", { ...rename(AUTHOR, renamedAt), ...edited }).title.trusted).toBe(
            isApproved,
        );
    });
});

it("a verdict is the same after a round trip through JSON", () => {
    const verdict = judge("NONE", rename(OTHER));
    const json = JSON.stringify(verdict);
    expect(JSON.parse(json)).toEqual(verdict);
});
