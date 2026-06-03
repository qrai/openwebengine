# Task 001: Core Scene, Object Model, and Transform Hierarchy

## Goal

Implement the Phase 1 core data model: scenes, game objects, basic object data, persisted UIDs, and parent-child transform hierarchy.

## Scope

- `@openwebengine/core`
- Persisted `SceneData`
- Persisted `GameObjectData<TDataModel>`
- Basic transform, rotation, and scale data
- Basic object data types, including a box
- Nested object hierarchy
- Local-to-world transform calculation

## Required Decisions

- UIDs are plain persisted strings everywhere.
- There is no separate runtime UID type.
- Add exactly one helper for ID creation: `generateUid(): string`.
- Persisted data must stay JSON-safe.
- Scene objects must not store GPU resources.

## Detailed Work

1. Add `generateUid(): string` in `core`.
2. Define `SceneData` with:
   - `uid: string`
   - `name: string`
   - root object list
3. Define `GameObjectData<TDataModel extends object>` with:
   - `uid: string`
   - optional `name`
   - `type: string`
   - `data: TDataModel`
4. Define shared data mixins:
   - transform
   - rotation
   - scale
   - children
5. Define default transform helpers:
   - zero position
   - zero rotation
   - unit scale
6. Define Phase 1 basic object data:
   - empty/group object if needed for hierarchy
   - box object with transform, rotation, scale, and color
7. Implement hierarchy traversal helpers:
   - walk all objects
   - find object by UID
   - find parent of object
   - flatten object tree
8. Implement local-to-world transform calculation for nested objects.
9. Prevent or detect cyclic hierarchy data.
10. Add focused tests for:
    - UID generation returns a string
    - default transforms
    - scene/object data creation
    - nested object traversal
    - parent transform affecting child world transform

## Acceptance Criteria

- Core can represent a scene with nested objects.
- Every object and scene uses persisted string UIDs.
- A nested box can produce a deterministic world transform.
- Core has no dependency on runtime, renderer, serialization, editor, or WebGPU.
