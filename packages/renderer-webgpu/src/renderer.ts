import { mat3 } from "gl-matrix";
import {
    type IMaterial,
    type MaterialData,
    type MeshData,
    type RenderBehavior,
    IModel,
    PbrMaterial,
    RuntimeScene,
    isRenderable,
} from "@openwebengine/core";
import type { CameraParams } from "./camera.ts";
import { parseCssColor } from "./color.ts";
import type { AtmosphereItem, LightItem } from "./extract.ts";
import { DynamicUniformArray } from "./gpu/index.ts";
import { LightBuffer } from "./light-buffer.ts";
import type { MeshBuffers } from "./mesh-buffers.ts";
import { computeLightSpaceMatrix, ShadowPass } from "./shadow-pass.ts";
import { invertMat4, SkyboxPass } from "./skybox-pass.ts";

/** Maps `materialId → IMaterial` — populated by runtime or editor. */
export type MaterialRegistry = Map<string, IMaterial<MaterialData>>;

export interface RendererOptions {
    powerPreference?: GPUPowerPreference;
}

/**
 * Per-object uniform layout (group 0, binding 0, 256-byte dynamic-offset slots):
 *   offset   0 –  63 : model           mat4x4   (16 floats)
 *   offset  64 – 127 : viewProj        mat4x4   (16 floats)
 *   offset 128 – 175 : normalMatrix    mat3x3   (3 × 4 floats incl. padding)
 *   offset 176 – 191 : cameraPos       vec3 + 1 float pad
 *   offset 192 – 207 : albedo          vec4     (sRGB)
 *   offset 208 – 211 : metallic        f32
 *   offset 212 – 215 : roughness       f32
 *   offset 216 – 223 : (8-byte implicit pad)
 *   offset 224 – 235 : emissive        vec3     (sRGB)
 *   offset 236 – 239 : opacity         f32
 *   offset 240 – 243 : receiveShadows  f32      (1.0 = yes, 0.0 = no)
 *   offset 244 – 255 : padding
 */
const UNIFORM_STRIDE      = 256;
const UNIFORM_STRUCT_SIZE = 256; // struct size rounds up to match stride
const INITIAL_SLOTS       = 16;

const F_MODEL           = 0;
const F_VIEW_PROJ       = 16;
const F_NORMAL_MAT      = 32;
const F_CAM_POS         = 44;
const F_ALBEDO          = 48;
const F_METALLIC        = 52;
const F_ROUGHNESS       = 53;
// 54, 55 = implicit padding
const F_EMISSIVE        = 56;
const F_OPACITY         = 59;
const F_RECEIVE_SHADOWS = 60; // offset 240 / 4

const DEFAULT_PBR = new PbrMaterial({
    uid:       "mat-default",
    kind:      "pbr",
    albedo:    "#cccccc",
    metallic:  0,
    roughness: 0.5,
    emissive:  "#000000",
    opacity:   1,
});

/**
 * GPU state the renderer caches on each renderable object's transient `$r`
 * slot during {@link WebGPURenderer.prepare}. `mesh` and `pipeline` are shared
 * across objects (keyed by mesh key / shader source); the remaining fields are
 * per-object. Never serialized.
 */
interface RenderState {
    mesh: MeshBuffers;
    pipeline: GPURenderPipeline;
    materialId: string;
    transparent: boolean;
    castShadows: boolean;
    receiveShadows: boolean;
}

/** A renderable object resolved for one frame: its live world matrix + GPU state. */
interface DrawEntry {
    world: Float32Array;
    state: RenderState;
}

export class WebGPURenderer {
    private readonly _device: GPUDevice;
    private readonly _context: GPUCanvasContext;
    private readonly _format: GPUTextureFormat;

    // Group 0 (per-object uniform, dynamic offset)
    private readonly _objectUniforms: DynamicUniformArray;

    // Group 1 (lights)
    private readonly _lightBuffer: LightBuffer;
    private readonly _lightBindGroup: GPUBindGroup;

    // Group 2 (shadows)
    private readonly _shadowPass: ShadowPass;
    private readonly _shadowBindGroup: GPUBindGroup;

    // Shared pipeline layout + pipelines cached by shader source (objects may
    // declare their own shader; identical sources share one pipeline).
    private readonly _pipelineLayout: GPUPipelineLayout;
    private readonly _pipelines: Map<string, GPURenderPipeline> = new Map();

    // Skybox
    private readonly _skyboxPass: SkyboxPass;

    // Depth texture
    private _depthTexture: GPUTexture;

    // Mesh cache, keyed by the object-declared mesh key.
    private readonly _meshBuffers: Map<string, MeshBuffers> = new Map();

    private constructor(
        device: GPUDevice,
        context: GPUCanvasContext,
        format: GPUTextureFormat,
        objectUniforms: DynamicUniformArray,
        lightBuffer: LightBuffer,
        lightBindGroup: GPUBindGroup,
        shadowPass: ShadowPass,
        shadowBindGroup: GPUBindGroup,
        pipelineLayout: GPUPipelineLayout,
        skyboxPass: SkyboxPass,
        depthTexture: GPUTexture,
    ) {
        this._device         = device;
        this._context        = context;
        this._format         = format;
        this._objectUniforms = objectUniforms;
        this._lightBuffer    = lightBuffer;
        this._lightBindGroup = lightBindGroup;
        this._shadowPass     = shadowPass;
        this._shadowBindGroup = shadowBindGroup;
        this._pipelineLayout = pipelineLayout;
        this._skyboxPass     = skyboxPass;
        this._depthTexture   = depthTexture;
    }

    static async init(
        canvas: HTMLCanvasElement,
        options?: RendererOptions,
    ): Promise<WebGPURenderer> {
        if (!navigator.gpu) {
            throw new Error("WebGPU is not supported in this environment.");
        }

        const adapter = await navigator.gpu.requestAdapter({
            powerPreference: options?.powerPreference ?? "high-performance",
        });
        if (adapter === null) {
            throw new Error("No suitable WebGPU adapter found.");
        }

        const device = await adapter.requestDevice();

        void device.lost.then((info) => {
            if (info.reason !== "destroyed") {
                console.error(`WebGPU device lost: ${info.message}`);
            }
        });

        const context = canvas.getContext("webgpu");
        if (context === null) {
            throw new Error("Failed to obtain a WebGPU canvas context.");
        }

        const format = navigator.gpu.getPreferredCanvasFormat();
        context.configure({ device, format, alphaMode: "premultiplied" });

        // ------------------------------------------------------------------
        // Group 0: per-object uniform (dynamic offset)
        // ------------------------------------------------------------------
        const group0Layout = device.createBindGroupLayout({
            entries: [{
                binding:    0,
                visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
                buffer: {
                    type:             "uniform",
                    hasDynamicOffset: true,
                    minBindingSize:   UNIFORM_STRUCT_SIZE,
                },
            }],
        });

        // ------------------------------------------------------------------
        // Group 1: lights
        // ------------------------------------------------------------------
        const group1Layout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },            // DirectionalLight
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },  // point lights
                { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },  // spot lights
                { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },            // FogParams
            ],
        });

        // ------------------------------------------------------------------
        // Group 2: shadows
        // ------------------------------------------------------------------
        const group2Layout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "depth" } },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "comparison" } },
                { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform", minBindingSize: 64 } },
            ],
        });

        // Shared pipeline layout for the PBR object pipelines. Objects supply the
        // shader source; the renderer compiles a pipeline per unique source.
        const pipelineLayout = device.createPipelineLayout({
            bindGroupLayouts: [group0Layout, group1Layout, group2Layout],
        });

        // ------------------------------------------------------------------
        // Per-object uniform buffer + bind group 0
        // ------------------------------------------------------------------
        const objectUniforms = new DynamicUniformArray(
            device, group0Layout, UNIFORM_STRUCT_SIZE, INITIAL_SLOTS, UNIFORM_STRIDE,
        );

        // ------------------------------------------------------------------
        // Light buffer + bind group 1
        // ------------------------------------------------------------------
        const lightBuffer = LightBuffer.create(device, group1Layout);
        const lightBindGroup = lightBuffer.bindGroup;

        // ------------------------------------------------------------------
        // Shadow pass + bind group 2
        // ------------------------------------------------------------------
        const shadowPass    = ShadowPass.create(device);
        const shadowSampler = device.createSampler({ compare: "less" });
        const shadowBindGroup = device.createBindGroup({
            layout:  group2Layout,
            entries: [
                { binding: 0, resource: shadowPass.shadowMapView },
                { binding: 1, resource: shadowSampler },
                { binding: 2, resource: { buffer: shadowPass.lightSpaceBuffer } },
            ],
        });

        // ------------------------------------------------------------------
        // Skybox pass + frame depth texture
        // ------------------------------------------------------------------
        const skyboxPass = SkyboxPass.create(device, format, canvas.width, canvas.height);
        const depthTexture = WebGPURenderer._makeDepthTexture(device, canvas.width, canvas.height);

        return new WebGPURenderer(
            device, context, format,
            objectUniforms,
            lightBuffer, lightBindGroup,
            shadowPass, shadowBindGroup,
            pipelineLayout,
            skyboxPass,
            depthTexture,
        );
    }

    /**
     * Resolves every renderable object's GPU state once and caches it on the
     * object's `$r` slot — a single scene walk run before rendering. Reads each
     * object's renderer-agnostic `renderBehavior()`: uploads its geometry
     * (shared by mesh key), compiles its shader (shared by source), and resolves
     * its material. Objects added later are prepared lazily on first draw.
     */
    prepare(scene: RuntimeScene, materials: MaterialRegistry): void {
        scene.walk((object) => {
            if (object instanceof IModel && isRenderable(object)) {
                object.$r = this._buildRenderState(object.renderBehavior(), materials);
            }
        });
    }

    /**
     * Renders one frame from the live scene.
     *
     * Pass order: shadow → skybox → opaque. Does nothing when the scene has no
     * renderables and `atmosphere` is null.
     */
    renderFrame(
        scene: RuntimeScene,
        camera: CameraParams,
        materials: MaterialRegistry,
        lights: LightItem[] = [],
        atmosphere: AtmosphereItem | null = null,
    ): void {
        const entries = this._collect(scene, materials);
        if (entries.length === 0 && atmosphere === null) return;

        // 1. Lights.
        this._lightBuffer.upload(lights, atmosphere);

        // 2. Shadow pass (depth-only, objects with castShadows: true).
        const lightSpaceMat = atmosphere
            ? computeLightSpaceMatrix(atmosphere.sunDirection)
            : computeLightSpaceMatrix([0.3, 0.8, 0.5]);

        const castItems = entries
            .filter((e) => e.state.castShadows)
            .map((e) => ({ world: e.world, mesh: e.state.mesh }));
        const encoder = this._device.createCommandEncoder();

        this._shadowPass.render(encoder, castItems, lightSpaceMat);

        // 3. Skybox pass (clears colour; depth is cleared by the opaque pass).
        const colorView = this._context.getCurrentTexture().createView();
        const depthView = this._depthTexture.createView();

        let colorLoadOp: GPULoadOp = "clear";
        const depthLoadOp: GPULoadOp = "clear";

        if (atmosphere !== null) {
            const invVP = invertMat4(camera.viewProj);
            this._skyboxPass.render(encoder, colorView, atmosphere, invVP, camera.position);
            colorLoadOp = "load";
        }

        // 4. Opaque + transparent pass.
        if (entries.length > 0) {
            const scratch = this._objectUniforms.begin(entries.length);
            const slot    = this._objectUniforms.floatsPerSlot;
            const nm      = mat3.create();

            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i]!;
                const base  = i * slot;

                scratch.setMat4(base + F_MODEL,     entry.world);
                scratch.setMat4(base + F_VIEW_PROJ, camera.viewProj);

                mat3.normalFromMat4(nm, entry.world);
                scratch.setMat3(base + F_NORMAL_MAT, nm);

                scratch.setVec3(base + F_CAM_POS, camera.position[0], camera.position[1], camera.position[2]);

                const mat = materials.get(entry.state.materialId);
                const pbr = (mat instanceof PbrMaterial) ? mat : DEFAULT_PBR;

                const [aR, aG, aB] = parseCssColor(pbr.albedo);
                scratch.setVec4(base + F_ALBEDO, aR, aG, aB, 1);
                scratch.setFloat(base + F_METALLIC,  pbr.metallic);
                scratch.setFloat(base + F_ROUGHNESS, pbr.roughness);

                const [eR, eG, eB] = parseCssColor(pbr.emissive);
                scratch.setVec3(base + F_EMISSIVE, eR, eG, eB);

                scratch.setFloat(base + F_OPACITY,         pbr.opacity);
                scratch.setFloat(base + F_RECEIVE_SHADOWS, entry.state.receiveShadows ? 1.0 : 0.0);
            }

            this._objectUniforms.upload(entries.length);

            const pass = encoder.beginRenderPass({
                colorAttachments: [{
                    view:       colorView,
                    clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 },
                    loadOp:     colorLoadOp,
                    storeOp:    "store",
                }],
                depthStencilAttachment: {
                    view:            depthView,
                    depthClearValue: 1.0,
                    depthLoadOp:     depthLoadOp,
                    depthStoreOp:    "store",
                },
            });

            let lastPipeline: GPURenderPipeline | null = null;
            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i]!;
                const mesh  = entry.state.mesh;
                if (entry.state.pipeline !== lastPipeline) {
                    pass.setPipeline(entry.state.pipeline);
                    lastPipeline = entry.state.pipeline;
                }
                pass.setVertexBuffer(0, mesh.vertexBuffer);
                pass.setIndexBuffer(mesh.indexBuffer, mesh.indexFormat);
                pass.setBindGroup(0, this._objectUniforms.bindGroup, [this._objectUniforms.dynamicOffset(i)]);
                pass.setBindGroup(1, this._lightBindGroup);
                pass.setBindGroup(2, this._shadowBindGroup);
                pass.drawIndexed(mesh.indexCount);
            }

            pass.end();
        }

        this._device.queue.submit([encoder.finish()]);
    }

    resize(width: number, height: number): void {
        this._depthTexture.destroy();
        this._depthTexture = WebGPURenderer._makeDepthTexture(this._device, width, height);
        this._skyboxPass.resize(width, height);
    }

    dispose(): void {
        for (const mesh of this._meshBuffers.values()) {
            mesh.vertexBuffer.destroy();
            mesh.indexBuffer.destroy();
        }
        this._meshBuffers.clear();
        this._objectUniforms.dispose();
        this._lightBuffer.dispose();
        this._shadowPass.dispose();
        this._depthTexture.destroy();
        this._context.unconfigure();
        this._device.destroy();
    }

    /**
     * Walks the scene and resolves one {@link DrawEntry} per renderable object,
     * lazily preparing any object that has no cached `$r` state yet. Returns the
     * entries opaque-first, transparent-last (so blending composites correctly).
     */
    private _collect(scene: RuntimeScene, materials: MaterialRegistry): DrawEntry[] {
        const opaque: DrawEntry[] = [];
        const transparent: DrawEntry[] = [];

        scene.walk((object) => {
            if (!(object instanceof IModel) || !isRenderable(object)) return;

            let state = object.$r as RenderState | null;
            if (state === null) {
                state = this._buildRenderState(object.renderBehavior(), materials);
                object.$r = state;
            }

            const entry: DrawEntry = { world: new Float32Array(object.worldMatrix()), state };
            (state.transparent ? transparent : opaque).push(entry);
        });

        return [...opaque, ...transparent];
    }

    /** Builds a {@link RenderState} from an object's render behavior. */
    private _buildRenderState(behavior: RenderBehavior, materials: MaterialRegistry): RenderState {
        const material = materials.get(behavior.materialId);
        return {
            mesh:           this._getOrCreateMesh(behavior.meshKey, behavior.mesh),
            pipeline:       this._getOrCreatePipeline(behavior.shader),
            materialId:     behavior.materialId,
            transparent:    material instanceof PbrMaterial && material.opacity < 1,
            castShadows:    behavior.castShadows,
            receiveShadows: behavior.receiveShadows,
        };
    }

    /** Uploads (or returns a cached) GPU mesh for the given key. */
    private _getOrCreateMesh(key: string, data: MeshData): MeshBuffers {
        const cached = this._meshBuffers.get(key);
        if (cached) return cached;

        const indexFormat: GPUIndexFormat =
            data.indices instanceof Uint16Array ? "uint16" : "uint32";

        const vertexBuffer = this._device.createBuffer({
            size:  data.vertices.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
        this._device.queue.writeBuffer(vertexBuffer, 0, data.vertices);

        const indexBuffer = this._device.createBuffer({
            size:  data.indices.byteLength,
            usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
        });
        this._device.queue.writeBuffer(indexBuffer, 0, data.indices);

        const buffers: MeshBuffers = {
            vertexBuffer, indexBuffer, indexCount: data.indices.length, indexFormat,
        };
        this._meshBuffers.set(key, buffers);
        return buffers;
    }

    /** Compiles (or returns a cached) PBR pipeline for the given shader source. */
    private _getOrCreatePipeline(shaderSrc: string): GPURenderPipeline {
        const cached = this._pipelines.get(shaderSrc);
        if (cached) return cached;

        const module = this._device.createShaderModule({ code: shaderSrc });
        const pipeline = this._device.createRenderPipeline({
            layout: this._pipelineLayout,
            vertex: {
                module,
                entryPoint: "vs_main",
                buffers: [{
                    arrayStride: 24,
                    attributes: [
                        { shaderLocation: 0, format: "float32x3", offset: 0  },
                        { shaderLocation: 1, format: "float32x3", offset: 12 },
                    ],
                }],
            },
            fragment: {
                module,
                entryPoint: "fs_main",
                targets: [{
                    format: this._format,
                    blend: {
                        color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
                        alpha: { srcFactor: "one",       dstFactor: "one-minus-src-alpha", operation: "add" },
                    },
                }],
            },
            primitive:    { topology: "triangle-list", cullMode: "back" },
            depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
        });

        this._pipelines.set(shaderSrc, pipeline);
        return pipeline;
    }

    private static _makeDepthTexture(
        device: GPUDevice,
        width: number,
        height: number,
    ): GPUTexture {
        return device.createTexture({
            size:   [width, height],
            format: "depth24plus",
            usage:  GPUTextureUsage.RENDER_ATTACHMENT,
        });
    }
}
