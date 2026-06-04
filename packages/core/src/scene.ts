import type { SceneData } from "./data-object.ts";
import { instantiate } from "./factory.ts";
import type { IGameObject } from "./game-object.ts";
import { generateUid } from "./utils/uid.ts";

/**
 * The runtime scene: the live object graph. It is created fresh or loaded from
 * `SceneData`, and serializes back down to it.
 */
export class RuntimeScene {
    readonly uid: string;
    name: string;
    objects: IGameObject[] = [];

    constructor(name: string, uid: string = generateUid()) {
        this.uid = uid;
        this.name = name;
    }

    /** Adds a root-level object to the scene. */
    add(object: IGameObject): void {
        object.parent = null;
        this.objects.push(object);
    }

    /** Removes a root-level object if present. */
    remove(object: IGameObject): void {
        const i = this.objects.indexOf(object);
        if (i !== -1) this.objects.splice(i, 1);
    }

    /**
     * Visits every object depth-first, parents before children. Throws on a
     * cyclic / duplicated reference (the same UID reached twice).
     */
    walk(visit: (object: IGameObject, parent?: IGameObject) => void): void {
        const seen = new Set<string>();

        const recurse = (object: IGameObject, parent?: IGameObject): void => {
            if (seen.has(object.uid)) {
                throw new Error(
                    `Cyclic or duplicated object in hierarchy: uid "${object.uid}"`,
                );
            }
            seen.add(object.uid);
            visit(object, parent);
            for (const child of object.getChildren()) {
                recurse(child, object);
            }
        };

        for (const root of this.objects) recurse(root);
    }

    /** Every object in the scene as a flat array (parents before children). */
    flatten(): IGameObject[] {
        const out: IGameObject[] = [];
        this.walk((object) => out.push(object));
        return out;
    }

    /** Finds an object anywhere in the scene by UID, or `undefined`. */
    findByUid(uid: string): IGameObject | undefined {
        let found: IGameObject | undefined;
        this.walk((object) => {
            if (object.uid === uid) found = object;
        });
        return found;
    }

    /** Finds the immediate parent of the object with the given UID. */
    findParent(uid: string): IGameObject | undefined {
        let parent: IGameObject | undefined;
        this.walk((object, objectParent) => {
            if (object.uid === uid) parent = objectParent;
        });
        return parent;
    }

    /** All objects whose name matches, anywhere in the hierarchy. */
    findByName(name: string): IGameObject[] {
        const out: IGameObject[] = [];
        this.walk((object) => {
            if (object.name === name) out.push(object);
        });
        return out;
    }

    /**
     * All objects whose `type` discriminator matches, anywhere in the hierarchy.
     * Callers may narrow the return type via the generic: `findByType<Box>("Box")`.
     */
    findByType<T extends IGameObject = IGameObject>(type: string): T[] {
        const out: T[] = [];
        this.walk((object) => {
            if (object.type === type) out.push(object as T);
        });
        return out;
    }

    /** Serializes the live scene to persisted data. */
    save(): SceneData {
        return {
            uid: this.uid,
            name: this.name,
            objects: this.objects.map((object) => object.serialize()),
        };
    }

    /** Loads a runtime scene from persisted data. */
    static load(data: SceneData): RuntimeScene {
        const scene = new RuntimeScene(data.name, data.uid);
        for (const objectData of data.objects) {
            scene.add(instantiate(objectData));
        }
        return scene;
    }
}
