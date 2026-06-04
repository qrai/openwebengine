# Task 007: Material System

## Goal

Introduce a material system with PBR as the default, four named presets (glass, metal, ground, neon), and the ability to instantiate a custom material from a base. Replace the per-object `color` field with a `materialId` asset reference on all `IModel` objects.

## Scope

- `@openwebengine/core` — data interfaces and runtime material classes
- `@openwebengine/renderer-webgpu` — material resolution and updated shader uniforms
- No `@openwebengine/assets` wiring yet — material instances are stored inline on the scene for now

## Required Decisions

- Material data lives in `core/src/material.ts`; runtime classes implement `IMaterial`.
- Objects reference a material by `materialId: string`; the renderer resolves GPU data from a `MaterialRegistry` passed into `renderFrame`.
- `MaterialRegistry` maps `materialId → IMaterial` and is populated by whoever owns the scene (runtime or editor).
- `color` is removed from `BoxData`; all `IModel` data now uses `materialId` instead.
- PBR shader replaces the flat-color shader from phase 1 (world-space normals required; update vertex layout to `float32x6`: position + normal).
- Preset materials are singleton instances exported from `core`; they are not serialized — only `materialId` is serialized.
- Custom materials are created via `PbrMaterial.instantiate(overrides)` which returns a new `PbrMaterial` with a fresh UID.

## Detailed Work

### core — data

1. Create `core/src/material.ts`:
   - `MaterialData` interface: `uid: string`, `kind: string`.
   - `PbrMaterialData extends MaterialData`:
     - `kind: "pbr"`
     - `albedo: string` (CSS color, default `"#ffffff"`)
     - `metallic: number` (0–1, default `0`)
     - `roughness: number` (0–1, default `0.5`)
     - `emissive: string` (CSS color, default `"#000000"`)
     - `opacity: number` (0–1, default `1`)
   - Preset data for `"glass"`, `"metal"`, `"ground"`, `"neon"` as typed constants.

### core — runtime

2. `IMaterial<TData extends MaterialData>` abstract class:
   - Holds `data: TData`.
   - Abstract `kind(): TData["kind"]`.
3. `PbrMaterial extends IMaterial<PbrMaterialData>`:
   - Constructor accepts full `PbrMaterialData` or partial overrides merged against defaults.
   - `instantiate(overrides?: Partial<PbrMaterialData>): PbrMaterial` — returns new instance with new UID.
   - Getters: `albedo`, `metallic`, `roughness`, `emissive`, `opacity`.
4. Preset singletons exported from `core/src/material.ts`:
   - `MATERIAL_GLASS`: low roughness, high transparency, metallic 0.
   - `MATERIAL_METAL`: roughness 0.1, metallic 1, albedo gray.
   - `MATERIAL_GROUND`: roughness 0.9, metallic 0, earthy albedo.
   - `MATERIAL_NEON`: emissive set to a vivid color, roughness 0.1.
5. Export everything from `core/src/index.ts`.

### core — model objects

6. Remove `color: string` from `BoxData`; add `materialId: string` (default: `MATERIAL_GROUND.data.uid`).
7. Update `Box` constructor default data accordingly.
8. Add `materialId: string` to `PlaneData`, `SphereData`, `CylinderData` from task 006.

### renderer-webgpu — shader

9. Update `shader.ts` to a PBR-capable WGSL shader:
   - Vertex input: position `vec3<f32>` + normal `vec3<f32>`.
   - Uniforms group 0: `model mat4x4`, `viewProj mat4x4`, `normalMatrix mat3x3`, `cameraPos vec3`.
   - Material uniform group 1 (or appended to group 0 for now): `albedo vec4`, `metallic f32`, `roughness f32`, `emissive vec3`.
   - Implement a minimal Cook-Torrance BRDF (GGX NDF, Smith geometry, Schlick Fresnel).
   - Use a single hardcoded directional light as a placeholder until task 009 adds real lights.

### renderer-webgpu — mesh

10. Update all geometry builders (`mesh.ts`) to interleave normals with positions (`float32x6`).
    - `UNIT_CUBE_VERTICES` gains per-face normals.
    - `buildPlaneMesh` normal is `(0, 1, 0)`.
    - `buildSphereMesh` normals are the normalized positions.
    - `buildCylinderMesh` normals computed per segment.

### renderer-webgpu — pipeline & extraction

11. Update `WebGPURenderer` vertex buffer layout to `arrayStride: 24` (6 floats × 4 bytes).
12. Add a `MaterialRegistry` type (`Map<string, IMaterial>`).
13. Update `renderFrame` signature to accept a `MaterialRegistry`.
14. Update `RenderItem` to carry `materialId: string` instead of `color: RGBA`.
15. Update `extractRenderItems` to emit `materialId` from the object's data.
16. Renderer resolves `materialId → IMaterial`, reads PBR params, uploads them in the uniform buffer.
17. Compute `normalMatrix` (inverse transpose of the upper-left 3×3 of `model`) on CPU; upload alongside model.

### tests

18. `core/tests/` — material instantiation:
    - `PbrMaterial.instantiate()` returns a new UID.
    - Preset UIDs are stable (not randomly generated).
    - Overriding `roughness` does not mutate the preset.
19. `renderer-webgpu/tests/` — shader compilation:
    - WGSL source parses without syntax errors (use `device.createShaderModule` and check for errors).
    - Uniform stride is still a multiple of 256.
