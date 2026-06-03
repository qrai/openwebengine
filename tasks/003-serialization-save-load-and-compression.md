# Task 003: Serialization Save, Load, and Compression

## Goal

Implement Phase 1 scene persistence: save scene data, load scene data, validate shape, version the format, and compress/decompress stored payloads.

## Scope

- `@openwebengine/serialization`
- Scene document format
- JSON save/load
- Compression via `fflate`
- Validation errors
- Versioning

## Detailed Work

1. Define the Phase 1 serialized document shape.
2. Include a top-level format version from the start.
3. Store `SceneData` as JSON-safe data.
4. Decide whether Phase 1 includes a minimal game document wrapper or saves one scene document directly.
5. Implement raw JSON serialization.
6. Implement raw JSON deserialization.
7. Validate required fields:
   - document version
   - scene UID
   - scene name
   - object UIDs
   - object types
   - object data presence
8. Implement compression using `fflate`.
9. Implement decompression using `fflate`.
10. Return structured errors for:
    - invalid JSON
    - unsupported version
    - missing required fields
    - corrupted compressed payload
11. Add tests for:
    - save/load round trip
    - compressed round trip
    - invalid document errors
    - nested object preservation

## Acceptance Criteria

- A Phase 1 scene can round-trip through JSON.
- A Phase 1 scene can round-trip through compressed storage.
- Validation failures are readable and specific.
- Serialization does not construct runtime objects directly.
