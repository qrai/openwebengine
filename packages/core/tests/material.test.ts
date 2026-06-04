import { describe, expect, test } from "bun:test";
import { PbrMaterial } from "../src/index.ts";

/** A standalone material instance for exercising the class behaviour. The
 *  built-in preset instances live in `@openwebengine/assets` and are covered by
 *  that package's tests. */
function sampleMaterial(): PbrMaterial {
    return new PbrMaterial({
        uid: "mat-sample",
        kind: "pbr",
        albedo: "#8a6640",
        metallic: 0,
        roughness: 0.92,
        emissive: "#000000",
        opacity: 1,
    });
}

describe("PbrMaterial.create", () => {
    test("creates a new instance with a random uid", () => {
        const a = PbrMaterial.create();
        const b = PbrMaterial.create();
        expect(typeof a.data.uid).toBe("string");
        expect(a.data.uid).not.toBe(b.data.uid);
    });

    test("applies overrides while keeping defaults for the rest", () => {
        const mat = PbrMaterial.create({ roughness: 0.2, metallic: 0.8 });
        expect(mat.roughness).toBe(0.2);
        expect(mat.metallic).toBe(0.8);
        expect(mat.albedo).toBe("#ffffff");
        expect(mat.opacity).toBe(1);
    });
});

describe("PbrMaterial.instantiate", () => {
    test("returns a new uid each call", () => {
        const src = sampleMaterial();
        const a = src.instantiate();
        const b = src.instantiate();
        expect(a.data.uid).not.toBe(b.data.uid);
        expect(a.data.uid).not.toBe(src.data.uid);
    });

    test("copies data from the source material", () => {
        const src = sampleMaterial();
        const derived = src.instantiate();
        expect(derived.albedo).toBe(src.albedo);
        expect(derived.roughness).toBe(src.roughness);
        expect(derived.metallic).toBe(src.metallic);
    });

    test("overrides are applied without mutating the source", () => {
        const src = sampleMaterial();
        const original = src.roughness;
        const derived = src.instantiate({ roughness: 0.1 });
        expect(derived.roughness).toBe(0.1);
        expect(src.roughness).toBe(original);
    });

    test("kind() returns 'pbr' for derived instances", () => {
        expect(sampleMaterial().instantiate().kind()).toBe("pbr");
    });
});
