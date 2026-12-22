// The plan Codex runs under, read from its auth file without keeping any token (design D4 and D5 of
// the change offer-codex-teammates). Pure: the caller reads the file and passes its text.

import { isRecord, parseJson } from "./loose-json.ts";

const AUTH_CLAIM = "https://api.openai.com/auth";

export function codexHome(env: Record<string, string | undefined>, homeDir: string): string {
    const set = env["CODEX_HOME"];
    return set === undefined || set === "" ? `${homeDir}/.codex` : set;
}

// Returns only the plan or the name of the step that failed. The signature is not checked: the
// plan is a hint, not an authorisation. No value of the file reaches an error, and nothing throws.
export function planFromAuthFile(text: string | undefined): { plan: string } | { error: string } {
    if (text === undefined) return { error: "auth file missing" };
    const auth = parseJson(text);
    if (!isRecord(auth)) return { error: "auth file unreadable" };

    const tokens = auth["tokens"];
    const idToken = isRecord(tokens) ? tokens["id_token"] : undefined;
    if (typeof idToken !== "string" || idToken === "") return { error: "no ID token" };

    const segments = idToken.split(".");
    const payloadSegment = segments.length === 3 ? segments[1] : undefined;
    if (payloadSegment === undefined || payloadSegment === "") {
        return { error: "ID token malformed" };
    }
    const payload = parseJson(Buffer.from(payloadSegment, "base64url").toString("utf8"));
    if (!isRecord(payload)) return { error: "ID token payload unreadable" };

    const claim = payload[AUTH_CLAIM];
    const plan = isRecord(claim) ? claim["chatgpt_plan_type"] : undefined;
    if (typeof plan !== "string" || plan.trim() === "") return { error: "plan claim missing" };
    return { plan };
}

// A plan is paid when it is a non-empty string other than `free` or `unknown`: OpenUsage reports
// human names and the auth file reports ids, so an allowlist would break on each new plan name
// (design D5).
export function isPaidPlan(plan: string): boolean {
    const normalised = plan.trim().toLowerCase();
    return normalised !== "" && normalised !== "free" && normalised !== "unknown";
}

export const isFreePlan = (plan: string): boolean => plan.trim().toLowerCase() === "free";
