import { ILight } from "../game-object.ts";
import type { WithRotation, WithTransform } from "../transform.ts";
import { defaultRotation, defaultTransform } from "../transform.ts";

export interface SpotLightData extends WithTransform, WithRotation {
    color: string;
    intensity: number;
    range: number;
    innerAngle: number;
    outerAngle: number;
}

export class SpotLight extends ILight<SpotLightData> {
    constructor(name: string, data?: SpotLightData) {
        super(
            "SpotLight",
            name,
            data ?? {
                t: defaultTransform(),
                rot: defaultRotation(),
                color: "#ffffff",
                intensity: 1,
                range: 10,
                innerAngle: Math.PI / 8,
                outerAngle: Math.PI / 6,
            },
        );
    }

    save(): SpotLightData {
        return { ...this.data };
    }
}
