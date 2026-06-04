import { mat4 } from "gl-matrix";

/** View-projection data consumed by `WebGPURenderer.renderFrame`. */
export interface CameraParams {
    /** Column-major 4×4 view-projection matrix (gl-matrix layout). */
    viewProj: Float32Array;
    /** World-space camera position, used for specular calculations in PBR. */
    position: [number, number, number];
}

/**
 * Creates a perspective camera looking from `eye` toward the world origin.
 *
 * @param eye     Camera position in world space.
 * @param aspect  Viewport width / height.
 * @param fovYDeg Vertical field of view in degrees (default 60).
 * @param near    Near clip plane distance (default 0.1).
 * @param far     Far clip plane distance (default 1000).
 */
export function perspectiveCamera(
    eye: [number, number, number],
    aspect: number,
    fovYDeg = 60,
    near = 0.1,
    far = 1000,
): CameraParams {
    const fovY = (fovYDeg * Math.PI) / 180;
    const proj = mat4.perspective(mat4.create(), fovY, aspect, near, far);
    const view = mat4.lookAt(mat4.create(), eye, [0, 0, 0], [0, 1, 0]);
    const viewProj = mat4.multiply(mat4.create(), proj, view);
    return { viewProj: new Float32Array(viewProj), position: eye };
}

/**
 * Builds camera parameters from a free-fly transform: a world-space position
 * and an intrinsic XYZ Euler orientation (`rotX` = pitch, `rotY` = yaw,
 * `rotZ` = roll), matching the engine's `T * Rz * Ry * Rx` convention. The
 * camera looks down its local −Z axis.
 */
export function flyCamera(
    position: [number, number, number],
    rotation: { rotX: number; rotY: number; rotZ: number },
    aspect: number,
    fovYDeg = 60,
    near = 0.1,
    far = 1000,
): CameraParams {
    const fovY = (fovYDeg * Math.PI) / 180;
    const proj = mat4.perspective(mat4.create(), fovY, aspect, near, far);

    // Camera world matrix M = T * Rz * Ry * Rx; the view matrix is its inverse.
    const world = mat4.create();
    mat4.translate(world, world, position);
    mat4.rotateZ(world, world, rotation.rotZ);
    mat4.rotateY(world, world, rotation.rotY);
    mat4.rotateX(world, world, rotation.rotX);
    const view = mat4.create();
    mat4.invert(view, world);

    const viewProj = mat4.multiply(mat4.create(), proj, view);
    return { viewProj: new Float32Array(viewProj), position };
}
