import { isRecord, parseJson } from "./loose-json.ts";

const AUTH_CLAIM = "https://api.openai.com/auth";

export function codexHome(env: Record<string, string | undefined>, homeDir: string): string {
    const set = env["CODEX_HOME"];
    return set === undefined || set === "" ? `${homeDir}/.codex` : set;
}

// The plan only guides delegation, so we skip signature verification. Keep auth data out of errors.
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
    return typeof plan !== "string" || plan.trim() === ""
        ? { error: "plan claim missing" }
        : { plan };
}

// An allowlist would miss new plan names and the different IDs used in the auth file.
export function isPaidPlan(plan: string): boolean {
    const normalised = plan.trim().toLowerCase();
    return normalised !== "" && normalised !== "free" && normalised !== "unknown";
}

export const isFreePlan = (plan: string): boolean => plan.trim().toLowerCase() === "free";
