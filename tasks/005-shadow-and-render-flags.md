# Task 005: Shadow & Render Flags on IModel

## Goal

Add `CastShadows` and `ReceiveShadows` flags to the `IModel` data constraint so every spatial object controls shadow participation independently.

## Scope

- `@openwebengine/core`
- `WithShadowFlags` data interface
- Updated `Spatial` constraint (or a dedicated `SpatialModel` constraint)
- `Box` data updated to include flags
- Defaults: both flags `true`

## Required Decisions

- Flags live in data (persisted), not on the runtime class directly — they are part of `TDataModel`.
- Introduce a `WithShadowFlags` interface; do not inline fields into `Spatial`.
- `IModel` requires `TDataModel extends Spatial & WithShadowFlags`.
- Both flags default to `true` when not provided (match via `??` in defaults).
- No renderer changes in this task — renderer reads them in task 009.

## Detailed Work

1. Add `WithShadowFlags` to `core/src/transform.ts`:
   - `castShadows: boolean`
   - `receiveShadows: boolean`
2. Add `defaultShadowFlags(): WithShadowFlags` helper returning `{ castShadows: true, receiveShadows: true }`.
3. Tighten `IModel` generic bound to `TDataModel extends Spatial & WithShadowFlags`.
4. Update `BoxData` to extend `WithShadowFlags`.
5. Update `Box` constructor defaults to spread `defaultShadowFlags()`.
6. Export `WithShadowFlags` and `defaultShadowFlags` from `core/src/index.ts`.
7. Add tests:
   - `Box` created without data has `castShadows === true` and `receiveShadows === true`.
   - `Box` created with explicit flags preserves them after `save()` round-trip.
   - `serialize()` output includes both flags.
