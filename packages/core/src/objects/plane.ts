import { IModel } from "../game-object.ts";
import { MATERIAL_GROUND_ID } from "../material.ts";
import {
    type IRenderable,
    type RenderBehavior,
    PBR_SHADER_SRC,
    buildPlaneMesh,
} from "../render/index.ts";
import {
    defaultRotation,
    defaultScale,
    defaultShadowFlags,
    defaultTransform,
    type Spatial,
    type WithShadowFlags,
} from "../transform.ts";

/** Persisted data for a `Plane`: a flat XZ-axis-aligned surface. */
export interface PlaneData extends Spatial, WithShadowFlags {
    materialId: string;
}

/** A renderable unit plane lying in the XZ plane (Y-up). Scale drives its size. */
export class Plane extends IModel<PlaneData> implements IRenderable {
    constructor(name: string, data?: PlaneData) {
        super(
            "Plane",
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

    renderBehavior(): RenderBehavior {
        return {
            meshKey: "plane",
            mesh: buildPlaneMesh(),
            shader: PBR_SHADER_SRC,

            materialId: this.data.materialId,
            castShadows: this.data.castShadows,
            receiveShadows: this.data.receiveShadows,
        };
    }

    save(): PlaneData {
        return { ...this.data };
    }
}
