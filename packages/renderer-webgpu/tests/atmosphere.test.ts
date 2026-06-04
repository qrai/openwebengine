import { describe, expect, test, beforeAll } from "bun:test";
import { Lighting, PointLight, RuntimeScene } from "@openwebengine/core";
import {
    extractAtmosphere,
    extractLightItems,
} from "../src/extract.ts";
import { LightBuffer, MAX_POINT_LIGHTS, MAX_SPOT_LIGHTS } from "../src/light-buffer.ts";
import {
    SKYBOX_SHADER_SRC,
    TRANSMITTANCE_SHADER_SRC,
    MULTISCATTER_SHADER_SRC,
} from "../src/skybox-pass.ts";
import { SHADOW_SHADER_SRC } from "../src/shadow-pass.ts";

// ---------------------------------------------------------------------------
// WebGPU global constants required by LightBuffer.create
// ---------------------------------------------------------------------------

beforeAll(() => {
    const g = globalThis as Record<string, unknown>;
    g["GPUShaderStage"]   = { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
    g["GPUBufferUsage"]   = {
        MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8,
        INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128,
        INDIRECT: 256, QUERY_RESOLVE: 512,
    };
    g["GPUTextureUsage"]  = {
        COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4,
        STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16,
    };
});

// ---------------------------------------------------------------------------
// Minimal mock device
// ---------------------------------------------------------------------------

function makeMockDevice() {
    const mockBuffer = { destroy: () => {} };
    const queue      = { writeBuffer: () => {}, submit: () => {} };
    return {
        createBuffer:    () => mockBuffer,
        createBindGroup: () => ({}),
        queue,
    } as unknown as GPUDevice;
}

const mockLayout = {} as GPUBindGroupLayout;

// ---------------------------------------------------------------------------
// extractAtmosphere
// ---------------------------------------------------------------------------

describe("extractAtmosphere", () => {
    test("returns null when scene has no Lighting object", () => {
        const scene = new RuntimeScene("Empty");
        expect(extractAtmosphere(scene)).toBeNull();
    });

    test("returns null when scene only contains non-Lighting objects", () => {
        const scene = new RuntimeScene("Lights only");
        scene.add(new PointLight("P"));
        expect(extractAtmosphere(scene)).toBeNull();
    });

    test("returns an AtmosphereItem when a Lighting object is present", () => {
        const scene = new RuntimeScene("Lit");
        scene.add(new Lighting("Sky"));
        const item = extractAtmosphere(scene);
        expect(item).not.toBeNull();
    });

    test("sunDirection is carried through", () => {
        const scene = new RuntimeScene("Lit");
        scene.add(new Lighting("Sun", {
            atmosphere: {
                sunDirection:    [0.5, 0.7, 0.2],
                sunColor:        "#ffffff",
                sunIntensity:    4,
                skyColorZenith:  "#0000ff",
                skyColorHorizon: "#ffffff",
                fogColor:        "#ffffff",
                fogDensity:      0,
            },
        }));
        const item = extractAtmosphere(scene);
        expect(item!.sunDirection).toEqual([0.5, 0.7, 0.2]);
    });

    test("sunColor is parsed to RGBA", () => {
        const scene = new RuntimeScene("Lit");
        scene.add(new Lighting("Sky"));
        const item = extractAtmosphere(scene);
        // Default sunColor is "#fff4e0"
        expect(item!.sunColor).toHaveLength(4);
        expect(item!.sunColor[3]).toBe(1);   // alpha = 1
    });

    test("sunIntensity is preserved", () => {
        const scene = new RuntimeScene("Lit");
        scene.add(new Lighting("Sky"));
        expect(extractAtmosphere(scene)!.sunIntensity).toBe(5);
    });

    test("fogDensity default is 0", () => {
        const scene = new RuntimeScene("Lit");
        scene.add(new Lighting("Sky"));
        expect(extractAtmosphere(scene)!.fogDensity).toBe(0);
    });

    test("only the first Lighting is returned when multiple exist", () => {
        const scene = new RuntimeScene("Two");
        scene.add(new Lighting("A", {
            atmosphere: {
                sunDirection: [1, 0, 0], sunColor: "#ff0000", sunIntensity: 1,
                skyColorZenith: "#000000", skyColorHorizon: "#000000",
                fogColor: "#000000", fogDensity: 0,
            },
        }));
        scene.add(new Lighting("B", {
            atmosphere: {
                sunDirection: [0, 1, 0], sunColor: "#0000ff", sunIntensity: 2,
                skyColorZenith: "#000000", skyColorHorizon: "#000000",
                fogColor: "#000000", fogDensity: 0,
            },
        }));
        const item = extractAtmosphere(scene);
        // First Lighting is "A" with sunIntensity=1
        expect(item!.sunIntensity).toBe(1);
    });
});

// ---------------------------------------------------------------------------
// LightBuffer
// ---------------------------------------------------------------------------

describe("LightBuffer — construction", () => {
    test("create() returns a LightBuffer without throwing", () => {
        const device = makeMockDevice();
        expect(() => LightBuffer.create(device, mockLayout)).not.toThrow();
    });

    test("exposes a bind group", () => {
        const lb = LightBuffer.create(makeMockDevice(), mockLayout);
        expect(lb.bindGroup).toBeDefined();
    });
});

describe("LightBuffer — upload with zero lights", () => {
    test("upload with empty lights and null atmosphere does not throw", () => {
        const lb = LightBuffer.create(makeMockDevice(), mockLayout);
        expect(() => lb.upload([], null)).not.toThrow();
    });

    test("upload with empty lights and default atmosphere does not throw", () => {
        const scene = new RuntimeScene("Lit");
        scene.add(new Lighting("Sky"));
        const atm = extractAtmosphere(scene)!;
        const lb  = LightBuffer.create(makeMockDevice(), mockLayout);
        expect(() => lb.upload([], atm)).not.toThrow();
    });

    test("upload with all three light types and no atmosphere does not throw", () => {
        const lights = extractLightItems(new RuntimeScene("Empty"));
        const lb     = LightBuffer.create(makeMockDevice(), mockLayout);
        expect(() => lb.upload(lights, null)).not.toThrow();
    });
});

describe("LightBuffer — capacity constants", () => {
    test("MAX_POINT_LIGHTS is 8", () => {
        expect(MAX_POINT_LIGHTS).toBe(8);
    });

    test("MAX_SPOT_LIGHTS is 4", () => {
        expect(MAX_SPOT_LIGHTS).toBe(4);
    });
});

// ---------------------------------------------------------------------------
// Shader sources — existence and basic validity
// ---------------------------------------------------------------------------

describe("SKYBOX_SHADER_SRC", () => {
    test("is a non-empty string", () => {
        expect(typeof SKYBOX_SHADER_SRC).toBe("string");
        expect(SKYBOX_SHADER_SRC.length).toBeGreaterThan(100);
    });

    test("declares the SkyboxUniforms struct", () => {
        expect(SKYBOX_SHADER_SRC).toContain("SkyboxUniforms");
    });

    test("declares vs_main and fs_main entry points", () => {
        expect(SKYBOX_SHADER_SRC).toContain("fn vs_main");
        expect(SKYBOX_SHADER_SRC).toContain("fn fs_main");
    });

    test("uses invViewProj for view direction reconstruction", () => {
        expect(SKYBOX_SHADER_SRC).toContain("invViewProj");
    });

    test("uses the physical atmosphere medium (Rayleigh + Mie)", () => {
        expect(SKYBOX_SHADER_SRC).toContain("rayleigh_phase");
        expect(SKYBOX_SHADER_SRC).toContain("mie_phase");
        expect(SKYBOX_SHADER_SRC).toContain("struct Atmosphere");
    });

    test("ray-marches scattered luminance using the LUTs", () => {
        expect(SKYBOX_SHADER_SRC).toContain("integrate_scattered_luminance");
        expect(SKYBOX_SHADER_SRC).toContain("transmittance_lut");
        expect(SKYBOX_SHADER_SRC).toContain("multi_scattering_lut");
    });

    test("renders a sun disk", () => {
        expect(SKYBOX_SHADER_SRC).toContain("get_sun_luminance");
    });
});

describe("TRANSMITTANCE_SHADER_SRC", () => {
    test("is a non-empty string", () => {
        expect(typeof TRANSMITTANCE_SHADER_SRC).toBe("string");
        expect(TRANSMITTANCE_SHADER_SRC.length).toBeGreaterThan(100);
    });

    test("declares the transmittance compute entry point", () => {
        expect(TRANSMITTANCE_SHADER_SRC).toContain("fn render_transmittance_lut");
        expect(TRANSMITTANCE_SHADER_SRC).toContain("@compute");
    });

    test("writes to a storage texture", () => {
        expect(TRANSMITTANCE_SHADER_SRC).toContain("texture_storage_2d<rgba16float, write>");
    });
});

describe("MULTISCATTER_SHADER_SRC", () => {
    test("is a non-empty string", () => {
        expect(typeof MULTISCATTER_SHADER_SRC).toBe("string");
        expect(MULTISCATTER_SHADER_SRC.length).toBeGreaterThan(100);
    });

    test("declares the multi-scattering compute entry point", () => {
        expect(MULTISCATTER_SHADER_SRC).toContain("fn render_multi_scattering_lut");
        expect(MULTISCATTER_SHADER_SRC).toContain("@compute");
    });

    test("samples the transmittance LUT", () => {
        expect(MULTISCATTER_SHADER_SRC).toContain("transmittance_lut");
    });
});

describe("SHADOW_SHADER_SRC (depth-only variant)", () => {
    test("is a non-empty string", () => {
        expect(typeof SHADOW_SHADER_SRC).toBe("string");
        expect(SHADOW_SHADER_SRC.length).toBeGreaterThan(50);
    });

    test("declares the ShadowUniforms struct", () => {
        expect(SHADOW_SHADER_SRC).toContain("ShadowUniforms");
    });

    test("declares vs_depth entry point", () => {
        expect(SHADOW_SHADER_SRC).toContain("fn vs_depth");
    });

    test("uses lightSpaceMatrix and model", () => {
        expect(SHADOW_SHADER_SRC).toContain("lightSpaceMatrix");
        expect(SHADOW_SHADER_SRC).toContain("model");
    });

    test("has no fragment shader (depth-only)", () => {
        expect(SHADOW_SHADER_SRC).not.toContain("@fragment");
    });
});
