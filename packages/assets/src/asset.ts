/**
 * Base shape for every catalogued asset (materials, meshes, textures, …).
 * Objects in a scene reference assets by `id`; the renderer and other systems
 * resolve those ids against an asset registry — they never embed asset
 * instances or GPU handles in scene data.
 */
export interface Asset {
    readonly id: string;
    readonly type: string;
}
