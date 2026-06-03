# Task 002: Runtime World, Scene, and Basic Objects

## Goal

Implement the runtime layer that turns persisted scene data into live scene objects and advances them through the Phase 1 lifecycle.

## Scope

- `@openwebengine/runtime`
- Runtime scene/world container
- Runtime object base abstraction
- Built-in object registry/factory
- Basic lifecycle execution
- Add, remove, lookup, and save back to persisted data

## Detailed Work

1. Define the runtime game object abstraction.
2. Keep runtime objects backed by persisted data:
   - same `uid: string`
   - same object `type`
   - same serializable `data`
3. Add optional lifecycle hooks:
   - `onInit`
   - `onStart`
   - `onUpdate(dt)`
   - `onLateUpdate(dt)`
   - `onDestroy`
4. Implement a runtime object registry:
   - map object `type` to factory
   - hydrate from `GameObjectData`
   - create new built-in object with generated UID
5. Implement built-in runtime objects for the Phase 1 core object types.
6. Implement `RuntimeScene`:
   - load from `SceneData`
   - save to `SceneData`
   - find by UID
   - find by name
   - find by type
   - add object
   - destroy object
7. Implement a minimal frame step:
   - initialize pending objects
   - start pending objects
   - update active objects
   - late-update active objects
   - remove destroyed objects
8. Define clear unknown-object behavior during load.
9. Add tests for:
   - scene hydration
   - object registry
   - lookup APIs
   - lifecycle order
   - save after mutation

## Acceptance Criteria

- Runtime can load a `SceneData` tree into live objects.
- Runtime can save back to equivalent persisted scene data.
- Lifecycle order is deterministic.
- Runtime does not import renderer or WebGPU code.
