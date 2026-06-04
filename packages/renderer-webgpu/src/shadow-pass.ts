import { mat4 } from "gl-matrix";
import type { MeshBuffers } from "./mesh-buffers.ts";
import { DynamicUniformArray, TypedBuffer } from "./gpu/index.ts";

/** One shadow-casting draw: a world matrix and the GPU mesh to render. */
export interface ShadowCaster {
    world: Float32Array;
    mesh: MeshBuffers;
}

/**
 * Shadow uniform per object slot (256-byte stride):
 *   offset   0 –  63 : lightSpaceMatrix  mat4x4<f32>  (64 bytes)
 *   offset  64 – 127 : model             mat4x4<f32>  (64 bytes)
 *   offset 128 – 255 : unused padding
 */
const SHADOW_STRIDE      = 256;
const SHADOW_STRUCT_SIZE = 128;

/** Shadow map resolution (width == height). */
export const SHADOW_MAP_SIZE = 2048;

export const SHADOW_SHADER_SRC = /* wgsl */ `

struct ShadowUniforms {
    lightSpaceMatrix : mat4x4<f32>,
    model            : mat4x4<f32>,
};

@group(0) @binding(0) var<uniform> su : ShadowUniforms;

@vertex
fn vs_depth(@location(0) position : vec3<f32>) -> @builtin(position) vec4<f32> {
    return su.lightSpaceMatrix * su.model * vec4<f32>(position, 1.0);
}
`;

/** Float offsets within a shadow uniform slot (256-byte stride, 64 floats). */
const F_LIGHT_SPACE = 0;  // mat4x4 — offset 0
const F_SHADOW_MODEL = 16; // mat4x4 — offset 64 bytes
const INITIAL_SHADOW_SLOTS = 16;

export class ShadowPass {
    private readonly _device: GPUDevice;
    private readonly _pipeline: GPURenderPipeline;
    private readonly _shadowMapTexture: GPUTexture;
    readonly shadowMapView: GPUTextureView;

    /** Shared light-space matrix uniform (64 bytes) read by the main PBR pass. */
    private readonly _lightSpace: TypedBuffer;
    /** Per-object [lightSpaceMatrix | model] slots for the depth-only draws. */
    private readonly _objectUniforms: DynamicUniformArray;

    private constructor(
        device: GPUDevice,
        pipeline: GPURenderPipeline,
        shadowMapTexture: GPUTexture,
        shadowMapView: GPUTextureView,
        lightSpace: TypedBuffer,
        objectUniforms: DynamicUniformArray,
    ) {
        this._device           = device;
        this._pipeline         = pipeline;
        this._shadowMapTexture = shadowMapTexture;
        this.shadowMapView     = shadowMapView;
        this._lightSpace       = lightSpace;
        this._objectUniforms   = objectUniforms;
    }

    /** Shared light-space matrix buffer, bound by the PBR pass for shadow lookup. */
    get lightSpaceBuffer(): GPUBuffer {
        return this._lightSpace.buffer;
    }

    static create(device: GPUDevice): ShadowPass {
        const shaderModule = device.createShaderModule({ code: SHADOW_SHADER_SRC });

        const bindGroupLayout = device.createBindGroupLayout({
            entries: [{
                binding:    0,
                visibility: GPUShaderStage.VERTEX,
                buffer:     {
                    type:             "uniform",
                    hasDynamicOffset: true,
                    minBindingSize:   SHADOW_STRUCT_SIZE,
                },
            }],
        });

        const pipeline = device.createRenderPipeline({
            layout: device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] }),
            vertex: {
                module:     shaderModule,
                entryPoint: "vs_depth",
                buffers: [{
                    arrayStride: 24, // 6 floats × 4 bytes (pos + normal)
                    attributes: [
                        { shaderLocation: 0, format: "float32x3", offset: 0 }, // position only
                    ],
                }],
            },
            primitive:    { topology: "triangle-list", cullMode: "none" },
            depthStencil: {
                format:            "depth24plus",
                depthWriteEnabled: true,
                depthCompare:      "less",
            },
        });

        const shadowMapTexture = device.createTexture({
            size:   [SHADOW_MAP_SIZE, SHADOW_MAP_SIZE],
            format: "depth24plus",
            usage:  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        const shadowMapView = shadowMapTexture.createView();

        const lightSpace = TypedBuffer.uniform(device, 64);
        const objectUniforms = new DynamicUniformArray(
            device, bindGroupLayout, SHADOW_STRUCT_SIZE, INITIAL_SHADOW_SLOTS, SHADOW_STRIDE,
        );

        return new ShadowPass(
            device,
            pipeline,
            shadowMapTexture,
            shadowMapView,
            lightSpace,
            objectUniforms,
        );
    }

    render(
        encoder: GPUCommandEncoder,
        castItems: ShadowCaster[],
        lightSpaceMatrix: Float32Array,
    ): void {
        // Always upload light space matrix to the shared buffer.
        this._lightSpace.scratch.setMat4(0, lightSpaceMatrix);
        this._lightSpace.upload();

        // Clear the shadow map even when nothing casts shadows.
        const pass = encoder.beginRenderPass({
            colorAttachments: [],
            depthStencilAttachment: {
                view:            this.shadowMapView,
                depthClearValue: 1.0,
                depthLoadOp:     "clear",
                depthStoreOp:    "store",
            },
        });

        if (castItems.length === 0) {
            pass.end();
            return;
        }

        // Pack per-object uniforms: [lightSpaceMatrix | model] per 256-byte slot.
        const scratch = this._objectUniforms.begin(castItems.length);
        const slot    = this._objectUniforms.floatsPerSlot;
        for (let i = 0; i < castItems.length; i++) {
            const base = i * slot;
            scratch.setMat4(base + F_LIGHT_SPACE,  lightSpaceMatrix);
            scratch.setMat4(base + F_SHADOW_MODEL, castItems[i]!.world);
        }
        this._objectUniforms.upload(castItems.length);

        pass.setPipeline(this._pipeline);

        for (let i = 0; i < castItems.length; i++) {
            const mesh = castItems[i]!.mesh;
            pass.setVertexBuffer(0, mesh.vertexBuffer);
            pass.setIndexBuffer(mesh.indexBuffer, mesh.indexFormat);
            pass.setBindGroup(0, this._objectUniforms.bindGroup, [this._objectUniforms.dynamicOffset(i)]);
            pass.drawIndexed(mesh.indexCount);
        }

        pass.end();
    }

    dispose(): void {
        this._shadowMapTexture.destroy();
        this._objectUniforms.dispose();
        this._lightSpace.dispose();
    }
}

/**
 * Computes an orthographic light-space matrix from the sun direction.
 * Covers a 60-unit scene centered at the origin.
 */
export function computeLightSpaceMatrix(
    sunDirection: [number, number, number],
): Float32Array {
    const [dx, dy, dz] = sunDirection;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const nd: [number, number, number] = len > 1e-9
        ? [dx / len, dy / len, dz / len]
        : [0, 1, 0];

    // Shadow camera sits behind the scene along the sun direction.
    const eye: [number, number, number] = [
        -nd[0] * 60,
        -nd[1] * 60,
        -nd[2] * 60,
    ];

    // Choose an up vector that isn't collinear with sunDir.
    const up: [number, number, number] = Math.abs(nd[1]) < 0.99
        ? [0, 1, 0]
        : [1, 0, 0];

    const view = mat4.lookAt(mat4.create(), eye, [0, 0, 0], up);
    const proj = mat4.ortho(mat4.create(), -30, 30, -30, 30, 0.1, 130);
    const lightSpace = mat4.multiply(mat4.create(), proj, view);
    return new Float32Array(lightSpace);
}
