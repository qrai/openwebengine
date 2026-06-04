import {
    type IMaterial,
    type MaterialData,
    MATERIAL_GLASS_ID,
    MATERIAL_GROUND_ID,
    MATERIAL_METAL_ID,
    MATERIAL_NEON_ID,
    PbrMaterial,
} from "@openwebengine/core";

/**
 * Built-in material catalogue. `core` defines the material *classes* and the
 * stable id strings; the concrete preset *instances* live here, so scene
 * objects (in `core`) reference them by id only and never import an instance.
 */

/** Smooth frosted glass — slightly translucent blue-white with no emissive. */
export const MATERIAL_GLASS = new PbrMaterial({
    uid: MATERIAL_GLASS_ID,
    kind: "pbr",
    albedo: "#c8e8ff",
    metallic: 0,
    roughness: 0.0,
    emissive: "#000000",
    opacity: 0.45,
});

/** Polished brushed steel — near-perfect specular with very low roughness. */
export const MATERIAL_METAL = new PbrMaterial({
    uid: MATERIAL_METAL_ID,
    kind: "pbr",
    albedo: "#d4d4d4",
    metallic: 1,
    roughness: 0.05,
    emissive: "#000000",
    opacity: 1,
});

/** Earthy ground — rough, non-metallic clay-brown. */
export const MATERIAL_GROUND = new PbrMaterial({
    uid: MATERIAL_GROUND_ID,
    kind: "pbr",
    albedo: "#8a6640",
    metallic: 0,
    roughness: 0.92,
    emissive: "#000000",
    opacity: 1,
});

/** Neon tube — near-black body, vivid cyan-green emissive (8× boosted in shader). */
export const MATERIAL_NEON = new PbrMaterial({
    uid: MATERIAL_NEON_ID,
    kind: "pbr",
    albedo: "#080810",
    metallic: 0,
    roughness: 0.05,
    emissive: "#00ffbb",
    opacity: 1,
});

/** All built-in materials, keyed by `materialId` — pass to the renderer. */
export const MATERIAL_REGISTRY: Map<string, IMaterial<MaterialData>> = new Map([
    [MATERIAL_GLASS_ID,  MATERIAL_GLASS],
    [MATERIAL_METAL_ID,  MATERIAL_METAL],
    [MATERIAL_GROUND_ID, MATERIAL_GROUND],
    [MATERIAL_NEON_ID,   MATERIAL_NEON],
]);
