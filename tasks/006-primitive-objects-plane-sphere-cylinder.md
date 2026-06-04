# Task 006: Primitive Objects — Plane, Sphere, Cylinder

## Goal

Add `Plane`, `Sphere`, and `Cylinder` game objects to `core`, generate their GPU geometry in `renderer-webgpu`, and include them in render extraction.

## Scope

- `@openwebengine/core` — data models and runtime classes
- `@openwebengine/renderer-webgpu` — mesh generation and extraction
- All three objects share `Spatial & WithShadowFlags` (task 005 must land first)

## Required Decisions

- Geometry is generated procedurally on the CPU at init; no external assets needed.
- `Sphere` uses a UV sphere (configurable `widthSegments` and `heightSegments` in data, defaults 32/16).
- `Cylinder` caps are included; `radiusTop` and `radiusBottom` allow cones.
- `Plane` lies in the XZ plane (Y-up), size driven by `ScaleData`.
- Vertex layout stays `float32x3` (position only) to match the existing pipeline.
- `PrimitiveId` expands to `"unit-cube" | "plane" | "sphere" | "cylinder"`.
- Indices use `uint32` for sphere/cylinder (vertex count can exceed 65535).
- Mesh buffers are created once per primitive type and shared across all instances.

## Detailed Work

### core

1. Create `core/src/objects/plane.ts`:
   - `PlaneData extends Spatial & WithShadowFlags` — no extra fields needed.
   - `Plane extends IModel<PlaneData>` with type `"Plane"`.
   - `save()` returns `{ ...this.data }`.
2. Create `core/src/objects/sphere.ts`:
   - `SphereData extends Spatial & WithShadowFlags` with `widthSegments: number` and `heightSegments: number`.
   - `Sphere extends IModel<SphereData>` with type `"Sphere"`.
   - Defaults: `widthSegments: 32`, `heightSegments: 16`.
3. Create `core/src/objects/cylinder.ts`:
   - `CylinderData extends Spatial & WithShadowFlags` with `radiusTop: number`, `radiusBottom: number`, `radialSegments: number`.
   - `Cylinder extends IModel<CylinderData>` with type `"Cylinder"`.
   - Defaults: `radiusTop: 0.5`, `radiusBottom: 0.5`, `radialSegments: 32`.
4. Register `Plane`, `Sphere`, `Cylinder` in `factory.ts`.
5. Export all three from `core/src/index.ts`.

### renderer-webgpu

6. Add geometry builders in `mesh.ts`:
   - `buildPlaneMesh(): { vertices: Float32Array; indices: Uint16Array }` — unit quad in XZ.
   - `buildSphereMesh(w: number, h: number): { vertices: Float32Array; indices: Uint32Array }`.
   - `buildCylinderMesh(rTop: number, rBot: number, segs: number): { vertices: Float32Array; indices: Uint32Array }`.
7. Store per-primitive GPU buffers inside `WebGPURenderer` (vertex + index buffer pairs), created lazily on first `renderFrame` that includes that primitive.
8. Expand `PrimitiveId` to include `"plane" | "sphere" | "cylinder"`.
9. Update `extract.ts` to emit `RenderItem` for `Plane`, `Sphere`, and `Cylinder` with the correct `primitiveId`.
   - Use `object.color` from `BoxData`-style field; for new objects that have no `color`, default to `[1, 1, 1, 1]` — will be replaced by material in task 007.
10. Update `renderFrame` to select the correct buffer pair per `primitiveId`.
11. Use `uint32` index format for sphere/cylinder draw calls.

### tests

12. Unit tests in `core/tests/`:
    - Default data round-trips through `save()` and `serialize()`.
    - Shadow flags default to `true`.
    - Factory restores all three types from serialized data.
13. Unit tests in `renderer-webgpu/tests/`:
    - `buildSphereMesh` produces the right vertex and index count for a given segment count.
    - `buildCylinderMesh` produces the right count and is closed at both caps.
