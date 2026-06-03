import { IModel } from "../game-object.ts";
import {
    defaultRotation,
    defaultScale,
    defaultTransform,
    type Spatial,
} from "../transform.ts";

/** Persisted data for a `Box`: a spatial object with a solid color. */
export interface BoxData extends Spatial {
    color: string;
}

/** A renderable axis-aligned box. */
export class Box extends IModel<BoxData> {
    constructor(name: string, data?: BoxData) {
        super(
            "Box",
            name,
            data ?? {
                t: defaultTransform(),
                rot: defaultRotation(),
                s: defaultScale(),
                color: "red",
            },
        );
    }

    get color(): string {
        return this.data.color;
    }

    set color(value: string) {
        this.data.color = value;
    }

    save(): BoxData {
        return { ...this.data };
    }
}
