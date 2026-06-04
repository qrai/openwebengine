# Task 008: Light Game Objects

## Goal

Add `PointLight`, `SpotLight`, and `SurfaceLight` game objects to `core` and wire them into render extraction so the renderer receives a typed `LightItem[]` alongside `RenderItem[]` each frame.

## Scope

- `@openwebengine/core` — data interfaces and runtime classes
- `@openwebengine/renderer-webgpu` — light extraction and `LightItem` type
- Shader integration deferred to task 009

## Required Decisions

- Lights are spatial (they have a world position) but are not `IModel` — they carry no mesh or shadow flags.
- Introduce `ILight<TData>` extending `IGameObject<TData>` with a position stored via `WithTransform`.
- Light data does not include `WithRotation` or `WithScale` except where needed (`SpotLight` needs direction via rotation, `SurfaceLight` needs size via scale).
- Colors are CSS strings (like materials); the renderer converts them when uploading uniforms.
- `LightItem` is a plain-data struct (no GPU resources); it mirrors what the PBR shader will consume in task 009.
- All light objects are registered in the existing `RuntimeFactory`.

## Detailed Work

### core — data interfaces

1. Create `core/src/objects/point-light.ts`:
   - `PointLightData`:
     - `t: TransformData`
     - `color: string` (CSS, default `"#ffffff"`)
     - `intensity: number` (default `1`)
     - `range: number` (default `10`)
   - `PointLight extends ILight<PointLightData>` with type `"PointLight"`.

2. Create `core/src/objects/spot-light.ts`:
   - `SpotLightData`:
     - `t: TransformData`
     - `rot: RotationData` (direction)
     - `color: string` (default `"#ffffff"`)
     - `intensity: number` (default `1`)
     - `range: number` (default `10`)
     - `innerAngle: number` (radians, default `Math.PI / 8`)
     - `outerAngle: number` (radians, default `Math.PI / 6`)
   - `SpotLight extends ILight<SpotLightData>` with type `"SpotLight"`.

3. Create `core/src/objects/surface-light.ts`:
   - `SurfaceLightData`:
     - `t: TransformData`
     - `rot: RotationData` (orientation of the emitting surface)
     - `s: ScaleData` (width × height of the surface, depth ignored)
     - `color: string` (default `"#ffffff"`)
     - `intensity: number` (default `1`)
   - `SurfaceLight extends ILight<SurfaceLightData>` with type `"SurfaceLight"`.

### core — ILight base class

4. Add `ILight<TData extends object>` in `core/src/game-object.ts` (or a new `light.ts`):
   - Extends `IGameObject<TData>`.
   - No extra methods at this point; exists to allow `instanceof ILight` checks in extraction.

### core — registration & exports

5. Register `PointLight`, `SpotLight`, `SurfaceLight` in `factory.ts`.
6. Export all from `core/src/index.ts`.

### renderer-webgpu — extraction

7. Add `LightItem` to `extract.ts`:
   ```
   LightPointItem  { kind: "point";   position: [x, y, z]; color: RGBA; intensity: number; range: number }
   LightSpotItem   { kind: "spot";    position: [x, y, z]; direction: [x, y, z]; color: RGBA; intensity: number; range: number; innerAngle: number; outerAngle: number }
   LightSurfaceItem{ kind: "surface"; position: [x, y, z]; normal: [x, y, z]; color: RGBA; intensity: number; width: number; height: number }
   ```
   `LightItem = LightPointItem | LightSpotItem | LightSurfaceItem`
8. Add `extractLightItems(scene: RuntimeScene): LightItem[]` that walks the scene and handles each light type.
   - For `SpotLight` and `SurfaceLight`, compute the world-space direction/normal from the rotation data.
9. Update `renderer-webgpu/src/index.ts` to export `LightItem` and `extractLightItems`.
10. `renderFrame` signature accepts an optional `lights?: LightItem[]` (used in task 009; ignored for now).

### tests

11. `core/tests/`:
    - Each light type serializes and deserializes correctly via factory.
    - Default values are present in saved data.
12. `renderer-webgpu/tests/`:
    - `extractLightItems` returns zero items for a scene with no lights.
    - A scene with one `PointLight` produces one `LightPointItem` with the correct position.
    - A scene with one `SpotLight` produces a `LightSpotItem` with a normalized direction vector.
