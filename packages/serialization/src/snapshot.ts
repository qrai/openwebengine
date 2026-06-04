import type { SceneData } from "@openwebengine/core";

/** The only format version this implementation reads and writes. */
export const SNAPSHOT_VERSION = 1 as const;
export type SnapshotVersion = typeof SNAPSHOT_VERSION;

/** A versioned, JSON-safe wrapper around a scene. This is what gets persisted. */
export interface SceneSnapshot {
    version: SnapshotVersion;
    scene: SceneData;
}

export function createSnapshot(scene: SceneData): SceneSnapshot {
    return { version: SNAPSHOT_VERSION, scene };
}
