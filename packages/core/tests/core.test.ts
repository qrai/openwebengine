import { describe, expect, test } from "bun:test";
import {
    Box,
    Cylinder,
    Group,
    MATERIAL_GROUND_ID,
    MATERIAL_METAL_ID,
    Plane,
    RuntimeScene,
    Sphere,
    UnknownObject,
    defaultRotation,
    defaultScale,
    defaultShadowFlags,
    defaultTransform,
    generateUid,
    instantiate,
} from "../src/index.ts";

describe("generateUid", () => {
    test("returns a non-empty string", () => {
        const uid = generateUid();
        expect(typeof uid).toBe("string");
        expect(uid.length).toBeGreaterThan(0);
    });

    test("returns distinct values", () => {
        expect(generateUid()).not.toBe(generateUid());
    });
});

describe("default transforms", () => {
    test("zero position, zero rotation, unit scale", () => {
        expect({ ...defaultTransform() }).toEqual({ x: 0, y: 0, z: 0 });
        expect({ ...defaultRotation() }).toEqual({ rotX: 0, rotY: 0, rotZ: 0 });
        expect({ ...defaultScale() }).toEqual({ w: 1, h: 1, d: 1 });
    });
});

describe("object construction via classes", () => {
    test("a Box is created with a persisted uid and defaults", () => {
        const box = new Box("Crate");
        expect(typeof box.uid).toBe("string");
        expect(box.type).toBe("Box");
        expect(box.name).toBe("Crate");
        expect(box.materialId).toBe(MATERIAL_GROUND_ID);
        expect(box.transform).toEqual({ x: 0, y: 0, z: 0 });
    });

    test("a Box accepts explicit data", () => {
        const box = new Box("Crate", {
            t: { x: 1, y: 2, z: 3 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            materialId: MATERIAL_METAL_ID,
        });
        expect(box.materialId).toBe(MATERIAL_METAL_ID);
        expect(box.transform.x).toBe(1);
    });
});

describe("shadow flags (task 005)", () => {
    test("Box defaults have castShadows and receiveShadows true", () => {
        const box = new Box("B");
        expect(box.data.castShadows).toBe(true);
        expect(box.data.receiveShadows).toBe(true);
    });

    test("explicit shadow flags are preserved after save()", () => {
        const box = new Box("B", {
            t: defaultTransform(),
            rot: defaultRotation(),
            s: defaultScale(),
            castShadows: false,
            receiveShadows: true,
            materialId: MATERIAL_GROUND_ID,
        });
        const saved = box.save();
        expect(saved.castShadows).toBe(false);
        expect(saved.receiveShadows).toBe(true);
    });

    test("serialize() output includes both shadow flags", () => {
        const box = new Box("B");
        const serialized = box.serialize();
        expect(serialized.data.castShadows).toBe(true);
        expect(serialized.data.receiveShadows).toBe(true);
    });
});

describe("scene serialization round-trip", () => {
    test("save produces JSON-safe data", () => {
        const scene = new RuntimeScene("Level1");
        scene.add(new Box("Crate", {
            t: { x: 1, y: 2, z: 3 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            materialId: MATERIAL_METAL_ID,
        }));

        const data = scene.save();
        expect(() => JSON.parse(JSON.stringify(data))).not.toThrow();
        expect(data.objects[0]!.type).toBe("Box");
    });

    test("load rebuilds the same objects with the same uids", () => {
        const original = new RuntimeScene("Level1");
        const group = new Group("Group");
        const box = new Box("Crate");
        group.add(box);
        original.add(group);

        const reloaded = RuntimeScene.load(original.save());

        expect(reloaded.uid).toBe(original.uid);
        expect(reloaded.findByUid(box.uid)).toBeInstanceOf(Box);
        expect(reloaded.findByUid(group.uid)).toBeInstanceOf(Group);
        expect((reloaded.findByUid(box.uid) as Box).name).toBe("Crate");
    });
});

describe("nested hierarchy traversal", () => {
    function build() {
        const scene = new RuntimeScene("Nested");
        const group = new Group("Group", {
            t: { x: 10, y: 0, z: 0 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            children: [],
        });
        const child = new Box("Child", {
            t: { x: 1, y: 0, z: 0 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            materialId: MATERIAL_GROUND_ID,
        });
        group.add(child);
        scene.add(group);
        return { scene, group, child };
    }

    test("flatten visits parents before children", () => {
        const { scene } = build();
        expect(scene.flatten().map((o) => o.name)).toEqual(["Group", "Child"]);
    });

    test("findByUid reaches nested objects", () => {
        const { scene, child } = build();
        expect(scene.findByUid(child.uid)?.name).toBe("Child");
    });

    test("findParent resolves the nesting", () => {
        const { scene, group, child } = build();
        expect(scene.findParent(child.uid)?.uid).toBe(group.uid);
        expect(scene.findParent(group.uid)).toBeUndefined();
    });
});

describe("local-to-world transform", () => {
    test("parent translation offsets the child world position", () => {
        const group = new Group("Group", {
            t: { x: 10, y: 20, z: 30 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            children: [],
        });
        const child = new Box("Child", {
            t: { x: 1, y: 2, z: 3 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            materialId: MATERIAL_GROUND_ID,
        });
        group.add(child);

        expect(child.worldPosition()).toEqual([11, 22, 33]);
        expect(group.worldPosition()).toEqual([10, 20, 30]);
    });

    test("parent scale multiplies the child offset", () => {
        const group = new Group("Group", {
            t: defaultTransform(),
            rot: defaultRotation(),
            s: { w: 2, h: 2, d: 2 },
            ...defaultShadowFlags(),
            children: [],
        });
        const child = new Box("Child", {
            t: { x: 1, y: 0, z: 0 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            materialId: MATERIAL_GROUND_ID,
        });
        group.add(child);

        expect(child.worldPosition()).toEqual([2, 0, 0]);
    });

    test("world transform is deterministic", () => {
        const group = new Group("Group", {
            t: { x: 5, y: 0, z: 0 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            children: [],
        });
        const child = new Box("Child", {
            t: { x: 1, y: 0, z: 0 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            materialId: MATERIAL_GROUND_ID,
        });
        group.add(child);

        expect(Array.from(child.worldMatrix())).toEqual(
            Array.from(child.worldMatrix()),
        );
    });
});

describe("cyclic hierarchy prevention", () => {
    test("a group cannot contain itself", () => {
        const group = new Group("G");
        expect(() => group.add(group)).toThrow(/Cyclic/);
    });

    test("a group cannot contain its own ancestor", () => {
        const outer = new Group("Outer");
        const inner = new Group("Inner");
        outer.add(inner);
        expect(() => inner.add(outer)).toThrow(/Cyclic/);
    });

    test("adding to a new parent reparents", () => {
        const a = new Group("A");
        const b = new Group("B");
        const box = new Box("Box");
        a.add(box);
        b.add(box);
        expect(a.getChildren()).toHaveLength(0);
        expect(b.getChildren()).toHaveLength(1);
        expect(box.parent).toBe(b);
    });
});

describe("RuntimeFactory", () => {
    test("instantiate builds the right class from data", () => {
        const box = new Box("Crate", {
            t: { x: 1, y: 0, z: 0 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            materialId: MATERIAL_METAL_ID,
        });
        const rebuilt = instantiate(box.serialize());
        expect(rebuilt).toBeInstanceOf(Box);
        expect(rebuilt.uid).toBe(box.uid);
        expect((rebuilt as Box).materialId).toBe(MATERIAL_METAL_ID);
    });

    test("instantiate returns UnknownObject for unregistered type", () => {
        const obj = instantiate({ uid: "x", type: "Nope", data: {} });
        expect(obj).toBeInstanceOf(UnknownObject);
        expect(obj.type).toBe("Nope");
    });

    test("factory restores Plane from serialized data", () => {
        const plane = new Plane("Floor");
        const rebuilt = instantiate(plane.serialize());
        expect(rebuilt).toBeInstanceOf(Plane);
        expect(rebuilt.uid).toBe(plane.uid);
    });

    test("factory restores Sphere from serialized data", () => {
        const sphere = new Sphere("Ball");
        const rebuilt = instantiate(sphere.serialize());
        expect(rebuilt).toBeInstanceOf(Sphere);
        expect(rebuilt.uid).toBe(sphere.uid);
    });

    test("factory restores Cylinder from serialized data", () => {
        const cyl = new Cylinder("Pillar");
        const rebuilt = instantiate(cyl.serialize());
        expect(rebuilt).toBeInstanceOf(Cylinder);
        expect(rebuilt.uid).toBe(cyl.uid);
    });
});

describe("Plane (task 006)", () => {
    test("defaults round-trip through save()", () => {
        const plane = new Plane("Floor");
        const saved = plane.save();
        expect(saved.castShadows).toBe(true);
        expect(saved.receiveShadows).toBe(true);
        expect(saved.t).toEqual({ x: 0, y: 0, z: 0 });
        expect(saved.materialId).toBe(MATERIAL_GROUND_ID);
    });

    test("serialize() is JSON-safe", () => {
        expect(() => JSON.parse(JSON.stringify(new Plane("F").serialize()))).not.toThrow();
    });
});

describe("Sphere (task 006)", () => {
    test("defaults: widthSegments 32, heightSegments 16, shadow flags true", () => {
        const sphere = new Sphere("Ball");
        expect(sphere.data.widthSegments).toBe(32);
        expect(sphere.data.heightSegments).toBe(16);
        expect(sphere.data.castShadows).toBe(true);
        expect(sphere.data.receiveShadows).toBe(true);
        expect(sphere.data.materialId).toBe(MATERIAL_GROUND_ID);
    });

    test("custom segments preserved after save()", () => {
        const sphere = new Sphere("Ball", {
            t: defaultTransform(),
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            materialId: MATERIAL_GROUND_ID,
            widthSegments: 8,
            heightSegments: 4,
        });
        const saved = sphere.save();
        expect(saved.widthSegments).toBe(8);
        expect(saved.heightSegments).toBe(4);
    });
});

describe("Cylinder (task 006)", () => {
    test("defaults: radii 0.5, 32 segments, shadow flags true", () => {
        const cyl = new Cylinder("Pillar");
        expect(cyl.data.radiusTop).toBe(0.5);
        expect(cyl.data.radiusBottom).toBe(0.5);
        expect(cyl.data.radialSegments).toBe(32);
        expect(cyl.data.castShadows).toBe(true);
        expect(cyl.data.receiveShadows).toBe(true);
        expect(cyl.data.materialId).toBe(MATERIAL_GROUND_ID);
    });

    test("cone frustum data preserved after save()", () => {
        const cyl = new Cylinder("Cone", {
            t: defaultTransform(),
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            materialId: MATERIAL_GROUND_ID,
            radiusTop: 0,
            radiusBottom: 0.5,
            radialSegments: 16,
        });
        const saved = cyl.save();
        expect(saved.radiusTop).toBe(0);
        expect(saved.radiusBottom).toBe(0.5);
        expect(saved.radialSegments).toBe(16);
    });
});
