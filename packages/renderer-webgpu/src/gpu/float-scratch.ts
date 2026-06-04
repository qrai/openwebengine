/**
 * Reusable CPU-side `Float32Array` with packing helpers for std140-style GPU
 * struct layouts.
 *
 * One instance is kept alongside each GPU buffer and rewritten in place every
 * frame, so per-frame uploads allocate nothing on the JS heap (the previous
 * code `new Float32Array(...)`'d on every `renderFrame`, churning the GC).
 *
 * All helpers take an absolute float offset and return `this` for chaining.
 */
export class FloatScratch {
    readonly data: Float32Array;

    constructor(floatCount: number) {
        this.data = new Float32Array(floatCount);
    }

    /** Total capacity in floats. */
    get length(): number {
        return this.data.length;
    }

    /** Zeroes the whole buffer — call before a sparse write. */
    clear(): this {
        this.data.fill(0);
        return this;
    }

    setFloat(offset: number, value: number): this {
        this.data[offset] = value;
        return this;
    }

    setVec3(offset: number, x: number, y: number, z: number): this {
        this.data[offset]     = x;
        this.data[offset + 1] = y;
        this.data[offset + 2] = z;
        return this;
    }

    setVec4(offset: number, x: number, y: number, z: number, w: number): this {
        this.data[offset]     = x;
        this.data[offset + 1] = y;
        this.data[offset + 2] = z;
        this.data[offset + 3] = w;
        return this;
    }

    /** Copies a column-major 4×4 matrix (16 floats) at `offset`. */
    setMat4(offset: number, m: ArrayLike<number>): this {
        this.data.set(m, offset);
        return this;
    }

    /**
     * Packs a 3×3 matrix (9 floats, column-major) into a std140 `mat3x3<f32>`
     * — three `vec3`s each padded to a `vec4` (column stride 4 floats).
     */
    setMat3(offset: number, m: ArrayLike<number>): this {
        const d = this.data;
        d[offset]     = m[0]!; d[offset + 1] = m[1]!; d[offset + 2]  = m[2]!;
        d[offset + 4] = m[3]!; d[offset + 5] = m[4]!; d[offset + 6]  = m[5]!;
        d[offset + 8] = m[6]!; d[offset + 9] = m[7]!; d[offset + 10] = m[8]!;
        return this;
    }
}
