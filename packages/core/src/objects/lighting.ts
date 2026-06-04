import { IGameObject } from "../game-object.ts";

export interface AtmosphereData {
    sunDirection: [number, number, number];
    sunColor: string;
    sunIntensity: number;
    skyColorZenith: string;
    skyColorHorizon: string;
    fogColor: string;
    fogDensity: number;
}

export interface LightingData {
    atmosphere: AtmosphereData;
}

export class Lighting extends IGameObject<LightingData> {
    constructor(name: string, data?: LightingData) {
        super(
            "Lighting",
            name,
            data ?? {
                atmosphere: {
                    sunDirection: [0.3, 0.8, 0.5],
                    sunColor: "#fff4e0",
                    sunIntensity: 5,
                    skyColorZenith: "#2a7cbe",
                    skyColorHorizon: "#c0d8f0",
                    fogColor: "#c0d8f0",
                    fogDensity: 0,
                },
            },
        );
    }

    save(): LightingData {
        return {
            atmosphere: { ...this.data.atmosphere },
        };
    }
}
