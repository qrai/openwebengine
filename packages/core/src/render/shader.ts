/**
 * PBR WGSL shader — Cook-Torrance GGX BRDF with dynamic lights and shadow PCF.
 *
 * This is the default shader an object declares from `renderBehavior()`. It is
 * plain WGSL text (no GPU resources), so it lives in `core` alongside the object
 * definitions; the renderer compiles it into a pipeline, keyed by source.
 *
 * Group 0, binding 0  — per-object uniform, 256-byte dynamic-offset slots:
 *   offset   0 –  63 : model           mat4x4<f32>   (64 bytes)
 *   offset  64 – 127 : viewProj        mat4x4<f32>   (64 bytes)
 *   offset 128 – 175 : normalMatrix    mat3x3<f32>   (3 × 16-byte columns)
 *   offset 176 – 191 : cameraPos       vec3<f32> + 4-byte implicit pad
 *   offset 192 – 207 : albedo          vec4<f32>
 *   offset 208 – 211 : metallic        f32
 *   offset 212 – 215 : roughness       f32
 *   offset 216 – 223 : (8-byte implicit pad before emissive)
 *   offset 224 – 235 : emissive        vec3<f32>
 *   offset 236 – 239 : opacity         f32
 *   offset 240 – 243 : receiveShadows  f32  (1.0 = yes, 0.0 = no)
 *   offset 244 – 255 : padding
 *
 * Group 1 — light uniforms:
 *   binding 0 : DirectionalLight uniform (32 bytes)
 *   binding 1 : array<PointLightGpu, 8>  read-only storage (256 bytes)
 *   binding 2 : array<SpotLightGpu, 4>   read-only storage (256 bytes)
 *   binding 3 : FogParams uniform (16 bytes)
 *
 * Group 2 — shadow:
 *   binding 0 : texture_depth_2d  (shadow map)
 *   binding 1 : sampler_comparison
 *   binding 2 : ShadowUniforms uniform  (lightSpaceMatrix, 64 bytes)
 */
export const PBR_SHADER_SRC = /* wgsl */ `

const PI              = 3.14159265359;
const MAX_POINT_LIGHTS = 8u;
const MAX_SPOT_LIGHTS  = 4u;
const SHADOW_MAP_SIZE  = 2048.0;

// ---------------------------------------------------------------------------
// Group 0 — per-object
// ---------------------------------------------------------------------------

struct Uniforms {
    model          : mat4x4<f32>,
    viewProj       : mat4x4<f32>,
    normalMatrix   : mat3x3<f32>,
    cameraPos      : vec3<f32>,
    albedo         : vec4<f32>,
    metallic       : f32,
    roughness      : f32,
    emissive       : vec3<f32>,
    opacity        : f32,
    receiveShadows : f32,
};

@group(0) @binding(0) var<uniform> u : Uniforms;

// ---------------------------------------------------------------------------
// Group 1 — lights
// ---------------------------------------------------------------------------

struct DirectionalLight {
    directionIntensity : vec4<f32>,  // xyz=direction (normalised), w=intensity
    colorPad           : vec4<f32>,  // xyz=color,                  w=0
};
struct PointLightGpu {
    positionRange  : vec4<f32>,  // xyz=position, w=range
    colorIntensity : vec4<f32>,  // xyz=color,    w=intensity
};
struct SpotLightGpu {
    positionRange    : vec4<f32>,  // xyz=position,  w=range
    colorIntensity   : vec4<f32>,  // xyz=color,     w=intensity
    directionInner   : vec4<f32>,  // xyz=direction, w=innerAngle
    outerPad         : vec4<f32>,  // x=outerAngle,  yzw=0
};
struct FogParams {
    colorDensity : vec4<f32>,  // xyz=fogColor, w=density
};

@group(1) @binding(0) var<uniform>          dirLight    : DirectionalLight;
@group(1) @binding(1) var<storage, read>    pointLights : array<PointLightGpu, 8>;
@group(1) @binding(2) var<storage, read>    spotLights  : array<SpotLightGpu, 4>;
@group(1) @binding(3) var<uniform>          fog         : FogParams;

// ---------------------------------------------------------------------------
// Group 2 — shadows
// ---------------------------------------------------------------------------

struct ShadowUniforms {
    lightSpaceMatrix : mat4x4<f32>,
};

@group(2) @binding(0) var shadowMap     : texture_depth_2d;
@group(2) @binding(1) var shadowSampler : sampler_comparison;
@group(2) @binding(2) var<uniform> shadowData : ShadowUniforms;

// ---------------------------------------------------------------------------
// Vertex shader
// ---------------------------------------------------------------------------

struct VertIn {
    @location(0) position : vec3<f32>,
    @location(1) normal   : vec3<f32>,
};

struct VertOut {
    @builtin(position) pos       : vec4<f32>,
    @location(0)       worldPos  : vec3<f32>,
    @location(1)       worldNorm : vec3<f32>,
};

@vertex
fn vs_main(in: VertIn) -> VertOut {
    let worldPos4 = u.model * vec4<f32>(in.position, 1.0);
    var out : VertOut;
    out.pos       = u.viewProj * worldPos4;
    out.worldPos  = worldPos4.xyz;
    out.worldNorm = u.normalMatrix * in.normal;
    return out;
}

// ---------------------------------------------------------------------------
// BRDF helpers
// ---------------------------------------------------------------------------

fn D_GGX(NdotH: f32, roughness: f32) -> f32 {
    let a  = roughness * roughness;
    let a2 = a * a;
    let d  = NdotH * NdotH * (a2 - 1.0) + 1.0;
    return a2 / (PI * d * d);
}

fn G_SchlickGGX(NdotX: f32, roughness: f32) -> f32 {
    let k = (roughness + 1.0) * (roughness + 1.0) * 0.125;
    return NdotX / (NdotX * (1.0 - k) + k);
}

fn G_Smith(NdotV: f32, NdotL: f32, roughness: f32) -> f32 {
    return G_SchlickGGX(NdotV, roughness) * G_SchlickGGX(NdotL, roughness);
}

fn F_Schlick(cosTheta: f32, F0: vec3<f32>) -> vec3<f32> {
    return F0 + (vec3<f32>(1.0) - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

fn brdf(N: vec3<f32>, V: vec3<f32>, L: vec3<f32>, albedoLin: vec3<f32>) -> vec3<f32> {
    let H     = normalize(V + L);
    let NdotL = max(dot(N, L), 0.0);
    let NdotV = max(dot(N, V), 0.001);
    let NdotH = max(dot(N, H), 0.0);
    let VdotH = max(dot(V, H), 0.0);

    let F0 = mix(vec3<f32>(0.04), albedoLin, u.metallic);
    let D  = D_GGX(NdotH, u.roughness);
    let G  = G_Smith(NdotV, NdotL, u.roughness);
    let F  = F_Schlick(VdotH, F0);

    let kD       = (vec3<f32>(1.0) - F) * (1.0 - u.metallic);
    let specular = D * G * F / max(4.0 * NdotV * NdotL, 0.001);
    let diffuse  = kD * albedoLin / PI;
    return (diffuse + specular) * NdotL;
}

// ---------------------------------------------------------------------------
// Shadow sampling — PCF 3×3
// ---------------------------------------------------------------------------

fn sampleShadow(worldPos: vec3<f32>) -> f32 {
    let lsPos = shadowData.lightSpaceMatrix * vec4<f32>(worldPos, 1.0);
    let proj  = lsPos.xyz / lsPos.w;
    let uv    = vec2<f32>(proj.x * 0.5 + 0.5, -proj.y * 0.5 + 0.5);
    let depth = clamp(proj.z - 0.005, 0.0, 1.0);

    // textureSampleCompare must run unconditionally (uniform control flow).
    // Frustum check is applied afterwards via select.
    let texelSize = 1.0 / SHADOW_MAP_SIZE;
    var shadow = 0.0;
    for (var x: i32 = -1; x <= 1; x++) {
        for (var y: i32 = -1; y <= 1; y++) {
            let offset = vec2<f32>(f32(x), f32(y)) * texelSize;
            shadow += textureSampleCompare(shadowMap, shadowSampler, uv + offset, depth);
        }
    }
    shadow /= 9.0;

    // Outside light frustum → fully lit (shadow = 1.0).
    let inFrustum = proj.z >= 0.0 && proj.z <= 1.0
                 && uv.x  >= 0.0 && uv.x  <= 1.0
                 && uv.y  >= 0.0 && uv.y  <= 1.0;
    return select(1.0, shadow, inFrustum);
}

// ---------------------------------------------------------------------------
// Fragment shader
// ---------------------------------------------------------------------------

@fragment
fn fs_main(in: VertOut) -> @location(0) vec4<f32> {
    let N          = normalize(in.worldNorm);
    let V          = normalize(u.cameraPos - in.worldPos);
    let albedoLin  = pow(u.albedo.rgb, vec3<f32>(2.2));

    // Shadow factor: 1.0 = fully lit, 0.0 = fully in shadow.
    let shadowFactor = select(1.0, sampleShadow(in.worldPos), u.receiveShadows > 0.5);

    // Directional (sun) light.
    let sunDir   = normalize(dirLight.directionIntensity.xyz);
    let sunIntens = dirLight.directionIntensity.w;
    let sunColor  = dirLight.colorPad.rgb;
    var Lo = brdf(N, V, sunDir, albedoLin) * sunColor * sunIntens * shadowFactor;

    // Point lights.
    for (var i: u32 = 0u; i < MAX_POINT_LIGHTS; i++) {
        let pl    = pointLights[i];
        if (pl.colorIntensity.w <= 0.0) { continue; }
        let toL   = pl.positionRange.xyz - in.worldPos;
        let dist  = length(toL);
        let range = pl.positionRange.w;
        if (dist >= range) { continue; }
        let L     = normalize(toL);
        let atten = max(0.0, 1.0 - dist / range);
        Lo += brdf(N, V, L, albedoLin)
              * pl.colorIntensity.rgb * pl.colorIntensity.w
              * atten * atten;
    }

    // Spot lights.
    for (var i: u32 = 0u; i < MAX_SPOT_LIGHTS; i++) {
        let sl    = spotLights[i];
        if (sl.colorIntensity.w <= 0.0) { continue; }
        let toL   = sl.positionRange.xyz - in.worldPos;
        let dist  = length(toL);
        let range = sl.positionRange.w;
        if (dist >= range) { continue; }
        let L          = normalize(toL);
        let spotDir    = normalize(sl.directionInner.xyz);
        let innerAngle = sl.directionInner.w;
        let outerAngle = sl.outerPad.x;
        let cosTheta   = dot(-L, spotDir);
        let cosOuter   = cos(outerAngle);
        let cosInner   = cos(innerAngle);
        if (cosTheta <= cosOuter) { continue; }
        let spotAtten = clamp(
            (cosTheta - cosOuter) / max(cosInner - cosOuter, 0.001),
            0.0, 1.0,
        );
        let distAtten = max(0.0, 1.0 - dist / range);
        Lo += brdf(N, V, L, albedoLin)
              * sl.colorIntensity.rgb * sl.colorIntensity.w
              * spotAtten * distAtten * distAtten;
    }

    // Ambient approximation.
    let ambient   = vec3<f32>(0.04, 0.045, 0.06) * albedoLin;

    // Reinhard tone-map + gamma.
    var directOut = ambient + Lo;
    directOut     = directOut / (directOut + vec3<f32>(1.0));
    directOut     = pow(directOut, vec3<f32>(1.0 / 2.2));

    // Emissive with 8× HDR boost.
    let emissiveLin = pow(u.emissive, vec3<f32>(2.2)) * 8.0;
    var emissiveOut = emissiveLin / (emissiveLin + vec3<f32>(1.0));
    emissiveOut     = pow(emissiveOut, vec3<f32>(1.0 / 2.2));

    var color = clamp(directOut + emissiveOut, vec3<f32>(0.0), vec3<f32>(1.0));

    // Exponential height-independent fog.
    let camDist   = length(u.cameraPos - in.worldPos);
    let fogFactor = clamp(1.0 - exp(-fog.colorDensity.w * camDist), 0.0, 1.0);
    if (fogFactor > 0.0) {
        let fogLinear = pow(fog.colorDensity.rgb, vec3<f32>(2.2));
        let fogToned  = pow(fogLinear / (fogLinear + vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2));
        color = mix(color, fogToned, fogFactor);
    }

    return vec4<f32>(color, u.opacity);
}
`;
