import { Box } from "./objects/box.ts";
import type { GameObjectData } from "./data.ts";
import type { IGameObject } from "./game-object.ts";
import { Group, type GroupData } from "./objects/group.ts";

/** Constructor shape shared by every game object class. */
export type GameObjectClass = new (name: string, data?: never) => IGameObject;

/**
 * Maps a persisted object `type` to its runtime class. New object kinds are
 * registered here so `instantiate` / `RuntimeScene.load` can rebuild them.
 */
export const RuntimeFactory: Record<string, GameObjectClass> = {
    Box,
    Group,
};

/**
 * Builds a runtime game object from persisted data, preserving its UID.
 * Recurses through containers (a `Group` rebuilds its children in turn).
 */
export function instantiate(data: GameObjectData): IGameObject {
    const Ctor = RuntimeFactory[data.type];
    if (!Ctor) {
        throw new Error(`Unknown object type: "${data.type}"`);
    }

    const obj = new Ctor(data.name ?? "", data.data as never);
    // Restore the persisted identity rather than the freshly generated one.
    (obj as { uid: string }).uid = data.uid;
    if (data.name !== undefined) obj.name = data.name;

    // Containers rehydrate their children here, so recursion lives in one place.
    if (obj instanceof Group) {
        const groupData = data.data as GroupData;
        for (const childData of groupData.children) {
            obj.add(instantiate(childData));
        }
    }
    return obj;
}
