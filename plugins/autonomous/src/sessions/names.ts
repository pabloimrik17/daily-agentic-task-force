// A leaf module: the configuration, the arguments and the attempt record all read the list of
// session managers from here.

export const SESSION_MANAGER_NAMES = ["rex", "aoe"] as const;

export type SessionManagerName = (typeof SESSION_MANAGER_NAMES)[number];

export function isSessionManagerName(value: string): value is SessionManagerName {
    return (SESSION_MANAGER_NAMES as readonly string[]).includes(value);
}
