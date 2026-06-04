import { IGameObject } from "../game-object.ts";

/**
 * Placeholder for object types that are not registered in `RuntimeFactory`.
 * Preserves all persisted data faithfully so the scene can round-trip without
 * data loss when loaded by an older engine build that doesn't know the type.
 */
export class UnknownObject extends IGameObject {
    constructor(type: string, name: string, data: object) {
        super(type, name, data);
    }

    save(): object {
        return this.data;
    }
}
