import { FloatScratch } from "./float-scratch.ts";

/** 256-byte minimum alignment for dynamic uniform-buffer offsets. */
const DYNAMIC_OFFSET_ALIGNMENT = 256;

/**
 * A growable, dynamic-offset uniform buffer holding one struct *slot* per draw
 * call, together with its single-binding bind group and a reusable CPU scratch.
 *
 * The same pattern backs both the PBR per-object uniforms and the shadow
 * per-object uniforms, which previously each reimplemented capacity growth,
 * bind-group recreation, and per-frame `Float32Array` allocation. Here it lives
 * once:
 *
 *   1. `const s = arr.begin(count)` — ensures capacity, returns the scratch.
 *   2. fill slot `i` at base `i * arr.floatsPerSlot`.
 *   3. `arr.upload(count)` — writes the used range to the GPU.
 *   4. per draw: `pass.setBindGroup(g, arr.bindGroup, [arr.dynamicOffset(i)])`.
 *
 * Growth doubles capacity (and the scratch) and rebuilds the bind group. The
 * bound struct size (`structSize`) may be smaller than the 256-aligned slot
 * `stride`; the layout passed in must declare `hasDynamicOffset: true` and a
 * matching `minBindingSize`.
 */
export class DynamicUniformArray {
    readonly floatsPerSlot: number;

    private readonly _device: GPUDevice;
    private readonly _layout: GPUBindGroupLayout;
    private readonly _structSize: number;
    private readonly _stride: number;

    private _slots: number;
    private _buffer: GPUBuffer;
    private _bindGroup: GPUBindGroup;
    private _scratch: FloatScratch;

    constructor(
        device: GPUDevice,
        layout: GPUBindGroupLayout,
        structSize: number,
        initialSlots: number,
        stride: number = DYNAMIC_OFFSET_ALIGNMENT,
    ) {
        this._device        = device;
        this._layout        = layout;
        this._structSize    = structSize;
        this._stride        = stride;
        this.floatsPerSlot  = stride / 4;
        this._slots         = initialSlots;
        this._buffer        = DynamicUniformArray._makeBuffer(device, stride, initialSlots);
        this._bindGroup     = this._makeBindGroup();
        this._scratch       = new FloatScratch(initialSlots * this.floatsPerSlot);
    }

    get bindGroup(): GPUBindGroup {
        return this._bindGroup;
    }

    /** Byte offset of slot `i`, for `setBindGroup`'s dynamic-offset array. */
    dynamicOffset(slot: number): number {
        return slot * this._stride;
    }

    /** Ensures capacity for `slots` and returns the (cleared-of-nothing) scratch. */
    begin(slots: number): FloatScratch {
        this._ensureCapacity(slots);
        return this._scratch;
    }

    /** Uploads the first `slots` slots of the scratch to the GPU buffer. */
    upload(slots: number): void {
        this._device.queue.writeBuffer(
            this._buffer, 0, this._scratch.data, 0, slots * this.floatsPerSlot,
        );
    }

    dispose(): void {
        this._buffer.destroy();
    }

    private _ensureCapacity(slots: number): void {
        if (slots <= this._slots) return;
        this._buffer.destroy();
        this._slots     = Math.max(slots, this._slots * 2);
        this._buffer    = DynamicUniformArray._makeBuffer(this._device, this._stride, this._slots);
        this._bindGroup = this._makeBindGroup();
        this._scratch   = new FloatScratch(this._slots * this.floatsPerSlot);
    }

    private _makeBindGroup(): GPUBindGroup {
        return this._device.createBindGroup({
            layout:  this._layout,
            entries: [{ binding: 0, resource: { buffer: this._buffer, size: this._structSize } }],
        });
    }

    private static _makeBuffer(device: GPUDevice, stride: number, slots: number): GPUBuffer {
        return device.createBuffer({
            size:  stride * slots,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
    }
}
