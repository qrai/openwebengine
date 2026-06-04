import { ILight } from "../game-object.ts";
import type { WithTransform } from "../transform.ts";
import { defaultTransform } from "../transform.ts";

export interface PointLightData extends WithTransform {
    color: string;
    intensity: number;
    range: number;
}

export class PointLight extends ILight<PointLightData> {
    constructor(name: string, data?: PointLightData) {
        super(
            "PointLight",
            name,
            data ?? {
                t: defaultTransform(),
                color: "#ffffff",
                intensity: 1,
                range: 10,
            },
        );
    }

    save(): PointLightData {
        return { ...this.data };
    }
}
