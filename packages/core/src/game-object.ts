import { mat4 } from "gl-matrix";
import type { GameObjectData } from "./data-object.ts";
import type {
    RotationData,
    ScaleData,
    Spatial,
    TransformData,
    WithShadowFlags,
    WithTransform,
} from "./transform.ts";
import { generateUid } from "./utils/uid.ts";

/** A 4x4 column-major transform matrix (gl-matrix layout). */
export type Mat4 = mat4;

/**
 * Base class for every runtime game object. Mirrors `GameObjectData`, but adds
 * identity, parent linkage, lifecycle hooks, and serialization.
 *
 * Scripts are also game objects, so this is the single root of the hierarchy.
 */
export abstract class IGameObject<
    TDataModel extends object = object,
> implements GameObjectData<TDataModel> {
    readonly uid: string;
    name?: string;
    readonly type: string;
    data: TDataModel;

    /** Set when this object is added to a parent or scene; null at the root. */
    parent: IGameObject | null = null;

    /**
     * Transient renderer state, attached by the renderer's prepare pass (GPU
     * buffers, pipeline, resolved material). Owned entirely by the renderer and
     * **never serialized** — `serialize()`/`save()` only emit identity + `data`.
     * Typed as `object` so `core` stays renderer-agnostic; the renderer narrows
     * it to its own concrete render-state type.
     */
    $r: object | null = null;

    constructor(objectType: string, name: string, data: TDataModel) {
        this.uid = generateUid();
        this.name = name;
        this.type = objectType;
        this.data = data;
    }

    /** Produces the persisted `data` payload for this object. */
    abstract save(): TDataModel;

    /** Runtime children, if this object supports nesting. Empty by default. */
    getChildren(): readonly IGameObject[] {
        return [];
    }

    /** Serializes the whole object (identity + payload) to persisted data. */
    serialize(): GameObjectData<TDataModel> {
        const out: GameObjectData<TDataModel> = {
            uid: this.uid,
            type: this.type,
            data: this.save(),
        };
        if (this.name !== undefined) out.name = this.name;
        return out;
    }

    // Lifecycle hooks — overridable no-ops; the runtime package drives these.
    onInit(): void {}
    onStart(): void {}
    onUpdate(_dt: number): void {}
    onLateUpdate(_dt: number): void {}
    onDestroy(): void {}
}

/**
 * Base class for all light objects. Lights are positioned in the scene but
 * carry no mesh — use `instanceof ILight` to identify them in extraction.
 */
export abstract class ILight<
    TDataModel extends WithTransform = WithTransform,
> extends IGameObject<TDataModel> {
    get position(): TransformData {
        return this.data.t;
    }
}

/**
 * Base class for spatial objects: those with a transform, rotation, and scale.
 * Provides local- and world-space matrix calculation that walks the parent
 * chain, so a parent's transform composes into its children.
 */
export abstract class IModel<
    TDataModel extends Spatial & WithShadowFlags = Spatial & WithShadowFlags,
> extends IGameObject<TDataModel> {
    get transform(): TransformData {
        return this.data.t;
    }

    get rotation(): RotationData {
        return this.data.rot;
    }

    get scale(): ScaleData {
        return this.data.s;
    }

    /**
     * This object's local transform matrix, composed as T * Rz * Ry * Rx * S
     * (scale applied first to a point).
     */
    localMatrix(): Mat4 {
        const { t, rot, s } = this.data;
        const m = mat4.create();
        mat4.translate(m, m, [t.x, t.y, t.z]);
        mat4.rotateZ(m, m, rot.rotZ);
        mat4.rotateY(m, m, rot.rotY);
        mat4.rotateX(m, m, rot.rotX);
        mat4.scale(m, m, [s.w, s.h, s.d]);
        return m;
    }

    /**
     * World-space matrix: the parent's world matrix composed with this object's
     * local matrix. A non-spatial (or absent) parent contributes identity.
     */
    worldMatrix(): Mat4 {
        const local = this.localMatrix();
        if (this.parent instanceof IModel) {
            return mat4.multiply(
                mat4.create(),
                this.parent.worldMatrix(),
                local,
            );
        }
        return local;
    }

    /** World-space position (translation component of the world matrix). */
    worldPosition(): [number, number, number] {
        const m = this.worldMatrix();
        return [m[12], m[13], m[14]];
    }
}
