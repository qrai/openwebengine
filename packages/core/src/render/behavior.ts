import type { IGameObject } from "../game-object.ts";
import type { MeshData } from "./mesh.ts";

/**
 * Renderer-agnostic description of how to draw one object, produced by the
 * object itself. Contains only CPU data — geometry, a WGSL source string, and
 * an asset id the renderer resolves — never GPU handles.
 *
 * The renderer reads this once per object during its prepare pass: it uploads
 * {@link mesh} to GPU buffers (shared across objects with the same
 * {@link meshKey}), compiles {@link shader} into a pipeline (shared across
 * objects with identical source), resolves {@link materialId}, and caches the
 * resulting GPU state on the object's transient `$r` slot.
 */
export interface RenderBehavior {
    /** Stable cache key — objects with the same key share one GPU mesh upload. */
    meshKey: string;
    /** CPU geometry built from the object's own data. */
    mesh: MeshData;
    /** WGSL shader source used to draw this object. */
    shader: string;
    /** Material asset id; resolved by the renderer's material registry. */
    materialId: string;
    /** Whether this object writes to the shadow map. */
    castShadows: boolean;
    /** Whether this object samples the shadow map. */
    receiveShadows: boolean;
}

/** Implemented by every game object the renderer can draw. */
export interface IRenderable {
    /** Builds this object's renderer-agnostic draw description. */
    renderBehavior(): RenderBehavior;
}

/** Narrows an object to {@link IRenderable} by duck-typing `renderBehavior`. */
export function isRenderable(object: IGameObject): object is IGameObject & IRenderable {
    return typeof (object as Partial<IRenderable>).renderBehavior === "function";
}
