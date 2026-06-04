import { describe, expect, test } from "bun:test";
import {
    ILight,
    PointLight,
    RuntimeScene,
    SpotLight,
    SurfaceLight,
    instantiate,
} from "../src/index.ts";

describe("PointLight", () => {
    test("has correct type and defaults", () => {
        const light = new PointLight("Bulb");
        expect(light.type).toBe("PointLight");
        expect(light.data.color).toBe("#ffffff");
        expect(light.data.intensity).toBe(1);
        expect(light.data.range).toBe(10);
        expect(light.data.t).toEqual({ x: 0, y: 0, z: 0 });
    });

    test("is an instance of ILight", () => {
        expect(new PointLight("L")).toBeInstanceOf(ILight);
    });

    test("save() round-trips all fields", () => {
        const light = new PointLight("Warm", {
            t: { x: 1, y: 2, z: 3 },
            color: "#ffaa00",
            intensity: 2.5,
            range: 20,
        });
        const saved = light.save();
        expect(saved.t).toEqual({ x: 1, y: 2, z: 3 });
        expect(saved.color).toBe("#ffaa00");
        expect(saved.intensity).toBe(2.5);
        expect(saved.range).toBe(20);
    });

    test("serialize() is JSON-safe", () => {
        const s = new PointLight("L").serialize();
        expect(() => JSON.parse(JSON.stringify(s))).not.toThrow();
    });

    test("position getter reflects transform", () => {
        const light = new PointLight("L", {
            t: { x: 5, y: 6, z: 7 },
            color: "#ffffff",
            intensity: 1,
            range: 10,
        });
        expect(light.position).toEqual({ x: 5, y: 6, z: 7 });
    });
});

describe("SpotLight", () => {
    test("has correct type and defaults", () => {
        const light = new SpotLight("Spot");
        expect(light.type).toBe("SpotLight");
        expect(light.data.color).toBe("#ffffff");
        expect(light.data.intensity).toBe(1);
        expect(light.data.range).toBe(10);
        expect(light.data.innerAngle).toBeCloseTo(Math.PI / 8);
        expect(light.data.outerAngle).toBeCloseTo(Math.PI / 6);
        expect(light.data.rot).toEqual({ rotX: 0, rotY: 0, rotZ: 0 });
    });

    test("is an instance of ILight", () => {
        expect(new SpotLight("S")).toBeInstanceOf(ILight);
    });

    test("save() round-trips all fields", () => {
        const light = new SpotLight("Stage", {
            t: { x: 0, y: 5, z: 0 },
            rot: { rotX: Math.PI / 4, rotY: 0, rotZ: 0 },
            color: "#ffffff",
            intensity: 3,
            range: 15,
            innerAngle: 0.2,
            outerAngle: 0.4,
        });
        const saved = light.save();
        expect(saved.innerAngle).toBeCloseTo(0.2);
        expect(saved.outerAngle).toBeCloseTo(0.4);
        expect(saved.rot.rotX).toBeCloseTo(Math.PI / 4);
    });

    test("serialize() is JSON-safe", () => {
        const s = new SpotLight("S").serialize();
        expect(() => JSON.parse(JSON.stringify(s))).not.toThrow();
    });
});

describe("SurfaceLight", () => {
    test("has correct type and defaults", () => {
        const light = new SurfaceLight("Panel");
        expect(light.type).toBe("SurfaceLight");
        expect(light.data.color).toBe("#ffffff");
        expect(light.data.intensity).toBe(1);
        expect(light.data.s).toEqual({ w: 1, h: 1, d: 1 });
        expect(light.data.rot).toEqual({ rotX: 0, rotY: 0, rotZ: 0 });
    });

    test("is an instance of ILight", () => {
        expect(new SurfaceLight("P")).toBeInstanceOf(ILight);
    });

    test("save() round-trips all fields", () => {
        const light = new SurfaceLight("Ceiling", {
            t: { x: 0, y: 3, z: 0 },
            rot: { rotX: Math.PI, rotY: 0, rotZ: 0 },
            s: { w: 2, h: 2, d: 1 },
            color: "#e8d8c0",
            intensity: 0.8,
        });
        const saved = light.save();
        expect(saved.s.w).toBe(2);
        expect(saved.s.h).toBe(2);
        expect(saved.color).toBe("#e8d8c0");
        expect(saved.intensity).toBeCloseTo(0.8);
    });

    test("serialize() is JSON-safe", () => {
        const s = new SurfaceLight("P").serialize();
        expect(() => JSON.parse(JSON.stringify(s))).not.toThrow();
    });
});

describe("Light factory round-trip", () => {
    test("PointLight serializes and deserializes via RuntimeFactory", () => {
        const original = new PointLight("Bulb", {
            t: { x: 1, y: 2, z: 3 },
            color: "#ff0000",
            intensity: 2,
            range: 15,
        });
        const rebuilt = instantiate(original.serialize());
        expect(rebuilt).toBeInstanceOf(PointLight);
        expect(rebuilt.uid).toBe(original.uid);
        expect((rebuilt as PointLight).data.color).toBe("#ff0000");
        expect((rebuilt as PointLight).data.range).toBe(15);
    });

    test("SpotLight serializes and deserializes via RuntimeFactory", () => {
        const original = new SpotLight("Cone");
        const rebuilt = instantiate(original.serialize());
        expect(rebuilt).toBeInstanceOf(SpotLight);
        expect(rebuilt.uid).toBe(original.uid);
        expect((rebuilt as SpotLight).data.innerAngle).toBeCloseTo(Math.PI / 8);
    });

    test("SurfaceLight serializes and deserializes via RuntimeFactory", () => {
        const original = new SurfaceLight("Panel");
        const rebuilt = instantiate(original.serialize());
        expect(rebuilt).toBeInstanceOf(SurfaceLight);
        expect(rebuilt.uid).toBe(original.uid);
        expect((rebuilt as SurfaceLight).data.s.w).toBe(1);
    });

    test("lights survive a RuntimeScene save/load cycle", () => {
        const scene = new RuntimeScene("Lit");
        const point = new PointLight("Sun");
        const spot = new SpotLight("Stage");
        scene.add(point);
        scene.add(spot);

        const loaded = RuntimeScene.load(scene.save());
        expect(loaded.findByUid(point.uid)).toBeInstanceOf(PointLight);
        expect(loaded.findByUid(spot.uid)).toBeInstanceOf(SpotLight);
    });
});
