# Task 004: WebGPU Renderer and Render Extraction

## Goal

Implement the Phase 1 render path: extract renderable scene data from runtime/core state and draw basic objects through WebGPU.

## Scope

- `@openwebengine/renderer-webgpu`
- Renderer initialization
- Canvas/device/context setup
- Render extraction contract
- Built-in box mesh
- Basic color shader
- Transform upload
- Resize handling

## Detailed Work

1. Define renderer initialization options.
2. Initialize WebGPU:
   - detect `navigator.gpu`
   - request adapter
   - request device
   - configure canvas context
   - handle device loss
3. Define renderer-owned resources:
   - device
   - context
   - pipelines
   - buffers
   - built-in meshes
4. Define render extraction input/output:
   - object UID
   - object type
   - world transform
   - color/material reference for Phase 1
   - mesh or primitive ID
5. Ensure extracted render data contains no `GPU*` objects.
6. Extract renderable boxes from the scene hierarchy.
7. Create a built-in cube mesh.
8. Create a basic shader and pipeline for colored boxes.
9. Upload transform/color data for one or more boxes.
10. Render a frame.
11. Handle canvas resize.
12. Add smoke testing for:
    - unsupported WebGPU path
    - successful initialization in a WebGPU-capable browser
    - non-blank render frame
    - multiple boxes

## Acceptance Criteria

- Renderer can draw at least one box from scene data.
- GPU resources are owned only by the renderer.
- Scene objects reference render resources by data/IDs, not WebGPU objects.
- Render extraction works with nested transforms.
