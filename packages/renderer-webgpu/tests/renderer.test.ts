import { describe, test, expect, beforeAll, beforeEach, afterEach } from "bun:test";
import {
    Box,
    Group,
    MATERIAL_GROUND_ID,
    MATERIAL_METAL_ID,
    PbrMaterial,
    Plane,
    RuntimeScene,
    Sphere,
    Cylinder,
    defaultRotation,
    defaultScale,
    defaultShadowFlags,
    defaultTransform,
} from "@openwebengine/core";
import { parseCssColor } from "../src/color.ts";
import { WebGPURenderer } from "../src/renderer.ts";
import { perspectiveCamera } from "../src/camera.ts";
import type { MaterialRegistry } from "../src/renderer.ts";

// ---------------------------------------------------------------------------
// WebGPU global constants (browser globals absent in Bun/Node)
// ---------------------------------------------------------------------------

beforeAll(() => {
    const g = globalThis as Record<string, unknown>;
    g["GPUShaderStage"] = { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
    g["GPUBufferUsage"] = {
        MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8,
        INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128,
        INDIRECT: 256, QUERY_RESOLVE: 512,
    };
    g["GPUTextureUsage"] = {
        COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4,
        STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16,
    };
});

// ---------------------------------------------------------------------------
// Minimal WebGPU mock
// ---------------------------------------------------------------------------

type DrawSpy = { calls: number };

function makeMockGpu(drawSpy: DrawSpy): {
    navigator: { gpu: GPU };
    canvas: HTMLCanvasElement;
} {
    const mockView = {};
    const mockDepthTexture = { createView: () => mockView, destroy: () => {} };
    const mockColorTexture = { createView: () => mockView };

    // Shadow pass has no color attachments; the opaque pass does.
    // Use separate pass mocks so only opaque drawIndexed calls are counted.
    const shadowMockPass = {
        setPipeline:     () => {},
        setVertexBuffer: () => {},
        setIndexBuffer:  () => {},
        setBindGroup:    () => {},
        drawIndexed:     () => {},
        draw:            () => {},
        end:             () => {},
    };

    const renderMockPass = {
        setPipeline:     () => {},
        setVertexBuffer: () => {},
        setIndexBuffer:  () => {},
        setBindGroup:    () => {},
        drawIndexed:     () => { drawSpy.calls++; },
        draw:            () => {},
        end:             () => {},
    };

    const computeMockPass = {
        setPipeline:        () => {},
        setBindGroup:       () => {},
        dispatchWorkgroups: () => {},
        end:                () => {},
    };

    const mockEncoder = {
        beginRenderPass: (desc: GPURenderPassDescriptor) => {
            const hasColor = Array.isArray(desc.colorAttachments)
                && (desc.colorAttachments as unknown[]).length > 0;
            return hasColor ? renderMockPass : shadowMockPass;
        },
        beginComputePass: () => computeMockPass,
        finish: () => ({}),
    };

    const mockBuffer = { destroy: () => {} };

    const mockQueue = {
        writeBuffer: () => {},
        submit:      () => {},
    };

    const mockDevice = {
        createShaderModule:    () => ({}),
        createBindGroupLayout: () => ({}),
        createPipelineLayout:  () => ({}),
        createRenderPipeline:  () => ({}),
        createComputePipeline: () => ({}),
        createBuffer:          () => mockBuffer,
        createBindGroup:       () => ({}),
        createTexture:         () => mockDepthTexture,
        createSampler:         () => ({}),
        createCommandEncoder:  () => mockEncoder,
        queue:                 mockQueue,
        lost:                  new Promise<GPUDeviceLostInfo>(() => {}),
        destroy:               () => {},
    };

    const mockAdapter = {
        requestDevice: async () => mockDevice,
    };

    const mockContext = {
        configure:         () => {},
        getCurrentTexture: () => mockColorTexture,
        unconfigure:       () => {},
    };

    const gpu = {
        requestAdapter:           async () => mockAdapter,
        getPreferredCanvasFormat: () => "bgra8unorm" as GPUTextureFormat,
    } as unknown as GPU;

    const canvas = {
        width:      800,
        height:     600,
        getContext: (type: string) => (type === "webgpu" ? mockContext : null),
    } as unknown as HTMLCanvasElement;

    return { navigator: { gpu }, canvas };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sceneWith(...objects: (Box | Plane | Sphere | Cylinder | Group)[]): RuntimeScene {
    const scene = new RuntimeScene("Test");
    for (const obj of objects) scene.add(obj);
    return scene;
}

function box(materialId = MATERIAL_GROUND_ID): Box {
    return new Box("B", {
        t: defaultTransform(),
        rot: defaultRotation(),
        s: defaultScale(),
        ...defaultShadowFlags(),
        materialId,
    });
}

function plane(): Plane { return new Plane("P"); }
function sphere(): Sphere { return new Sphere("S"); }
function cylinder(): Cylinder { return new Cylinder("C"); }

function emptyMaterials(): MaterialRegistry { return new Map(); }

async function makeRenderer(spy: DrawSpy): Promise<WebGPURenderer> {
    const { navigator: nav, canvas } = makeMockGpu(spy);
    (globalThis as Record<string, unknown>)["navigator"] = nav;
    return WebGPURenderer.init(canvas);
}

// ---------------------------------------------------------------------------
// 1. Unsupported WebGPU path
// ---------------------------------------------------------------------------

describe("unsupported WebGPU", () => {
    let savedNavigator: typeof globalThis.navigator;

    beforeEach(() => {
        savedNavigator = globalThis.navigator;
        (globalThis as Record<string, unknown>)["navigator"] = { gpu: undefined };
    });

    afterEach(() => {
        (globalThis as Record<string, unknown>)["navigator"] = savedNavigator;
    });

    test("WebGPURenderer.init rejects when navigator.gpu is absent", async () => {
        const canvas = {} as HTMLCanvasElement;
        await expect(WebGPURenderer.init(canvas)).rejects.toThrow(
            "WebGPU is not supported",
        );
    });
});

// ---------------------------------------------------------------------------
// 2. Successful initialization (mocked GPU)
// ---------------------------------------------------------------------------

describe("initialization", () => {
    test("init resolves and returns a WebGPURenderer", async () => {
        const renderer = await makeRenderer({ calls: 0 });
        expect(renderer).toBeInstanceOf(WebGPURenderer);
        renderer.dispose();
    });
});

// ---------------------------------------------------------------------------
// 3. renderFrame draws from the live scene (one draw per renderable)
// ---------------------------------------------------------------------------

describe("renderFrame", () => {
    const camera = perspectiveCamera([5, 5, 10], 800 / 600);

    test("issues one draw call for a single box (lazy prepare)", async () => {
        const spy: DrawSpy = { calls: 0 };
        const renderer = await makeRenderer(spy);
        renderer.renderFrame(sceneWith(box()), camera, emptyMaterials());
        expect(spy.calls).toBe(1);
        renderer.dispose();
    });

    test("prepare() then renderFrame still issues one draw call", async () => {
        const spy: DrawSpy = { calls: 0 };
        const renderer = await makeRenderer(spy);
        const scene = sceneWith(box());
        renderer.prepare(scene, emptyMaterials());
        renderer.renderFrame(scene, camera, emptyMaterials());
        expect(spy.calls).toBe(1);
        renderer.dispose();
    });

    test("issues one draw call per box", async () => {
        const spy: DrawSpy = { calls: 0 };
        const renderer = await makeRenderer(spy);
        renderer.renderFrame(sceneWith(box(), box(), box()), camera, emptyMaterials());
        expect(spy.calls).toBe(3);
        renderer.dispose();
    });

    test("draws one call per mixed primitive (box, plane, sphere, cylinder)", async () => {
        const spy: DrawSpy = { calls: 0 };
        const renderer = await makeRenderer(spy);
        renderer.renderFrame(
            sceneWith(box(), plane(), sphere(), cylinder()),
            camera,
            emptyMaterials(),
        );
        expect(spy.calls).toBe(4);
        renderer.dispose();
    });

    test("draws boxes nested inside a Group (world transform resolved)", async () => {
        const spy: DrawSpy = { calls: 0 };
        const renderer = await makeRenderer(spy);

        const group = new Group("G", {
            t: { x: 10, y: 0, z: 0 },
            rot: defaultRotation(),
            s: defaultScale(),
            ...defaultShadowFlags(),
            children: [],
        });
        const child = box();
        group.add(child);
        // Child's world matrix should carry the group's translation.
        expect(child.worldMatrix()[12]).toBeCloseTo(10);

        renderer.renderFrame(sceneWith(group), camera, emptyMaterials());
        expect(spy.calls).toBe(1);
        renderer.dispose();
    });

    test("resolves a known material from the registry", async () => {
        const spy: DrawSpy = { calls: 0 };
        const renderer = await makeRenderer(spy);
        const custom = PbrMaterial.create({ roughness: 0.3, albedo: "#ff0000" });
        const registry: MaterialRegistry = new Map([[custom.data.uid, custom]]);
        renderer.renderFrame(sceneWith(box(custom.data.uid)), camera, registry);
        expect(spy.calls).toBe(1);
        renderer.dispose();
    });

    test("falls back to default PBR when materialId is unknown", async () => {
        const spy: DrawSpy = { calls: 0 };
        const renderer = await makeRenderer(spy);
        renderer.renderFrame(sceneWith(box("non-existent-id")), camera, emptyMaterials());
        expect(spy.calls).toBe(1);
        renderer.dispose();
    });

    test("does nothing for an empty scene with no atmosphere", async () => {
        const spy: DrawSpy = { calls: 0 };
        const renderer = await makeRenderer(spy);
        renderer.renderFrame(new RuntimeScene("Empty"), camera, emptyMaterials());
        expect(spy.calls).toBe(0);
        renderer.dispose();
    });
});

// ---------------------------------------------------------------------------
// 4. renderBehavior carries the object's own data (sphere segments, material)
// ---------------------------------------------------------------------------

describe("renderBehavior", () => {
    test("Box declares the unit-cube mesh key and its materialId", () => {
        const b = box(MATERIAL_METAL_ID);
        const behavior = b.renderBehavior();
        expect(behavior.meshKey).toBe("box");
        expect(behavior.materialId).toBe(MATERIAL_METAL_ID);
    });

    test("Sphere mesh key reflects its own segment counts (no hardcoding)", () => {
        const s = new Sphere("S", {
            t: defaultTransform(), rot: defaultRotation(), s: defaultScale(),
            ...defaultShadowFlags(), materialId: MATERIAL_GROUND_ID,
            widthSegments: 12, heightSegments: 6,
        });
        expect(s.renderBehavior().meshKey).toBe("sphere:12x6");
    });
});

// ---------------------------------------------------------------------------
// 5. Color parsing (unchanged utility)
// ---------------------------------------------------------------------------

describe("parseCssColor", () => {
    test("named color 'red' maps to [1,0,0,1]", () => {
        expect(parseCssColor("red")).toEqual([1, 0, 0, 1]);
    });

    test("hex #0000ff maps to blue", () => {
        const [r, g, b, a] = parseCssColor("#0000ff");
        expect(r).toBeCloseTo(0);
        expect(g).toBeCloseTo(0);
        expect(b).toBeCloseTo(1);
        expect(a).toBe(1);
    });

    test("unknown color falls back to white", () => {
        expect(parseCssColor("notacolor")).toEqual([1, 1, 1, 1]);
    });
});

// ---------------------------------------------------------------------------
// 6. Resize handling
// ---------------------------------------------------------------------------

describe("resize", () => {
    test("resize does not throw", async () => {
        const renderer = await makeRenderer({ calls: 0 });
        expect(() => renderer.resize(1280, 720)).not.toThrow();
        renderer.dispose();
    });
});
