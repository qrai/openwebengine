import type { SnapshotVersion } from "./snapshot.ts";

export type SerializationError =
    | { kind: "invalid_json"; message: string }
    | { kind: "unsupported_version"; found: number; expected: SnapshotVersion }
    | { kind: "missing_field"; path: string }
    | { kind: "corrupted_payload"; message: string };

/** `ok: true` carries the value; `ok: false` carries a structured error. */
export type SerializationResult<T> =
    | { ok: true; value: T }
    | { ok: false; error: SerializationError };

export function ok<T>(value: T): SerializationResult<T> {
    return { ok: true, value };
}

export function fail<T = never>(error: SerializationError): SerializationResult<T> {
    return { ok: false, error };
}
