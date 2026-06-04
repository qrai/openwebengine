/**
 * Pure, JSON-safe transform data shared by spatial game objects.
 *
 * Everything here is a persisted data shape: interfaces and type aliases only,
 * no classes. Runtime behaviour (matrices, manipulation) lives on `IModel` in
 * `game-object.ts`.
 */

/** Local position, in the parent's coordinate space. */
export interface TransformData {
    x: number;
    y: number;
    z: number;
}

/** Local rotation as intrinsic Euler angles, in radians. */
export interface RotationData {
    rotX: number;
    rotY: number;
    rotZ: number;
}

/** Local scale. Named width/height/depth to mirror box-like objects. */
export interface ScaleData {
    w: number;
    h: number;
    d: number;
}

/** A game object positioned in space. */
export interface WithTransform {
    t: TransformData;
}

/** A game object that can be rotated. */
export interface WithRotation {
    rot: RotationData;
}

/** A game object that can be scaled. */
export interface WithScale {
    s: ScaleData;
}

/** Shared constraint for spatial objects (transform + rotation + scale). */
export type Spatial = WithTransform & WithRotation & WithScale;

/** Shadow participation flags for renderable objects. */
export interface WithShadowFlags {
    castShadows: boolean;
    receiveShadows: boolean;
}

/** Identity position at the origin. */
export function defaultTransform(): TransformData {
    return { x: 0, y: 0, z: 0 };
}

/** Identity (zero) rotation. */
export function defaultRotation(): RotationData {
    return { rotX: 0, rotY: 0, rotZ: 0 };
}

/** Identity (unit) scale. */
export function defaultScale(): ScaleData {
    return { w: 1, h: 1, d: 1 };
}

/** Default shadow flags: both enabled. */
export function defaultShadowFlags(): WithShadowFlags {
    return { castShadows: true, receiveShadows: true };
}
