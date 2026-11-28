import { describe, it, expect } from 'vitest';
import { tidyNoteDates, ensureTodayAtTop, prepareNotes, findNoteBlocks, removeNoteBlock } from './notesUtils';

const NOW = new Date(2026, 10, 28); // 11/28/2026
const TOMORROW = new Date(2026, 10, 29);
const categories = [
  { uuid: 'c-greek', restaurantName: 'greek', ratingCategory: '' },
];

describe('prepareNotes', () => {
  it('starts empty notes with today, a blank line either side', () => {
    expect(prepareNotes('', NOW)).toBe('\n11/28\n');
  });

  it('leaves today alone when it is already on top', () => {
    expect(prepareNotes('\n11/28\n', NOW)).toBe('\n11/28\n');
  });

  it('swaps a date with nothing above it for the new day', () => {
    expect(prepareNotes('\n11/28\n', TOMORROW)).toBe('\n11/29\n');
  });

  it('keeps a date that dates something, and puts the new day above it', () => {
    const notes = "\nZorba's\nGyro 8\n11/28\n\nold stuff";
    expect(prepareNotes(notes, TOMORROW)).toBe("\n11/29\n\nZorba's\nGyro 8\n11/28\n\nold stuff");
  });

  it('keeps notes that were there before dates were', () => {
    expect(prepareNotes('buy milk', NOW)).toBe('\n11/28\n\nbuy milk');
  });

  it("leaves today's date be when something's already written above it", () => {
    const notes = "Zorba's\nGyro 8\n11/28\n";
    expect(prepareNotes(notes, NOW)).toBe(notes);
  });
});

describe('tidyNoteDates', () => {
  it('drops every date with nothing above it back to the previous date', () => {
    const notes = "\n11/26\n\nZorba's\nGyro 8\n\n11/25\n\n11/24\n\nold";
    expect(tidyNoteDates(notes, NOW)).toBe("\nZorba's\nGyro 8\n\n11/25\n\nold");
  });

  it('keeps a date written under a rating', () => {
    const notes = "Zorba's\nGyro 8\n11/20\nFries 5\n\n11/21";
    expect(tidyNoteDates(notes, NOW)).toBe(notes);
  });

  it('pins a bare date from last year to its year once the year turns', () => {
    const notes = "Zorba's\nGyro 8\n12/30";
    expect(tidyNoteDates(notes, new Date(2027, 0, 2))).toBe("Zorba's\nGyro 8\n12/30/2026");
  });
});

describe('ensureTodayAtTop', () => {
  it('fixes the spacing around today on top', () => {
    expect(ensureTodayAtTop('11/28\nZorba', NOW)).toBe('\n11/28\n\nZorba');
  });
});

describe('findNoteBlocks', () => {
  it('marks a block complete when it has a name and scored ratings, and dates it', () => {
    const notes = "Zorba's\nDenver\nGyro 8 greek tender\n  Fries 5\n11/28\n\n11/27";
    const [block] = findNoteBlocks(notes, categories, NOW);
    expect(block).toMatchObject({ start: 0, end: 3, complete: true, restaurantName: "Zorba's", ratingCount: 2 });
    expect(block.text).toBe("Zorba's\nDenver\nGyro 8 greek tender\n  Fries 5\n11/28");
  });

  it('carries the nearest date below when the block has none', () => {
    const notes = "\n11/29\n\nZorba's\nGyro 8\n\nCafe\nLatte 7\n\n11/28";
    const blocks = findNoteBlocks(notes, categories, TOMORROW);
    expect(blocks.map((b) => b.text)).toEqual(["Zorba's\nGyro 8\n11/28", 'Cafe\nLatte 7\n11/28']);
    expect(blocks.every((b) => b.complete)).toBe(true);
  });

  it("isn't complete with an unscored rating, no ratings, or a line it can't read", () => {
    const notes = "Zorba's\nGyro ?\n\nCafe\nDenver\n\nDiner\nDenver\nPancakes\nEggs 6";
    const blocks = findNoteBlocks(notes, categories, NOW);
    expect(blocks.map((b) => b.complete)).toEqual([false, false, false]);
  });

  it('leaves a standalone date out of every block', () => {
    expect(findNoteBlocks('\n11/28\n', categories, NOW)).toEqual([]);
  });
});

describe('removeNoteBlock', () => {
  it("takes the block out and keeps today's date on top", () => {
    const notes = "Zorba's\nGyro 8\n11/28\n\n11/27";
    const [block] = findNoteBlocks(notes, categories, NOW);
    expect(removeNoteBlock(notes, block, NOW)).toBe('\n11/28\n');
  });

  it('drops a past date the block leaves with nothing above it', () => {
    const notes = "\n11/29\n\nZorba's\nGyro 8\n\n11/28\n\nCafe\nLatte 7\n\n11/27";
    const blocks = findNoteBlocks(notes, categories, TOMORROW);
    expect(removeNoteBlock(notes, blocks[0], TOMORROW)).toBe('\n11/29\n\nCafe\nLatte 7\n\n11/27');
  });

  it('finds the block by its text if it moved, and leaves the notes alone if it is gone', () => {
    const notes = "\n11/28\n\nZorba's\nGyro 8\n";
    const [block] = findNoteBlocks(notes, categories, NOW);
    expect(removeNoteBlock(`x\n${notes}`, block, NOW)).toBe('x\n\n11/28\n');
    expect(removeNoteBlock('nothing here', block, NOW)).toBe('nothing here');
  });
});
