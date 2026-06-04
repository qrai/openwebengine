import type { SceneData } from "@openwebengine/core";
import { createSnapshot, type SceneSnapshot } from "./snapshot.ts";
import { fail, type SerializationResult } from "./errors.ts";
import { validateSnapshot } from "./validate.ts";

/** Serializes a scene to a versioned JSON string. */
export function saveScene(scene: SceneData): string {
    return JSON.stringify(createSnapshot(scene));
}

/** Parses and validates a JSON string produced by `saveScene`. */
export function loadScene(json: string): SerializationResult<SceneSnapshot> {
    let raw: unknown;
    try {
        raw = JSON.parse(json) as unknown;
    } catch (e) {
        return fail({ kind: "invalid_json", message: e instanceof Error ? e.message : String(e) });
    }
    return validateSnapshot(raw);
}
