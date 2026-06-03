# Task 005: Phase 1 Integration and Editor Preview Shell

## Goal

Wire the Phase 1 systems together and add the thinnest editor preview shell needed to load, inspect, and render a validation scene.

## Scope

- `apps/editor`
- Integration between core, runtime, serialization, and renderer
- Minimal validation scene
- Minimal editor viewport shell
- End-to-end smoke checks

## Detailed Work

1. Create a minimal editor app entrypoint.
2. Add a single viewport canvas.
3. Create or load a validation scene containing:
   - one scene
   - nested objects
   - at least one box
4. Run the scene through serialization:
   - save to JSON
   - load from JSON
   - optional compressed round trip
5. Hydrate the loaded scene into runtime.
6. Step the runtime frame loop.
7. Extract render data.
8. Render the scene with WebGPU.
9. Show a clear unsupported-WebGPU state in the editor shell.
10. Keep editor UI minimal for Phase 1:
    - viewport
    - basic scene/object debug readout if useful
    - no inspector implementation yet
    - no hierarchy panel implementation yet
11. Add end-to-end checks:
    - workspace typecheck
    - app builds
    - browser opens editor
    - validation scene renders a non-blank frame

## Acceptance Criteria

- Running the editor app shows a rendered Phase 1 validation scene.
- The validation scene survives serialization before rendering.
- Runtime, renderer, and serialization package boundaries are exercised together.
- No Phase 2 editor features are implemented early.
