import { mat4 } from "gl-matrix";
import { IGameObject, type Mat4 } from "../game-object.ts";
import {
    defaultRotation,
    defaultTransform,
    type RotationData,
    type TransformData,
    type WithRotation,
    type WithTransform,
} from "../transform.ts";

/**
 * Persisted data for a `Camera`.
 *
 * The camera is positioned (`t`) and oriented (`rot`, intrinsic XYZ Euler
 * angles matching the engine convention) like any spatial object, and carries
 * its own perspective parameters. For free-fly control, `rot.rotX` is the
 * pitch and `rot.rotY` is the yaw.
 */
export interface CameraData extends WithTransform, WithRotation {
    /** Vertical field of view, in degrees. */
    fovYDeg: number;
    /** Near clip plane distance. */
    near: number;
    /** Far clip plane distance. */
    far: number;
}

/** Sensible defaults: looking down −Z from slightly above the origin. */
export function defaultCameraData(): CameraData {
    return {
        t: { x: 0, y: 2.5, z: 9 },
        rot: { rotX: -0.12, rotY: 0, rotZ: 0 },
        fovYDeg: 60,
        near: 0.1,
        far: 1000,
    };
}

/**
 * A perspective camera. Has a transform and orientation but no mesh, scale, or
 * shadow participation, so it extends {@link IGameObject} directly rather than
 * {@link IModel}. The editor drives one of these as a free-fly viewport camera.
 */
export class Camera extends IGameObject<CameraData> {
    constructor(name: string, data?: CameraData) {
        super("Camera", name, data ?? defaultCameraData());
    }

    get transform(): TransformData {
        return this.data.t;
    }

    get rotation(): RotationData {
        return this.data.rot;
    }

    /**
     * Camera world matrix: `T * Rz * Ry * Rx` (no scale). This is the same
     * rotation composition used by `IModel.localMatrix`, so the camera's
     * forward axis is its local −Z.
     */
    worldMatrix(): Mat4 {
        const { t, rot } = this.data;
        const m = mat4.create();
        mat4.translate(m, m, [t.x, t.y, t.z]);
        mat4.rotateZ(m, m, rot.rotZ);
        mat4.rotateY(m, m, rot.rotY);
        mat4.rotateX(m, m, rot.rotX);
        return m;
    }

    /** View matrix — the inverse of the camera's world matrix. */
    viewMatrix(): Mat4 {
        const out = mat4.create();
        mat4.invert(out, this.worldMatrix());
        return out;
    }

    /** Normalised world-space forward direction (local −Z). */
    forward(): [number, number, number] {
        const { rotX: rx, rotY: ry, rotZ: rz } = this.data.rot;
        const cosX = Math.cos(rx),
            sinX = Math.sin(rx);
        const cosY = Math.cos(ry),
            sinY = Math.sin(ry);
        const cosZ = Math.cos(rz),
            sinZ = Math.sin(rz);
        // Rz * Ry * Rx * [0, 0, -1]
        const dx = -cosZ * sinY * cosX - sinZ * sinX;
        const dy = -sinZ * sinY * cosX + cosZ * sinX;
        const dz = -cosY * cosX;
        const len = Math.hypot(dx, dy, dz) || 1;
        return [dx / len, dy / len, dz / len];
    }

    /** Normalised world-space right direction (local +X). */
    right(): [number, number, number] {
        const { rotX: rx, rotY: ry, rotZ: rz } = this.data.rot;
        const cosY = Math.cos(ry),
            sinY = Math.sin(ry);
        const cosZ = Math.cos(rz),
            sinZ = Math.sin(rz);
        // Rz * Ry * Rx * [1, 0, 0]
        const dx = cosZ * cosY;
        const dy = sinZ * cosY;
        const dz = -sinY;
        const len = Math.hypot(dx, dy, dz) || 1;
        return [dx / len, dy / len, dz / len];
    }

    save(): CameraData {
        return {
            ...this.data,
            t: { ...this.data.t },
            rot: { ...this.data.rot },
        };
    }
}
