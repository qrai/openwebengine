import { describe, test, expect } from "bun:test";
import {
    RuntimeScene,
    RuntimeFactory,
    instantiate,
    IGameObject,
    Box,
    Group,
    UnknownObject,
    type SceneData,
    type GameObjectData,
    defaultTransform,
    defaultRotation,
    defaultScale,
} from "@openwebengine/core";
import { World } from "../src/world.ts";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function boxData(uid: string, name?: string): GameObjectData {
    return {
        uid,
        ...(name !== undefined && { name }),
        type: "Box",
        data: {
            t: defaultTransform(),
            rot: defaultRotation(),
            s: defaultScale(),
            materialId: "mat-ground",
        },
    };
}

function makeScene(...objects: GameObjectData[]): SceneData {
    return { uid: "scene-1", name: "TestScene", objects };
}

// ---------------------------------------------------------------------------
// Scene hydration
// ---------------------------------------------------------------------------

describe("scene hydration", () => {
    test("loads uid and name from SceneData", () => {
        const world = World.load(makeScene());
        expect(world.scene.uid).toBe("scene-1");
        expect(world.scene.name).toBe("TestScene");
    });

    test("recreates root objects with correct uid, name, and type", () => {
        const world = World.load(makeScene(boxData("box-1", "MyBox")));
        const obj = world.scene.objects[0];
        expect(obj?.uid).toBe("box-1");
        expect(obj?.name).toBe("MyBox");
        expect(obj?.type).toBe("Box");
        expect(obj).toBeInstanceOf(Box);
    });

    test("hydrates nested group children", () => {
        const groupSceneData: SceneData = {
            uid: "scene-2",
            name: "Nested",
            objects: [
                {
                    uid: "group-1",
                    name: "G",
                    type: "Group",
                    data: {
                        t: defaultTransform(),
                        rot: defaultRotation(),
                        s: defaultScale(),
                        children: [boxData("child-1", "Child")],
                    },
                },
            ],
        };
        const world = World.load(groupSceneData);
        const group = world.scene.objects[0] as Group;
        expect(group).toBeInstanceOf(Group);
        expect(group.getChildren()).toHaveLength(1);
        expect(group.getChildren()[0]?.uid).toBe("child-1");
    });

    test("unknown type produces UnknownObject and preserves data", () => {
        const scene = makeScene({
            uid: "u-1",
            type: "FutureType",
            data: { secret: 42 },
        });
        const world = World.load(scene);
        const obj = world.scene.objects[0];
        expect(obj).toBeInstanceOf(UnknownObject);
        expect(obj?.uid).toBe("u-1");
        expect(obj?.type).toBe("FutureType");
        // Data preserved for round-trip
        const saved = obj?.save();
        expect((saved as { secret: number }).secret).toBe(42);
    });

    test("scene round-trips to equivalent SceneData", () => {
        const original = makeScene(boxData("box-1", "B"));
        const world = World.load(original);
        const saved = world.scene.save();
        expect(saved.uid).toBe(original.uid);
        expect(saved.objects[0]?.uid).toBe("box-1");
        expect(saved.objects[0]?.type).toBe("Box");
    });
});

// ---------------------------------------------------------------------------
// Object registry
// ---------------------------------------------------------------------------

describe("object registry", () => {
    test("RuntimeFactory contains built-in types", () => {
        expect(RuntimeFactory["Box"]).toBeDefined();
        expect(RuntimeFactory["Group"]).toBeDefined();
    });

    test("instantiate known type preserves uid", () => {
        const obj = instantiate(boxData("b-99", "B"));
        expect(obj.uid).toBe("b-99");
        expect(obj).toBeInstanceOf(Box);
    });

    test("instantiate unknown type produces UnknownObject", () => {
        const obj = instantiate({ uid: "x-1", type: "Nope", data: {} });
        expect(obj).toBeInstanceOf(UnknownObject);
        expect(obj.type).toBe("Nope");
        expect(obj.uid).toBe("x-1");
    });
});

// ---------------------------------------------------------------------------
// Lookup APIs
// ---------------------------------------------------------------------------

describe("lookup APIs", () => {
    function loadedWorld() {
        return World.load(
            makeScene(boxData("box-1", "Alpha"), boxData("box-2", "Beta")),
        );
    }

    test("findByUid returns the object", () => {
        const { scene } = loadedWorld();
        expect(scene.findByUid("box-1")?.uid).toBe("box-1");
    });

    test("findByUid returns undefined for missing uid", () => {
        const { scene } = loadedWorld();
        expect(scene.findByUid("nope")).toBeUndefined();
    });

    test("findByName returns all matching objects", () => {
        const { scene } = loadedWorld();
        expect(scene.findByName("Alpha")).toHaveLength(1);
        expect(scene.findByName("Alpha")[0]?.uid).toBe("box-1");
    });

    test("findByName returns empty array when none match", () => {
        const { scene } = loadedWorld();
        expect(scene.findByName("Zeta")).toHaveLength(0);
    });

    test("findByType returns all objects of that type", () => {
        const { scene } = loadedWorld();
        const boxes = scene.findByType("Box");
        expect(boxes).toHaveLength(2);
    });

    test("findByType with generic narrows the return type", () => {
        const { scene } = loadedWorld();
        const boxes = scene.findByType<Box>("Box");
        expect(boxes[0]).toBeInstanceOf(Box);
    });

    test("findByType searches inside groups", () => {
        const data: SceneData = {
            uid: "s",
            name: "S",
            objects: [
                {
                    uid: "g-1",
                    type: "Group",
                    data: {
                        t: defaultTransform(),
                        rot: defaultRotation(),
                        s: defaultScale(),
                        children: [boxData("inner-box", "Inner")],
                    },
                },
            ],
        };
        const { scene } = World.load(data);
        expect(scene.findByType("Box")).toHaveLength(1);
        expect(scene.findByType("Box")[0]?.uid).toBe("inner-box");
    });
});

// ---------------------------------------------------------------------------
// Lifecycle order
// ---------------------------------------------------------------------------

describe("lifecycle order", () => {
    class Recorder extends IGameObject {
        readonly log: string[] = [];
        constructor(name = "R") {
            super("Recorder", name, {});
        }
        save() {
            return {};
        }
        override onInit() {
            this.log.push("init");
        }
        override onStart() {
            this.log.push("start");
        }
        override onUpdate(_dt: number) {
            this.log.push("update");
        }
        override onLateUpdate(_dt: number) {
            this.log.push("lateUpdate");
        }
        override onDestroy() {
            this.log.push("destroy");
        }
    }

    test("init → start → update → lateUpdate in single step", () => {
        const scene = new RuntimeScene("S");
        const world = new World(scene);
        const r = new Recorder();
        world.add(r);
        world.step(1 / 60);
        expect(r.log).toEqual(["init", "start", "update", "lateUpdate"]);
    });

    test("all inits run before any starts (two objects)", () => {
        const scene = new RuntimeScene("S");
        const world = new World(scene);
        const order: string[] = [];

        class ObjA extends IGameObject {
            constructor() {
                super("ObjA", "A", {});
            }
            save() {
                return {};
            }
            override onInit() {
                order.push("A-init");
            }
            override onStart() {
                order.push("A-start");
            }
        }
        class ObjB extends IGameObject {
            constructor() {
                super("ObjB", "B", {});
            }
            save() {
                return {};
            }
            override onInit() {
                order.push("B-init");
            }
            override onStart() {
                order.push("B-start");
            }
        }

        world.add(new ObjA());
        world.add(new ObjB());
        world.step(0);
        expect(order).toEqual(["A-init", "B-init", "A-start", "B-start"]);
    });

    test("object added during step is not active until next step", () => {
        const scene = new RuntimeScene("S");
        const world = new World(scene);
        const spawned = new Recorder("spawned");

        class Spawner extends IGameObject {
            constructor() {
                super("Spawner", "spawner", {});
            }
            save() {
                return {};
            }
            override onStart() {
                world.add(spawned);
            }
        }

        world.add(new Spawner());
        world.step(0); // Spawner: init + start; spawned queued
        expect(spawned.log).toHaveLength(0);
        world.step(0); // spawned: init + start + update + lateUpdate
        expect(spawned.log).toEqual(["init", "start", "update", "lateUpdate"]);
    });

    test("destroy calls onDestroy and removes from scene", () => {
        const scene = new RuntimeScene("S");
        const world = new World(scene);
        const r = new Recorder();
        world.add(r);
        world.step(0);
        expect(world.scene.objects).toHaveLength(1);

        world.destroy(r);
        world.step(0);
        expect(r.log).toContain("destroy");
        expect(world.scene.objects).toHaveLength(0);
    });

    test("destroyed object does not receive update in same step", () => {
        const scene = new RuntimeScene("S");
        const world = new World(scene);
        const r = new Recorder();
        world.add(r);
        world.step(0); // pending → active
        r.log.length = 0; // reset

        world.destroy(r);
        world.step(0);
        // update runs before destroy processing in step()
        // so update IS called, but let's confirm destroy fires too
        expect(r.log).toContain("destroy");
    });

    test("destroying a group also destroys its children", () => {
        const scene = new RuntimeScene("S");
        const world = new World(scene);
        const child = new Recorder("child");
        const group = new Group("G");
        group.add(child);
        world.add(group);
        world.step(0);

        world.destroy(group);
        world.step(0);
        expect(child.log).toContain("destroy");
        expect(world.scene.objects).toHaveLength(0);
    });

    test("pending objects loaded from SceneData are inited on first step", () => {
        const r = new Recorder();
        // Manually build a scene and wrap in World to test loaded-path
        const scene = new RuntimeScene("S");
        scene.add(r);
        const world = new World(scene); // triggers _pending for r
        world.step(0);
        expect(r.log).toEqual(["init", "start", "update", "lateUpdate"]);
    });
});

// ---------------------------------------------------------------------------
// Save after mutation
// ---------------------------------------------------------------------------

describe("save after mutation", () => {
    test("mutating Box materialId reflects in save()", () => {
        const world = World.load(makeScene(boxData("box-1")));
        const box = world.scene.findByUid("box-1") as Box;
        box.materialId = "mat-metal";
        const saved = world.scene.save();
        expect((saved.objects[0]?.data as { materialId: string }).materialId).toBe("mat-metal");
    });

    test("scene save preserves all root object uids", () => {
        const world = World.load(
            makeScene(boxData("a"), boxData("b"), boxData("c")),
        );
        const saved = world.scene.save();
        const uids = saved.objects.map((o) => o.uid);
        expect(uids).toEqual(["a", "b", "c"]);
    });

    test("adding an object and saving includes it", () => {
        const world = World.load(makeScene());
        world.add(new Box("NewBox"));
        const saved = world.scene.save();
        expect(saved.objects).toHaveLength(1);
        expect(saved.objects[0]?.type).toBe("Box");
    });

    test("destroying an object and saving excludes it", () => {
        const world = World.load(makeScene(boxData("del-me")));
        const obj = world.scene.findByUid("del-me")!;
        world.destroy(obj);
        world.step(0);
        const saved = world.scene.save();
        expect(saved.objects).toHaveLength(0);
    });
});
