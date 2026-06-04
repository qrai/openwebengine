import {
    Lighting,
    PointLight,
    SpotLight,
    SurfaceLight,
    type IGameObject,
    type RuntimeScene,
} from "@openwebengine/core";
import type { RotationData } from "@openwebengine/core";
import { parseCssColor, type RGBA } from "./color.ts";

// ---------------------------------------------------------------------------
// Atmosphere extraction
// ---------------------------------------------------------------------------

/** Extracted atmosphere data with CSS colors already parsed to RGBA. */
export interface AtmosphereItem {
    sunDirection: [number, number, number];
    sunColor: RGBA;
    sunIntensity: number;
    skyColorZenith: RGBA;
    skyColorHorizon: RGBA;
    fogColor: RGBA;
    fogDensity: number;
}

/**
 * Returns the first `Lighting` object found in the scene, or `null` if none.
 * Only one `Lighting` per scene is meaningful; the renderer uses the first.
 */
export function extractAtmosphere(scene: RuntimeScene): AtmosphereItem | null {
    let result: AtmosphereItem | null = null;
    scene.walk((object: IGameObject) => {
        if (result !== null) return;
        if (object instanceof Lighting) {
            const { atmosphere: a } = object.data;
            const [dx, dy, dz] = a.sunDirection;
            result = {
                sunDirection: [dx, dy, dz],
                sunColor: parseCssColor(a.sunColor),
                sunIntensity: a.sunIntensity,
                skyColorZenith: parseCssColor(a.skyColorZenith),
                skyColorHorizon: parseCssColor(a.skyColorHorizon),
                fogColor: parseCssColor(a.fogColor),
                fogDensity: a.fogDensity,
            };
        }
    });
    return result;
}

// ---------------------------------------------------------------------------
// Light extraction
// ---------------------------------------------------------------------------

export interface LightPointItem {
    kind: "point";
    position: [number, number, number];
    color: RGBA;
    intensity: number;
    range: number;
}

export interface LightSpotItem {
    kind: "spot";
    position: [number, number, number];
    /** Normalized world-space direction the cone points toward. */
    direction: [number, number, number];
    color: RGBA;
    intensity: number;
    range: number;
    innerAngle: number;
    outerAngle: number;
}

export interface LightSurfaceItem {
    kind: "surface";
    position: [number, number, number];
    /** Normalized world-space surface normal (emission direction). */
    normal: [number, number, number];
    color: RGBA;
    intensity: number;
    width: number;
    height: number;
}

export type LightItem = LightPointItem | LightSpotItem | LightSurfaceItem;

/**
 * Converts intrinsic XYZ Euler angles (same convention as `IModel.localMatrix`)
 * to a world-space direction by rotating the local forward vector [0, 0, -1].
 *
 * Matches the `T * Rz * Ry * Rx` composition used in the engine: a direction
 * vector d transforms as `Rz * Ry * Rx * d`.
 */
function eulerToDirection(rot: RotationData): [number, number, number] {
    const { rotX: rx, rotY: ry, rotZ: rz } = rot;
    const cosX = Math.cos(rx), sinX = Math.sin(rx);
    const cosY = Math.cos(ry), sinY = Math.sin(ry);
    const cosZ = Math.cos(rz), sinZ = Math.sin(rz);

    // Rz * Ry * Rx * [0, 0, -1]
    const dx = -cosZ * sinY * cosX - sinZ * sinX;
    const dy = -sinZ * sinY * cosX + cosZ * sinX;
    const dz = -cosY * cosX;

    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return len > 1e-9 ? [dx / len, dy / len, dz / len] : [0, 0, -1];
}

/**
 * Walks the full scene hierarchy and builds a `LightItem` for every light
 * object. Position is taken directly from the object's transform data.
 */
export function extractLightItems(scene: RuntimeScene): LightItem[] {
    const items: LightItem[] = [];
    scene.walk((object: IGameObject) => {
        if (object instanceof PointLight) {
            const { t, color, intensity, range } = object.data;
            items.push({
                kind: "point",
                position: [t.x, t.y, t.z],
                color: parseCssColor(color),
                intensity,
                range,
            });
        } else if (object instanceof SpotLight) {
            const { t, rot, color, intensity, range, innerAngle, outerAngle } = object.data;
            items.push({
                kind: "spot",
                position: [t.x, t.y, t.z],
                direction: eulerToDirection(rot),
                color: parseCssColor(color),
                intensity,
                range,
                innerAngle,
                outerAngle,
            });
        } else if (object instanceof SurfaceLight) {
            const { t, rot, s, color, intensity } = object.data;
            items.push({
                kind: "surface",
                position: [t.x, t.y, t.z],
                normal: eulerToDirection(rot),
                color: parseCssColor(color),
                intensity,
                width: s.w,
                height: s.h,
            });
        }
    });
    return items;
}
