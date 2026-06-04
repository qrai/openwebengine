// Data Layer
export {
    type TransformData,
    type RotationData,
    type ScaleData,
    type WithTransform,
    type WithRotation,
    type WithScale,
    type Spatial,
    type WithShadowFlags,
    defaultTransform,
    defaultRotation,
    defaultScale,
    defaultShadowFlags,
} from "./transform.ts";
export {
    type GameObjectData,
    type WithChildren,
    type SceneData,
} from "./data-object.ts";

// Material System
export {
    type MaterialData,
    type PbrMaterialData,
    IMaterial,
    PbrMaterial,
    MATERIAL_GLASS_ID,
    MATERIAL_METAL_ID,
    MATERIAL_GROUND_ID,
    MATERIAL_NEON_ID,
} from "./material.ts";

// Render Layer (renderer-agnostic geometry, shader source, behavior contract)
export {
    type IndexArray,
    type MeshData,
    type RenderBehavior,
    type IRenderable,
    UNIT_CUBE_MESH,
    buildPlaneMesh,
    buildSphereMesh,
    buildCylinderMesh,
    PBR_SHADER_SRC,
    isRenderable,
} from "./render/index.ts";

// Runtime Layer
export { RuntimeScene } from "./scene.ts";
export {
    type GameObjectClass,
    RuntimeFactory,
    instantiate,
} from "./factory.ts";
export { type Mat4, IGameObject, ILight, IModel } from "./game-object.ts";
export { type BoxData, Box } from "./objects/box.ts";
export { type GroupData, Group } from "./objects/group.ts";
export { type PlaneData, Plane } from "./objects/plane.ts";
export { type SphereData, Sphere } from "./objects/sphere.ts";
export { type CylinderData, Cylinder } from "./objects/cylinder.ts";
export { type CameraData, Camera, defaultCameraData } from "./objects/camera.ts";
export { type AtmosphereData, type LightingData, Lighting } from "./objects/lighting.ts";
export { type PointLightData, PointLight } from "./objects/point-light.ts";
export { type SpotLightData, SpotLight } from "./objects/spot-light.ts";
export { type SurfaceLightData, SurfaceLight } from "./objects/surface-light.ts";
export { UnknownObject } from "./objects/unknown.ts";

// Utils
export { generateUid } from "./utils/uid.ts";
