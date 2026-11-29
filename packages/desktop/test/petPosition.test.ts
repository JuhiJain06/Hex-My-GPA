import { describe, test, expect } from 'vitest';
import {
  PET_MARGIN, clampPetPos, defaultPetPos, menuSide, parsePetDrag, parsePetMenu, restorePetPos, windowRectFor,
} from '../src/main/petPosition';
import { PET_FOOT_GAP, PET_H, PET_MENU_W, PET_W, PET_WIN_H, PET_WIN_W } from '../src/shared/layout';

/** The room the window reserves above the pet box (for the menu): the box can't go higher than this below the top. */
const TOP = PET_WIN_H - PET_H;

const size = { width: PET_W, height: PET_H };
const primary = { x: 0, y: 0, width: 1920, height: 1040 }; // taskbar at the bottom (1080 - 40)
const right = { x: 1920, y: 0, width: 1280, height: 984 };

describe('defaultPetPos', () => {
  test('bottom-right of the work area, 12 px from the right edge, standing on a bottom taskbar', () => {
    expect(PET_MARGIN).toBe(12);
    expect(defaultPetPos(primary, size)).toEqual({ x: 1920 - PET_W - 12, y: 1040 - PET_H });
  });
  test('the feet of the pet sit 6 px above the work-area bottom (the window bottom is the work-area bottom)', () => {
    expect(PET_FOOT_GAP).toBe(6);
    const p = defaultPetPos(primary, size);
    expect(p.y + PET_H - PET_FOOT_GAP).toBe(1040 - 6);
  });
  test('the same rule works for a taskbar on the left or top (work area already excludes it)', () => {
    const leftBar = { x: 48, y: 0, width: 1872, height: 1080 };
    expect(defaultPetPos(leftBar, size)).toEqual({ x: 48 + 1872 - PET_W - 12, y: 1080 - PET_H });
    const topBar = { x: 0, y: 40, width: 1920, height: 1040 };
    expect(defaultPetPos(topBar, size)).toEqual({ x: 1920 - PET_W - 12, y: 40 + 1040 - PET_H });
  });
  test('rounds to whole pixels', () => {
    const p = defaultPetPos({ x: 0.5, y: 0.25, width: 1000.3, height: 700.7 }, size);
    expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
  });
});

describe('clampPetPos', () => {
  const displays = [primary, right];
  test('a position fully on a display is kept', () => {
    expect(clampPetPos({ x: 100, y: 300 }, displays, size)).toEqual({ x: 100, y: 300 });
    expect(clampPetPos({ x: 2000, y: 300 }, displays, size)).toEqual({ x: 2000, y: 300 });
  });
  test('dragged past an edge: pulled back fully on screen', () => {
    expect(clampPetPos({ x: -500, y: -40 }, displays, size)).toEqual({ x: 0, y: TOP });
    expect(clampPetPos({ x: 100, y: 1200 }, displays, size)).toEqual({ x: 100, y: 1040 - PET_H });
  });
  test('straddling two displays: clamped onto the display holding its center', () => {
    // Center just right of the seam (1920): onto the right display; just left of it: onto the primary.
    expect(clampPetPos({ x: 1920 - PET_W / 2 + 20, y: 300 }, displays, size)).toEqual({ x: 1920, y: 300 });
    expect(clampPetPos({ x: 1920 - PET_W / 2 - 20, y: 300 }, displays, size)).toEqual({ x: 1920 - PET_W, y: 300 });
  });
  test('in a gap below the shorter display: goes to the nearest display', () => {
    const p = clampPetPos({ x: 2500, y: 1000 }, displays, size);
    expect(p).toEqual({ x: 2500, y: 984 - PET_H });
  });
  test('a removed display: lands on the remaining one', () => {
    expect(clampPetPos({ x: 2500, y: 300 }, [primary], size)).toEqual({ x: 1920 - PET_W, y: 300 });
  });
  test('near the top: the box stays low enough that the whole window (and so the menu) is inside the work area', () => {
    expect(TOP).toBe(210);
    for (const y of [0, 100, TOP - 1]) {
      const p = clampPetPos({ x: 500, y }, displays, size);
      expect(p).toEqual({ x: 500, y: TOP });
      expect(windowRectFor(p).y).toBe(0);
    }
    expect(clampPetPos({ x: 500, y: TOP + 1 }, displays, size)).toEqual({ x: 500, y: TOP + 1 });
  });
  test('a top taskbar: the window top stays below it', () => {
    const topBar = { x: 0, y: 40, width: 1920, height: 1040 };
    const p = clampPetPos({ x: 500, y: 45 }, [topBar], size);
    expect(windowRectFor(p).y).toBe(40);
  });
  test('horizontally only the box is kept on screen: the window margins may hang off the sides', () => {
    expect(windowRectFor(clampPetPos({ x: -500, y: 500 }, [primary], size)).x).toBe(-PET_MENU_W);
    expect(windowRectFor(clampPetPos({ x: 5000, y: 500 }, [primary], size)).x).toBe(1920 - PET_W - PET_MENU_W);
  });
  test('no displays: returned unchanged', () => {
    expect(clampPetPos({ x: 5, y: 6 }, [], size)).toEqual({ x: 5, y: 6 });
  });
});

describe('restorePetPos', () => {
  const ds = [{ id: 1, workArea: primary }, { id: 2, workArea: right }];
  test('nothing saved: the default spot on the primary display', () => {
    expect(restorePetPos(null, ds, 1, size)).toEqual(defaultPetPos(primary, size));
  });
  test('saved on a display that is still there: kept (clamped)', () => {
    expect(restorePetPos({ x: 2100, y: 300, displayId: 2 }, ds, 1, size)).toEqual({ x: 2100, y: 300 });
    expect(restorePetPos({ x: 2100, y: 5000, displayId: 2 }, ds, 1, size)).toEqual({ x: 2100, y: 984 - PET_H });
  });
  test('saved too near the top (an older version allowed it): moved down so the menu fits', () => {
    expect(restorePetPos({ x: 2100, y: 0, displayId: 2 }, ds, 1, size)).toEqual({ x: 2100, y: TOP });
  });
  test('the default spot keeps the whole window inside the work area', () => {
    expect(windowRectFor(restorePetPos(null, ds, 1, size)).y).toBeGreaterThanOrEqual(0);
  });
  test('saved on a display that is gone: the default spot on the primary display', () => {
    expect(restorePetPos({ x: 2100, y: 300, displayId: 9 }, ds, 1, size)).toEqual(defaultPetPos(primary, size));
  });
  test('unknown primary id falls back to the first display', () => {
    expect(restorePetPos(null, ds, 77, size)).toEqual(defaultPetPos(primary, size));
  });
});

describe('windowRectFor (the fixed-size window around the pet box)', () => {
  test('reserves a menu width on both sides and the menu height above, the pet box at its bottom-center', () => {
    expect(windowRectFor({ x: 1000, y: 800 })).toEqual({
      x: 1000 - PET_MENU_W, y: 800 + PET_H - PET_WIN_H, width: PET_WIN_W, height: PET_WIN_H,
    });
  });
  test('the pet box sits PET_MENU_W in from the left and level with the bottom', () => {
    for (const p of [{ x: 0, y: 0 }, { x: 1572, y: 810 }, { x: -50, y: 3000 }]) {
      const r = windowRectFor(p);
      expect(r.x + PET_MENU_W).toBe(p.x);
      expect(r.y + r.height).toBe(p.y + PET_H);
      expect(r.x + r.width - PET_MENU_W - PET_W).toBe(p.x);
    }
  });
  test('the size never depends on the position (no resize, ever)', () => {
    const a = windowRectFor({ x: 10, y: 20 });
    const b = windowRectFor({ x: 1500, y: 900 });
    expect([a.width, a.height]).toEqual([b.width, b.height]);
  });
  test('at the default spot the window bottom is the work-area bottom, so the feet stay 6 px above it', () => {
    const r = windowRectFor(defaultPetPos(primary, size));
    expect(r.y + r.height).toBe(1040);
    expect(r.y + r.height - PET_FOOT_GAP).toBe(1040 - 6);
  });
});

describe('menuSide', () => {
  const X = 1920 - PET_W - 12; // default spot
  const pet = { x: X, y: 1040 - PET_H, width: PET_W, height: PET_H };
  test('pet on the right half: the menu opens to its left', () => {
    expect(menuSide(pet, primary)).toBe('left');
  });
  test('pet on the left half: the menu opens to its right', () => {
    expect(menuSide({ ...pet, x: 20 }, primary)).toBe('right');
  });
  test('measured against the pet\'s own display', () => {
    expect(menuSide({ ...pet, x: 1950 }, right)).toBe('right');
    expect(menuSide({ ...pet, x: 1920 + 1280 - PET_W }, right)).toBe('left');
  });
  test('the center exactly on the middle counts as the left half (menu to the right)', () => {
    expect(menuSide({ ...pet, x: 960 - PET_W / 2 }, primary)).toBe('right');
  });
});

describe('IPC payload parsers', () => {
  test('pet:drag accepts finite deltas up to 5000', () => {
    expect(parsePetDrag({ dx: 3, dy: -4 })).toEqual({ dx: 3, dy: -4 });
    expect(parsePetDrag({ dx: 5000, dy: -5000 })).toEqual({ dx: 5000, dy: -5000 });
  });
  test.each([
    [null], [5], ['x'], [{}], [{ dx: 1 }], [{ dx: NaN, dy: 0 }], [{ dx: Infinity, dy: 0 }],
    [{ dx: 5001, dy: 0 }], [{ dx: 0, dy: -5001 }], [{ dx: '1', dy: 0 }], [[1, 2]],
  ])('pet:drag rejects %j', (p) => expect(parsePetDrag(p)).toBeNull());

  test('pet:menu: open or closed (no size: the window never resizes for the menu)', () => {
    expect(parsePetMenu({ open: false })).toEqual({ open: false });
    expect(parsePetMenu({ open: true })).toEqual({ open: true });
    expect(parsePetMenu({ open: true, width: 210, height: 300 })).toEqual({ open: true }); // extra fields ignored
  });
  test.each([
    [null], [{}], [{ open: 'yes' }], [{ open: 1 }], ['open'], [[true]],
  ])('pet:menu rejects %j', (p) => expect(parsePetMenu(p)).toBeNull());
});
