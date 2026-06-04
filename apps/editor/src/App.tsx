import { Viewport } from "./Viewport.tsx";

export function App() {
    return (
        <div style={{ height: "100dvh", display: "flex", flexDirection: "column" }}>
            <header style={{
                flexShrink: 0,
                padding: "6px 14px",
                background: "#252525",
                borderBottom: "1px solid #333",
                fontSize: 12,
                color: "#888",
                letterSpacing: "0.04em",
            }}>
                OpenWebEngine Editor — Phase 2 · Lights
            </header>
            <Viewport />
        </div>
    );
}
