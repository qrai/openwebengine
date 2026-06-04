import { SNAPSHOT_VERSION, type SceneSnapshot } from "./snapshot.ts";
import { fail, ok, type SerializationError, type SerializationResult } from "./errors.ts";

function isObject(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function checkObject(raw: unknown, path: string): SerializationError | null {
    if (!isObject(raw)) {
        return { kind: "missing_field", path };
    }
    if (typeof raw["uid"] !== "string" || raw["uid"].length === 0) {
        return { kind: "missing_field", path: `${path}.uid` };
    }
    if (typeof raw["type"] !== "string" || raw["type"].length === 0) {
        return { kind: "missing_field", path: `${path}.type` };
    }
    if (!isObject(raw["data"])) {
        return { kind: "missing_field", path: `${path}.data` };
    }
    // Recurse into children so nested objects are validated to the same depth.
    const children = (raw["data"] as Record<string, unknown>)["children"];
    if (Array.isArray(children)) {
        for (let i = 0; i < children.length; i++) {
            const childError = checkObject(children[i], `${path}.data.children[${i}]`);
            if (childError !== null) return childError;
        }
    }
    return null;
}

function checkSnapshot(raw: unknown): SerializationError | null {
    if (!isObject(raw)) {
        return { kind: "missing_field", path: "snapshot" };
    }
    const version = raw["version"];
    if (typeof version !== "number") {
        return { kind: "missing_field", path: "version" };
    }
    if (version !== SNAPSHOT_VERSION) {
        return { kind: "unsupported_version", found: version, expected: SNAPSHOT_VERSION };
    }
    const scene = raw["scene"];
    if (!isObject(scene)) {
        return { kind: "missing_field", path: "scene" };
    }
    if (typeof scene["uid"] !== "string" || scene["uid"].length === 0) {
        return { kind: "missing_field", path: "scene.uid" };
    }
    if (typeof scene["name"] !== "string" || scene["name"].length === 0) {
        return { kind: "missing_field", path: "scene.name" };
    }
    if (!Array.isArray(scene["objects"])) {
        return { kind: "missing_field", path: "scene.objects" };
    }
    for (let i = 0; i < scene["objects"].length; i++) {
        const objError = checkObject(scene["objects"][i], `scene.objects[${i}]`);
        if (objError !== null) return objError;
    }
    return null;
}

/**
 * Validates an unknown value against the `SceneSnapshot` shape.
 * Returns the value cast to `SceneSnapshot` on success, or a structured error.
 */
export function validateSnapshot(raw: unknown): SerializationResult<SceneSnapshot> {
    const error = checkSnapshot(raw);
    if (error !== null) return fail(error);
    return ok(raw as SceneSnapshot);
}
