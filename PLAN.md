# WebGPU 3D Engine Architecture Plan

## Goals

- WebGPU renderer
- Roblox-like object hierarchy (not ECS)
- Full editor support
- Serialization/deserialization of scenes
- TS Scripting (typesafe)
- HTML/CSS UI support
- Editor gizmos
- Runtime/editor separation

---

# Project Structure

```text
packages/
├─ core/
├─ runtime/
├─ renderer-webgpu/
├─ assets/
├─ scripting/
├─ ui/
├─ physics/
└─ serialization/

apps/
└─ editor/
```

---

# Packages

## `core`

Contains pure engine data structures.

### Responsibilities

- Scene graph
- GameObjects
- Components
- Math
- Events
- IDs
- Transforms

### Main Data Structure/Model

```ts
// data types describes the data models (JSON stored for scene)
interface SceneData {
    readonly uid: string;
    name: string;

    objects: GameObjectData<unknown>[];
}

// all data models will inherit GameObjectData and might use WithTransform/WithRotation/WithScale
interface GameObjectData<TDataModel extends object> {
    readonly uid: string;
    name?: string;
    type: /* infer from existing object types */;

    data: TDataModel;
}

// some game objects allows nested objects (scene renderer and editor should support that)
interface WithChildren {
	child: GameObjectData<unknown>[];
}

interface WithTransform {
    t: TransformData;
}
class TransformData {
    x: number;
    y: number;
    z: number;
}

interface WithRotation {
    rot: RotationData;
}
class RotationData {
    rotX: number;
    rotY: number;
    rotZ: number;
}

interface WithScale {
    s: ScaleData;
}
class ScaleData {
    w: number; // width
    h: number; // height
    d: number; // depth
}

type UIFill =
	| { kind: "solid", color: "red" }
	| { kind: "transparent" }
	| { kind: "linear", stops: string[], rot: number }
	| { kind: "radial", stops: string[], rot: number }
class UIObjectData {
	pos?: Transform
	w?: number | "auto" | `${number}%`
	h?: number | "auto" | `${number}%`
	rot?: number

	visuals: {
		bg: UIFill
		fg: UIFill
	}
}

// runtime class will only exist at runtime, the scene itself
// saved and loaded from data model.
// note: scripts are also IGameObject.
class RuntimeScene {
    uid: string;
    name: string;

    objects: IGameObject[];
}

// keys are object type, values are classes.
// this will be used for making runtime scene object.
const RuntimeFactory = {
    Box: Box,
};

abstract class IGameObject<
    TDataModel extends object,
> extends GameObjectData<TDataModel> {
    // `objectType` should inherit from existing object types
    constructor(
        objectType: string,
        name: string,
        data: GameObjectData<TDataModel>["data"],
    ) {
        this.uid = randomUid();
        this.name = name;
        this.type = objectType;
    }

    abstract save(): TDataModel;
}

abstract class IModel<
    TDataModel extends WithTransform,
    WithScale,
    WithRotation,
> extends IGameObject {}

interface BoxData extends WithTransform, WithScale, WithRotation {
    color: string;
}
class Box implements IModel<BoxData> {
    constructor(name: string, data?: GameObjectData<TDataModel>["data"]) {
        super(
            "Box",
            name,
            data ?? {
                t: defaultTransform(),
                rot: defaultRotation(),
                s: defaultScale(),

                color: "red",
            },
        );
    }

    onInit() {
        // ...
    }

    // simple example
    save() {
        return { ...this.data };
    }
}
```

---

## `runtime`

Runs the simulation.

### Responsibilities

- Game loop
- Update order
- Runtime systems

### Lifecycle

```ts
onInit();
onStart();
onUpdate(dt);
onLateUpdate(dt);
onDestroy();
```

### Runtime Flow

```text
Start Frame
    ↓
Input
    ↓
Scripts
    ↓
Physics
    ↓
Animation
    ↓
Transform Update
    ↓
Render Extraction
    ↓
Render
```

---

## `renderer-webgpu`

Handles all GPU operations and rendering itself.

### Responsibilities

- Device initialization
- Pipelines
- Buffers
- Materials
- Textures
- Render graph
- Culling

### Major Modules

```text
Renderer
RenderGraph
PipelineManager
BufferManager
MaterialSystem
TextureSystem
MeshSystem
```

### Rule

Scene objects never directly contain GPU resources.

Bad:

```ts
mesh.vertexBuffer;
```

Good:

```ts
mesh.assetId;
```

Renderer resolves GPU resources internally.

---

## `assets`

Centralized asset management.

### Asset Types

```text
Texture
Material
Mesh
Shader
Image
Audio
Font
```

### Asset Structure

```ts
interface Asset {
    id: string;
    type: string;
}
```

### Responsibilities

- Loading
- Caching
- Dependency tracking
- Hot reload

---

## `scripting`

Scripts are just game objects, but they are compiled and executed via this package.
Package should do `tsc` at prepare time (and do strict typechecks) and run js with context at runtime.

### Example script

```ts
// script can export hooks that will be called, not exposed to other scripts
export function onInit() {}

// script can export data, exposed to other scripts via import
export const hello = "world";
```

### Script API

API that is exposed inside hooks, via context:

```ts
this.currentScene // RuntimeScene

// objects
this.findObjects(name: string, objectType: /*infer existing object types*/) // (): TypedGameObject[] (infer from objectType)  or IGameObject[]  (if not specified objectType)
this.findObjectByUid(uid: string, objectType: /*infer existing object types*/) // (): TypedGameObject or IGameObject
this.destroyObject(obj)
this.addObject(obj)

// event bus
gameObject.emit(ev: string)
gameObject.subscribe(ev: string, cb: () => void)
this.currentScene.emit(ev: string)
this.currentScene.subscribe(ev: string, cb: () => void)
```

---

## `ui`

HTML/CSS UI layer. This package should export classes implementations for ui objects.
UI is basically DOM html, but renderer might place DOM inside 3D via HTML-in-Canvas technology.

---

## `physics`

Physics layer. This package implements physics engine, currently via external package, but replaceable to own implementation in future.

### Responsibilities

```text
Collision
Raycasting
Rigidbodies
```

---

## `serialization`

Scene persistence layer.
Scene is `SceneData` json as mentioned before, but also the whole game is:

1. list of scenes
2. list of assets (textures, models, images, fonts)
3. list of prefabs (prefab is basically saved gameobjectdata, can be instantiated with one call)

### Responsibilities

```text
Save scene
Load scene
Prefab support
Versioning
```

### Format

Use JSON, but do apply some compression algorithm on it.

---

# Editor Architecture

## Editor Uses Same World

Editor and game share:

```ts
GameData;
SceneData;
GameObjectData;

Assets;
Prefabs;
```

Editor only adds tooling.

---

## Editor Panels

```text
Scene Hierarchy (allows to see all scene objects and select)
Inspector (allows to edit game object data)
Viewport (previews scene, also can launch game's runtime)
Console (logs game console.log calls in runtime)
Assets Browser (see assets by type, upload/delete)
Prefabs Browser (see prefabs)
```

---

# Command System

Everything goes through commands.

### Commands

```ts
CreateObject;
DeleteObject;
RenameObject;
EditObjectData;

DuplicateObject;
ReparentObject;
```

### Benefits

```text
Undo
Redo
History
Multiplayer editing in future
```

---

# Gizmo System

The renderer will render in special mode in editor which should also support a gizmos.

### Types

```text
Move
Rotate
Scale
```

### Flow

```text
Selection
    ↓
Gizmo
    ↓
Command
    ↓
Scene Data Update
```

---

# Render Pipeline

## Frame

```text
Update Scene
    ↓
Extract Render Data
    ↓
Culling
    ↓
Build Render Graph
    ↓
Execute Passes
    ↓
Present
```

---

## Render Passes

```text
Shadow Pass
Depth Pass
Opaque Pass
Transparent Pass
Post Processing
```

---

# Material System

## Structure

```ts
Material;
Shader;
Uniforms;
Textures;
```

Example:

```ts
material.set("roughness", 0.5);
```

---

# Asset References

Objects store IDs.

Example:

```ts
meshId;
materialId;
textureId;
```

Never:

```ts
GPUTexture;
GPUBuffer;
```

---

# Hot Reload

## Supported

```text
Scripts
Materials
Shaders
Textures
```

### Flow

```text
File Changed
    ↓
Asset Reloaded
    ↓
Scene Updated
```

---

# Initial MVP

## Phase 1 - Basics

- World
- Scene
- basic GameObjects
- Serialization
- WebGPU renderer
- Transform hierarchy

## Phase 2 - Advanced rendering

- Support for `Lighting` game object (implements configurable atmosphere shader, with procedural skybox, also it includes global lighting - also configurable)
- Support for `PointLight`, `SpotLight`, `SurfaceLight` game objects
- Support for Materials (pbr by default for all, also make custom materials for glass/metal/ground/neon, make posible to instantiate custom materials)
- Support for `Plane`, `Sphere`, `Cylinder`
- All IModelObjects should have configurable `CastShadows`, `ReceiveShadows` (optional, true by default)

## Phase 3 - Editor

- Editor
- Inspector
- Hierarchy
- Gizmos
- Undo/redo

## Phase 4 - Scripting

- `Script` GameObject
- Scripting (compile, runtime)
- Hot reload

## Phase 5 - Assets

- Assets
- Asset browser

## Phase 6 - Prefabs

- Prefabs storing
- Prefab browser

## Phase 7 - Physics

- Physics engine
- Physics-related game objects
