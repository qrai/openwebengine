import { describe, test, expect } from "bun:test";
import {
    type SceneData,
    type GameObjectData,
    defaultTransform,
    defaultRotation,
    defaultScale,
} from "@openwebengine/core";
import {
    SNAPSHOT_VERSION,
    saveScene,
    loadScene,
    compressScene,
    decompressScene,
    validateSnapshot,
} from "../src/index.ts";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function boxData(uid: string, name?: string): GameObjectData {
    return {
        uid,
        ...(name !== undefined && { name }),
        type: "Box",
        data: {
            t: defaultTransform(),
            rot: defaultRotation(),
            s: defaultScale(),
            materialId: "mat-ground",
        },
    };
}

function makeScene(...objects: GameObjectData[]): SceneData {
    return { uid: "scene-1", name: "TestScene", objects };
}

// ---------------------------------------------------------------------------
// JSON round-trip
// ---------------------------------------------------------------------------

describe("JSON round-trip", () => {
    test("saves scene and produces valid JSON string", () => {
        const json = saveScene(makeScene(boxData("box-1", "B")));
        expect(typeof json).toBe("string");
        const parsed = JSON.parse(json) as unknown;
        expect(parsed).toBeTruthy();
    });

    test("loadScene recovers scene uid and name", () => {
        const result = loadScene(saveScene(makeScene()));
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.value.scene.uid).toBe("scene-1");
        expect(result.value.scene.name).toBe("TestScene");
    });

    test("round-trip preserves object uid, type, and data", () => {
        const original = makeScene(boxData("box-1", "B"));
        const result = loadScene(saveScene(original));
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const obj = result.value.scene.objects[0];
        expect(obj?.uid).toBe("box-1");
        expect(obj?.name).toBe("B");
        expect(obj?.type).toBe("Box");
        expect((obj?.data as { materialId: string }).materialId).toBe("mat-ground");
    });

    test("round-trip preserves nested group children", () => {
        const scene: SceneData = {
            uid: "s",
            name: "S",
            objects: [
                {
                    uid: "g-1",
                    type: "Group",
                    data: {
                        t: defaultTransform(),
                        rot: defaultRotation(),
                        s: defaultScale(),
                        children: [boxData("child-1", "Child")],
                    },
                },
            ],
        };
        const result = loadScene(saveScene(scene));
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const group = result.value.scene.objects[0];
        const children = (group?.data as { children: GameObjectData[] }).children;
        expect(children).toHaveLength(1);
        expect(children[0]?.uid).toBe("child-1");
        expect(children[0]?.type).toBe("Box");
    });

    test("snapshot includes version field equal to SNAPSHOT_VERSION", () => {
        const result = loadScene(saveScene(makeScene()));
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.value.version).toBe(SNAPSHOT_VERSION);
    });
});

// ---------------------------------------------------------------------------
// Compressed round-trip
// ---------------------------------------------------------------------------

describe("compressed round-trip", () => {
    test("compresses and decompresses scene correctly", () => {
        const scene = makeScene(boxData("box-1", "B"));
        const bytes = compressScene(scene);
        expect(bytes).toBeInstanceOf(Uint8Array);
        expect(bytes.length).toBeGreaterThan(0);
        const result = decompressScene(bytes);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.value.scene.uid).toBe("scene-1");
        expect(result.value.scene.objects[0]?.uid).toBe("box-1");
    });

    test("compressed bytes are smaller than raw JSON for large scenes", () => {
        const objects = Array.from({ length: 50 }, (_, i) => boxData(`box-${i}`));
        const scene = makeScene(...objects);
        const raw = new TextEncoder().encode(saveScene(scene));
        const compressed = compressScene(scene);
        expect(compressed.length).toBeLessThan(raw.length);
    });

    test("nested objects survive compress/decompress", () => {
        const scene: SceneData = {
            uid: "s",
            name: "S",
            objects: [
                {
                    uid: "g-1",
                    type: "Group",
                    data: {
                        t: defaultTransform(),
                        rot: defaultRotation(),
                        s: defaultScale(),
                        children: [boxData("inner-box")],
                    },
                },
            ],
        };
        const result = decompressScene(compressScene(scene));
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const group = result.value.scene.objects[0];
        const children = (group?.data as { children: GameObjectData[] }).children;
        expect(children[0]?.uid).toBe("inner-box");
    });
});

// ---------------------------------------------------------------------------
// Validation errors
// ---------------------------------------------------------------------------

describe("validation errors", () => {
    test("invalid JSON returns invalid_json error", () => {
        const result = loadScene("not json {{");
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error.kind).toBe("invalid_json");
    });

    test("unsupported version returns unsupported_version error", () => {
        const raw = JSON.stringify({ version: 99, scene: { uid: "s", name: "S", objects: [] } });
        const result = loadScene(raw);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error.kind).toBe("unsupported_version");
        if (result.error.kind !== "unsupported_version") return;
        expect(result.error.found).toBe(99);
        expect(result.error.expected).toBe(SNAPSHOT_VERSION);
    });

    test("missing version field returns missing_field error", () => {
        const raw = JSON.stringify({ scene: { uid: "s", name: "S", objects: [] } });
        const result = loadScene(raw);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error.kind).toBe("missing_field");
    });

    test("missing scene uid returns missing_field at scene.uid", () => {
        const raw = JSON.stringify({ version: 1, scene: { name: "S", objects: [] } });
        const result = loadScene(raw);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error.kind).toBe("missing_field");
        if (result.error.kind !== "missing_field") return;
        expect(result.error.path).toBe("scene.uid");
    });

    test("missing scene name returns missing_field at scene.name", () => {
        const raw = JSON.stringify({ version: 1, scene: { uid: "s", objects: [] } });
        const result = loadScene(raw);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error.kind).toBe("missing_field");
        if (result.error.kind !== "missing_field") return;
        expect(result.error.path).toBe("scene.name");
    });

    test("object missing uid returns specific path in error", () => {
        const raw = JSON.stringify({
            version: 1,
            scene: {
                uid: "s",
                name: "S",
                objects: [{ type: "Box", data: {} }],
            },
        });
        const result = loadScene(raw);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        if (result.error.kind !== "missing_field") return;
        expect(result.error.path).toBe("scene.objects[0].uid");
    });

    test("object missing type returns specific path in error", () => {
        const raw = JSON.stringify({
            version: 1,
            scene: {
                uid: "s",
                name: "S",
                objects: [{ uid: "x", data: {} }],
            },
        });
        const result = loadScene(raw);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        if (result.error.kind !== "missing_field") return;
        expect(result.error.path).toBe("scene.objects[0].type");
    });

    test("object missing data returns specific path in error", () => {
        const raw = JSON.stringify({
            version: 1,
            scene: {
                uid: "s",
                name: "S",
                objects: [{ uid: "x", type: "Box" }],
            },
        });
        const result = loadScene(raw);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        if (result.error.kind !== "missing_field") return;
        expect(result.error.path).toBe("scene.objects[0].data");
    });

    test("nested child missing uid returns deep path", () => {
        const raw = JSON.stringify({
            version: 1,
            scene: {
                uid: "s",
                name: "S",
                objects: [
                    {
                        uid: "g",
                        type: "Group",
                        data: {
                            children: [{ type: "Box", data: {} }],
                        },
                    },
                ],
            },
        });
        const result = loadScene(raw);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        if (result.error.kind !== "missing_field") return;
        expect(result.error.path).toBe("scene.objects[0].data.children[0].uid");
    });

    test("corrupted bytes return corrupted_payload error", () => {
        const garbage = new Uint8Array([0x00, 0xff, 0xab, 0xcd, 0x12, 0x34]);
        const result = decompressScene(garbage);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error.kind).toBe("corrupted_payload");
    });
});
