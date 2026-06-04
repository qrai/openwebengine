import { describe, expect, test } from "bun:test";
import {
    MATERIAL_GLASS,
    MATERIAL_METAL,
    MATERIAL_GROUND,
    MATERIAL_NEON,
    MATERIAL_REGISTRY,
} from "../src/index.ts";

describe("preset material UIDs are stable", () => {
    test("MATERIAL_GLASS uid is 'mat-glass'", () => {
        expect(MATERIAL_GLASS.data.uid).toBe("mat-glass");
    });
    test("MATERIAL_METAL uid is 'mat-metal'", () => {
        expect(MATERIAL_METAL.data.uid).toBe("mat-metal");
    });
    test("MATERIAL_GROUND uid is 'mat-ground'", () => {
        expect(MATERIAL_GROUND.data.uid).toBe("mat-ground");
    });
    test("MATERIAL_NEON uid is 'mat-neon'", () => {
        expect(MATERIAL_NEON.data.uid).toBe("mat-neon");
    });
});

describe("preset material properties", () => {
    test("MATERIAL_GLASS has low roughness and opacity < 1", () => {
        expect(MATERIAL_GLASS.roughness).toBeLessThan(0.1);
        expect(MATERIAL_GLASS.opacity).toBeLessThan(1);
        expect(MATERIAL_GLASS.metallic).toBe(0);
    });
    test("MATERIAL_METAL has metallic = 1 and low roughness", () => {
        expect(MATERIAL_METAL.metallic).toBe(1);
        expect(MATERIAL_METAL.roughness).toBeLessThan(0.2);
    });
    test("MATERIAL_GROUND has high roughness and zero metallic", () => {
        expect(MATERIAL_GROUND.roughness).toBeGreaterThan(0.7);
        expect(MATERIAL_GROUND.metallic).toBe(0);
    });
    test("MATERIAL_NEON has a non-black emissive", () => {
        expect(MATERIAL_NEON.emissive).not.toBe("#000000");
    });
});

describe("MATERIAL_REGISTRY", () => {
    test("resolves every preset by its id", () => {
        expect(MATERIAL_REGISTRY.get("mat-glass")).toBe(MATERIAL_GLASS);
        expect(MATERIAL_REGISTRY.get("mat-metal")).toBe(MATERIAL_METAL);
        expect(MATERIAL_REGISTRY.get("mat-ground")).toBe(MATERIAL_GROUND);
        expect(MATERIAL_REGISTRY.get("mat-neon")).toBe(MATERIAL_NEON);
    });
    test("has exactly the four built-in materials", () => {
        expect(MATERIAL_REGISTRY.size).toBe(4);
    });
});
