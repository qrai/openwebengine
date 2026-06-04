import type { AtmosphereItem, LightItem } from "./extract.ts";
import { TypedBuffer } from "./gpu/index.ts";

export const MAX_POINT_LIGHTS = 8;
export const MAX_SPOT_LIGHTS  = 4;

// GPU struct sizes — all packed as vec4 to avoid vec3 alignment issues.
//
// PointLightGpu  (32 bytes = 2 × vec4):
//   positionRange  : vec4<f32>  xyz=position, w=range
//   colorIntensity : vec4<f32>  xyz=color,    w=intensity
//
// SpotLightGpu   (64 bytes = 4 × vec4):
//   positionRange    : vec4<f32>  xyz=position,  w=range
//   colorIntensity   : vec4<f32>  xyz=color,     w=intensity
//   directionInner   : vec4<f32>  xyz=direction, w=innerAngle
//   outerPad         : vec4<f32>  x=outerAngle,  yzw=0
//
// DirectionalLight (32 bytes = 2 × vec4):
//   directionIntensity : vec4<f32>  xyz=direction, w=intensity
//   colorPad           : vec4<f32>  xyz=color,     w=0
//
// FogParams (16 bytes = 1 × vec4):
//   colorDensity : vec4<f32>  xyz=fogColor, w=density

const DIRECTIONAL_BYTES  = 32;
const POINT_LIGHT_BYTES  = 32;
const SPOT_LIGHT_BYTES   = 64;
const FOG_BYTES          = 16;

/**
 * Owns the four light buffers (directional / point / spot / fog) and the
 * group-1 bind group that exposes them to the PBR shader. Each buffer carries
 * its own reusable scratch, so {@link upload} allocates nothing per frame.
 */
export class LightBuffer {
    readonly bindGroup: GPUBindGroup;

    private readonly _directional: TypedBuffer;
    private readonly _point: TypedBuffer;
    private readonly _spot: TypedBuffer;
    private readonly _fog: TypedBuffer;

    private constructor(
        bindGroup: GPUBindGroup,
        directional: TypedBuffer,
        point: TypedBuffer,
        spot: TypedBuffer,
        fog: TypedBuffer,
    ) {
        this.bindGroup    = bindGroup;
        this._directional = directional;
        this._point       = point;
        this._spot        = spot;
        this._fog         = fog;
    }

    static create(device: GPUDevice, layout: GPUBindGroupLayout): LightBuffer {
        const directional = TypedBuffer.uniform(device, DIRECTIONAL_BYTES);
        const point       = TypedBuffer.storage(device, POINT_LIGHT_BYTES * MAX_POINT_LIGHTS);
        const spot        = TypedBuffer.storage(device, SPOT_LIGHT_BYTES * MAX_SPOT_LIGHTS);
        const fog         = TypedBuffer.uniform(device, FOG_BYTES);

        const bindGroup = device.createBindGroup({
            layout,
            entries: [
                { binding: 0, resource: { buffer: directional.buffer } },
                { binding: 1, resource: { buffer: point.buffer } },
                { binding: 2, resource: { buffer: spot.buffer } },
                { binding: 3, resource: { buffer: fog.buffer } },
            ],
        });

        return new LightBuffer(bindGroup, directional, point, spot, fog);
    }

    upload(lights: LightItem[], atmosphere: AtmosphereItem | null): void {
        // Directional (sun) light from atmosphere.
        const dir = this._directional.scratch.clear();
        if (atmosphere) {
            const [dx, dy, dz] = atmosphere.sunDirection;
            const len   = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const scale = len > 1e-9 ? 1 / len : 0;
            dir.setVec4(0, dx * scale, dy * scale, dz * scale, atmosphere.sunIntensity);
            dir.setVec3(4, atmosphere.sunColor[0], atmosphere.sunColor[1], atmosphere.sunColor[2]);
        }
        this._directional.upload();

        // Point lights — 8 floats (32 bytes) per slot.
        const point = this._point.scratch.clear();
        const pointLights = lights.filter((l): l is typeof l & { kind: "point" } =>
            l.kind === "point",
        ).slice(0, MAX_POINT_LIGHTS);
        for (let i = 0; i < pointLights.length; i++) {
            const l    = pointLights[i]!;
            const base = i * 8;
            point.setVec4(base,     l.position[0], l.position[1], l.position[2], l.range);
            point.setVec4(base + 4, l.color[0],    l.color[1],    l.color[2],    l.intensity);
        }
        this._point.upload();

        // Spot lights — 16 floats (64 bytes) per slot.
        const spot = this._spot.scratch.clear();
        const spotLights = lights.filter((l): l is typeof l & { kind: "spot" } =>
            l.kind === "spot",
        ).slice(0, MAX_SPOT_LIGHTS);
        for (let i = 0; i < spotLights.length; i++) {
            const l    = spotLights[i]!;
            const base = i * 16;
            spot.setVec4(base,      l.position[0],  l.position[1],  l.position[2],  l.range);
            spot.setVec4(base + 4,  l.color[0],     l.color[1],     l.color[2],     l.intensity);
            spot.setVec4(base + 8,  l.direction[0], l.direction[1], l.direction[2], l.innerAngle);
            spot.setFloat(base + 12, l.outerAngle); // base+13..15 stay 0 (_pad)
        }
        this._spot.upload();

        // Fog params — 4 floats (16 bytes).
        const fog = this._fog.scratch.clear();
        if (atmosphere) {
            fog.setVec4(0, atmosphere.fogColor[0], atmosphere.fogColor[1], atmosphere.fogColor[2], atmosphere.fogDensity);
        }
        this._fog.upload();
    }

    dispose(): void {
        this._directional.dispose();
        this._point.dispose();
        this._spot.dispose();
        this._fog.dispose();
    }
}
