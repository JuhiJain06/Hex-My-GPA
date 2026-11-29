/**
 * Where the desktop pet sits, and where its menu opens. Pure (no Electron imports), so it is unit
 * tested; petWindow.ts feeds it the real displays. All values are screen DIPs.
 */
import type { PetPos } from '@study-buddy/core';
import type { PetMenuLayout } from '../shared/ipc';
import { PET_H, PET_MENU_W, PET_WIN_H, PET_WIN_W, type Rect } from '../shared/layout';

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }

/** Gap between the pet box and the work area's right edge at its default spot. */
export const PET_MARGIN = 12;
/** Largest drag step accepted from the renderer (one pointer move). */
export const MAX_DRAG = 5000;

/**
 * Bottom-right of the work area, 12 px from its right edge, with the pet box's (and so the window's)
 * bottom on the work area's bottom: the pet stands on a bottom taskbar (work areas exclude it), its
 * feet PET_FOOT_GAP above it (the renderer places the art that far up in the window).
 */
export function defaultPetPos(workArea: Rect, size: Size): Point {
  return {
    x: Math.round(workArea.x + workArea.width - size.width - PET_MARGIN),
    y: Math.round(workArea.y + workArea.height - size.height),
  };
}

/**
 * Keeps the pet box on `r`. Horizontally only the box must fit (the window's side margins may hang off
 * the screen). Vertically the whole window must fit: the box stays at least PET_WIN_H - PET_H below the
 * top, so the room above it (where the tallest menu opens) is inside the work area, not cut off, under a
 * top taskbar or on another monitor.
 */
function clampInto(p: Point, r: Rect, size: Size): Point {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  const above = Math.max(0, PET_WIN_H - size.height);
  return { x: clamp(p.x, r.x, r.x + r.width - size.width), y: clamp(p.y, r.y + above, r.y + r.height - size.height) };
}

/** Distance from a point to a rectangle (0 inside). */
function distance(px: number, py: number, r: Rect): number {
  const dx = Math.max(r.x - px, 0, px - (r.x + r.width));
  const dy = Math.max(r.y - py, 0, py - (r.y + r.height));
  return Math.hypot(dx, dy);
}

/**
 * Keeps the whole pet on one display: the one holding its center, else the nearest one, with the
 * window's room for the menu above it on that display too (see clampInto). `displays` are work areas
 * (so the pet never hides under a taskbar). No displays: returned unchanged.
 */
export function clampPetPos(p: Point, displays: Rect[], size: Size): Point {
  if (displays.length === 0) return { ...p };
  const cx = p.x + size.width / 2;
  const cy = p.y + size.height / 2;
  let best = displays[0]!;
  let bestD = Infinity;
  for (const d of displays) {
    const dist = distance(cx, cy, d);
    if (dist < bestD) { best = d; bestD = dist; }
  }
  return clampInto(p, best, size);
}

export interface DisplayInfo { id: number; workArea: Rect }

/**
 * Where the pet opens: its saved spot (kept on the display it was left on) if that display is still
 * connected, else the default spot on the primary display.
 */
export function restorePetPos(saved: PetPos | null, displays: DisplayInfo[], primaryId: number, size: Size): Point {
  const on = saved ? displays.find((d) => d.id === saved.displayId) : undefined;
  if (saved && on) return clampInto({ x: saved.x, y: saved.y }, on.workArea, size);
  const primary = displays.find((d) => d.id === primaryId) ?? displays[0];
  return primary ? defaultPetPos(primary.workArea, size) : { x: 0, y: 0 };
}

/**
 * The pet window's bounds for a pet box whose top-left is `pos`: the fixed-size window (PET_WIN_W ×
 * PET_WIN_H) with the box PET_MENU_W in from its left and level with its bottom. `pos` is what is
 * clamped and saved; the window's transparent margins may hang past the screen edges.
 */
export function windowRectFor(pos: Point): Rect {
  return { x: pos.x - PET_MENU_W, y: pos.y + PET_H - PET_WIN_H, width: PET_WIN_W, height: PET_WIN_H };
}

/** Which side of the pet its menu opens on: left when the pet's center is on the right half of its display. */
export function menuSide(pet: Rect, workArea: Rect): PetMenuLayout['side'] {
  return pet.x + pet.width / 2 > workArea.x + workArea.width / 2 ? 'left' : 'right';
}

// ---- IPC payloads from the pet renderer (validated before main acts on them) ----

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** `pet:drag`: `{dx, dy}`, finite and each at most 5000 px either way. */
export function parsePetDrag(p: unknown): { dx: number; dy: number } | null {
  if (!isObj(p) || !finite(p.dx) || !finite(p.dy)) return null;
  if (Math.abs(p.dx) > MAX_DRAG || Math.abs(p.dy) > MAX_DRAG) return null;
  return { dx: p.dx, dy: p.dy };
}

/** `pet:menu`: `{open: boolean}` (any other fields, such as an old renderer's menu size, are ignored). */
export function parsePetMenu(p: unknown): { open: boolean } | null {
  if (!isObj(p) || typeof p.open !== 'boolean') return null;
  return { open: p.open };
}
