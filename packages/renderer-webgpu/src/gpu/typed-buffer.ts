import { FloatScratch } from "./float-scratch.ts";

/**
 * A fixed-size GPU buffer paired with a reusable {@link FloatScratch}.
 *
 * Pack into `scratch`, then call {@link upload}. The scratch persists for the
 * buffer's lifetime, so frame uploads allocate nothing. Use the static
 * {@link uniform} / {@link storage} factories rather than the constructor.
 */
export class TypedBuffer {
    readonly buffer: GPUBuffer;
    readonly scratch: FloatScratch;

    private readonly _device: GPUDevice;

    private constructor(device: GPUDevice, byteSize: number, usage: GPUBufferUsageFlags) {
        this._device = device;
        this.buffer  = device.createBuffer({ size: byteSize, usage });
        this.scratch = new FloatScratch(byteSize / 4);
    }

    /** A `uniform` buffer (also `COPY_DST`). */
    static uniform(device: GPUDevice, byteSize: number): TypedBuffer {
        return new TypedBuffer(device, byteSize, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    }

    /** A read-only `storage` buffer (also `COPY_DST`). */
    static storage(device: GPUDevice, byteSize: number): TypedBuffer {
        return new TypedBuffer(device, byteSize, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    }

    /** Convenience entry on {@link FloatScratch} for fluent packing. */
    get data(): Float32Array {
        return this.scratch.data;
    }

    /** Uploads `floatCount` floats of the scratch (default: the whole buffer). */
    upload(floatCount: number = this.scratch.length): void {
        this._device.queue.writeBuffer(this.buffer, 0, this.scratch.data, 0, floatCount);
    }

    dispose(): void {
        this.buffer.destroy();
    }
}
