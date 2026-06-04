import { describe, expect, test } from "bun:test";
import { IGameObject, Lighting, RuntimeScene, instantiate } from "../src/index.ts";

describe("Lighting — construction and defaults", () => {
    test("has correct type string", () => {
        const l = new Lighting("Sky");
        expect(l.type).toBe("Lighting");
    });

    test("is an instance of IGameObject", () => {
        expect(new Lighting("Sky")).toBeInstanceOf(IGameObject);
    });

    test("default sunDirection is [0.3, 0.8, 0.5]", () => {
        const l = new Lighting("Sky");
        expect(l.data.atmosphere.sunDirection).toEqual([0.3, 0.8, 0.5]);
    });

    test("default sunColor is #fff4e0", () => {
        expect(new Lighting("Sky").data.atmosphere.sunColor).toBe("#fff4e0");
    });

    test("default sunIntensity is 5", () => {
        expect(new Lighting("Sky").data.atmosphere.sunIntensity).toBe(5);
    });

    test("default skyColorZenith is #2a7cbe", () => {
        expect(new Lighting("Sky").data.atmosphere.skyColorZenith).toBe("#2a7cbe");
    });

    test("default skyColorHorizon is #c0d8f0", () => {
        expect(new Lighting("Sky").data.atmosphere.skyColorHorizon).toBe("#c0d8f0");
    });

    test("default fogColor is #c0d8f0", () => {
        expect(new Lighting("Sky").data.atmosphere.fogColor).toBe("#c0d8f0");
    });

    test("default fogDensity is 0", () => {
        expect(new Lighting("Sky").data.atmosphere.fogDensity).toBe(0);
    });

    test("all AtmosphereData defaults are present in a fresh Lighting", () => {
        const { atmosphere: a } = new Lighting("Sky").data;
        expect(a).toHaveProperty("sunDirection");
        expect(a).toHaveProperty("sunColor");
        expect(a).toHaveProperty("sunIntensity");
        expect(a).toHaveProperty("skyColorZenith");
        expect(a).toHaveProperty("skyColorHorizon");
        expect(a).toHaveProperty("fogColor");
        expect(a).toHaveProperty("fogDensity");
    });
});

describe("Lighting — save / serialize", () => {
    test("save() returns a copy of atmosphere data", () => {
        const l    = new Lighting("Sky");
        const data = l.save();
        expect(data.atmosphere.sunIntensity).toBe(5);
        expect(data.atmosphere.fogDensity).toBe(0);
    });

    test("save() does not return the same object reference (shallow copy)", () => {
        const l = new Lighting("Sky");
        expect(l.save().atmosphere).not.toBe(l.data.atmosphere);
    });

    test("serialize() produces a JSON-safe object", () => {
        const s = new Lighting("Sky").serialize();
        expect(() => JSON.parse(JSON.stringify(s))).not.toThrow();
    });

    test("serialized type field is 'Lighting'", () => {
        expect(new Lighting("Sky").serialize().type).toBe("Lighting");
    });

    test("serialized data contains atmosphere with all defaults", () => {
        const data = new Lighting("Sky").serialize().data;
        expect(data.atmosphere.sunDirection).toEqual([0.3, 0.8, 0.5]);
        expect(data.atmosphere.fogDensity).toBe(0);
    });
});

describe("Lighting — custom data", () => {
    test("custom atmosphere data is preserved in save()", () => {
        const l = new Lighting("Sunset", {
            atmosphere: {
                sunDirection:    [0.1, 0.5, 0.8],
                sunColor:        "#ff8800",
                sunIntensity:    8,
                skyColorZenith:  "#0a1a3a",
                skyColorHorizon: "#ff4400",
                fogColor:        "#cc4400",
                fogDensity:      0.02,
            },
        });
        const saved = l.save();
        expect(saved.atmosphere.sunDirection).toEqual([0.1, 0.5, 0.8]);
        expect(saved.atmosphere.sunColor).toBe("#ff8800");
        expect(saved.atmosphere.sunIntensity).toBe(8);
        expect(saved.atmosphere.fogDensity).toBeCloseTo(0.02);
    });
});

describe("Lighting — factory round-trip", () => {
    test("serializes and deserializes via instantiate()", () => {
        const original = new Lighting("Sky");
        const rebuilt  = instantiate(original.serialize());
        expect(rebuilt).toBeInstanceOf(Lighting);
        expect(rebuilt.uid).toBe(original.uid);
    });

    test("atmosphere data survives the round-trip", () => {
        const original = new Lighting("Foggy", {
            atmosphere: {
                sunDirection:    [0.0, 1.0, 0.0],
                sunColor:        "#ffffff",
                sunIntensity:    3,
                skyColorZenith:  "#000000",
                skyColorHorizon: "#888888",
                fogColor:        "#aaaaaa",
                fogDensity:      0.05,
            },
        });
        const rebuilt = instantiate(original.serialize()) as Lighting;
        expect(rebuilt.data.atmosphere.sunIntensity).toBe(3);
        expect(rebuilt.data.atmosphere.fogDensity).toBeCloseTo(0.05);
        expect(rebuilt.data.atmosphere.sunDirection).toEqual([0.0, 1.0, 0.0]);
    });

    test("Lighting survives a RuntimeScene save/load cycle", () => {
        const scene   = new RuntimeScene("Test");
        const lighting = new Lighting("Sun");
        scene.add(lighting);

        const loaded = RuntimeScene.load(scene.save());
        const found  = loaded.findByUid(lighting.uid);
        expect(found).toBeInstanceOf(Lighting);
        expect((found as Lighting).data.atmosphere.sunColor).toBe("#fff4e0");
    });
});
