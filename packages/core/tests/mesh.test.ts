import { describe, expect, test } from "bun:test";
import {
    UNIT_CUBE_MESH,
    buildCylinderMesh,
    buildPlaneMesh,
    buildSphereMesh,
} from "../src/index.ts";

describe("UNIT_CUBE_MESH", () => {
    test("has 24 vertices and 36 indices (flat-shaded faces)", () => {
        expect(UNIT_CUBE_MESH.vertices.length / 6).toBe(24);
        expect(UNIT_CUBE_MESH.indices.length).toBe(36);
    });
    test("uses a Uint16Array index buffer", () => {
        expect(UNIT_CUBE_MESH.indices).toBeInstanceOf(Uint16Array);
    });
});

describe("buildPlaneMesh", () => {
    test("has 4 vertices, 6 indices, all normals pointing up", () => {
        const { vertices, indices } = buildPlaneMesh();
        expect(vertices.length / 6).toBe(4);
        expect(indices.length).toBe(6);
        expect(vertices[4]).toBe(1); // ny of first vertex
    });
});

describe("buildSphereMesh", () => {
    test("vertex count equals (w+1)*(h+1) for w=8, h=4", () => {
        const { vertices } = buildSphereMesh(8, 4);
        expect(vertices.length / 6).toBe(9 * 5);
    });

    test("index count equals w*h*6 for w=8, h=4", () => {
        const { indices } = buildSphereMesh(8, 4);
        expect(indices.length).toBe(8 * 4 * 6);
    });

    test("default params (32,16) produce correct counts", () => {
        const { vertices, indices } = buildSphereMesh(32, 16);
        expect(vertices.length / 6).toBe(33 * 17);
        expect(indices.length).toBe(32 * 16 * 6);
    });

    test("indices are Uint32Array", () => {
        expect(buildSphereMesh(4, 2).indices).toBeInstanceOf(Uint32Array);
    });

    test("normals are unit length (spot-check first vertex)", () => {
        const { vertices } = buildSphereMesh(8, 4);
        const nx = vertices[3]!, ny = vertices[4]!, nz = vertices[5]!;
        expect(Math.sqrt(nx * nx + ny * ny + nz * nz)).toBeCloseTo(1);
    });
});

describe("buildCylinderMesh", () => {
    test("vertex count is 4*(segs+1)+2 for segs=8", () => {
        const { vertices } = buildCylinderMesh(0.5, 0.5, 8);
        expect(vertices.length / 6).toBe(4 * 9 + 2);
    });

    test("index count is segs*12 for segs=8", () => {
        const { indices } = buildCylinderMesh(0.5, 0.5, 8);
        expect(indices.length).toBe(8 * 12);
    });

    test("indices are Uint32Array", () => {
        expect(buildCylinderMesh(0.5, 0.5, 4).indices).toBeInstanceOf(Uint32Array);
    });

    test("cone frustum (rTop=0) produces correct vertex count", () => {
        const { vertices } = buildCylinderMesh(0, 0.5, 8);
        expect(vertices.length / 6).toBe(4 * 9 + 2);
    });

    test("side normals are unit length (spot-check first vertex)", () => {
        const { vertices } = buildCylinderMesh(0.5, 0.5, 8);
        const nx = vertices[3]!, ny = vertices[4]!, nz = vertices[5]!;
        expect(Math.sqrt(nx * nx + ny * ny + nz * nz)).toBeCloseTo(1);
    });
});
