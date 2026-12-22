import { describe, expect, it } from "vitest";

import { codexHome, isPaidPlan, planFromAuthFile } from "./codex-plan.ts";

const MARKER = "MARKER-7f3a9c-do-not-leak";

function segment(value: unknown): string {
    return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function jwt(payload: unknown): string {
    return `${segment({ alg: "none" })}.${segment(payload)}.signature-${MARKER}`;
}

function authFile(plan: unknown): string {
    return JSON.stringify({
        OPENAI_API_KEY: null,
        tokens: {
            id_token: jwt({
                sub: MARKER,
                email: `${MARKER}@example.invalid`,
                "https://api.openai.com/auth": { chatgpt_plan_type: plan, org: MARKER },
            }),
            access_token: MARKER,
            refresh_token: MARKER,
        },
    });
}

describe("planFromAuthFile", () => {
    it("returns a paid plan id", () => {
        expect(planFromAuthFile(authFile("self_serve_business_prolite"))).toEqual({
            plan: "self_serve_business_prolite",
        });
    });

    it("returns the free plan as a plan, not an error", () => {
        expect(planFromAuthFile(authFile("free"))).toEqual({ plan: "free" });
    });

    it("gives an error for a file that holds only an API key", () => {
        const result = planFromAuthFile(JSON.stringify({ OPENAI_API_KEY: `sk-${MARKER}` }));
        expect(result).toEqual({ error: "no ID token" });
    });

    it("gives an error for a missing file", () => {
        expect(planFromAuthFile(undefined)).toEqual({ error: "auth file missing" });
    });

    it("gives an error for a file that is not a JSON object", () => {
        expect(planFromAuthFile("not json")).toEqual({ error: "auth file unreadable" });
        expect(planFromAuthFile("[]")).toEqual({ error: "auth file unreadable" });
    });

    it.each([
        ["one segment", MARKER, "ID token malformed"],
        ["an empty payload", "a..c", "ID token malformed"],
        [
            "a payload that is not JSON",
            `a.${Buffer.from(MARKER).toString("base64url")}.c`,
            "ID token payload unreadable",
        ],
    ])("gives an error for a malformed token: %s", (_label, token, error) => {
        const result = planFromAuthFile(JSON.stringify({ tokens: { id_token: token } }));
        expect(result).toEqual({ error });
        expect(JSON.stringify(result)).not.toContain(MARKER);
    });

    it("gives an error when the plan claim is missing or not a string", () => {
        expect(
            planFromAuthFile(JSON.stringify({ tokens: { id_token: jwt({ sub: MARKER }) } })),
        ).toEqual({ error: "plan claim missing" });
        expect(planFromAuthFile(authFile(42))).toEqual({ error: "plan claim missing" });
    });

    it("never carries a value of the file other than the plan", () => {
        const results = [
            planFromAuthFile(authFile("plus")),
            planFromAuthFile(authFile(undefined)),
            planFromAuthFile(authFile(null)),
            planFromAuthFile(JSON.stringify({ OPENAI_API_KEY: MARKER })),
            planFromAuthFile(JSON.stringify({ tokens: { id_token: MARKER } })),
            planFromAuthFile(JSON.stringify({ tokens: { id_token: `a.${MARKER}.c` } })),
            planFromAuthFile(`{ ${MARKER}`),
        ];
        for (const result of results) {
            expect(JSON.stringify(result)).not.toContain(MARKER);
        }
    });
});

describe("isPaidPlan", () => {
    it.each(["plus", "pro", "Business Premium", "self_serve_business_prolite"])(
        "%s is paid",
        (plan) => {
            expect(isPaidPlan(plan)).toBe(true);
        },
    );

    it.each(["free", "Free", " FREE ", "", "   "])("%j is not paid", (plan) => {
        expect(isPaidPlan(plan)).toBe(false);
    });
});

describe("codexHome", () => {
    it("honours CODEX_HOME", () => {
        expect(codexHome({ CODEX_HOME: "/custom/codex" }, "/home/user")).toBe("/custom/codex");
    });

    it("defaults to .codex under the home directory", () => {
        expect(codexHome({}, "/home/user")).toBe("/home/user/.codex");
        expect(codexHome({ CODEX_HOME: "" }, "/home/user")).toBe("/home/user/.codex");
    });
});
