import {
    type SceneData,
    RuntimeScene,
    IGameObject,
    Group,
} from "@openwebengine/core";

/**
 * Drives the simulation: owns a `RuntimeScene` and advances all objects
 * through the Phase 1 lifecycle on each call to `step`.
 *
 * Lifecycle order per frame:
 *   1. onInit  — all pending objects
 *   2. onStart — all pending objects (after all inits)
 *   3. pending → active
 *   4. onUpdate     — all active objects
 *   5. onLateUpdate — all active objects
 *   6. onDestroy + removal — all queued-for-destroy objects
 */
export class World {
    readonly scene: RuntimeScene;

    private readonly _pending: IGameObject[] = [];
    private readonly _active: IGameObject[] = [];
    private readonly _destroying: IGameObject[] = [];

    constructor(scene: RuntimeScene) {
        this.scene = scene;
        for (const obj of scene.flatten()) {
            this._pending.push(obj);
        }
    }

    /**
     * Adds an object (and all its descendants) to the scene, queuing them for
     * `onInit` + `onStart` on the next `step`.
     */
    add(object: IGameObject): void {
        this.scene.add(object);
        this._enqueue(object);
    }

    /**
     * Queues an object for destruction. `onDestroy` is called and the object is
     * removed from the scene at the end of the current (or next) `step`.
     * Destroying a container also destroys all its descendants.
     */
    destroy(object: IGameObject): void {
        if (!this._destroying.includes(object)) {
            this._destroying.push(object);
        }
    }

    /**
     * Advances the simulation by one frame.
     *
     * - Snapshots the pending list at frame start so that objects added during
     *   lifecycle callbacks are processed next frame, not this one.
     * - Destroy callbacks run after all updates so that destroyed objects still
     *   receive their final update in the same frame they were queued.
     */
    step(dt: number): void {
        // Snapshot and clear — callbacks may enqueue new objects into _pending.
        const pending = this._pending.splice(0);

        for (const obj of pending) obj.onInit();
        for (const obj of pending) obj.onStart();
        for (const obj of pending) this._active.push(obj);

        for (const obj of this._active) obj.onUpdate(dt);
        for (const obj of this._active) obj.onLateUpdate(dt);

        this._processDestroys();
    }

    /** Loads a `SceneData` snapshot into a live `World`. */
    static load(data: SceneData): World {
        return new World(RuntimeScene.load(data));
    }

    private _enqueue(object: IGameObject): void {
        this._pending.push(object);
        for (const child of object.getChildren()) {
            this._enqueue(child);
        }
    }

    private _processDestroys(): void {
        if (this._destroying.length === 0) return;

        // Take a snapshot so that onDestroy callbacks cannot interfere.
        const destroying = this._destroying.splice(0);

        for (const root of destroying) {
            const tree = this._collectTree(root);

            for (const obj of tree) obj.onDestroy();
            for (const obj of tree) {
                this._removeFrom(this._pending, obj);
                this._removeFrom(this._active, obj);
            }

            // Detach the root from its container (parent Group or top-level scene).
            if (root.parent instanceof Group) {
                root.parent.remove(root);
            } else {
                this.scene.remove(root);
            }
        }
    }

    private _collectTree(obj: IGameObject): IGameObject[] {
        const result: IGameObject[] = [obj];
        for (const child of obj.getChildren()) {
            result.push(...this._collectTree(child));
        }
        return result;
    }

    private _removeFrom(list: IGameObject[], obj: IGameObject): void {
        const i = list.indexOf(obj);
        if (i !== -1) list.splice(i, 1);
    }
}
