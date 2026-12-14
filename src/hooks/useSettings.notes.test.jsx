/**
 * Notes open with this device's copy while Drive loads, take what's typed
 * meanwhile, and keep it once Drive's copy is in.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { saveNotesCache, loadNotesCache } from '../utils/notesCache';

const drive = vi.hoisted(() => ({ settings: null, release: null, writes: [] }));
vi.mock('../services/settingsService', () => ({
  getOrCreateSettingsFile: async () => 'settings-file',
  // Held until the test lets Drive answer.
  readSettings: () => new Promise((resolve) => { drive.release = () => resolve(drive.settings); }),
  writeSettings: vi.fn(async (_id, settings) => { drive.writes.push(settings); }),
}));

const { useSettings } = await import('./useSettings');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let hook;
let root;
let container;

function Probe({ folderId }) {
  hook = useSettings(folderId);
  return null;
}

async function mount(folderId = 'folder') {
  container = document.createElement('div');
  root = createRoot(container);
  await act(async () => { root.render(<Probe folderId={folderId} />); });
}

const driveAnswers = () => act(async () => { drive.release(); });
const type = (text) => act(() => { hook.updateNotes(text); });

beforeEach(() => {
  localStorage.clear();
  drive.settings = { notes: '' };
  drive.release = null;
  drive.writes = [];
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe('notes while Drive loads', () => {
  it("open with this device's copy, not empty", async () => {
    saveNotesCache({ text: 'Zorbas\nGyro 8', base: 'Zorbas\nGyro 8' });
    await mount();
    expect(hook.loaded).toBe(false);
    expect(hook.notes).toBe('Zorbas\nGyro 8');
  });

  it("open with this device's copy before there's a folder too", async () => {
    saveNotesCache({ text: 'Zorbas', base: 'Zorbas' });
    await mount(null);
    expect(hook.notes).toBe('Zorbas');
  });

  it("take Drive's once it's in when nothing was typed", async () => {
    saveNotesCache({ text: 'old', base: 'old' });
    drive.settings = { notes: 'from the other phone' };
    await mount();
    await driveAnswers();
    expect(hook.loaded).toBe(true);
    expect(hook.notes).toBe('from the other phone');
    expect(loadNotesCache()).toEqual({ text: 'from the other phone', base: 'from the other phone' });
    expect(drive.writes).toEqual([]);
  });

  it('keep what was typed meanwhile, and send it to Drive', async () => {
    saveNotesCache({ text: 'Zorbas', base: 'Zorbas' });
    drive.settings = { notes: 'Zorbas' };
    await mount();
    await type('Izzio\nTart 9\n\nZorbas');
    expect(loadNotesCache().text).toBe('Izzio\nTart 9\n\nZorbas');

    await driveAnswers();
    expect(hook.notes).toBe('Izzio\nTart 9\n\nZorbas');
    expect(drive.writes.at(-1).notes).toBe('Izzio\nTart 9\n\nZorbas');
    await act(async () => {});
    expect(loadNotesCache()).toEqual({ text: 'Izzio\nTart 9\n\nZorbas', base: 'Izzio\nTart 9\n\nZorbas' });
  });

  it('keep both when another device changed them too', async () => {
    saveNotesCache({ text: 'Zorbas', base: 'Zorbas' });
    drive.settings = { notes: 'Zorbas\n\nIn-N-Out\nFries 7' };
    await mount();
    await type('Izzio\nTart 9\n\nZorbas');
    await driveAnswers();
    expect(hook.notes).toBe('Izzio\nTart 9\n\nZorbas\n\nIn-N-Out\nFries 7');
    expect(drive.writes.at(-1).notes).toBe(hook.notes);
  });

  it('are kept on the device as they are typed after loading, and written once typing pauses', async () => {
    await mount();
    await driveAnswers();
    vi.useFakeTimers();
    await type('Pho\nPho 9');
    expect(loadNotesCache()).toEqual({ text: 'Pho\nPho 9', base: '' });
    expect(drive.writes).toEqual([]);
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(drive.writes.at(-1).notes).toBe('Pho\nPho 9');
    vi.useRealTimers();
    await act(async () => {});
    expect(loadNotesCache()).toEqual({ text: 'Pho\nPho 9', base: 'Pho\nPho 9' });
  });
});
