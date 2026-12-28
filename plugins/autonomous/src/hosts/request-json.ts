// Readers shared by the parsers of a host request and its answer. The types they rebuild belong to
// the steps, so each list of keys and values is checked against its type: one that a type gains and
// the exchange does not carry fails to compile.

import {
    array,
    choice,
    object,
    ParseError,
    rejectUnknownKeys,
    string,
    type Json,
} from "../validate.ts";

type FieldReader<T> = (parent: Json, key: string, path: string) => T;
export type ValueReader<T> = (value: unknown, path: string) => T;

// An object with no key outside T's, optional ones included.
export function shape<T>(value: unknown, path: string, keys: Record<keyof T, true>): Json {
    const parsed = object(value, path);
    rejectUnknownKeys(parsed, Object.keys(keys), path);
    return parsed;
}

export function valuesOf<T extends string>(values: Record<T, true>): FieldReader<T> {
    const allowed = Object.keys(values) as T[];
    return (parent, key, path) => choice(parent, key, path, allowed);
}

export function guarded<T extends string>(
    isValid: (value: string) => value is T,
    what: string,
): FieldReader<T> {
    return (parent, key, path) => {
        const value = string(parent, key, path);
        if (!isValid(value)) {
            throw new ParseError(`${path}.${key} "${value}" is not ${what}`);
        }
        return value;
    };
}

export function field<T>(read: ValueReader<T>): FieldReader<T> {
    return (parent, key, path) => read(parent[key], `${path}.${key}`);
}

export function nullable<T>(read: FieldReader<T>): FieldReader<T | null> {
    return (parent, key, path) => (parent[key] === null ? null : read(parent, key, path));
}

export function list<T>(read: ValueReader<T>): FieldReader<T[]> {
    return (parent, key, path) =>
        array(parent[key], `${path}.${key}`).map((value, index) =>
            read(value, `${path}.${key}[${index}]`),
        );
}

export function filled(parent: Json, key: string, path: string): string {
    const value = string(parent, key, path);
    if (value.trim() === "") {
        throw new ParseError(`${path}.${key} is empty`);
    }
    return value;
}

export function isRequiredTrue(parent: Json, key: string, path: string): true {
    if (parent[key] !== true) {
        throw new ParseError(`${path}.${key} must be true`);
    }
    return true;
}

// The keys of an object read with `optional`, without those it does not have.
export function present<T extends object>(values: T): T {
    const entries = Object.entries(values).filter(([, value]) => value !== undefined);
    return Object.fromEntries(entries) as T;
}

export const ROOT = "$";

// The keys of a request or an answer besides the two every one has.
export function only(root: Json, keys: readonly string[]): void {
    rejectUnknownKeys(root, ["schema", "op", ...keys], ROOT);
}
