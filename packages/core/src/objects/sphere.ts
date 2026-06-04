import { IModel } from "../game-object.ts";
import { MATERIAL_GROUND_ID } from "../material.ts";
import {
    type IRenderable,
    type RenderBehavior,
    PBR_SHADER_SRC,
    buildSphereMesh,
} from "../render/index.ts";
import {
    defaultRotation,
    defaultScale,
    defaultShadowFlags,
    defaultTransform,
    type Spatial,
    type WithShadowFlags,
} from "../transform.ts";

/** Persisted data for a `Sphere`. */
export interface SphereData extends Spatial, WithShadowFlags {
    materialId: string;
    widthSegments: number;
    heightSegments: number;
}

/** A renderable UV sphere. Scale drives its size. */
export class Sphere extends IModel<SphereData> implements IRenderable {
    constructor(name: string, data?: SphereData) {
        super(
            "Sphere",
            name,
            data ?? {
                t: defaultTransform(),
                rot: defaultRotation(),
                s: defaultScale(),
                ...defaultShadowFlags(),
                materialId: MATERIAL_GROUND_ID,
                widthSegments: 32,
                heightSegments: 16,
            },
        );
    }

    renderBehavior(): RenderBehavior {
        const { widthSegments: w, heightSegments: h } = this.data;
        return {
            meshKey: `sphere:${w}x${h}`,
            mesh: buildSphereMesh(w, h),
            shader: PBR_SHADER_SRC,
            materialId: this.data.materialId,
            castShadows: this.data.castShadows,
            receiveShadows: this.data.receiveShadows,
        };
    }

    save(): SphereData {
        return { ...this.data };
    }
}
