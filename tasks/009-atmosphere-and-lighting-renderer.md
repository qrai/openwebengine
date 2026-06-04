# Task 009: Atmosphere & Lighting Renderer

## Goal

Add the `Lighting` game object (global atmosphere, procedural skybox, directional sun light), connect all light types from task 008 into the PBR shader from task 007, and implement shadow pass scaffolding on models that have `castShadows: true`.

## Scope

- `@openwebengine/core` — `Lighting` game object
- `@openwebengine/renderer-webgpu` — skybox pass, shadow pass, PBR shader with real lights

## Required Decisions

- `Lighting` is a singleton-like game object; only one per scene is meaningful. The renderer uses the first one found.
- Procedural skybox uses a full-screen triangle pass (no mesh); the sky color and sun disk are derived from atmosphere params.
- Shadow maps use one 2K `depth24plus` texture per directional (sun) light. Point/spot/surface shadow maps are out of scope for this task.
- The PBR shader from task 007 used a hardcoded light; this task replaces it with dynamic uniforms for up to `MAX_POINT_LIGHTS = 8`, `MAX_SPOT_LIGHTS = 4`, and `1` directional (sun) light.
- Atmosphere params drive the skybox fragment shader (Rayleigh + Mie scattering approximation, or a simpler gradient with a sun disk is acceptable).
- `Lighting` does not extend `IModel` — it has no transform.

## Detailed Work

### core — Lighting game object

1. Create `core/src/objects/lighting.ts`:
   - `AtmosphereData`:
     - `sunDirection: [number, number, number]` (unit vector, default `[0.3, 0.8, 0.5]`)
     - `sunColor: string` (CSS, default `"#fff4e0"`)
     - `sunIntensity: number` (default `5`)
     - `skyColorZenith: string` (default `"#2a7cbe"`)
     - `skyColorHorizon: string` (default `"#c0d8f0"`)
     - `fogColor: string` (default `"#c0d8f0"`)
     - `fogDensity: number` (default `0`)
   - `LightingData`:
     - `atmosphere: AtmosphereData`
   - `Lighting extends IGameObject<LightingData>` with type `"Lighting"`.
2. Register `Lighting` in `factory.ts`.
3. Export from `core/src/index.ts`.

### renderer-webgpu — atmosphere extraction

4. Add `AtmosphereItem` to `extract.ts` matching `AtmosphereData`.
5. Add `extractAtmosphere(scene): AtmosphereItem | null` — returns the first `Lighting` found or `null`.

### renderer-webgpu — light uniform buffers

6. Define WGSL struct layout for lights:
   - `PointLightGpu`: `position vec3`, `range f32`, `color vec3`, `intensity f32` — 32 bytes.
   - `SpotLightGpu`: adds `direction vec3`, `innerAngle f32`, `outerAngle f32`, `_pad f32` — 48 bytes.
   - `DirectionalLightGpu`: `direction vec3`, `intensity f32`, `color vec3`, `_pad f32` — 32 bytes.
7. Create a `LightBuffer` class that packs `LightItem[]` and `AtmosphereItem | null` into a `GPUBuffer` with the above layout.
   - Use a storage buffer (read-only in shader) for point and spot arrays.
   - Use a uniform buffer for the single directional light.

### renderer-webgpu — PBR shader update

8. Update the WGSL shader (`shader.ts`) to consume light data:
   - Remove the hardcoded light from task 007.
   - Add `@group(1) @binding(0)` for `DirectionalLightGpu`.
   - Add `@group(1) @binding(1)` for `array<PointLightGpu, 8>`.
   - Add `@group(1) @binding(2)` for `array<SpotLightGpu, 4>`.
   - Add `@group(1) @binding(3)` for atmosphere fog params.
   - Accumulate PBR contribution from each active light.
   - Apply exponential fog as a final post-blend step.

### renderer-webgpu — skybox pass

9. Add `SkyboxPass` class:
   - Renders a full-screen triangle with a skybox WGSL shader.
   - Shader computes view direction from `viewProj` inverse and `@builtin(position)`.
   - Outputs gradient from `skyColorZenith` to `skyColorHorizon` with a sun disk around `sunDirection`.
   - Runs before the main opaque pass (clear color becomes irrelevant).
10. Wire `SkyboxPass` into `WebGPURenderer.renderFrame`.

### renderer-webgpu — shadow pass scaffold

11. Add `ShadowPass` class:
    - Allocates a `2048×2048` `depth24plus` shadow map texture.
    - Renders all `RenderItem` where the corresponding object has `castShadows: true` using a depth-only pipeline.
    - Exposes the shadow texture view for consumption by the main pass.
    - Computes a light-space matrix from the sun direction (orthographic projection).
12. Extend `RenderItem` with `castShadows: boolean` and `receiveShadows: boolean` (populated by `extractRenderItems` from the object's data).
13. In the PBR shader, add shadow sampling from the shadow map with a simple PCF 3×3 kernel.

### renderer-webgpu — renderFrame

14. Update `WebGPURenderer.renderFrame`:
    - Accept `atmosphere: AtmosphereItem | null` and `lights: LightItem[]`.
    - Execute in order: shadow pass → skybox pass → opaque pass.
    - Upload `LightBuffer` before the opaque pass.

### tests

15. `core/tests/`:
    - `Lighting` serializes and deserializes correctly.
    - All `AtmosphereData` defaults are present in saved data.
16. `renderer-webgpu/tests/`:
    - `extractAtmosphere` returns `null` for a scene with no `Lighting`.
    - `LightBuffer` packs zero lights into a zero-filled buffer without errors.
    - Skybox WGSL compiles without errors.
    - Shadow WGSL (depth-only variant) compiles without errors.
