/**
 * Renderer-agnostic mesh primitives — pure CPU geometry, no GPU types.
 *
 * All builders produce interleaved vertex data in float32x6 layout:
 *   [x, y, z, nx, ny, nz]  per vertex  (stride = 24 bytes)
 *
 * Game objects in `core` use these to declare their geometry via
 * `renderBehavior()`; the renderer uploads the returned {@link MeshData} to GPU
 * buffers and caches them by the object's mesh key.
 */

/** Index buffer element type. `Uint16Array` for small meshes, `Uint32Array` otherwise. */
export type IndexArray = Uint16Array | Uint32Array;

/** CPU geometry: interleaved position+normal vertices and an index buffer. */
export interface MeshData {
    /** Interleaved `[x, y, z, nx, ny, nz]` per vertex (stride 24 bytes). */
    vertices: Float32Array;
    indices: IndexArray;
}

/**
 * Unit cube in [-0.5, 0.5] on each axis. 24 vertices (4 per face × 6 faces) so
 * each face has its own flat normal.
 */
export const UNIT_CUBE_MESH: MeshData = {
    vertices: new Float32Array([
        // Front (+Z, normal 0,0,1) — CCW from +Z
        -0.5, -0.5,  0.5,  0, 0, 1,
         0.5, -0.5,  0.5,  0, 0, 1,
         0.5,  0.5,  0.5,  0, 0, 1,
        -0.5,  0.5,  0.5,  0, 0, 1,
        // Back (-Z, normal 0,0,-1)
         0.5, -0.5, -0.5,  0, 0, -1,
        -0.5, -0.5, -0.5,  0, 0, -1,
        -0.5,  0.5, -0.5,  0, 0, -1,
         0.5,  0.5, -0.5,  0, 0, -1,
        // Left (-X, normal -1,0,0)
        -0.5, -0.5, -0.5, -1, 0, 0,
        -0.5, -0.5,  0.5, -1, 0, 0,
        -0.5,  0.5,  0.5, -1, 0, 0,
        -0.5,  0.5, -0.5, -1, 0, 0,
        // Right (+X, normal 1,0,0)
         0.5, -0.5,  0.5,  1, 0, 0,
         0.5, -0.5, -0.5,  1, 0, 0,
         0.5,  0.5, -0.5,  1, 0, 0,
         0.5,  0.5,  0.5,  1, 0, 0,
        // Top (+Y, normal 0,1,0)
        -0.5,  0.5,  0.5,  0, 1, 0,
         0.5,  0.5,  0.5,  0, 1, 0,
         0.5,  0.5, -0.5,  0, 1, 0,
        -0.5,  0.5, -0.5,  0, 1, 0,
        // Bottom (-Y, normal 0,-1,0)
        -0.5, -0.5, -0.5,  0, -1, 0,
         0.5, -0.5, -0.5,  0, -1, 0,
         0.5, -0.5,  0.5,  0, -1, 0,
        -0.5, -0.5,  0.5,  0, -1, 0,
    ]),
    indices: new Uint16Array([
         0,  1,  2,   0,  2,  3, // front
         4,  5,  6,   4,  6,  7, // back
         8,  9, 10,   8, 10, 11, // left
        12, 13, 14,  12, 14, 15, // right
        16, 17, 18,  16, 18, 19, // top
        20, 21, 22,  20, 22, 23, // bottom
    ]),
};

/** Unit quad in the XZ plane (Y-up). Normal is (0, 1, 0) on all vertices. */
export function buildPlaneMesh(): MeshData {
    return {
        vertices: new Float32Array([
            -0.5, 0,  0.5,  0, 1, 0, // back-left
             0.5, 0,  0.5,  0, 1, 0, // back-right
            -0.5, 0, -0.5,  0, 1, 0, // front-left
             0.5, 0, -0.5,  0, 1, 0, // front-right
        ]),
        indices: new Uint16Array([0, 1, 2, 1, 3, 2]),
    };
}

/**
 * UV sphere of radius 0.5, centred at the origin. Normals equal the unit
 * outward direction. Vertex count: (w+1)*(h+1).
 *
 * @param w widthSegments  (longitude slices)
 * @param h heightSegments (latitude stacks)
 */
export function buildSphereMesh(w: number, h: number): MeshData {
    const vertexCount = (w + 1) * (h + 1);
    const vertices = new Float32Array(vertexCount * 6);

    let vi = 0;
    for (let row = 0; row <= h; row++) {
        const phi    = (row / h) * Math.PI;
        const sinPhi = Math.sin(phi);
        const cosPhi = Math.cos(phi);
        for (let col = 0; col <= w; col++) {
            const theta = (col / w) * Math.PI * 2;
            const nx = sinPhi * Math.cos(theta);
            const ny = cosPhi;
            const nz = sinPhi * Math.sin(theta);
            vertices[vi++] = 0.5 * nx; // x = r * nx
            vertices[vi++] = 0.5 * ny; // y
            vertices[vi++] = 0.5 * nz; // z
            vertices[vi++] = nx;
            vertices[vi++] = ny;
            vertices[vi++] = nz;
        }
    }

    const indices = new Uint32Array(w * h * 6);
    let ii = 0;
    for (let row = 0; row < h; row++) {
        for (let col = 0; col < w; col++) {
            const a = row * (w + 1) + col;
            const b = a + (w + 1);
            const c = b + 1;
            const d = a + 1;
            indices[ii++] = a; indices[ii++] = d; indices[ii++] = b;
            indices[ii++] = b; indices[ii++] = d; indices[ii++] = c;
        }
    }

    return { vertices, indices };
}

/**
 * Cylinder of height 1, centred at the origin (Y from -0.5 to +0.5), with
 * closed caps. `rTop !== rBot` produces a cone frustum.
 *
 * @param rTop  radius of the top cap
 * @param rBot  radius of the bottom cap
 * @param segs  radial segments
 */
export function buildCylinderMesh(rTop: number, rBot: number, segs: number): MeshData {
    const vertexCount = 4 * (segs + 1) + 2;
    const vertices = new Float32Array(vertexCount * 6);

    // Side normal accounts for the frustum slope: n = normalize(cos θ, rBot − rTop, sin θ)
    const slopeLen = Math.sqrt(1 + (rBot - rTop) ** 2);

    let vi = 0;

    // Side bottom ring
    for (let s = 0; s <= segs; s++) {
        const angle = (s / segs) * Math.PI * 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        vertices[vi++] = rBot * cos;
        vertices[vi++] = -0.5;
        vertices[vi++] = rBot * sin;
        vertices[vi++] = cos / slopeLen;
        vertices[vi++] = (rBot - rTop) / slopeLen;
        vertices[vi++] = sin / slopeLen;
    }

    // Side top ring
    for (let s = 0; s <= segs; s++) {
        const angle = (s / segs) * Math.PI * 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        vertices[vi++] = rTop * cos;
        vertices[vi++] = 0.5;
        vertices[vi++] = rTop * sin;
        vertices[vi++] = cos / slopeLen;
        vertices[vi++] = (rBot - rTop) / slopeLen;
        vertices[vi++] = sin / slopeLen;
    }

    // Bottom cap ring — normal (0, -1, 0)
    for (let s = 0; s <= segs; s++) {
        const angle = (s / segs) * Math.PI * 2;
        vertices[vi++] = rBot * Math.cos(angle);
        vertices[vi++] = -0.5;
        vertices[vi++] = rBot * Math.sin(angle);
        vertices[vi++] = 0;
        vertices[vi++] = -1;
        vertices[vi++] = 0;
    }

    // Bottom centre — normal (0, -1, 0)
    vertices[vi++] = 0; vertices[vi++] = -0.5; vertices[vi++] = 0;
    vertices[vi++] = 0; vertices[vi++] = -1;   vertices[vi++] = 0;

    // Top cap ring — normal (0, 1, 0)
    for (let s = 0; s <= segs; s++) {
        const angle = (s / segs) * Math.PI * 2;
        vertices[vi++] = rTop * Math.cos(angle);
        vertices[vi++] = 0.5;
        vertices[vi++] = rTop * Math.sin(angle);
        vertices[vi++] = 0;
        vertices[vi++] = 1;
        vertices[vi++] = 0;
    }

    // Top centre — normal (0, 1, 0)
    vertices[vi++] = 0; vertices[vi++] = 0.5; vertices[vi++] = 0;
    vertices[vi++] = 0; vertices[vi++] = 1;   vertices[vi++] = 0;

    const indices = new Uint32Array(segs * 12);
    let ii = 0;

    // Side faces (two triangles per segment)
    for (let s = 0; s < segs; s++) {
        const b0 = s;
        const b1 = s + 1;
        const t0 = (segs + 1) + s;
        const t1 = (segs + 1) + s + 1;
        indices[ii++] = b0; indices[ii++] = t0; indices[ii++] = b1;
        indices[ii++] = b1; indices[ii++] = t0; indices[ii++] = t1;
    }

    // Bottom cap
    const botRingBase = 2 * (segs + 1);
    const botCenter   = 3 * (segs + 1);
    for (let s = 0; s < segs; s++) {
        indices[ii++] = botCenter;
        indices[ii++] = botRingBase + s;
        indices[ii++] = botRingBase + s + 1;
    }

    // Top cap
    const topRingBase = botCenter + 1;
    const topCenter   = topRingBase + (segs + 1);
    for (let s = 0; s < segs; s++) {
        indices[ii++] = topCenter;
        indices[ii++] = topRingBase + s + 1;
        indices[ii++] = topRingBase + s;
    }

    return { vertices, indices };
}
