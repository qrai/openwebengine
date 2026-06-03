import { nanoid } from "nanoid";

/**
 * Creates a persisted, JSON-safe unique identifier.
 *
 * UIDs are plain strings everywhere in the engine. There is no separate
 * runtime UID type: the same value is used at edit time, runtime, and in
 * serialized scene data.
 */
export function generateUid(): string {
    return nanoid();
}
