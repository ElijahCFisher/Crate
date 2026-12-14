import { describe, it, expect, beforeEach } from 'vitest';
import {
  NOTES_CACHE_KEY, loadNotesCache, saveNotesCache, hasUnsyncedNotes, mergeNotes,
} from './notesCache';
import { clearLocalDataStorage, countUnsyncedChanges } from '../hooks/useData';

beforeEach(() => localStorage.clear());

describe("this device's copy of the notes", () => {
  it('is empty before anything has been kept', () => {
    expect(loadNotesCache()).toEqual({ text: '', base: null });
  });

  it('keeps what it was given', () => {
    saveNotesCache({ text: 'Zorbas\nGyro 8', base: 'Zorbas' });
    expect(loadNotesCache()).toEqual({ text: 'Zorbas\nGyro 8', base: 'Zorbas' });
  });

  it('shrugs off something unreadable', () => {
    localStorage.setItem(NOTES_CACHE_KEY, '{not json');
    expect(loadNotesCache()).toEqual({ text: '', base: null });
  });

  it('knows when Drive has not got it yet', () => {
    expect(hasUnsyncedNotes()).toBe(false);
    saveNotesCache({ text: 'Zorbas', base: null });
    expect(hasUnsyncedNotes()).toBe(true);
    saveNotesCache({ text: 'Zorbas', base: 'Zorbas' });
    expect(hasUnsyncedNotes()).toBe(false);
    saveNotesCache({ text: 'Zorbas\nGyro 8', base: 'Zorbas' });
    expect(hasUnsyncedNotes()).toBe(true);
  });

  it('counts toward what signing out would throw away, and goes with it', () => {
    saveNotesCache({ text: 'Zorbas', base: '' });
    expect(countUnsyncedChanges()).toBe(1);
    clearLocalDataStorage();
    expect(loadNotesCache()).toEqual({ text: '', base: null });
  });
});

describe('mergeNotes', () => {
  it("takes Drive's when nothing was written here", () => {
    expect(mergeNotes({ base: 'old', local: 'old', remote: 'new' })).toBe('new');
  });

  it('keeps what was written here when Drive has not changed', () => {
    expect(mergeNotes({ base: 'old', local: 'old\nmore', remote: 'old' })).toBe('old\nmore');
  });

  it("takes Drive's on a device that has never synced and has nothing", () => {
    expect(mergeNotes({ base: null, local: '', remote: 'Zorbas' })).toBe('Zorbas');
  });

  it('keeps what was written on a device that has never synced when Drive is empty', () => {
    expect(mergeNotes({ base: null, local: 'Zorbas', remote: '' })).toBe('Zorbas');
  });

  it('keeps both when both changed: this device as written, the other one added below', () => {
    const base = 'Zorbas\nGyro 8';
    const local = 'Izzio\nTart 9\n\nZorbas\nGyro 8';
    const remote = 'Zorbas\nGyro 8\n\nIn-N-Out\nFries 7';
    expect(mergeNotes({ base, local, remote })).toBe('Izzio\nTart 9\n\nZorbas\nGyro 8\n\nIn-N-Out\nFries 7');
  });

  it("doesn't bring back what this device deleted", () => {
    const base = 'Zorbas\nGyro 8\n\nIzzio\nTart 9';
    const local = 'Izzio\nTart 9\n\nPho\nPho 9';
    const remote = 'Zorbas\nGyro 8\n\nIzzio\nTart 9\n\nIn-N-Out\nFries 7';
    expect(mergeNotes({ base, local, remote })).toBe('Izzio\nTart 9\n\nPho\nPho 9\n\nIn-N-Out\nFries 7');
  });

  it('keeps this device as written when the other added nothing new', () => {
    expect(mergeNotes({ base: 'a', local: 'a\nb', remote: '' })).toBe('a\nb');
  });
});
