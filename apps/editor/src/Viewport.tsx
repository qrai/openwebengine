import { useEffect, useRef, useState } from "react";
import {
    Box,
    Camera,
    Cylinder,
    Lighting,
    MATERIAL_GLASS_ID,
    MATERIAL_GROUND_ID,
    MATERIAL_METAL_ID,
    MATERIAL_NEON_ID,
    Plane,
    PointLight,
    RuntimeScene,
    Sphere,
    SpotLight,
    SurfaceLight,
} from "@openwebengine/core";
import { MATERIAL_REGISTRY } from "@openwebengine/assets";
import { World } from "@openwebengine/runtime";
import { saveScene, loadScene } from "@openwebengine/serialization";
import {
    WebGPURenderer,
    extractAtmosphere,
    extractLightItems,
    flyCamera,
} from "@openwebengine/renderer-webgpu";

const PRESET_REGISTRY = MATERIAL_REGISTRY;

/**
 * Light showcase scene — five renderable objects + three light sources.
 *
 * Ground surface is at world y = −0.5.
 * All mesh objects sit with their centre at y = 0.
 *
 *   Ground      — 10×10 plane, MATERIAL_GROUND
 *   EarthBox    — earthy cube,  MATERIAL_GROUND
 *   MetalSphere — polished ball, MATERIAL_METAL
 *   NeonPillar  — neon tube,    MATERIAL_NEON
 *   GlassBox    — translucent,  MATERIAL_GLASS
 *
 *   KeyLight    — PointLight,   warm white, overhead (0, 6, 3)
 *   FillSpot    — SpotLight,    cool blue,  side fill (-5, 5, 2)
 *   BackPanel   — SurfaceLight, soft warm,  behind objects (0, 2, -4)
 */
function buildScene(): RuntimeScene {
    const scene = new RuntimeScene("LightShowcase");

    const lighting = new Lighting("Lighting");
    scene.add(lighting);

    // Free-fly viewport camera — positioned to frame the showcase.
    const camera = new Camera("FlyCamera");
    scene.add(camera);

    const ground = new Plane("Ground");
    ground.data.t = { x: 0, y: -0.5, z: 0 };
    ground.data.s = { w: 10, h: 1, d: 10 };
    ground.data.materialId = MATERIAL_GROUND_ID;
    scene.add(ground);

    const earthBox = new Box("EarthBox");
    earthBox.data.t = { x: -3, y: 0, z: 0 };
    earthBox.data.materialId = MATERIAL_GROUND_ID;
    scene.add(earthBox);

    const metalSphere = new Sphere("MetalSphere");
    metalSphere.data.t = { x: -1, y: 0, z: 0 };
    metalSphere.data.materialId = MATERIAL_METAL_ID;
    scene.add(metalSphere);

    const neonPillar = new Cylinder("NeonPillar");
    neonPillar.data.t = { x: 1, y: 0, z: 0 };
    neonPillar.data.s = { w: 0.4, h: 2.5, d: 0.4 };
    neonPillar.data.materialId = MATERIAL_NEON_ID;
    scene.add(neonPillar);

    const glassBox = new Box("GlassBox");
    glassBox.data.t = { x: 3, y: 0, z: 0 };
    glassBox.data.materialId = MATERIAL_GLASS_ID;
    scene.add(glassBox);

    // Key light — warm overhead PointLight
    const keyLight = new PointLight("KeyLight");
    keyLight.data.t = { x: 0, y: 6, z: 3 };
    keyLight.data.color = "#fff5e0";
    keyLight.data.intensity = 3;
    keyLight.data.range = 20;
    scene.add(keyLight);

    // Fill spot — cool-blue SpotLight from the left, angled down-right
    const fillSpot = new SpotLight("FillSpot");
    fillSpot.data.t = { x: -5, y: 5, z: 2 };
    fillSpot.data.rot = { rotX: Math.PI / 4, rotY: Math.PI / 6, rotZ: 0 };
    fillSpot.data.color = "#a0c8ff";
    fillSpot.data.intensity = 2;
    fillSpot.data.range = 15;
    fillSpot.data.innerAngle = Math.PI / 10;
    fillSpot.data.outerAngle = Math.PI / 6;
    scene.add(fillSpot);

    // Back panel — warm SurfaceLight behind the objects, facing forward
    const backPanel = new SurfaceLight("BackPanel");
    backPanel.data.t = { x: 0, y: 2, z: -4 };
    backPanel.data.rot = { rotX: 0, rotY: Math.PI, rotZ: 0 };
    backPanel.data.s = { w: 6, h: 3, d: 1 };
    backPanel.data.color = "#ffd0a0";
    backPanel.data.intensity = 1.5;
    scene.add(backPanel);

    return scene;
}

type ViewportState =
    | { status: "initializing" }
    | {
          status: "running";
          sceneName: string;
          objectCount: number;
          lightCount: number;
      }
    | { status: "unsupported"; reason: string }
    | { status: "error"; message: string };

export function Viewport() {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [state, setState] = useState<ViewportState>({
        status: "initializing",
    });

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        let renderer: WebGPURenderer | null = null;
        let running = true;
        let rafHandle = 0;
        let detachInput: (() => void) | null = null;

        async function init(): Promise<void> {
            if (!canvas) return;

            const liveScene = buildScene();

            const json = saveScene(liveScene.save());
            const result = loadScene(json);
            if (!result.ok) {
                setState({
                    status: "error",
                    message: `Serialization failed: ${result.error.kind}`,
                });
                return;
            }

            const world = World.load(result.value.scene);

            const dpr = window.devicePixelRatio;
            canvas.width = Math.max(Math.round(canvas.clientWidth * dpr), 1);
            canvas.height = Math.max(Math.round(canvas.clientHeight * dpr), 1);

            try {
                renderer = await WebGPURenderer.init(canvas);
            } catch (e) {
                const msg = e instanceof Error ? e.message : String(e);
                if (
                    msg.toLowerCase().includes("not supported") ||
                    msg.toLowerCase().includes("adapter")
                ) {
                    setState({ status: "unsupported", reason: msg });
                } else {
                    setState({ status: "error", message: msg });
                }
                return;
            }

            const allObjects = world.scene.flatten();
            setState({
                status: "running",
                sceneName: world.scene.name,
                objectCount: allObjects.length,
                lightCount: extractLightItems(world.scene).length,
            });

            // Locate the free-fly camera object the editor drives.
            const camera =
                allObjects.find((o): o is Camera => o instanceof Camera) ??
                new Camera("FlyCamera");

            // ----------------------------------------------------------------
            // Free-fly input — pointer-lock mouse-look + WASD/QE movement.
            // ----------------------------------------------------------------
            const keys = new Set<string>();
            const PITCH_LIMIT = Math.PI / 2 - 0.01;
            const LOOK_SENS = 0.0025;

            const onKeyDown = (e: KeyboardEvent): void => {
                keys.add(e.code);
                // Prevent the page from scrolling on movement keys.
                if (e.code.startsWith("Arrow") || e.code === "Space") {
                    e.preventDefault();
                }
            };
            const onKeyUp = (e: KeyboardEvent): void => { keys.delete(e.code); };
            const onClick = (): void => { void canvas.requestPointerLock(); };
            const onMouseMove = (e: MouseEvent): void => {
                if (document.pointerLockElement !== canvas) return;
                const rot = camera.data.rot;
                rot.rotY -= e.movementX * LOOK_SENS; // yaw
                rot.rotX -= e.movementY * LOOK_SENS; // pitch
                rot.rotX = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, rot.rotX));
            };

            window.addEventListener("keydown", onKeyDown);
            window.addEventListener("keyup", onKeyUp);
            canvas.addEventListener("click", onClick);
            window.addEventListener("mousemove", onMouseMove);
            detachInput = () => {
                window.removeEventListener("keydown", onKeyDown);
                window.removeEventListener("keyup", onKeyUp);
                canvas.removeEventListener("click", onClick);
                window.removeEventListener("mousemove", onMouseMove);
                if (document.pointerLockElement === canvas) {
                    document.exitPointerLock();
                }
            };

            // One-time prepare pass: resolve each object's renderer-agnostic
            // renderBehavior() into GPU state cached on its `$r` slot.
            renderer.prepare(world.scene, PRESET_REGISTRY);

            let last = performance.now();

            const loop = (): void => {
                if (!running || !renderer) return;

                const now = performance.now();
                const dt = Math.min((now - last) / 1000, 0.1);
                last = now;

                const w = Math.max(Math.round(canvas.clientWidth * dpr), 1);
                const h = Math.max(Math.round(canvas.clientHeight * dpr), 1);
                if (canvas.width !== w || canvas.height !== h) {
                    canvas.width = w;
                    canvas.height = h;
                    renderer.resize(w, h);
                }

                // Free-fly movement along the camera's own axes.
                const speed = (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 14 : 5) * dt;
                const fwd = camera.forward();
                const right = camera.right();
                const t = camera.data.t;
                const apply = (v: [number, number, number], s: number): void => {
                    t.x += v[0] * s; t.y += v[1] * s; t.z += v[2] * s;
                };
                if (keys.has("KeyW")) apply(fwd, speed);
                if (keys.has("KeyS")) apply(fwd, -speed);
                if (keys.has("KeyD")) apply(right, speed);
                if (keys.has("KeyA")) apply(right, -speed);
                if (keys.has("Space") || keys.has("KeyE")) t.y += speed;
                if (keys.has("ControlLeft") || keys.has("KeyQ")) t.y -= speed;

                world.step(dt);

                // The renderer walks the live scene, resolving each object's
                // cached `$r` state and sorting opaque-before-transparent.
                const lights = extractLightItems(world.scene);
                const atmosphere = extractAtmosphere(world.scene);

                const aspect = canvas.width / canvas.height;
                const cameraParams = flyCamera(
                    [t.x, t.y, t.z],
                    camera.data.rot,
                    aspect,
                    camera.data.fovYDeg,
                    camera.data.near,
                    camera.data.far,
                );
                renderer.renderFrame(world.scene, cameraParams, PRESET_REGISTRY, lights, atmosphere);

                rafHandle = requestAnimationFrame(loop);
            };

            rafHandle = requestAnimationFrame(loop);
        }

        void init();

        return () => {
            running = false;
            cancelAnimationFrame(rafHandle);
            detachInput?.();
            renderer?.dispose();
        };
    }, []);

    return (
        <div
            style={{
                position: "relative",
                flex: 1,
                overflow: "hidden",
                background: "#0a0a12",
            }}
        >
            <canvas
                ref={canvasRef}
                style={{ display: "block", width: "100%", height: "100%" }}
            />

            {state.status === "initializing" && (
                <StatusOverlay>Initializing WebGPU…</StatusOverlay>
            )}

            {state.status === "unsupported" && (
                <StatusOverlay error>
                    <strong>WebGPU is not supported</strong>
                    <br />
                    {state.reason}
                    <br />
                    <span style={{ opacity: 0.7, fontSize: 11 }}>
                        Use Chrome 113+, Edge 113+, or enable WebGPU in your
                        browser flags.
                    </span>
                </StatusOverlay>
            )}

            {state.status === "error" && (
                <StatusOverlay error>
                    <strong>Engine error</strong>
                    <br />
                    {state.message}
                </StatusOverlay>
            )}

            {state.status === "running" && (
                <DebugReadout
                    sceneName={state.sceneName}
                    objectCount={state.objectCount}
                    lightCount={state.lightCount}
                />
            )}
        </div>
    );
}

function StatusOverlay({
    children,
    error,
}: {
    children: React.ReactNode;
    error?: boolean;
}) {
    return (
        <div
            style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                background: error ? "rgba(60,0,0,0.9)" : "rgba(0,0,0,0.75)",
                color: "#e0e0e0",
                textAlign: "center",
                padding: 32,
                lineHeight: 1.7,
                fontSize: 13,
                fontFamily: "system-ui, sans-serif",
                gap: 4,
            }}
        >
            {children}
        </div>
    );
}

function DebugReadout({
    sceneName,
    objectCount,
    lightCount,
}: {
    sceneName: string;
    objectCount: number;
    lightCount: number;
}) {
    return (
        <div
            style={{
                position: "absolute",
                top: 8,
                left: 8,
                background: "rgba(0,0,0,0.55)",
                color: "#aaa",
                padding: "5px 9px",
                borderRadius: 3,
                fontSize: 11,
                fontFamily: "monospace",
                lineHeight: 1.8,
                pointerEvents: "none",
            }}
        >
            <div>scene: {sceneName}</div>
            <div>objects: {objectCount}</div>
            <div>lights: {lightCount}</div>
            <div style={{ marginTop: 4, opacity: 0.65, fontSize: 10 }}>
                materials: ground · metal · neon · glass
            </div>
            <div style={{ opacity: 0.65, fontSize: 10 }}>
                lights: KeyLight (point) · FillSpot (spot) · BackPanel (surface)
            </div>
            <div style={{ marginTop: 4, opacity: 0.65, fontSize: 10 }}>
                click to look · WASD move · Q/E down/up · Shift faster
            </div>
        </div>
    );
}
