import { describe, it, expect, afterEach, vi } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import NotesPanel from './NotesPanel';
import { todayLine } from '../../utils/notesUtils';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let cleanup = () => {};
afterEach(() => { cleanup(); cleanup = () => {}; });

async function render(props) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(React.createElement(NotesPanel, { onChange: () => {}, ...props })); });
  cleanup = () => { act(() => root.unmount()); container.remove(); };
  return container;
}

describe('NotesPanel', () => {
  it("puts today's date on top once the notes are loaded, not before", async () => {
    const onChange = vi.fn();
    await render({ notes: 'buy milk', loaded: false, onChange });
    expect(onChange).not.toHaveBeenCalled();
    cleanup();
    await render({ notes: 'buy milk', loaded: true, onChange });
    expect(onChange).toHaveBeenCalledWith(`\n${todayLine()}\n\nbuy milk`);
  });

  it('offers to add a finished restaurant, and only that one', async () => {
    const onMakeEntries = vi.fn();
    // Written above today's date, which is what dates it.
    const notes = `\nZorbas\nDenver\nGyro 8\nFries 5\n\nCafe\nLatte ?\n${todayLine()}\n`;
    const container = await render({ notes, loaded: true, onMakeEntries });
    const buttons = [...container.querySelectorAll('button[aria-label^="Add "]')];
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Add 2 ratings at Zorbas']);
    expect(container.querySelectorAll('[data-block]')).toHaveLength(1);
    await act(async () => { buttons[0].click(); });
    expect(onMakeEntries).toHaveBeenCalledTimes(1);
    expect(onMakeEntries.mock.calls[0][0].text).toBe(`Zorbas\nDenver\nGyro 8\nFries 5\n${todayLine()}`);
  });
});
