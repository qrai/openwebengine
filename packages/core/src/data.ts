/**
 * The persisted data model — the JSON that is saved and loaded for a scene.
 *
 * Nothing here is a runtime object: these are plain shapes. Runtime classes
 * (`IGameObject`, `IModel`, `Box`, `Group`, `RuntimeScene`) are built from this
 * data and serialize back down to it.
 */

/**
 * The persisted shape of a single game object.
 *
 * `type` is a plain string discriminator (e.g. "Box", "Group") used by the
 * `RuntimeFactory` to pick which class to instantiate. `data` holds the
 * type-specific payload and must stay JSON-safe — never a GPU resource, only
 * plain values and asset id strings.
 */
export interface GameObjectData<TDataModel extends object = object> {
    readonly uid: string;
    name?: string;
    type: string;
    data: TDataModel;
}

/**
 * Data mixin for objects that nest other objects. Children persist inline so
 * the whole tree saves as a single JSON structure.
 */
export interface WithChildren {
    children: GameObjectData[];
}

/**
 * The persisted shape of a scene: a named container of root-level objects.
 * Nested objects live inside their parents' `data` (see `WithChildren`).
 */
export interface SceneData {
    readonly uid: string;
    name: string;
    objects: GameObjectData[];
}
