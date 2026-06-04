import { ILight } from "../game-object.ts";
import { Spatial } from "../transform.ts";
import {
    defaultRotation,
    defaultScale,
    defaultTransform,
} from "../transform.ts";

export interface SurfaceLightData extends Spatial {
    color: string;
    intensity: number;
}

export class SurfaceLight extends ILight<SurfaceLightData> {
    constructor(name: string, data?: SurfaceLightData) {
        super(
            "SurfaceLight",
            name,
            data ?? {
                t: defaultTransform(),
                rot: defaultRotation(),
                s: defaultScale(),
                color: "#ffffff",
                intensity: 1,
            },
        );
    }

    save(): SurfaceLightData {
        return { ...this.data };
    }
}
