/**
 * Mounts the entry dialog with a location lookup that always knows where you
 * are, to check that ratings written in the Text tab never get it filled in —
 * one restaurant or several — while the form still does.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

const here = { location: 'Hampden, Denver', coordinates: '39.65432, -104.91234' };
// `known`: a phone, which knows where it is from the start. Off, it's a
// computer, which only finds out when asked (`locate`).
const device = vi.hoisted(() => ({ known: true, locate: null }));
vi.mock('../../hooks/useAutoLocation', async (importOriginal) => {
  const actual = await importOriginal();
  const request = () => {};
  return {
    ...actual,
    useAutoLocation: () => ({
      here: device.known ? here : null,
      ready: true,
      locate: device.locate,
      request,
      suggestFor: () => (device.known ? here : null),
      version: 0,
    }),
  };
});
vi.mock('../../services/geoService', () => ({
  getDevicePosition: () => Promise.reject(new Error('no geolocation in tests')),
  reverseGeocode: () => Promise.resolve(null),
  searchPlacesNear: () => Promise.resolve([]),
}));

const { default: AddEditEntryModal } = await import('./AddEditEntryModal');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const categories = [{ uuid: 'c-food', entryType: 'category', restaurantName: 'Food', ratingCategory: '' }];

/** Past the dialog's 700 ms pause before it guesses. */
const settle = () => act(() => new Promise((r) => setTimeout(r, 800)));

let cleanup = () => {};
beforeEach(() => { device.known = true; device.locate = vi.fn(async () => here); });
afterEach(() => { cleanup(); cleanup = () => {}; });

async function render(props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(AddEditEntryModal, {
      open: true, entry: null, categories, foodEntries: [],
      onSave: () => {}, onAddCategory: () => {}, onClose: () => {},
      showAdvancedByDefault: true,
      ...props,
    }));
  });
  cleanup = () => { act(() => root.unmount()); container.remove(); };
}

const tab = (name) => [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name);
const locationInputs = () => [...document.querySelectorAll('input[placeholder="e.g. Denver"]')];
const textBox = () => document.querySelector('textarea:not([aria-hidden])');

async function writeInTextTab(text) {
  await act(async () => { tab('Text').click(); });
  const box = textBox();
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
  await act(async () => { tab('Form').click(); });
  await settle();
}

describe('locations and the Text tab', () => {
  it('the form on its own does fill in where you are', async () => {
    await render();
    await settle();
    expect(locationInputs()[0].value).toBe('Hampden, Denver');
  });

  it("doesn't put that guess into the text box", async () => {
    await render();
    const restaurant = document.querySelector('input[role="combobox"]');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      setValue.call(restaurant, 'Zorbas');
      restaurant.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
    expect(locationInputs()[0].value).toBe('Hampden, Denver');
    await act(async () => { tab('Text').click(); });
    expect(textBox().value).toContain('Zorbas');
    expect(textBox().value).not.toContain('Hampden');
  });

  it('leaves a pasted restaurant with no location line without one', async () => {
    await render();
    await settle();
    await writeInTextTab(['Zorbas', 'Gyro 8'].join('\n'));
    expect(locationInputs().map((i) => i.value)).toEqual(['']);
  });

  it('leaves several pasted restaurants without one', async () => {
    await render();
    await writeInTextTab(['Zorbas', 'Gyro 8', '', 'Izzio', 'Tart 9', '', 'In-N-Out', 'Fries 7'].join('\n'));
    const values = locationInputs().map((i) => i.value);
    expect(values.length).toBeGreaterThanOrEqual(3);
    expect(values.every((v) => v === '')).toBe(true);
  });

  it('keeps the location lines that were written', async () => {
    await render();
    await writeInTextTab(['Zorbas', 'Denver', 'Gyro 8', '', 'Izzio', 'Tart 9'].join('\n'));
    expect(locationInputs().map((i) => i.value)).toEqual(['Denver', '']);
  });
});

describe('[here] as a location line', () => {
  it('fills in where you are for that block only', async () => {
    await render();
    await writeInTextTab(['Zorbas', '[here]', 'Gyro 8', '', 'Izzio', 'Tart 9', '', 'In-N-Out', 'Aurora', 'Fries 7'].join('\n'));
    expect(locationInputs().map((i) => i.value)).toEqual(['Hampden, Denver', '', 'Aurora']);
    expect(document.body.textContent).toContain('39.65432, -104.91234');
  });

  it('finds where you are when the device has not been asked yet', async () => {
    device.known = false;
    await render();
    await writeInTextTab(['Zorbas', '[here]', 'Gyro 8'].join('\n'));
    expect(device.locate).toHaveBeenCalled();
    expect(locationInputs().map((i) => i.value)).toEqual(['Hampden, Denver']);
  });

  it('saves where you are, waiting for it if need be', async () => {
    device.known = false;
    let found;
    device.locate = vi.fn(() => new Promise((r) => { found = r; }));
    const onSave = vi.fn();
    await render({ onSave });
    await act(async () => { tab('Text').click(); });
    const box = textBox();
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => {
      setValue.call(box, ['Zorbas', '[here]', 'Gyro 8'].join('\n'));
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { document.querySelector('form').requestSubmit(); });
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => { found(here); });
    expect(onSave).toHaveBeenCalledTimes(1);
    const [saved] = onSave.mock.calls[0][0];
    expect(saved.location).toBe('Hampden, Denver');
    expect(saved.coordinates).toBe('39.65432, -104.91234');
  });

  it("never saves the placeholder when where you are can't be found", async () => {
    device.known = false;
    device.locate = vi.fn(async () => null);
    await render();
    await writeInTextTab(['Zorbas', '[here]', 'Gyro 8'].join('\n'));
    expect(locationInputs().map((i) => i.value)).toEqual(['']);
    expect(document.body.textContent).toContain("Couldn't tell where you are");
  });
});

describe('ratings handed over from Notes', () => {
  it("opens on the Text tab with them and saves them together", async () => {
    const onSaveGroups = vi.fn();
    await render({ onSaveGroups, prefillText: ['Zorbas', 'Denver', 'Gyro 8', 'Fries 5 salty', '11/20/2026'].join('\n') });
    expect(tab('Text').getAttribute('aria-selected')).toBe('true');
    expect(textBox().value).toContain('Gyro 8');
    await act(async () => { document.querySelector('form').requestSubmit(); });
    expect(onSaveGroups).toHaveBeenCalledTimes(1);
    const [groups] = onSaveGroups.mock.calls[0];
    const saved = groups.flat();
    expect(saved.map((e) => e.specifier)).toEqual(['Gyro', 'Fries']);
    expect(saved.every((e) => e.restaurantName === 'Zorbas' && e.location === 'Denver')).toBe(true);
    expect(new Date(saved[0].dateRated).getDate()).toBe(20);
  });
});
