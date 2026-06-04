import { describe, expect, test } from "bun:test";
import {
    PointLight,
    RuntimeScene,
    SpotLight,
    SurfaceLight,
} from "@openwebengine/core";
import { extractLightItems } from "../src/extract.ts";

function emptyScene(): RuntimeScene {
    return new RuntimeScene("Empty");
}

describe("extractLightItems — empty scene", () => {
    test("returns an empty array when there are no lights", () => {
        expect(extractLightItems(emptyScene())).toEqual([]);
    });
});

describe("extractLightItems — PointLight", () => {
    test("produces one LightPointItem from a PointLight in the scene", () => {
        const scene = emptyScene();
        const light = new PointLight("Sun", {
            t: { x: 1, y: 2, z: 3 },
            color: "#ffffff",
            intensity: 1.5,
            range: 20,
        });
        scene.add(light);

        const items = extractLightItems(scene);
        expect(items).toHaveLength(1);

        const item = items[0]!;
        expect(item.kind).toBe("point");
        if (item.kind !== "point") return;

        expect(item.position).toEqual([1, 2, 3]);
        expect(item.intensity).toBeCloseTo(1.5);
        expect(item.range).toBe(20);
        expect(item.color).toEqual([1, 1, 1, 1]);
    });

    test("position matches the PointLight transform data", () => {
        const scene = emptyScene();
        scene.add(new PointLight("P", {
            t: { x: 5, y: 10, z: -3 },
            color: "#ffffff",
            intensity: 1,
            range: 10,
        }));
        const [item] = extractLightItems(scene);
        expect(item!.kind).toBe("point");
        if (item!.kind !== "point") return;
        expect(item!.position).toEqual([5, 10, -3]);
    });

    test("CSS color is converted to RGBA", () => {
        const scene = emptyScene();
        scene.add(new PointLight("Warm", {
            t: { x: 0, y: 0, z: 0 },
            color: "#ff0000",
            intensity: 1,
            range: 10,
        }));
        const [item] = extractLightItems(scene);
        if (item!.kind !== "point") return;
        expect(item!.color[0]).toBeCloseTo(1);
        expect(item!.color[1]).toBeCloseTo(0);
        expect(item!.color[2]).toBeCloseTo(0);
        expect(item!.color[3]).toBe(1);
    });
});

describe("extractLightItems — SpotLight", () => {
    test("produces one LightSpotItem from a SpotLight in the scene", () => {
        const scene = emptyScene();
        scene.add(new SpotLight("Cone"));

        const items = extractLightItems(scene);
        expect(items).toHaveLength(1);
        expect(items[0]!.kind).toBe("spot");
    });

    test("direction is normalized (unit length)", () => {
        const scene = emptyScene();
        scene.add(new SpotLight("Cone", {
            t: { x: 0, y: 5, z: 0 },
            rot: { rotX: Math.PI / 4, rotY: Math.PI / 6, rotZ: 0 },
            color: "#ffffff",
            intensity: 1,
            range: 10,
            innerAngle: Math.PI / 8,
            outerAngle: Math.PI / 6,
        }));

        const [item] = extractLightItems(scene);
        if (item!.kind !== "spot") return;
        const [dx, dy, dz] = item!.direction;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        expect(len).toBeCloseTo(1);
    });

    test("default rotation (0,0,0) produces forward direction [0,0,-1]", () => {
        const scene = emptyScene();
        scene.add(new SpotLight("Default"));

        const [item] = extractLightItems(scene);
        if (item!.kind !== "spot") return;
        const [dx, dy, dz] = item!.direction;
        expect(dx).toBeCloseTo(0);
        expect(dy).toBeCloseTo(0);
        expect(dz).toBeCloseTo(-1);
    });

    test("rotY=PI/2 rotates direction to -X axis", () => {
        const scene = emptyScene();
        scene.add(new SpotLight("Left", {
            t: { x: 0, y: 0, z: 0 },
            rot: { rotX: 0, rotY: Math.PI / 2, rotZ: 0 },
            color: "#ffffff",
            intensity: 1,
            range: 10,
            innerAngle: Math.PI / 8,
            outerAngle: Math.PI / 6,
        }));

        const [item] = extractLightItems(scene);
        if (item!.kind !== "spot") return;
        const [dx, dy, dz] = item!.direction;
        expect(dx).toBeCloseTo(-1);
        expect(dy).toBeCloseTo(0);
        expect(dz).toBeCloseTo(0);
    });

    test("innerAngle and outerAngle are copied through", () => {
        const scene = emptyScene();
        scene.add(new SpotLight("S", {
            t: { x: 0, y: 0, z: 0 },
            rot: { rotX: 0, rotY: 0, rotZ: 0 },
            color: "#ffffff",
            intensity: 1,
            range: 10,
            innerAngle: 0.2,
            outerAngle: 0.5,
        }));
        const [item] = extractLightItems(scene);
        if (item!.kind !== "spot") return;
        expect(item!.innerAngle).toBeCloseTo(0.2);
        expect(item!.outerAngle).toBeCloseTo(0.5);
    });
});

describe("extractLightItems — SurfaceLight", () => {
    test("produces one LightSurfaceItem from a SurfaceLight in the scene", () => {
        const scene = emptyScene();
        scene.add(new SurfaceLight("Panel"));

        const items = extractLightItems(scene);
        expect(items).toHaveLength(1);
        expect(items[0]!.kind).toBe("surface");
    });

    test("normal is normalized (unit length)", () => {
        const scene = emptyScene();
        scene.add(new SurfaceLight("Ceiling", {
            t: { x: 0, y: 3, z: 0 },
            rot: { rotX: Math.PI / 3, rotY: Math.PI / 5, rotZ: 0 },
            s: { w: 2, h: 2, d: 1 },
            color: "#ffffff",
            intensity: 1,
        }));
        const [item] = extractLightItems(scene);
        if (item!.kind !== "surface") return;
        const [nx, ny, nz] = item!.normal;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        expect(len).toBeCloseTo(1);
    });

    test("width and height come from ScaleData w and h", () => {
        const scene = emptyScene();
        scene.add(new SurfaceLight("BigPanel", {
            t: { x: 0, y: 0, z: 0 },
            rot: { rotX: 0, rotY: 0, rotZ: 0 },
            s: { w: 4, h: 3, d: 1 },
            color: "#ffffff",
            intensity: 1,
        }));
        const [item] = extractLightItems(scene);
        if (item!.kind !== "surface") return;
        expect(item!.width).toBe(4);
        expect(item!.height).toBe(3);
    });
});

describe("extractLightItems — mixed scene", () => {
    test("extracts all three light types from one scene", () => {
        const scene = emptyScene();
        scene.add(new PointLight("P"));
        scene.add(new SpotLight("S"));
        scene.add(new SurfaceLight("A"));

        const items = extractLightItems(scene);
        expect(items).toHaveLength(3);
        expect(items.map((i) => i.kind).sort()).toEqual(["point", "spot", "surface"]);
    });
});
