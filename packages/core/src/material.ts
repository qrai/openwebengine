import { generateUid } from "./utils/uid.ts";

export interface MaterialData {
    readonly uid: string;
    kind: string;
}

export interface PbrMaterialData extends MaterialData {
    kind: "pbr";
    albedo: string;
    metallic: number;
    roughness: number;
    emissive: string;
    opacity: number;
}

export abstract class IMaterial<TData extends MaterialData> {
    data: TData;

    constructor(data: TData) {
        this.data = data;
    }

    abstract kind(): TData["kind"];
}

const PBR_DEFAULTS: Omit<PbrMaterialData, "uid"> = {
    kind: "pbr",
    albedo: "#ffffff",
    metallic: 0,
    roughness: 0.5,
    emissive: "#000000",
    opacity: 1,
};

export class PbrMaterial extends IMaterial<PbrMaterialData> {
    constructor(data: PbrMaterialData) {
        super(data);
    }

    static create(overrides?: Partial<Omit<PbrMaterialData, "uid" | "kind">>): PbrMaterial {
        return new PbrMaterial({ ...PBR_DEFAULTS, ...overrides, uid: generateUid() });
    }

    instantiate(overrides?: Partial<Omit<PbrMaterialData, "uid" | "kind">>): PbrMaterial {
        return new PbrMaterial({ ...this.data, ...overrides, uid: generateUid() });
    }

    kind(): "pbr" {
        return "pbr";
    }

    get albedo(): string { return this.data.albedo; }
    get metallic(): number { return this.data.metallic; }
    get roughness(): number { return this.data.roughness; }
    get emissive(): string { return this.data.emissive; }
    get opacity(): number { return this.data.opacity; }
}

/**
 * Stable asset IDs for the built-in materials. The material *instances* live in
 * `@openwebengine/assets`; `core` objects only reference them by ID (PLAN's
 * "objects store IDs, never asset instances"), which also keeps the
 * core → assets dependency direction one-way.
 */
export const MATERIAL_GLASS_ID  = "mat-glass";
export const MATERIAL_METAL_ID  = "mat-metal";
export const MATERIAL_GROUND_ID = "mat-ground";
export const MATERIAL_NEON_ID   = "mat-neon";
