import type { WithChildren } from "../data-object.ts";
import { IGameObject, IModel } from "../game-object.ts";
import {
    defaultRotation,
    defaultScale,
    defaultShadowFlags,
    defaultTransform,
    type Spatial,
    type WithShadowFlags,
} from "../transform.ts";

/** Persisted data for a `Group`: a spatial container of nested objects. */
export interface GroupData extends Spatial, WithShadowFlags, WithChildren {}

/**
 * An empty spatial container used to group and transform children. Moving a
 * group moves everything beneath it.
 */
export class Group extends IModel<GroupData> {
    private readonly _children: IGameObject[] = [];

    constructor(name: string, data?: GroupData) {
        super(
            "Group",
            name,
            data ?? {
                t: defaultTransform(),
                rot: defaultRotation(),
                s: defaultScale(),
                ...defaultShadowFlags(),
                children: [],
            },
        );
        // Children are rehydrated by `instantiate`, the single recursion point,
        // so the data <-> runtime cycle stays in one place.
    }

    override getChildren(): readonly IGameObject[] {
        return this._children;
    }

    /**
     * Adds a child, reparenting it if needed. Throws if the addition would
     * create a cycle (adding self or one of its own ancestors).
     */
    add(child: IGameObject): void {
        if (child === this || this.isDescendantOf(child)) {
            throw new Error(
                `Cyclic hierarchy: cannot add "${child.uid}" as a child of "${this.uid}"`,
            );
        }
        if (child.parent instanceof Group) {
            child.parent.remove(child);
        }
        child.parent = this;
        this._children.push(child);
    }

    /** Removes a child if present, clearing its parent link. */
    remove(child: IGameObject): void {
        const i = this._children.indexOf(child);
        if (i === -1) return;
        this._children.splice(i, 1);
        child.parent = null;
    }

    /** True if `ancestor` appears somewhere above this object in the tree. */
    private isDescendantOf(ancestor: IGameObject): boolean {
        let node: IGameObject | null = this.parent;
        while (node) {
            if (node === ancestor) return true;
            node = node.parent;
        }
        return false;
    }

    save(): GroupData {
        return {
            t: this.data.t,
            rot: this.data.rot,
            s: this.data.s,
            castShadows: this.data.castShadows,
            receiveShadows: this.data.receiveShadows,
            children: this._children.map((child) => child.serialize()),
        };
    }
}
