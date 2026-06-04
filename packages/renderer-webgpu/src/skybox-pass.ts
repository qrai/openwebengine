import { mat4 } from "gl-matrix";
import type { AtmosphereItem } from "./extract.ts";
import { TypedBuffer } from "./gpu/index.ts";

/**
 * Procedural sky & atmosphere — a port of Lukas Herzberger's
 * `webgpu-sky-atmosphere` (MIT), itself based on Sébastien Hillaire's
 * "A Scalable and Production Ready Sky and Atmosphere Rendering Technique"
 * (Epic Games, 2020).
 *
 * The model is fully physical: Rayleigh + Mie + ozone media, sampled via two
 * precomputed look-up tables:
 *
 *   1. Transmittance LUT   (256 × 64)  — optical depth from any point/altitude
 *                                         toward the sun.
 *   2. Multi-scattering LUT ( 32 × 32) — isotropic multiple-scattering energy.
 *
 * Both LUTs depend only on the (constant, Earth-default) atmosphere medium, so
 * they are computed once at `create()`. The sky itself is ray-marched every
 * frame in a full-screen pass that reads both LUTs.
 *
 * The atmosphere medium uses the exact Earth defaults from the reference
 * repo's `makeEarthAtmosphere()`. The `Lighting` game object drives the
 * configurable parameters — sun direction, sun colour and sun intensity.
 */

// ---------------------------------------------------------------------------
// Earth atmosphere constants (km / km^-1) — from makeEarthAtmosphere().
// ---------------------------------------------------------------------------

const BOTTOM_RADIUS = 6360.0;
const TOP_RADIUS    = 6460.0; // bottomRadius + height(100)

/** Camera altitude above the ground, in km, used for sky sampling. */
const CAMERA_HEIGHT_KM = 0.5;

/** Sun angular diameter in radians (~0.545°). */
const SUN_DISK_DIAMETER = 0.0095120444;

/** Reinhard exposure applied to the ray-marched luminance before gamma. */
const SKY_EXPOSURE = 8.0;

/** Ray-march sample counts (min/max), scaled by ray length. */
const RAY_MARCH_MIN_SPP = 14.0;
const RAY_MARCH_MAX_SPP = 30.0;

const TRANSMITTANCE_LUT_W = 256;
const TRANSMITTANCE_LUT_H = 64;
const MULTISCATTER_LUT_W  = 32;
const MULTISCATTER_LUT_H  = 32;

/**
 * Max dimension (px) of the low-resolution sky scattering target. The aerial
 * scattering is smooth, so ray-marching it at this scale and bilinearly
 * upscaling is visually indistinguishable from a full-resolution march while
 * being ~100–300× cheaper. The crisp sun disk is composited separately at full
 * resolution (it needs no ray-march), so it stays sharp.
 */
const SKY_SCATTER_MAX_DIM = 256;
const SKY_SCATTER_FORMAT: GPUTextureFormat = "rgba16float";

const ATMOSPHERE_UNIFORM_BYTES = 128; // 32 floats
const SKY_CONFIG_BYTES         = 128; // 32 floats

// ---------------------------------------------------------------------------
// Shared WGSL — constants, atmosphere medium, intersection, phase, LUT params.
// ---------------------------------------------------------------------------

const WGSL_CONSTANTS = /* wgsl */ `
const pi: f32 = radians(180.0);
const tau: f32 = pi * 2.0;
const golden_ratio: f32 = (1.0 + sqrt(5.0)) / 2.0;
const sphere_solid_angle: f32 = 4.0 * pi;
const isotropic_phase: f32 = 1.0 / sphere_solid_angle;
const t_max_max: f32 = 9000000.0;
const planet_radius_offset: f32 = 0.01;
`;

// Atmosphere medium — struct layout matches the reference repo verbatim;
// every vec3 is followed by an f32 so the whole struct packs into 128 bytes.
const WGSL_MEDIUM = /* wgsl */ `
struct Atmosphere {
    rayleigh_scattering: vec3<f32>,
    rayleigh_density_exp_scale: f32,
    mie_scattering: vec3<f32>,
    mie_density_exp_scale: f32,
    mie_extinction: vec3<f32>,
    mie_phase_param: f32,
    mie_absorption: vec3<f32>,
    absorption_density_0_layer_height: f32,
    absorption_density_0_constant_term: f32,
    absorption_density_0_linear_term: f32,
    absorption_density_1_constant_term: f32,
    absorption_density_1_linear_term: f32,
    absorption_extinction: vec3<f32>,
    bottom_radius: f32,
    ground_albedo: vec3<f32>,
    top_radius: f32,
    planet_center: vec3<f32>,
    multi_scattering_factor: f32,
}

struct MediumSample {
    scattering: vec3<f32>,
    extinction: vec3<f32>,
    mie_scattering: vec3<f32>,
    rayleigh_scattering: vec3<f32>,
}

fn sample_medium_extinction(height: f32, atmosphere: Atmosphere) -> vec3<f32> {
    let mie_density: f32 = exp(atmosphere.mie_density_exp_scale * height);
    let rayleigh_density: f32 = exp(atmosphere.rayleigh_density_exp_scale * height);
    var absorption_density: f32;
    if height < atmosphere.absorption_density_0_layer_height {
        absorption_density = saturate(atmosphere.absorption_density_0_linear_term * height + atmosphere.absorption_density_0_constant_term);
    } else {
        absorption_density = saturate(atmosphere.absorption_density_1_linear_term * height + atmosphere.absorption_density_1_constant_term);
    }
    let mie_extinction = mie_density * atmosphere.mie_extinction;
    let rayleigh_extinction = rayleigh_density * atmosphere.rayleigh_scattering;
    let absorption_extinction = absorption_density * atmosphere.absorption_extinction;
    return mie_extinction + rayleigh_extinction + absorption_extinction;
}

fn sample_medium(height: f32, atmosphere: Atmosphere) -> MediumSample {
    let mie_density: f32 = exp(atmosphere.mie_density_exp_scale * height);
    let rayleigh_density: f32 = exp(atmosphere.rayleigh_density_exp_scale * height);
    var absorption_density: f32;
    if height < atmosphere.absorption_density_0_layer_height {
        absorption_density = saturate(atmosphere.absorption_density_0_linear_term * height + atmosphere.absorption_density_0_constant_term);
    } else {
        absorption_density = saturate(atmosphere.absorption_density_1_linear_term * height + atmosphere.absorption_density_1_constant_term);
    }
    var s: MediumSample;
    s.mie_scattering = mie_density * atmosphere.mie_scattering;
    s.rayleigh_scattering = rayleigh_density * atmosphere.rayleigh_scattering;
    s.scattering = s.mie_scattering + s.rayleigh_scattering;
    let mie_extinction = mie_density * atmosphere.mie_extinction;
    let absorption_extinction = absorption_density * atmosphere.absorption_extinction;
    s.extinction = mie_extinction + s.rayleigh_scattering + absorption_extinction;
    return s;
}
`;

const WGSL_INTERSECTION = /* wgsl */ `
fn solve_quadratic_for_positive_reals(a: f32, b: f32, c: f32) -> f32 {
    let delta = b * b - 4.0 * a * c;
    if delta < 0.0 || a == 0.0 { return -1.0; }
    let solution0 = (-b - sqrt(delta)) / (2.0 * a);
    let solution1 = (-b + sqrt(delta)) / (2.0 * a);
    if solution0 < 0.0 && solution1 < 0.0 { return -1.0; }
    if solution0 < 0.0 { return max(0.0, solution1); }
    else if solution1 < 0.0 { return max(0.0, solution0); }
    return max(0.0, min(solution0, solution1));
}

fn quadratic_has_positive_real_solutions(a: f32, b: f32, c: f32) -> bool {
    let delta = b * b - 4.0 * a * c;
    return (delta >= 0.0 && a != 0.0) && (((-b - sqrt(delta)) / (2.0 * a)) >= 0.0 || ((-b + sqrt(delta)) / (2.0 * a)) >= 0.0);
}

fn find_closest_ray_sphere_intersection(o: vec3<f32>, d: vec3<f32>, c: vec3<f32>, r: f32) -> f32 {
    let dist = o - c;
    return solve_quadratic_for_positive_reals(dot(d, d), 2.0 * dot(d, dist), dot(dist, dist) - (r * r));
}

fn ray_intersects_sphere(o: vec3<f32>, d: vec3<f32>, c: vec3<f32>, r: f32) -> bool {
    let dist = o - c;
    return quadratic_has_positive_real_solutions(dot(d, d), 2.0 * dot(d, dist), dot(dist, dist) - (r * r));
}

fn compute_planet_shadow(o: vec3<f32>, d: vec3<f32>, c: vec3<f32>, r: f32) -> f32 {
    return f32(!ray_intersects_sphere(o, d, c, r));
}

fn find_atmosphere_t_max(t_max: ptr<function, f32>, o: vec3<f32>, d: vec3<f32>, c: vec3<f32>, bottom_radius: f32, top_radius: f32) -> bool {
    let t_bottom = find_closest_ray_sphere_intersection(o, d, c, bottom_radius);
    let t_top = find_closest_ray_sphere_intersection(o, d, c, top_radius);
    if t_bottom < 0.0 {
        if t_top < 0.0 { *t_max = 0.0; return false; }
        else { *t_max = t_top; }
    } else {
        if t_top > 0.0 { *t_max = min(t_top, t_bottom); }
        else { *t_max = t_bottom; }
    }
    return true;
}

fn find_atmosphere_t_max_t_bottom(t_max: ptr<function, f32>, t_bottom: ptr<function, f32>, o: vec3<f32>, d: vec3<f32>, c: vec3<f32>, bottom_radius: f32, top_radius: f32) -> bool {
    *t_bottom = find_closest_ray_sphere_intersection(o, d, c, bottom_radius);
    let t_top = find_closest_ray_sphere_intersection(o, d, c, top_radius);
    if *t_bottom < 0.0 {
        if t_top < 0.0 { *t_max = 0.0; return false; }
        else { *t_max = t_top; }
    } else {
        if t_top > 0.0 { *t_max = min(t_top, *t_bottom); }
        else { *t_max = *t_bottom; }
    }
    return true;
}

fn move_to_atmosphere_top(world_pos: ptr<function, vec3<f32>>, world_dir: vec3<f32>, top_radius: f32) -> bool {
    let view_height = length(*world_pos);
    if view_height > top_radius {
        let t_top = find_closest_ray_sphere_intersection(*world_pos, world_dir, vec3<f32>(), top_radius * 0.9999);
        if t_top >= 0.0 { *world_pos = *world_pos + world_dir * t_top; }
        else { return false; }
    }
    return true;
}
`;

const WGSL_PHASE = /* wgsl */ `
fn cornette_shanks_phase(cos_theta: f32, g: f32) -> f32 {
    let k: f32 = 3.0 / (8.0 * pi) * (1.0 - g * g) / (2.0 + g * g);
    return k * (1.0 + cos_theta * cos_theta) / pow(1.0 + g * g - 2.0 * g * -cos_theta, 1.5);
}

fn mie_phase(cos_theta: f32, g: f32) -> f32 {
    return cornette_shanks_phase(-cos_theta, g);
}

fn rayleigh_phase(cos_theta: f32) -> f32 {
    let factor: f32 = 3.0 / (16.0 * pi);
    return factor * (1.0 + cos_theta * cos_theta);
}
`;

const WGSL_UV = /* wgsl */ `
fn from_sub_uvs_to_unit(u: f32, resolution: f32) -> f32 {
    return (u - 0.5 / resolution) * (resolution / (resolution - 1.0));
}
fn from_unit_to_sub_uvs(u: f32, resolution: f32) -> f32 {
    return (u + 0.5 / resolution) * (resolution / (resolution + 1.0));
}

fn transmittance_lut_params_to_uv(atmosphere: Atmosphere, view_height: f32, cos_view_zenith: f32) -> vec2<f32> {
    let height_sq = view_height * view_height;
    let bottom_radius_sq = atmosphere.bottom_radius * atmosphere.bottom_radius;
    let top_radius_sq = atmosphere.top_radius * atmosphere.top_radius;
    let h = sqrt(max(0.0, top_radius_sq - bottom_radius_sq));
    let rho = sqrt(max(0.0, height_sq - bottom_radius_sq));
    let discriminant = height_sq * (cos_view_zenith * cos_view_zenith - 1.0) + top_radius_sq;
    let distance_to_boundary = max(0.0, (-view_height * cos_view_zenith + sqrt(max(discriminant, 0.0))));
    let min_distance = atmosphere.top_radius - view_height;
    let max_distance = rho + h;
    let x_mu = (distance_to_boundary - min_distance) / (max_distance - min_distance);
    let x_r = rho / h;
    return vec2<f32>(x_mu, x_r);
}
`;

const WGSL_COMMON =
    WGSL_CONSTANTS + WGSL_MEDIUM + WGSL_INTERSECTION + WGSL_PHASE + WGSL_UV;

// ---------------------------------------------------------------------------
// Transmittance LUT compute shader.
// ---------------------------------------------------------------------------

export const TRANSMITTANCE_SHADER_SRC = /* wgsl */ `
${WGSL_COMMON}

const SAMPLE_COUNT: u32 = 40u;

@group(0) @binding(0) var<uniform> atmosphere_buffer: Atmosphere;
@group(0) @binding(1) var transmittance_lut : texture_storage_2d<rgba16float, write>;

fn find_closest_ray_circle_intersection(o: vec2<f32>, d: vec2<f32>, r: f32) -> f32 {
    return solve_quadratic_for_positive_reals(dot(d, d), 2.0 * dot(d, o), dot(o, o) - (r * r));
}

fn find_atmosphere_t_max_2d(t_max: ptr<function, f32>, o: vec2<f32>, d: vec2<f32>, bottom_radius: f32, top_radius: f32) -> bool {
    let t_bottom = find_closest_ray_circle_intersection(o, d, bottom_radius);
    let t_top = find_closest_ray_circle_intersection(o, d, top_radius);
    if t_bottom < 0.0 {
        if t_top < 0.0 { *t_max = 0.0; return false; }
        else { *t_max = t_top; }
    } else {
        if t_top > 0.0 { *t_max = min(t_top, t_bottom); }
        else { *t_max = 0.0; }
    }
    return true;
}

fn uv_to_transmittance_lut_params(uv: vec2<f32>, atmosphere: Atmosphere) -> vec2<f32> {
    let x_mu: f32 = uv.x;
    let x_r: f32 = uv.y;
    let bottom_radius_sq = atmosphere.bottom_radius * atmosphere.bottom_radius;
    let h_sq = atmosphere.top_radius * atmosphere.top_radius - bottom_radius_sq;
    let h: f32 = sqrt(h_sq);
    let rho: f32 = h * x_r;
    let rho_sq = rho * rho;
    let view_height = sqrt(rho_sq + bottom_radius_sq);
    let d_min: f32 = atmosphere.top_radius - view_height;
    let d_max: f32 = rho + h;
    let d: f32 = d_min + x_mu * (d_max - d_min);
    var cos_view_zenith = 1.0;
    if d != 0.0 {
        cos_view_zenith = clamp((h_sq - rho_sq - d * d) / (2.0 * view_height * d), -1.0, 1.0);
    }
    return vec2<f32>(view_height, cos_view_zenith);
}

@compute @workgroup_size(16, 16, 1)
fn render_transmittance_lut(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let output_size = vec2<u32>(textureDimensions(transmittance_lut));
    if output_size.x <= global_id.x || output_size.y <= global_id.y { return; }

    let pix = vec2<f32>(global_id.xy) + 0.5;
    let uv = pix / vec2<f32>(output_size);
    let atmosphere = atmosphere_buffer;

    let lut_params = uv_to_transmittance_lut_params(uv, atmosphere);
    let view_height = lut_params.x;
    let cos_view_zenith = lut_params.y;
    let world_pos = vec2<f32>(0.0, view_height);
    let world_dir = vec2<f32>(sqrt(max(1.0 - cos_view_zenith * cos_view_zenith, 0.0)), cos_view_zenith);

    var transmittance = vec3<f32>();
    var t_max: f32 = 0.0;
    if find_atmosphere_t_max_2d(&t_max, world_pos, world_dir, atmosphere.bottom_radius, atmosphere.top_radius) {
        t_max = min(t_max, t_max_max);
        let sample_count = f32(SAMPLE_COUNT);
        let sample_segment_t: f32 = 0.3;
        let dt = t_max / sample_count;
        var t = 0.0;
        var dt_exact = 0.0;
        for (var s: f32 = 0.0; s < sample_count; s += 1.0) {
            let t_new = (s + sample_segment_t) * dt;
            dt_exact = t_new - t;
            t = t_new;
            let sample_height = length(world_pos + t * world_dir) - atmosphere.bottom_radius;
            transmittance += sample_medium_extinction(sample_height, atmosphere) * dt_exact;
        }
        transmittance = exp(-transmittance);
    }
    textureStore(transmittance_lut, global_id.xy, vec4<f32>(transmittance, 1.0));
}
`;

// ---------------------------------------------------------------------------
// Multi-scattering LUT compute shader.
// ---------------------------------------------------------------------------

export const MULTISCATTER_SHADER_SRC = /* wgsl */ `
${WGSL_COMMON}

const SAMPLE_COUNT: u32 = 20u;
const direction_sample_count: f32 = 64.0;
const workgroup_size_z: u32 = 64u;

@group(0) @binding(0) var<uniform> atmosphere_buffer: Atmosphere;
@group(0) @binding(1) var lut_sampler: sampler;
@group(0) @binding(2) var transmittance_lut: texture_2d<f32>;
@group(0) @binding(3) var multi_scattering_lut: texture_storage_2d<rgba16float, write>;

var<workgroup> shared_multi_scattering: array<vec3<f32>, workgroup_size_z>;
var<workgroup> shared_luminance: array<vec3<f32>, workgroup_size_z>;

fn get_transmittance_to_sun(sun_dir: vec3<f32>, zenith: vec3<f32>, atmosphere: Atmosphere, sample_height: f32) -> vec3<f32> {
    let cos_sun_zenith = dot(sun_dir, zenith);
    let uv = transmittance_lut_params_to_uv(atmosphere, sample_height, cos_sun_zenith);
    return textureSampleLevel(transmittance_lut, lut_sampler, uv, 0).rgb;
}

struct IntegrationResults {
    luminance: vec3<f32>,
    multi_scattering: vec3<f32>,
}

fn integrate_scattered_luminance(world_pos: vec3<f32>, world_dir: vec3<f32>, sun_dir: vec3<f32>, atmosphere: Atmosphere) -> IntegrationResults {
    var result = IntegrationResults();
    let planet_center = vec3<f32>();
    var t_max: f32 = 0.0;
    var t_bottom: f32 = 0.0;
    if !find_atmosphere_t_max_t_bottom(&t_max, &t_bottom, world_pos, world_dir, planet_center, atmosphere.bottom_radius, atmosphere.top_radius) {
        return result;
    }
    t_max = min(t_max, t_max_max);

    let sample_count = f32(SAMPLE_COUNT);
    let sample_segment_t = 0.3;
    let dt = t_max / sample_count;

    var throughput = vec3<f32>(1.0);
    var t = 0.0;
    var dt_exact = 0.0;
    for (var s = 0.0; s < sample_count; s += 1.0) {
        let t_new = (s + sample_segment_t) * dt;
        dt_exact = t_new - t;
        t = t_new;
        let sample_pos = world_pos + t * world_dir;
        let sample_height = length(sample_pos);
        let zenith = sample_pos / sample_height;
        let transmittance_to_sun = get_transmittance_to_sun(sun_dir, zenith, atmosphere, sample_height);
        let medium = sample_medium(sample_height - atmosphere.bottom_radius, atmosphere);
        let sample_transmittance = exp(-medium.extinction * dt_exact);
        let planet_shadow = compute_planet_shadow(sample_pos, sun_dir, planet_center + planet_radius_offset * zenith, atmosphere.bottom_radius);
        let scattered_luminance = planet_shadow * transmittance_to_sun * (medium.scattering * isotropic_phase);
        result.multi_scattering += throughput * (medium.scattering - medium.scattering * sample_transmittance) / medium.extinction;
        result.luminance += throughput * (scattered_luminance - scattered_luminance * sample_transmittance) / medium.extinction;
        throughput *= sample_transmittance;
    }

    if t_max == t_bottom && t_bottom > 0.0 {
        let sample_pos = world_pos + t_bottom * world_dir;
        let sample_height = length(sample_pos);
        let zenith = sample_pos / sample_height;
        let transmittance_to_sun = get_transmittance_to_sun(sun_dir, zenith, atmosphere, sample_height);
        let n_dot_l = saturate(dot(zenith, sun_dir));
        result.luminance += transmittance_to_sun * throughput * n_dot_l * atmosphere.ground_albedo / pi;
    }
    return result;
}

fn compute_sample_direction(direction_index: u32) -> vec3<f32> {
    let sample = f32(direction_index);
    let theta = tau * sample / golden_ratio;
    let phi = acos(1.0 - 2.0 * (sample + 0.5) / direction_sample_count);
    let cos_phi = cos(phi);
    let sin_phi = sin(phi);
    let cos_theta = cos(theta);
    let sin_theta = sin(theta);
    return vec3<f32>(cos_theta * sin_phi, sin_theta * sin_phi, cos_phi);
}

@compute @workgroup_size(1, 1, workgroup_size_z)
fn render_multi_scattering_lut(@builtin(global_invocation_id) global_id: vec3<u32>) {
    let output_size = textureDimensions(multi_scattering_lut);
    let direction_index = global_id.z;

    let pix = vec2<f32>(global_id.xy) + 0.5;
    var uv = pix / vec2<f32>(output_size);
    uv = vec2<f32>(from_sub_uvs_to_unit(uv.x, f32(output_size.x)), from_sub_uvs_to_unit(uv.y, f32(output_size.y)));
    let atmosphere = atmosphere_buffer;

    let cos_sun_zenith = uv.x * 2.0 - 1.0;
    let sun_dir = vec3<f32>(0.0, sqrt(saturate(1.0 - cos_sun_zenith * cos_sun_zenith)), cos_sun_zenith);
    let view_height = atmosphere.bottom_radius + saturate(uv.y + planet_radius_offset) * (atmosphere.top_radius - atmosphere.bottom_radius - planet_radius_offset);

    let world_pos = vec3<f32>(0.0, 0.0, view_height);
    let world_dir = compute_sample_direction(direction_index);

    let scattering_result = integrate_scattered_luminance(world_pos, world_dir, normalize(sun_dir), atmosphere);

    shared_multi_scattering[direction_index] = scattering_result.multi_scattering / direction_sample_count;
    shared_luminance[direction_index] = scattering_result.luminance / direction_sample_count;
    workgroupBarrier();

    for (var i = 32u; i > 0u; i = i >> 1u) {
        if direction_index < i {
            shared_multi_scattering[direction_index] += shared_multi_scattering[direction_index + i];
            shared_luminance[direction_index] += shared_luminance[direction_index + i];
        }
        workgroupBarrier();
    }
    if direction_index > 0u { return; }

    let luminance = shared_luminance[0] * (1.0 / (1.0 - shared_multi_scattering[0]));
    textureStore(multi_scattering_lut, global_id.xy, vec4<f32>(atmosphere.multi_scattering_factor * luminance, 1.0));
}
`;

// ---------------------------------------------------------------------------
// Sky render shaders.
//
// Two-stage, matching the reference repo's architecture:
//
//   1. SKY_SCATTER  — full-screen pass rendered into a small (≤256 px) HDR
//      target. Ray-marches the aerial scattering (the expensive part) once per
//      low-res texel and writes raw HDR luminance. NO sun disk, NO tone-map.
//
//   2. SKY_COMPOSITE — full-screen pass at swap-chain resolution. Bilinearly
//      upscales the scattering target, adds the crisp sun disk at full
//      resolution (a single LUT lookup — no ray-march), then tone-maps.
//
// The previous single-pass shader ray-marched the atmosphere for *every*
// swap-chain pixel every frame, which is why a 5-object scene ran at ~10 fps.
// ---------------------------------------------------------------------------

const WGSL_SKY_UNIFORMS = /* wgsl */ `
// SkyboxUniforms — per-frame configuration driven by the Lighting object.
struct SkyboxUniforms {
    invViewProj      : mat4x4<f32>,
    cameraPos        : vec4<f32>,  // xyz = scene-space camera position
    sunDirDiameter   : vec4<f32>,  // xyz = sun direction, w = disk diameter (rad)
    sunIllumExposure : vec4<f32>,  // xyz = sun illuminance, w = exposure
    misc             : vec4<f32>,  // x=minSPP, y=maxSPP, z=cameraRadiusKm
};

struct VsOut {
    @builtin(position) pos   : vec4<f32>,
    @location(0)       ndcXY : vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vi : u32) -> VsOut {
    // Oversized full-screen triangle: vertices (-1,-1), (3,-1), (-1,3) cover
    // the entire clip rect. ndcXY equals clip xy for the visible [-1,1]² region.
    let xy = vec2<f32>(f32((vi << 1u) & 2u), f32(vi & 2u)) * 2.0 - 1.0;
    var out : VsOut;
    out.pos   = vec4<f32>(xy, 1.0, 1.0);
    out.ndcXY = xy;
    return out;
}

// Reconstructs the world-space (scene, y-up) view direction for a given NDC
// position from the inverse view-projection far-plane point.
fn world_dir_for_ndc(ndc: vec2<f32>) -> vec3<f32> {
    let far4 = config_buffer.invViewProj * vec4<f32>(ndc, 1.0, 1.0);
    return normalize(far4.xyz / far4.w - config_buffer.cameraPos.xyz);
}
`;

// Stage 1 — aerial scattering ray-march into a low-resolution HDR target.
export const SKY_SCATTER_SHADER_SRC = /* wgsl */ `
${WGSL_COMMON}
${WGSL_SKY_UNIFORMS}

@group(0) @binding(0) var<uniform> atmosphere_buffer: Atmosphere;
@group(0) @binding(1) var<uniform> config_buffer: SkyboxUniforms;
@group(0) @binding(2) var lut_sampler: sampler;
@group(0) @binding(3) var transmittance_lut: texture_2d<f32>;
@group(0) @binding(4) var multi_scattering_lut: texture_2d<f32>;

fn get_multiple_scattering(atmosphere: Atmosphere, world_pos: vec3<f32>, cos_view_zenith: f32) -> vec3<f32> {
    var uv = saturate(vec2<f32>(cos_view_zenith * 0.5 + 0.5, (length(world_pos) - atmosphere.bottom_radius) / (atmosphere.top_radius - atmosphere.bottom_radius)));
    uv = vec2<f32>(from_unit_to_sub_uvs(uv.x, ${MULTISCATTER_LUT_W}.0), from_unit_to_sub_uvs(uv.y, ${MULTISCATTER_LUT_H}.0));
    return textureSampleLevel(multi_scattering_lut, lut_sampler, uv, 0).rgb;
}

struct SingleScatteringResult {
    luminance: vec3<f32>,
    transmittance: vec3<f32>,
}

fn integrate_scattered_luminance(world_pos: vec3<f32>, world_dir: vec3<f32>, atmosphere: Atmosphere) -> SingleScatteringResult {
    var result = SingleScatteringResult();
    let planet_center = vec3<f32>();
    var t_max: f32 = 0.0;
    if !find_atmosphere_t_max(&t_max, world_pos, world_dir, planet_center, atmosphere.bottom_radius, atmosphere.top_radius) {
        return result;
    }
    t_max = min(t_max, t_max_max);

    let min_spp = config_buffer.misc.x;
    let max_spp = config_buffer.misc.y;
    let sample_count = mix(min_spp, max_spp, saturate(t_max * (1.0 / 100.0)));
    let sample_count_floored = floor(sample_count);
    let inv_sample_count_floored = 1.0 / sample_count_floored;
    let t_max_floored = t_max * sample_count_floored / sample_count;
    let sample_segment_t = 0.3;

    let sun_direction = normalize(config_buffer.sunDirDiameter.xyz);
    let sun_illuminance = config_buffer.sunIllumExposure.xyz;
    let cos_theta = dot(sun_direction, world_dir);
    let mie_phase_val = mie_phase(cos_theta, atmosphere.mie_phase_param);
    let rayleigh_phase_val = rayleigh_phase(cos_theta);

    result.luminance = vec3<f32>(0.0);
    result.transmittance = vec3<f32>(1.0);
    var t = 0.0;
    var dt = 0.0;
    for (var s = 0.0; s < sample_count; s += 1.0) {
        var t0 = s * inv_sample_count_floored;
        var t1 = (s + 1.0) * inv_sample_count_floored;
        t0 = (t0 * t0) * t_max_floored;
        t1 = t1 * t1;
        if t1 > 1.0 { t1 = t_max; } else { t1 = t_max_floored * t1; }
        dt = t1 - t0;
        t = t0 + dt * sample_segment_t;

        let sample_pos = world_pos + t * world_dir;
        let sample_height = length(sample_pos);
        let medium = sample_medium(sample_height - atmosphere.bottom_radius, atmosphere);
        let sample_transmittance = exp(-medium.extinction * dt);
        let zenith = sample_pos / sample_height;

        let cos_sun_zenith = dot(sun_direction, zenith);
        let transmittance_to_sun = textureSampleLevel(transmittance_lut, lut_sampler, transmittance_lut_params_to_uv(atmosphere, sample_height, cos_sun_zenith), 0).rgb;
        let phase_times_scattering = medium.mie_scattering * mie_phase_val + medium.rayleigh_scattering * rayleigh_phase_val;
        let multi_scattered_luminance = get_multiple_scattering(atmosphere, sample_pos, cos_sun_zenith);
        let planet_shadow = compute_planet_shadow(sample_pos, sun_direction, planet_center + planet_radius_offset * zenith, atmosphere.bottom_radius);

        let scattered_luminance = sun_illuminance * (planet_shadow * transmittance_to_sun * phase_times_scattering + multi_scattered_luminance * medium.scattering);
        let integrated_luminance = (scattered_luminance - scattered_luminance * sample_transmittance) / medium.extinction;
        result.luminance += result.transmittance * integrated_luminance;
        result.transmittance *= sample_transmittance;
    }
    return result;
}

@fragment
fn fs_main(in : VsOut) -> @location(0) vec4<f32> {
    let atmosphere = atmosphere_buffer;
    let world_dir = world_dir_for_ndc(in.ndcXY);
    // Camera placed on the +Y axis at the configured radius from planet center.
    var world_pos = vec3<f32>(0.0, config_buffer.misc.z, 0.0);

    if !move_to_atmosphere_top(&world_pos, world_dir, atmosphere.top_radius) {
        return vec4<f32>(0.0, 0.0, 0.0, 1.0);
    }
    let ss = integrate_scattered_luminance(world_pos, world_dir, atmosphere);
    // Raw HDR luminance — tone-mapping happens in the composite pass.
    return vec4<f32>(ss.luminance, 1.0);
}
`;

// Stage 2 — upscale scattering + crisp full-res sun disk + tone-map.
export const SKY_COMPOSITE_SHADER_SRC = /* wgsl */ `
${WGSL_COMMON}
${WGSL_SKY_UNIFORMS}

@group(0) @binding(0) var<uniform> atmosphere_buffer: Atmosphere;
@group(0) @binding(1) var<uniform> config_buffer: SkyboxUniforms;
@group(0) @binding(2) var lut_sampler: sampler;
@group(0) @binding(3) var transmittance_lut: texture_2d<f32>;
@group(0) @binding(4) var sky_scatter_lut: texture_2d<f32>;
@group(0) @binding(5) var sky_sampler: sampler;

// Sun disk with solar limb darkening (Hestroffer & Magnan coefficients).
fn limb_darkening_factor(center_to_edge: f32) -> vec3<f32> {
    let u = vec3<f32>(1.0);
    let a = vec3<f32>(0.397, 0.503, 0.652);
    let inv_center_to_edge = 1.0 - center_to_edge;
    let mu = sqrt(max(1.0 - inv_center_to_edge * inv_center_to_edge, 0.0));
    return 1.0 - u * (1.0 - pow(vec3<f32>(mu), a));
}

fn get_sun_luminance(world_pos: vec3<f32>, world_dir: vec3<f32>, atmosphere: Atmosphere) -> vec3<f32> {
    let sun_dir = normalize(config_buffer.sunDirDiameter.xyz);
    let disk_diameter = config_buffer.sunDirDiameter.w;
    let illuminance = config_buffer.sunIllumExposure.xyz;

    let cos_view_sun = dot(world_dir, sun_dir);
    let cos_disk_radius = cos(0.5 * disk_diameter);
    if cos_view_sun <= cos_disk_radius || ray_intersects_sphere(world_pos, world_dir, vec3<f32>(), atmosphere.bottom_radius) {
        return vec3<f32>();
    }
    let disk_solid_angle = tau * cos_disk_radius;
    let l_outer_space = illuminance / disk_solid_angle;

    let height = length(world_pos);
    let zenith = world_pos / height;
    let cos_view_zenith = dot(world_dir, zenith);
    let uv = transmittance_lut_params_to_uv(atmosphere, height, cos_view_zenith);
    let transmittance_sun = textureSampleLevel(transmittance_lut, lut_sampler, uv, 0).rgb;

    let center_to_edge = 1.0 - ((2.0 * acos(cos_view_sun)) / disk_diameter);
    return transmittance_sun * l_outer_space * limb_darkening_factor(center_to_edge);
}

@fragment
fn fs_main(in : VsOut) -> @location(0) vec4<f32> {
    let atmosphere = atmosphere_buffer;
    let world_dir = world_dir_for_ndc(in.ndcXY);
    var world_pos = vec3<f32>(0.0, config_buffer.misc.z, 0.0);

    // Bilinearly upscale the low-res scattering. The scatter target was drawn
    // with the same full-screen triangle, so NDC→texel maps as below (flip Y
    // because texture v grows downward).
    let scatter_uv = vec2<f32>(in.ndcXY.x * 0.5 + 0.5, -in.ndcXY.y * 0.5 + 0.5);
    let scatter = textureSampleLevel(sky_scatter_lut, sky_sampler, scatter_uv, 0).rgb;

    var luminance = scatter + get_sun_luminance(world_pos, world_dir, atmosphere);
    let exposure = config_buffer.sunIllumExposure.w;

    // Reinhard tone-map + gamma to match the PBR pass on the LDR target.
    var rgb = luminance * exposure;
    rgb = rgb / (rgb + vec3<f32>(1.0));
    rgb = pow(rgb, vec3<f32>(1.0 / 2.2));
    return vec4<f32>(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
`;

/**
 * Backwards-compatible combined source. The renderer compiles the two stage
 * shaders above; this concatenation exists so callers/tests that referenced the
 * old single sky shader still see every expected symbol.
 */
export const SKYBOX_SHADER_SRC = SKY_SCATTER_SHADER_SRC + "\n" + SKY_COMPOSITE_SHADER_SRC;

// ---------------------------------------------------------------------------
// SkyboxPass
// ---------------------------------------------------------------------------

export class SkyboxPass {
    private readonly _device: GPUDevice;
    private readonly _scatterPipeline: GPURenderPipeline;
    private readonly _compositePipeline: GPURenderPipeline;
    private readonly _config: TypedBuffer;
    private readonly _scatterBindGroup: GPUBindGroup;

    // Composite stage reads the low-res scatter target, which is recreated on
    // resize — so its bind group (and the inputs needed to rebuild it) are kept.
    private readonly _compositeLayout: GPUBindGroupLayout;
    private readonly _atmosphere: TypedBuffer;
    private readonly _lutSampler: GPUSampler;
    private readonly _skySampler: GPUSampler;
    private readonly _transmittanceLutView: GPUTextureView;

    private _scatterTexture: GPUTexture;
    private _scatterView: GPUTextureView;
    private _scatterWidth: number;
    private _scatterHeight: number;
    private _compositeBindGroup: GPUBindGroup;

    private constructor(
        device: GPUDevice,
        scatterPipeline: GPURenderPipeline,
        compositePipeline: GPURenderPipeline,
        config: TypedBuffer,
        scatterBindGroup: GPUBindGroup,
        compositeLayout: GPUBindGroupLayout,
        atmosphere: TypedBuffer,
        lutSampler: GPUSampler,
        skySampler: GPUSampler,
        transmittanceLutView: GPUTextureView,
        scatterTexture: GPUTexture,
        scatterWidth: number,
        scatterHeight: number,
        compositeBindGroup: GPUBindGroup,
    ) {
        this._device              = device;
        this._scatterPipeline     = scatterPipeline;
        this._compositePipeline   = compositePipeline;
        this._config              = config;
        this._scatterBindGroup    = scatterBindGroup;
        this._compositeLayout     = compositeLayout;
        this._atmosphere          = atmosphere;
        this._lutSampler          = lutSampler;
        this._skySampler          = skySampler;
        this._transmittanceLutView = transmittanceLutView;
        this._scatterTexture      = scatterTexture;
        this._scatterView         = scatterTexture.createView();
        this._scatterWidth        = scatterWidth;
        this._scatterHeight       = scatterHeight;
        this._compositeBindGroup  = compositeBindGroup;
    }

    /** Low-res scatter target dimensions for a given swap-chain size. */
    private static _scatterDims(width: number, height: number): [number, number] {
        const scale = Math.min(1, SKY_SCATTER_MAX_DIM / Math.max(width, height, 1));
        return [
            Math.max(1, Math.round(width * scale)),
            Math.max(1, Math.round(height * scale)),
        ];
    }

    static create(
        device: GPUDevice,
        colorFormat: GPUTextureFormat,
        width: number,
        height: number,
    ): SkyboxPass {
        // ------------------------------------------------------------------
        // Atmosphere medium uniform (constant — Earth defaults).
        // ------------------------------------------------------------------
        const atmosphere = TypedBuffer.uniform(device, ATMOSPHERE_UNIFORM_BYTES);
        atmosphere.scratch.data.set(packAtmosphere());
        atmosphere.upload();

        // ------------------------------------------------------------------
        // LUT textures.
        // ------------------------------------------------------------------
        const transmittanceLut = device.createTexture({
            size:   [TRANSMITTANCE_LUT_W, TRANSMITTANCE_LUT_H],
            format: "rgba16float",
            usage:  GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        });
        const multiScatterLut = device.createTexture({
            size:   [MULTISCATTER_LUT_W, MULTISCATTER_LUT_H],
            format: "rgba16float",
            usage:  GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        });

        const lutSampler = device.createSampler({
            magFilter:    "linear",
            minFilter:    "linear",
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
        });

        // ------------------------------------------------------------------
        // Transmittance LUT compute pipeline.
        // ------------------------------------------------------------------
        const transmittanceModule = device.createShaderModule({ code: TRANSMITTANCE_SHADER_SRC });
        const transmittanceLayout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: "write-only", format: "rgba16float" } },
            ],
        });
        const transmittancePipeline = device.createComputePipeline({
            layout: device.createPipelineLayout({ bindGroupLayouts: [transmittanceLayout] }),
            compute: { module: transmittanceModule, entryPoint: "render_transmittance_lut" },
        });
        const transmittanceBind = device.createBindGroup({
            layout:  transmittanceLayout,
            entries: [
                { binding: 0, resource: { buffer: atmosphere.buffer } },
                { binding: 1, resource: transmittanceLut.createView() },
            ],
        });

        // ------------------------------------------------------------------
        // Multi-scattering LUT compute pipeline.
        // ------------------------------------------------------------------
        const multiScatterModule = device.createShaderModule({ code: MULTISCATTER_SHADER_SRC });
        const multiScatterLayout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE, sampler: { type: "filtering" } },
                { binding: 2, visibility: GPUShaderStage.COMPUTE, texture: { sampleType: "float" } },
                { binding: 3, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: "write-only", format: "rgba16float" } },
            ],
        });
        const multiScatterPipeline = device.createComputePipeline({
            layout: device.createPipelineLayout({ bindGroupLayouts: [multiScatterLayout] }),
            compute: { module: multiScatterModule, entryPoint: "render_multi_scattering_lut" },
        });
        const multiScatterBind = device.createBindGroup({
            layout:  multiScatterLayout,
            entries: [
                { binding: 0, resource: { buffer: atmosphere.buffer } },
                { binding: 1, resource: lutSampler },
                { binding: 2, resource: transmittanceLut.createView() },
                { binding: 3, resource: multiScatterLut.createView() },
            ],
        });

        // ------------------------------------------------------------------
        // Bake both LUTs once.
        // ------------------------------------------------------------------
        const lutEncoder = device.createCommandEncoder();
        {
            const pass = lutEncoder.beginComputePass();
            pass.setPipeline(transmittancePipeline);
            pass.setBindGroup(0, transmittanceBind);
            pass.dispatchWorkgroups(Math.ceil(TRANSMITTANCE_LUT_W / 16), Math.ceil(TRANSMITTANCE_LUT_H / 16), 1);
            pass.end();
        }
        {
            const pass = lutEncoder.beginComputePass();
            pass.setPipeline(multiScatterPipeline);
            pass.setBindGroup(0, multiScatterBind);
            pass.dispatchWorkgroups(MULTISCATTER_LUT_W, MULTISCATTER_LUT_H, 1);
            pass.end();
        }
        device.queue.submit([lutEncoder.finish()]);

        const config = TypedBuffer.uniform(device, SKY_CONFIG_BYTES);

        // ------------------------------------------------------------------
        // Stage 1 — scatter pipeline (→ low-res HDR target).
        // ------------------------------------------------------------------
        const scatterModule = device.createShaderModule({ code: SKY_SCATTER_SHADER_SRC });
        const scatterLayout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
                { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
                { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
                { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
            ],
        });
        const scatterPipeline = device.createRenderPipeline({
            layout: device.createPipelineLayout({ bindGroupLayouts: [scatterLayout] }),
            vertex:   { module: scatterModule, entryPoint: "vs_main" },
            fragment: { module: scatterModule, entryPoint: "fs_main", targets: [{ format: SKY_SCATTER_FORMAT }] },
            primitive: { topology: "triangle-list" },
        });
        const scatterBindGroup = device.createBindGroup({
            layout:  scatterLayout,
            entries: [
                { binding: 0, resource: { buffer: atmosphere.buffer } },
                { binding: 1, resource: { buffer: config.buffer } },
                { binding: 2, resource: lutSampler },
                { binding: 3, resource: transmittanceLut.createView() },
                { binding: 4, resource: multiScatterLut.createView() },
            ],
        });

        // ------------------------------------------------------------------
        // Stage 2 — composite pipeline (upscale + sun disk + tone-map).
        // ------------------------------------------------------------------
        const compositeModule = device.createShaderModule({ code: SKY_COMPOSITE_SHADER_SRC });
        const compositeLayout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
                { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
                { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
                { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
                { binding: 5, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
            ],
        });
        const compositePipeline = device.createRenderPipeline({
            layout: device.createPipelineLayout({ bindGroupLayouts: [compositeLayout] }),
            vertex:   { module: compositeModule, entryPoint: "vs_main" },
            fragment: { module: compositeModule, entryPoint: "fs_main", targets: [{ format: colorFormat }] },
            primitive: { topology: "triangle-list" },
        });

        // Bilinear sampler used to upscale the low-res scatter target.
        const skySampler = device.createSampler({
            magFilter:    "linear",
            minFilter:    "linear",
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
        });

        const transmittanceLutView = transmittanceLut.createView();

        const [scatterW, scatterH] = SkyboxPass._scatterDims(width, height);
        const scatterTexture = device.createTexture({
            size:   [scatterW, scatterH],
            format: SKY_SCATTER_FORMAT,
            usage:  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        const compositeBindGroup = device.createBindGroup({
            layout:  compositeLayout,
            entries: [
                { binding: 0, resource: { buffer: atmosphere.buffer } },
                { binding: 1, resource: { buffer: config.buffer } },
                { binding: 2, resource: lutSampler },
                { binding: 3, resource: transmittanceLutView },
                { binding: 4, resource: scatterTexture.createView() },
                { binding: 5, resource: skySampler },
            ],
        });

        return new SkyboxPass(
            device,
            scatterPipeline,
            compositePipeline,
            config,
            scatterBindGroup,
            compositeLayout,
            atmosphere,
            lutSampler,
            skySampler,
            transmittanceLutView,
            scatterTexture,
            scatterW,
            scatterH,
            compositeBindGroup,
        );
    }

    /** Recreates the low-res scatter target and composite bind group on resize. */
    resize(width: number, height: number): void {
        const [w, h] = SkyboxPass._scatterDims(width, height);
        if (w === this._scatterWidth && h === this._scatterHeight) return;

        this._scatterTexture.destroy();
        this._scatterTexture = this._device.createTexture({
            size:   [w, h],
            format: SKY_SCATTER_FORMAT,
            usage:  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        this._scatterView   = this._scatterTexture.createView();
        this._scatterWidth  = w;
        this._scatterHeight = h;

        this._compositeBindGroup = this._device.createBindGroup({
            layout:  this._compositeLayout,
            entries: [
                { binding: 0, resource: { buffer: this._atmosphere.buffer } },
                { binding: 1, resource: { buffer: this._config.buffer } },
                { binding: 2, resource: this._lutSampler },
                { binding: 3, resource: this._transmittanceLutView },
                { binding: 4, resource: this._scatterView },
                { binding: 5, resource: this._skySampler },
            ],
        });
    }

    render(
        encoder: GPUCommandEncoder,
        colorView: GPUTextureView,
        atmosphere: AtmosphereItem,
        invViewProj: Float32Array,
        cameraPos: [number, number, number],
    ): void {
        const cfg = this._config.scratch;

        // invViewProj — mat4 at offset 0.
        cfg.setMat4(0, invViewProj);

        // cameraPos — offset 16.
        cfg.setVec4(16, cameraPos[0], cameraPos[1], cameraPos[2], 0);

        // sun direction (normalised) + disk diameter — offset 20.
        const [dx, dy, dz] = atmosphere.sunDirection;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const s   = len > 1e-9 ? 1 / len : 0;
        cfg.setVec4(20, dx * s, dy * s, dz * s, SUN_DISK_DIAMETER);

        // sun illuminance (linearised colour × intensity) + exposure — offset 24.
        cfg.setVec4(
            24,
            Math.pow(atmosphere.sunColor[0], 2.2) * atmosphere.sunIntensity,
            Math.pow(atmosphere.sunColor[1], 2.2) * atmosphere.sunIntensity,
            Math.pow(atmosphere.sunColor[2], 2.2) * atmosphere.sunIntensity,
            SKY_EXPOSURE,
        );

        // misc — offset 28: minSPP, maxSPP, camera radius from planet centre.
        cfg.setVec4(28, RAY_MARCH_MIN_SPP, RAY_MARCH_MAX_SPP, BOTTOM_RADIUS + CAMERA_HEIGHT_KM, 0);

        this._config.upload();

        // Stage 1 — ray-march aerial scattering into the low-res HDR target.
        const scatterPass = encoder.beginRenderPass({
            colorAttachments: [{
                view:       this._scatterView,
                clearValue: { r: 0, g: 0, b: 0, a: 1 },
                loadOp:     "clear",
                storeOp:    "store",
            }],
        });
        scatterPass.setPipeline(this._scatterPipeline);
        scatterPass.setBindGroup(0, this._scatterBindGroup);
        scatterPass.draw(3); // full-screen triangle
        scatterPass.end();

        // Stage 2 — upscale, add the full-res sun disk, tone-map → swap chain.
        // No depth attachment: the sky sits behind everything and the opaque
        // pass clears depth itself.
        const compositePass = encoder.beginRenderPass({
            colorAttachments: [{
                view:       colorView,
                clearValue: { r: 0, g: 0, b: 0, a: 1 },
                loadOp:     "clear",
                storeOp:    "store",
            }],
        });
        compositePass.setPipeline(this._compositePipeline);
        compositePass.setBindGroup(0, this._compositeBindGroup);
        compositePass.draw(3); // full-screen triangle
        compositePass.end();
    }

    dispose(): void {
        this._config.dispose();
        this._scatterTexture.destroy();
        this._atmosphere.dispose();
    }
}

/**
 * Packs the Earth atmosphere medium into the 128-byte `Atmosphere` uniform
 * layout (32 floats). Values mirror the reference repo's `makeEarthAtmosphere`.
 */
function packAtmosphere(): Float32Array {
    const a = new Float32Array(ATMOSPHERE_UNIFORM_BYTES / 4);
    // rayleigh_scattering + density_exp_scale
    a[0] = 0.005802; a[1] = 0.013558; a[2] = 0.033100;
    a[3] = -1.0 / 8.0;
    // mie_scattering + density_exp_scale
    a[4] = 0.003996; a[5] = 0.003996; a[6] = 0.003996;
    a[7] = -1.0 / 1.2;
    // mie_extinction + phase_param (Cornette-Shanks g)
    a[8] = 0.004440; a[9] = 0.004440; a[10] = 0.004440;
    a[11] = 0.8;
    // mie_absorption (= extinction - scattering) + absorption layer0 height
    a[12] = 0.000444; a[13] = 0.000444; a[14] = 0.000444;
    a[15] = 25.0;
    // absorption density terms
    a[16] = -2.0 / 3.0; // layer0 constant
    a[17] = 1.0 / 15.0; // layer0 linear
    a[18] = 8.0 / 3.0;  // layer1 constant
    a[19] = -1.0 / 15.0; // layer1 linear
    // absorption_extinction (ozone) + bottom_radius
    a[20] = 0.000650; a[21] = 0.001881; a[22] = 0.000085;
    a[23] = BOTTOM_RADIUS;
    // ground_albedo + top_radius
    a[24] = 0.4; a[25] = 0.4; a[26] = 0.4;
    a[27] = TOP_RADIUS;
    // planet_center (origin) + multi_scattering_factor
    a[28] = 0; a[29] = 0; a[30] = 0;
    a[31] = 1.0;
    return a;
}

/** Returns the inverse of a column-major 4×4 matrix as Float32Array. */
export function invertMat4(m: Float32Array): Float32Array {
    const out = mat4.create();
    mat4.invert(out, m as unknown as mat4);
    return new Float32Array(out);
}
