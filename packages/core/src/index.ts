// Data Layer
export {
    type TransformData,
    type RotationData,
    type ScaleData,
    type WithTransform,
    type WithRotation,
    type WithScale,
    type Spatial,
    defaultTransform,
    defaultRotation,
    defaultScale,
} from "./transform.ts";

export {
    type GameObjectData,
    type WithChildren,
    type SceneData,
} from "./data.ts";

// Objects
export { type Mat4, IGameObject, IModel } from "./game-object.ts";
export { type BoxData, Box } from "./objects/box.ts";
export { type GroupData, Group } from "./objects/group.ts";

// Factory
export {
    type GameObjectClass,
    RuntimeFactory,
    instantiate,
} from "./factory.ts";

// Scene
export { RuntimeScene } from "./scene.ts";

// Utils
export { generateUid } from "./utils/uid.ts";
