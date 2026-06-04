import { describe, expect, test } from "bun:test";
import { Camera, IGameObject, RuntimeScene, instantiate } from "../src/index.ts";

describe("Camera — construction and defaults", () => {
    test("has correct type string", () => {
        expect(new Camera("Cam").type).toBe("Camera");
    });

    test("is an instance of IGameObject", () => {
        expect(new Camera("Cam")).toBeInstanceOf(IGameObject);
    });

    test("default fov is 60 degrees", () => {
        expect(new Camera("Cam").data.fovYDeg).toBe(60);
    });

    test("default position is above and behind the origin", () => {
        const { t } = new Camera("Cam").data;
        expect(t).toEqual({ x: 0, y: 2.5, z: 9 });
    });

    test("default forward points roughly toward −Z", () => {
        const [, , fz] = new Camera("Cam").forward();
        expect(fz).toBeLessThan(0);
    });
});

describe("Camera — orientation", () => {
    test("forward is the unit −Z axis at zero rotation", () => {
        const cam = new Camera("Cam", {
            t: { x: 0, y: 0, z: 0 },
            rot: { rotX: 0, rotY: 0, rotZ: 0 },
            fovYDeg: 60, near: 0.1, far: 1000,
        });
        const [fx, fy, fz] = cam.forward();
        expect(fx).toBeCloseTo(0);
        expect(fy).toBeCloseTo(0);
        expect(fz).toBeCloseTo(-1);
    });

    test("right is the unit +X axis at zero rotation", () => {
        const cam = new Camera("Cam", {
            t: { x: 0, y: 0, z: 0 },
            rot: { rotX: 0, rotY: 0, rotZ: 0 },
            fovYDeg: 60, near: 0.1, far: 1000,
        });
        const [rx, ry, rz] = cam.right();
        expect(rx).toBeCloseTo(1);
        expect(ry).toBeCloseTo(0);
        expect(rz).toBeCloseTo(0);
    });

    test("yawing 90° turns forward toward −X", () => {
        const cam = new Camera("Cam", {
            t: { x: 0, y: 0, z: 0 },
            rot: { rotX: 0, rotY: Math.PI / 2, rotZ: 0 },
            fovYDeg: 60, near: 0.1, far: 1000,
        });
        const [fx, , fz] = cam.forward();
        expect(fx).toBeCloseTo(-1);
        expect(fz).toBeCloseTo(0);
    });

    test("viewMatrix is the inverse of the world matrix", () => {
        const cam = new Camera("Cam");
        const world = cam.worldMatrix();
        const view = cam.viewMatrix();
        // world * view should be identity; check the translation cancels.
        const m = new Float32Array(16);
        for (let r = 0; r < 4; r++) {
            for (let c = 0; c < 4; c++) {
                let sum = 0;
                for (let k = 0; k < 4; k++) sum += world[r + k * 4]! * view[k + c * 4]!;
                m[r + c * 4] = sum;
            }
        }
        expect(m[0]).toBeCloseTo(1);
        expect(m[5]).toBeCloseTo(1);
        expect(m[10]).toBeCloseTo(1);
        expect(m[15]).toBeCloseTo(1);
        expect(m[12]).toBeCloseTo(0);
        expect(m[13]).toBeCloseTo(0);
        expect(m[14]).toBeCloseTo(0);
    });
});

describe("Camera — serialize / factory round-trip", () => {
    test("serialized type is 'Camera'", () => {
        expect(new Camera("Cam").serialize().type).toBe("Camera");
    });

    test("save() deep-copies transform and rotation", () => {
        const cam = new Camera("Cam");
        const saved = cam.save();
        expect(saved.t).not.toBe(cam.data.t);
        expect(saved.rot).not.toBe(cam.data.rot);
    });

    test("round-trips through instantiate()", () => {
        const original = new Camera("Cam", {
            t: { x: 1, y: 2, z: 3 },
            rot: { rotX: 0.1, rotY: 0.2, rotZ: 0 },
            fovYDeg: 75, near: 0.5, far: 500,
        });
        const rebuilt = instantiate(original.serialize()) as Camera;
        expect(rebuilt).toBeInstanceOf(Camera);
        expect(rebuilt.uid).toBe(original.uid);
        expect(rebuilt.data.fovYDeg).toBe(75);
        expect(rebuilt.data.t).toEqual({ x: 1, y: 2, z: 3 });
    });

    test("survives a RuntimeScene save/load cycle", () => {
        const scene = new RuntimeScene("Test");
        const cam = new Camera("Cam");
        scene.add(cam);
        const loaded = RuntimeScene.load(scene.save());
        const found = loaded.findByUid(cam.uid);
        expect(found).toBeInstanceOf(Camera);
    });
});
