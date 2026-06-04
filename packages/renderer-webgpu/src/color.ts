/** A normalized RGBA color as four floats in [0, 1]. */
export type RGBA = [number, number, number, number];

const NAMED: Record<string, RGBA> = {
    red:     [1,     0,     0,     1],
    green:   [0,     0.502, 0,     1],
    blue:    [0,     0,     1,     1],
    white:   [1,     1,     1,     1],
    black:   [0,     0,     0,     1],
    yellow:  [1,     1,     0,     1],
    cyan:    [0,     1,     1,     1],
    magenta: [1,     0,     1,     1],
    orange:  [1,     0.647, 0,     1],
    purple:  [0.502, 0,     0.502, 1],
    gray:    [0.502, 0.502, 0.502, 1],
    grey:    [0.502, 0.502, 0.502, 1],
};

/**
 * Converts a CSS color string to a normalized RGBA float tuple.
 * Supports named colors, #RGB, #RRGGBB, and #RRGGBBAA.
 * Falls back to opaque white for unrecognised input.
 */
export function parseCssColor(color: string): RGBA {
    const lower = color.toLowerCase().trim();

    const named = NAMED[lower];
    if (named !== undefined) return named;

    if (lower.startsWith("#")) {
        const hex = lower.slice(1);
        if (hex.length === 3) {
            return [
                parseInt(hex[0]! + hex[0]!, 16) / 255,
                parseInt(hex[1]! + hex[1]!, 16) / 255,
                parseInt(hex[2]! + hex[2]!, 16) / 255,
                1,
            ];
        }
        if (hex.length === 6) {
            return [
                parseInt(hex.slice(0, 2), 16) / 255,
                parseInt(hex.slice(2, 4), 16) / 255,
                parseInt(hex.slice(4, 6), 16) / 255,
                1,
            ];
        }
        if (hex.length === 8) {
            return [
                parseInt(hex.slice(0, 2), 16) / 255,
                parseInt(hex.slice(2, 4), 16) / 255,
                parseInt(hex.slice(4, 6), 16) / 255,
                parseInt(hex.slice(6, 8), 16) / 255,
            ];
        }
    }

    return [1, 1, 1, 1];
}
