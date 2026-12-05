// The session managers a launch can select (spec stage-sessions, "Supported session
// managers"; design D1 of rex-session-manager). A leaf module: the configuration, the
// arguments and the attempt record all read the list from here.

export const SESSION_MANAGER_NAMES = ["rex", "aoe"] as const;

export type SessionManagerName = (typeof SESSION_MANAGER_NAMES)[number];

export function isSessionManagerName(value: string): value is SessionManagerName {
    return (SESSION_MANAGER_NAMES as readonly string[]).includes(value);
}
