import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Both repositories of public material are public: a recorded answer holds invented names only.
const ADDED = path.join(import.meta.dirname, "fixtures", "bitbucket");

const OWNERS = ["acme", "someone"];
const REPOSITORIES = ["widgets", "scratch", "gadgets"];
const ACCOUNTS = ["someone"];
const EXAMPLE_HOST = /(?:^|\.)example\.com$/u;
// Where each forge host has the owner in a path; the repository follows it.
const OWNER_SEGMENT: Record<string, number> = { "bitbucket.org": 0, "api.bitbucket.org": 2 };

const URL_PATTERN = /\b(?:https?|ssh):\/\/[^\s"'<>()`\\]+/gu;
const EMAIL_PATTERN = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu;

const isOneOf = (names: string[], name: string): boolean => names.includes(name.toLowerCase());

const isInventedRepository = (fullName: string): boolean => {
    const [owner = "", repository = "", ...rest] = fullName.split("/");
    return rest.length === 0 && isOneOf(OWNERS, owner) && isOneOf(REPOSITORIES, repository);
};

const isInventedUrl = (text: string): boolean => {
    const { username, password, hostname, pathname } = new URL(text);
    if (username !== "" || password !== "") return false;
    if (EXAMPLE_HOST.test(hostname)) return true;
    const at = OWNER_SEGMENT[hostname];
    return (
        at !== undefined &&
        isInventedRepository(
            pathname
                .split("/")
                .slice(1 + at, 3 + at)
                .join("/"),
        )
    );
};

// The keys of an answer that name someone or something, each with the names it may hold.
const NAMED_KEYS: Record<string, (value: string) => boolean> = {
    full_name: isInventedRepository,
    display_name: (value) => isOneOf(ACCOUNTS, value),
    nickname: (value) => isOneOf(ACCOUNTS, value),
    username: (value) => isOneOf(ACCOUNTS, value),
    account_id: (value) => isOneOf(ACCOUNTS, value),
    uuid: (value) => isOneOf(ACCOUNTS, value),
    slug: (value) => isOneOf([...OWNERS, ...REPOSITORIES], value),
    workspace: (value) => isOneOf(OWNERS, value),
    workspaces: (value) => isOneOf(OWNERS, value),
    owner: (value) => isOneOf(OWNERS, value),
    name: (value) => isOneOf([...OWNERS, ...REPOSITORIES], value),
};

// Whose `name` names no one: a branch, and the protocol of a clone link.
const FREE_NAMES = new Set(["branch", "mainbranch", "clone"]);

// An item of a list goes by the key of the list.
const namesOutside = (value: unknown, key = "", parent = ""): string[] => {
    if (typeof value === "string") {
        const isFree = key === "name" && FREE_NAMES.has(parent);
        return !isFree && NAMED_KEYS[key]?.(value) === false ? [`${key}: ${value}`] : [];
    }
    return Array.isArray(value)
        ? value.flatMap((item) => namesOutside(item, key, parent))
        : Object.entries(value ?? {}).flatMap(([name, entry]) => namesOutside(entry, name, key));
};

const offenders = (file: string, text: string): string[] => {
    const emails = (text.match(EMAIL_PATTERN) ?? []).filter(
        (email) => !EXAMPLE_HOST.test(email.slice(email.indexOf("@") + 1)),
    );
    const urls = (text.match(URL_PATTERN) ?? []).filter((url) => !isInventedUrl(url));
    const names = file.endsWith(".json") ? namesOutside(JSON.parse(text)) : [];
    return [...emails, ...urls, ...names];
};

const files = readdirSync(ADDED, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));

describe("the Bitbucket fixtures", () => {
    it("are there", () => {
        expect(files.filter((file) => file.endsWith(".json"))).not.toHaveLength(0);
    });

    it.each(files)("%s holds invented names only, and parses when it is JSON", (file) => {
        expect(offenders(file, readFileSync(file, "utf8"))).toEqual([]);
    });
});

describe("a made-up offender", () => {
    it.each([
        ["workspace", { workspace: { slug: "initech" } }, "slug: initech"],
        ["workspace name", { workspace: { name: "Initech Corp" } }, "name: Initech Corp"],
        ["name of an answer", { data: { name: "payroll" } }, "name: payroll"],
        ["workspace of a list", { workspaces: ["acme", "initech"] }, "workspaces: initech"],
        ["name in a list", { values: [{ name: "payroll" }] }, "name: payroll"],
        ["owner", { full_name: "initech/widgets" }, "full_name: initech/widgets"],
        ["repository", { full_name: "acme/payroll" }, "full_name: acme/payroll"],
        ["display name", { user: { display_name: "Jane Roe" } }, "display_name: Jane Roe"],
        ["account", { author: { account_id: "5b10a2" } }, "account_id: 5b10a2"],
        ["e-mail address", { raw: "Ask jane@initech.test" }, "jane@initech.test"],
        [
            "URL host",
            { href: "https://initech.test/acme/widgets" },
            "https://initech.test/acme/widgets",
        ],
        [
            "URL path",
            { href: "https://bitbucket.org/initech/widgets/pull-requests/1" },
            "https://bitbucket.org/initech/widgets/pull-requests/1",
        ],
        [
            "API URL path",
            { next: "https://api.bitbucket.org/2.0/repositories/acme/payroll?page=2" },
            "https://api.bitbucket.org/2.0/repositories/acme/payroll?page=2",
        ],
    ])("is found: %s", (_kind, answer, offender) => {
        expect(offenders("answer.json", JSON.stringify(answer))).toEqual([offender]);
    });
});
