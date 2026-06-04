import { IModel } from "../game-object.ts";
import { MATERIAL_GROUND_ID } from "../material.ts";
import {
    type IRenderable,
    type RenderBehavior,
    PBR_SHADER_SRC,
    UNIT_CUBE_MESH,
} from "../render/index.ts";
import {
    defaultRotation,
    defaultScale,
    defaultShadowFlags,
    defaultTransform,
    type Spatial,
    type WithShadowFlags,
} from "../transform.ts";

/** Persisted data for a `Box`: a spatial object referencing a material by ID. */
export interface BoxData extends Spatial, WithShadowFlags {
    materialId: string;
}

/** A renderable axis-aligned box. */
export class Box extends IModel<BoxData> implements IRenderable {
    constructor(name: string, data?: BoxData) {
        super(
            "Box",
            name,
            data ?? {
                t: defaultTransform(),
                rot: defaultRotation(),
                s: defaultScale(),
                ...defaultShadowFlags(),
                materialId: MATERIAL_GROUND_ID,
            },
        );
    }

    get materialId(): string {
        return this.data.materialId;
    }

    set materialId(value: string) {
        this.data.materialId = value;
    }

    renderBehavior(): RenderBehavior {
        return {
            meshKey: "box",
            mesh: UNIT_CUBE_MESH,
            shader: PBR_SHADER_SRC,
            materialId: this.data.materialId,
            castShadows: this.data.castShadows,
            receiveShadows: this.data.receiveShadows,
        };
    }

    save(): BoxData {
        return { ...this.data };
    }
}
