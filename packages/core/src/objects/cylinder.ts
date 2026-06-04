import { IModel } from "../game-object.ts";
import { MATERIAL_GROUND_ID } from "../material.ts";
import {
    type IRenderable,
    type RenderBehavior,
    PBR_SHADER_SRC,
    buildCylinderMesh,
} from "../render/index.ts";
import {
    defaultRotation,
    defaultScale,
    defaultShadowFlags,
    defaultTransform,
    type Spatial,
    type WithShadowFlags,
} from "../transform.ts";

/** Persisted data for a `Cylinder`. `radiusTop !== radiusBottom` produces a cone frustum. */
export interface CylinderData extends Spatial, WithShadowFlags {
    materialId: string;
    radiusTop: number;
    radiusBottom: number;
    radialSegments: number;
}

/** A renderable cylinder (or cone frustum) with closed caps. Scale drives its size. */
export class Cylinder extends IModel<CylinderData> implements IRenderable {
    constructor(name: string, data?: CylinderData) {
        super(
            "Cylinder",
            name,
            data ?? {
                t: defaultTransform(),
                rot: defaultRotation(),
                s: defaultScale(),
                ...defaultShadowFlags(),
                materialId: MATERIAL_GROUND_ID,
                radiusTop: 0.5,
                radiusBottom: 0.5,
                radialSegments: 32,
            },
        );
    }

    renderBehavior(): RenderBehavior {
        const { radiusTop: rt, radiusBottom: rb, radialSegments: segs } = this.data;
        return {
            meshKey: `cylinder:${rt}:${rb}:${segs}`,
            mesh: buildCylinderMesh(rt, rb, segs),
            shader: PBR_SHADER_SRC,
            materialId: this.data.materialId,
            castShadows: this.data.castShadows,
            receiveShadows: this.data.receiveShadows,
        };
    }

    save(): CylinderData {
        return { ...this.data };
    }
}
