import { beforeEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '@study-buddy/core';
import { IPC } from '../src/shared/ipc';
import { PET_H, PET_W, PET_WIN_H, PET_WIN_W, type Rect } from '../src/shared/layout';
import { defaultPetPos, windowRectFor } from '../src/main/petPosition';

/**
 * The pet window's IPC handlers against a fake BrowserWindow and a fake screen (no Electron).
 * The bug: opening the menu moved and resized the window in one setBounds, and Windows painted a
 * frame at the new origin before the renderer re-laid out, so the pet jumped. Now the window is a
 * fixed size and the menu never touches its bounds.
 */

const h = vi.hoisted(() => ({
  on: new Map<string, (e: unknown, p?: unknown) => void>(),
  handle: new Map<string, (e: unknown, p?: unknown) => unknown>(),
  screenOn: new Map<string, () => void>(),
  win: null as unknown,
  options: null as null | (() => Record<string, unknown>),
  workAreas: [{ x: 0, y: 0, width: 1920, height: 1040 }] as Rect[],
}));

vi.mock('electron', () => ({
  ipcMain: {
    on: (c: string, f: (e: unknown, p?: unknown) => void) => { h.on.set(c, f); },
    handle: (c: string, f: (e: unknown, p?: unknown) => unknown) => { h.handle.set(c, f); },
  },
  screen: {
    getAllDisplays: () => h.workAreas.map((workArea, i) => ({ id: i + 1, workArea })),
    getPrimaryDisplay: () => ({ id: 1, workArea: h.workAreas[0] }),
    getDisplayMatching: (r: Rect) => {
      const cx = r.x + r.width / 2;
      const i = Math.max(0, h.workAreas.findIndex((w) => cx >= w.x && cx < w.x + w.width));
      return { id: i + 1, workArea: h.workAreas[i] };
    },
    on: (ev: string, f: () => void) => { h.screenOn.set(ev, f); },
  },
}));

vi.mock('../src/main/windows', () => ({
  defineWindow: (_name: string, spec: { options: () => Record<string, unknown> }) => { h.options = spec.options; },
  getWindow: () => h.win,
  showWindow: () => h.win,
}));

const { createPetWindow } = await import('../src/main/petWindow');

function fakeWin() {
  let focused = false;
  return {
    webContents: { id: 7, send: vi.fn(), on: vi.fn() },
    isDestroyed: () => false,
    isFocused: () => focused,
    setBounds: vi.fn(),
    setFocusable: vi.fn(),
    setIgnoreMouseEvents: vi.fn(),
    focus: vi.fn(() => { focused = true; }),
    blur: vi.fn(() => { focused = false; }),
    on: vi.fn(),
  };
}
type FakeWin = ReturnType<typeof fakeWin>;

const ev = { sender: { id: 7 }, senderFrame: { url: 'file:///app/renderer/pet.html' } };
const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const size = { width: PET_W, height: PET_H };

let win: FakeWin;
let settings: Settings;
let pet: ReturnType<typeof createPetWindow>;

function setup(pos: { x: number; y: number } | null) {
  h.on.clear(); h.handle.clear(); h.screenOn.clear();
  h.workAreas = [primary];
  settings = { ...DEFAULT_SETTINGS, pet: { ...DEFAULT_SETTINGS.pet, pos: pos && { ...pos, displayId: 1 } } };
  pet = createPetWindow({ getSettings: () => settings, saveSettings: (s) => { settings = s; }, log: () => {} });
  win = fakeWin();
  h.win = win;
  pet.show();
  // show() settles the new window once; start each test from a clean record.
  for (const f of [win.setBounds, win.setFocusable, win.setIgnoreMouseEvents, win.focus, win.blur, win.webContents.send]) f.mockClear();
}

const openMenu = () => h.handle.get(IPC.petMenu)!(ev, { open: true });
const closeMenu = () => h.handle.get(IPC.petMenu)!(ev, { open: false });

describe('the pet window is created at its fixed size', () => {
  beforeEach(() => setup(null));
  test('its bounds are the derived window rect around the default pet spot', () => {
    const o = h.options!();
    const rect = windowRectFor(defaultPetPos(primary, size));
    expect({ x: o.x, y: o.y, width: o.width, height: o.height }).toEqual(rect);
    expect(o.width).toBe(PET_WIN_W);
    expect(o.height).toBe(PET_WIN_H);
  });
  test('its bottom is the work-area bottom, so the pet\'s feet stay 6 px above the taskbar', () => {
    const o = h.options!() as unknown as Rect;
    expect(o.y + o.height).toBe(1040);
  });
  test('show() does not move the window (settling never sets bounds)', () => {
    setup(null);
    pet.show();
    expect(win.setBounds).not.toHaveBeenCalled();
  });
});

describe('opening and closing the menu never moves or resizes the window', () => {
  test('pet on the right half (default spot): the menu opens on the left, with no setBounds', () => {
    setup(null);
    expect(openMenu()).toEqual({ side: 'left' });
    expect(win.setBounds).not.toHaveBeenCalled();
    expect(win.setFocusable).toHaveBeenCalledWith(true);
    expect(win.focus).toHaveBeenCalled();
  });
  test('pet on the left half: the menu opens on the right, with no setBounds', () => {
    setup({ x: 20, y: 600 });
    expect(openMenu()).toEqual({ side: 'right' });
    expect(win.setBounds).not.toHaveBeenCalled();
  });
  test('a renderer that still sends a menu size is accepted, and still nothing moves', () => {
    setup(null);
    expect(h.handle.get(IPC.petMenu)!(ev, { open: true, width: 244, height: 900 })).toEqual({ side: 'left' });
    expect(win.setBounds).not.toHaveBeenCalled();
  });
  test('closing only blurs, drops focusability, restores click-through and resyncs the hover', () => {
    setup(null);
    openMenu();
    expect(closeMenu()).toBeNull();
    expect(win.setBounds).not.toHaveBeenCalled();
    expect(win.blur).toHaveBeenCalled();
    expect(win.setFocusable).toHaveBeenLastCalledWith(false);
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true, { forward: true });
    expect(win.webContents.send).toHaveBeenCalledWith(IPC.petResync);
  });
  test('a message from another window is ignored', () => {
    setup(null);
    expect(h.handle.get(IPC.petMenu)!({ ...ev, sender: { id: 99 } }, { open: true })).toBeNull();
    expect(win.setFocusable).not.toHaveBeenCalled();
  });
});

describe('the user moving the pet still moves the window (same size)', () => {
  test('a drag moves the window to the derived rect of the new pet spot', () => {
    setup({ x: 500, y: 600 });
    h.on.get(IPC.petDrag)!(ev, { dx: 30, dy: -40 });
    expect(win.setBounds).toHaveBeenCalledWith(windowRectFor({ x: 530, y: 560 }));
  });
  test('the pet box (not the window margins) is what gets clamped to the screen', () => {
    setup({ x: 10, y: 600 });
    h.on.get(IPC.petDrag)!(ev, { dx: -500, dy: 0 });
    expect(win.setBounds).toHaveBeenCalledWith(windowRectFor({ x: 0, y: 600 }));
  });
  test('no drag while the menu is open', () => {
    setup(null);
    openMenu();
    h.on.get(IPC.petDrag)!(ev, { dx: 30, dy: 0 });
    expect(win.setBounds).not.toHaveBeenCalled();
  });
  test('drag end saves the pet box spot (not the window origin)', () => {
    setup({ x: 500, y: 600 });
    h.on.get(IPC.petDrag)!(ev, { dx: 5, dy: 5 });
    h.on.get(IPC.petDragEnd)!(ev);
    expect(settings.pet.pos).toEqual({ x: 505, y: 605, displayId: 1 });
  });
  test('reset moves the window back to the default spot', () => {
    setup({ x: 500, y: 600 });
    pet.resetPosition();
    expect(win.setBounds).toHaveBeenCalledWith(windowRectFor(defaultPetPos(primary, size)));
    expect(settings.pet.pos).toBeNull();
  });
  test('a display change re-clamps and moves the window', () => {
    setup({ x: 1500, y: 600 });
    h.on.get(IPC.petDrag)!(ev, { dx: 0, dy: 0 }); // pos is now known
    win.setBounds.mockClear();
    h.workAreas = [{ x: 0, y: 0, width: 1280, height: 680 }];
    h.screenOn.get('display-metrics-changed')!();
    expect(win.setBounds).toHaveBeenCalledWith(windowRectFor({ x: 1280 - PET_W, y: 680 - PET_H }));
  });
  test('dragging up to the top stops where the whole window is still inside the work area', () => {
    setup({ x: 500, y: 600 });
    h.on.get(IPC.petDrag)!(ev, { dx: 0, dy: -600 });
    const r = win.setBounds.mock.calls.at(-1)![0] as Rect;
    expect(r.y).toBe(0);
    expect(r.height).toBe(PET_WIN_H);
  });
});

describe('a move while the menu is open closes the menu first (its side would be stale)', () => {
  const closedBeforeMove = () => {
    const unfocus = win.setFocusable.mock.calls.findIndex((c) => c[0] === false);
    expect(unfocus).toBeGreaterThanOrEqual(0);
    expect(win.setFocusable.mock.invocationCallOrder[unfocus]!).toBeLessThan(win.setBounds.mock.invocationCallOrder[0]!);
    expect(win.webContents.send).toHaveBeenCalledWith(IPC.petResync);
  };
  test('reset', () => {
    setup({ x: 20, y: 600 });
    expect(openMenu()).toEqual({ side: 'right' });
    pet.resetPosition();
    closedBeforeMove();
    expect(win.setBounds).toHaveBeenCalledWith(windowRectFor(defaultPetPos(primary, size)));
    expect(openMenu()).toEqual({ side: 'left' }); // reopened at the new spot: the new side
  });
  test('display change', () => {
    setup({ x: 1500, y: 600 });
    h.on.get(IPC.petDrag)!(ev, { dx: 0, dy: 0 });
    openMenu();
    win.setBounds.mockClear(); win.setFocusable.mockClear(); win.webContents.send.mockClear();
    h.workAreas = [{ x: 0, y: 0, width: 1280, height: 680 }];
    h.screenOn.get('display-metrics-changed')!();
    closedBeforeMove();
  });
});
