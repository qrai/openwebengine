import { gzipSync, gunzipSync } from "fflate";
import type { SceneData } from "@openwebengine/core";
import { createSnapshot, type SceneSnapshot } from "./snapshot.ts";
import { fail, type SerializationResult } from "./errors.ts";
import { validateSnapshot } from "./validate.ts";

/** Serializes a scene to a gzip-compressed byte array. */
export function compressScene(scene: SceneData): Uint8Array {
    const json = JSON.stringify(createSnapshot(scene));
    return gzipSync(new TextEncoder().encode(json));
}

/** Decompresses and validates bytes produced by `compressScene`. */
export function decompressScene(data: Uint8Array): SerializationResult<SceneSnapshot> {
    let json: string;
    try {
        json = new TextDecoder().decode(gunzipSync(data));
    } catch (e) {
        return fail({ kind: "corrupted_payload", message: e instanceof Error ? e.message : String(e) });
    }
    let raw: unknown;
    try {
        raw = JSON.parse(json) as unknown;
    } catch (e) {
        return fail({ kind: "invalid_json", message: e instanceof Error ? e.message : String(e) });
    }
    return validateSnapshot(raw);
}
