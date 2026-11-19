import { describe, it, expect } from 'vitest';
import {
  applyLinkedChange, buildLinkPlan, applyTextToForm, formToRatings, cloneEntryToForm, applyRatingCategory,
  applyAutoLocations, ratingIdsOf, withoutGuessedLocations,
  isHereLocation, hasHereLocations, fillHereLocations,
} from './AddEditEntryModal';
import { msToDateInput } from '../../utils/dateUtils';
import { convertBetweenScales, roundToValidScore } from '../../utils/scaleUtils';
import { generateTextLines } from '../../utils/textModeUtils';
import { LINKABLE_FIELDS } from '../../utils/linkUtils';

describe('cloneEntryToForm', () => {
  const source = {
    uuid: 'u-1',
    restaurantName: "Zorba's",
    specifier: 'Gyro',
    location: 'Denver',
    ratingCategory: 'c-greek',
    score: 8,
    additionalInfo: 'extra tzatziki',
    dateRated: new Date(2025, 0, 2).getTime(),
    picture: 'drive-file-id',
    identicals: ['u-2'],
  };

  it('copies what you would rate again', () => {
    const form = cloneEntryToForm(source);
    expect(form).toMatchObject({
      restaurantName: "Zorba's",
      specifier: 'Gyro',
      location: 'Denver',
      additionalInfo: 'extra tzatziki',
      primaryRating: { ratingCategory: 'c-greek', score: '8' },
    });
  });

  it('is a fresh rating: dated today, without the old photo or identicals', () => {
    const form = cloneEntryToForm(source);
    expect(form.dateRated).toBe(msToDateInput(Date.now()));
    expect(form.picture).toBe('');
    expect(form.identicalsText).toBe('');
    expect(form.additionalRatings).toEqual([]);
  });
});

/**
 * Form shape: the primary rating lives on the root (plus primaryRating for
 * score/category); every other rating is an entry in additionalRatings with a
 * linkParentId pointing at whichever rating it was created from.
 */
function makeForm(additionalRatings) {
  return {
    restaurantName: 'Guess',
    specifier: '',
    location: '',
    dateRated: '2026-01-01',
    additionalInfo: '',
    picture: '',
    primaryRating: { ratingCategory: '', newCategoryName: null, score: '' },
    additionalRatings,
  };
}

function follower(id, linkParentId, overrides = {}) {
  return {
    id,
    groupId: String(id),
    isIdentical: false,
    linkParentId,
    linkedFields: [...LINKABLE_FIELDS],
    restaurantName: 'Guess',
    specifier: '',
    location: '',
    dateRated: '2026-01-01',
    additionalInfo: '',
    picture: '',
    score: '',
    ratingCategory: '',
    newCategoryName: null,
    ...overrides,
  };
}

describe('applyLinkedChange', () => {
  it('pushes a change on the first rating to its followers', () => {
    const form = makeForm([follower(1, 'primary'), follower(2, 'primary')]);
    const next = applyLinkedChange(form, 'primary', 'restaurantName', { restaurantName: 'Zorba' });
    expect(next.restaurantName).toBe('Zorba');
    expect(next.additionalRatings.map((r) => r.restaurantName)).toEqual(['Zorba', 'Zorba']);
  });

  it('follows the chain — a follower of a follower still updates', () => {
    const form = makeForm([follower(1, 'primary'), follower(2, 1)]);
    const next = applyLinkedChange(form, 'primary', 'location', { location: 'Denver' });
    expect(next.additionalRatings.map((r) => r.location)).toEqual(['Denver', 'Denver']);
  });

  it('editing a follower disconnects only that field, only for that rating', () => {
    const form = makeForm([follower(1, 'primary'), follower(2, 'primary')]);
    const next = applyLinkedChange(form, 1, 'restaurantName', { restaurantName: 'Mine' });

    expect(next.additionalRatings[0].linkedFields).not.toContain('restaurantName');
    expect(next.additionalRatings[0].linkedFields).toContain('location');
    expect(next.additionalRatings[1].linkedFields).toContain('restaurantName');
  });

  it('stops pushing to a follower that disconnected that field', () => {
    const form = makeForm([follower(1, 'primary'), follower(2, 'primary')]);
    const edited = applyLinkedChange(form, 1, 'restaurantName', { restaurantName: 'Mine' });
    const next = applyLinkedChange(edited, 'primary', 'restaurantName', { restaurantName: 'Zorba' });

    expect(next.additionalRatings[0].restaurantName).toBe('Mine');
    expect(next.additionalRatings[1].restaurantName).toBe('Zorba');
  });

  it('a disconnected follower keeps feeding its own followers', () => {
    const form = makeForm([follower(1, 'primary'), follower(2, 1)]);
    const next = applyLinkedChange(form, 1, 'restaurantName', { restaurantName: 'Mine' });
    expect(next.additionalRatings[1].restaurantName).toBe('Mine');
  });

  it('routes score and category onto the primary rating object', () => {
    const form = makeForm([follower(1, 'primary')]);
    const next = applyLinkedChange(form, 'primary', 'score', { score: '9' });
    expect(next.primaryRating.score).toBe('9');
    expect(next.additionalRatings[0].score).toBe('9');
  });

  it('carries paired values (date string + ms) together', () => {
    const form = makeForm([follower(1, 'primary')]);
    const next = applyLinkedChange(form, 'primary', 'dateRated', {
      dateRated: '2026-02-02',
      dateRatedMs: 1770000000000,
    });
    expect(next.additionalRatings[0].dateRated).toBe('2026-02-02');
    expect(next.additionalRatings[0].dateRatedMs).toBe(1770000000000);
  });

  it('leaves unlinked ratings alone', () => {
    const form = makeForm([follower(1, null, { linkedFields: [], restaurantName: 'Other' })]);
    const next = applyLinkedChange(form, 'primary', 'restaurantName', { restaurantName: 'Zorba' });
    expect(next.additionalRatings[0].restaurantName).toBe('Other');
  });
});

describe('buildLinkPlan', () => {
  it('emits one entry per linked field, keyed for the save', () => {
    const form = makeForm([follower(1, 'primary', { linkedFields: ['restaurantName', 'location'] })]);
    const keys = new Map([['primary', 'uuid:leader'], [1, 'new:0:0']]);
    const plan = buildLinkPlan(form, keys);

    expect(plan.links).toEqual([
      { parent: 'uuid:leader', child: 'new:0:0', field: 'restaurantName' },
      { parent: 'uuid:leader', child: 'new:0:0', field: 'location' },
    ]);
    expect(plan.keys).toEqual(['uuid:leader', 'new:0:0']);
  });

  it('emits no links for a fully disconnected follower but still scopes the write', () => {
    const form = makeForm([follower(1, 'primary', { linkedFields: [] })]);
    const keys = new Map([['primary', 'uuid:leader'], [1, 'uuid:follower']]);
    const plan = buildLinkPlan(form, keys);

    expect(plan.links).toEqual([]);
    expect(plan.keys).toEqual(['uuid:leader', 'uuid:follower']);
  });

  it('skips ratings whose parent has no key', () => {
    const form = makeForm([follower(1, 99)]);
    const plan = buildLinkPlan(form, new Map([['primary', 'uuid:leader'], [1, 'uuid:x']]));
    expect(plan.links).toEqual([]);
  });
});

describe('applyTextToForm', () => {
  const categories = [{ uuid: 'c-greek', restaurantName: 'greek', ratingCategory: '' }];

  function baselineFor(form) {
    return generateTextLines(formToRatings(form), categories);
  }

  /** A form whose primary rating is already filled in. */
  function filledForm(additionalRatings = []) {
    const form = makeForm(additionalRatings);
    return {
      ...form,
      location: 'Denver',
      specifier: 'Gyro',
      primaryRating: { ...form.primaryRating, score: '8' },
    };
  }

  it('edits the existing rating rather than creating a new one', () => {
    const form = makeForm([]);
    const lines = baselineFor(form);
    const edited = lines.map((l) => l.text).join('\n').replace('Guess', 'Zorba');

    const { form: next } = applyTextToForm(form, edited, categories, lines);
    expect(next.restaurantName).toBe('Zorba');
    expect(next.additionalRatings).toHaveLength(0);
  });

  it('drops the coordinates when the box names another location', () => {
    const form = { ...filledForm(), coordinates: '39.76000, -104.98000' };
    const lines = baselineFor(form);
    const edited = lines.map((l) => l.text).join(String.fromCharCode(10)).replace('Denver', 'Centennial');

    const { form: next } = applyTextToForm(form, edited, categories, lines);
    expect(next.location).toBe('Centennial');
    expect(next.coordinates).toBe('');
  });

  it('keeps the coordinates when the box leaves the location alone', () => {
    const form = { ...filledForm(), coordinates: '39.76000, -104.98000' };
    const lines = baselineFor(form);
    const edited = lines.map((l) => l.text).join(String.fromCharCode(10)).replace('Gyro', 'Souvlaki');

    const { form: next } = applyTextToForm(form, edited, categories, lines);
    expect(next).toMatchObject({ specifier: 'Souvlaki', location: 'Denver', coordinates: '39.76000, -104.98000' });
  });

  it('turns an added line into a new rating', () => {
    const form = filledForm();
    const lines = baselineFor(form);
    const withExtra = `${lines.map((l) => l.text).join('\n')}\nFries 5 salty`;

    const { form: next } = applyTextToForm(form, withExtra, categories, lines);
    expect(next.additionalRatings).toHaveLength(1);
    expect(next.additionalRatings[0]).toMatchObject({
      specifier: 'Fries',
      score: '5',
      additionalInfo: 'salty',
      linkParentId: null,
    });
  });

  it('leaves a rating alone when its line is deleted', () => {
    const form = makeForm([follower(1, null, { linkedFields: [], specifier: 'Fries', score: '5' })]);
    const lines = baselineFor(form);
    const withoutFries = lines
      .map((l) => l.text)
      .filter((t) => !t.includes('Fries'))
      .join('\n');

    const { form: next } = applyTextToForm(form, withoutFries, categories, lines);
    expect(next.additionalRatings).toHaveLength(1);
    expect(next.additionalRatings[0].specifier).toBe('Fries');
  });

  it('carries a linked field to followers, same as typing in the form', () => {
    const form = makeForm([follower(1, 'primary')]);
    const lines = baselineFor(form);
    const edited = lines.map((l) => l.text).join('\n').replace('Guess', 'Zorba');

    const { form: next } = applyTextToForm(form, edited, categories, lines);
    expect(next.restaurantName).toBe('Zorba');
    expect(next.additionalRatings[0].restaurantName).toBe('Zorba');
  });

  it('fills a blank primary rating instead of stranding it', () => {
    const form = makeForm([]);
    const lines = baselineFor(form);

    const { form: next } = applyTextToForm(form, 'Zorba\nDenver\nGyro 8 greek', categories, lines);
    expect(next).toMatchObject({ restaurantName: 'Zorba', location: 'Denver', specifier: 'Gyro' });
    expect(next.primaryRating.score).toBe('8');
    expect(next.additionalRatings).toHaveLength(0);
  });

  it('keeps a restaurant typed before any ratings', () => {
    const form = makeForm([]);
    const lines = baselineFor(form);

    const { form: next } = applyTextToForm(form, 'Zorba\nDenver', categories, lines);
    expect(next).toMatchObject({ restaurantName: 'Zorba', location: 'Denver' });
  });

  it('takes the date off a date line, for the rating above it and any new one', () => {
    const form = filledForm();
    const lines = baselineFor(form);
    // The existing rating keeps the 1/1 written under it; the new line below
    // that takes the date written under itself.
    const text = `${lines.map((l) => l.text).join('\n')}\nFries 5\n9/1/2025`;

    const { form: next } = applyTextToForm(form, text, categories, lines);
    expect(next.dateRated).toBe('2026-01-01');
    expect(next.additionalRatings[0]).toMatchObject({
      specifier: 'Fries',
      dateRated: '2025-09-01',
      dateRatedMs: new Date(2025, 8, 1).getTime(),
    });
  });

  it('re-dates every rating above a single date at the bottom', () => {
    const form = filledForm([follower(1, null, { linkedFields: [], specifier: 'Fries', score: '5' })]);
    const lines = baselineFor(form);
    const text = 'Guess\nDenver\nGyro 8\nFries 5\n9/1/2025';

    const { form: next } = applyTextToForm(form, text, categories, lines);
    expect(next.dateRated).toBe('2025-09-01');
    expect(next.dateRatedMs).toBe(new Date(2025, 8, 1).getTime());
    expect(next.additionalRatings[0].dateRated).toBe('2025-09-01');
  });

  it('leaves the date alone when the text names none', () => {
    const form = filledForm();
    const lines = baselineFor(form);
    const text = `${lines.map((l) => l.text).join('\n')}\nFries 5`;

    const { form: next } = applyTextToForm(form, text, categories, lines);
    expect(next.dateRated).toBe('2026-01-01');
    expect(next.additionalRatings[0].dateRated).toBe('2026-01-01');
  });

  it('does not invent a rating when a rating has no score yet', () => {
    // An unscored rating used to render a line with no number in it, which
    // read back as the block's location: it stole everyone else's location,
    // split the block, and the next render showed the restaurant twice.
    const form = {
      ...makeForm([follower(1, null, { linkedFields: [], specifier: 'Fries', score: '5' })]),
      specifier: 'Omelet',
      primaryRating: { ratingCategory: '', newCategoryName: null, score: '' },
    };
    const lines = baselineFor(form);
    const text = lines.map((l) => l.text).join('\n');
    expect(text).toBe('Guess\nOmelet ?\nFries 5\n1/1');

    const { form: next } = applyTextToForm(form, text, categories, lines);
    expect(next.additionalRatings).toHaveLength(1);
    expect(next.additionalRatings[0].location).toBe('');
    expect(next.additionalRatings[0].specifier).toBe('Fries');
    expect(baselineFor(next).map((l) => l.text)).toEqual(lines.map((l) => l.text));
  });

  it('re-committing untouched text never invents a rating, whatever shape it is in', () => {
    const shapes = { name: ["Zorba's", ''], loc: ['Denver', ''], food: ['Gyro', ''], score: ['8', ''], date: ['2026-01-01', '2026-09-01'] };
    const keys = Object.keys(shapes);
    const total = keys.reduce((n, k) => n * shapes[k].length, 1);

    for (let i = 0; i < total; i++) {
      let rest = i;
      const pick = {};
      for (const key of keys) {
        pick[key] = shapes[key][rest % shapes[key].length];
        rest = Math.floor(rest / shapes[key].length);
      }
      const form = {
        ...makeForm([follower(1, null, {
          linkedFields: [], restaurantName: pick.name, location: pick.loc,
          specifier: 'Fries', score: '5', dateRated: pick.date,
        })]),
        restaurantName: pick.name,
        location: pick.loc,
        specifier: pick.food,
        dateRated: pick.date,
        primaryRating: { ratingCategory: '', newCategoryName: null, score: pick.score },
      };
      const lines = baselineFor(form);
      const text = lines.map((l) => l.text).join('\n');
      const { form: next } = applyTextToForm(form, text, categories, lines);

      expect(next.additionalRatings).toHaveLength(1);
      expect(baselineFor(next).map((l) => l.text)).toEqual(lines.map((l) => l.text));
    }
  });

  it('reports unparseable lines without dropping the good ones', () => {
    const form = filledForm();
    const lines = baselineFor(form);
    const text = `${lines.map((l) => l.text).join('\n')}\nFries no score here`;

    const { errors } = applyTextToForm(form, text, categories, lines);
    expect(errors).toHaveLength(1);
  });
});

describe('applyRatingCategory (re-rating score guess)', () => {
  const cats = [
    { uuid: 'food', restaurantName: 'Food', ratingCategory: '', score: null },
    { uuid: 'main', restaurantName: 'Main', ratingCategory: 'food', score: '9' },
    { uuid: 'side', restaurantName: 'Side', ratingCategory: 'food', score: '4' },
  ];
  const map = new Map(cats.map((c) => [c.uuid, c]));
  const expected = String(roundToValidScore(convertBetweenScales('8', 'main', 'side', map)));

  function formWithRerating(overrides = {}) {
    const form = makeForm([follower(1, 'primary', {
      groupId: 'primary', isIdentical: true, score: '8', ratingCategory: 'main', ...overrides,
    })]);
    return { ...form, primaryRating: { ratingCategory: 'main', newCategoryName: null, score: '8' } };
  }

  it('converts the copied score onto the new category\'s scale', () => {
    expect(expected).not.toBe('8');
    const next = applyRatingCategory(formWithRerating(), 1, { ratingCategory: 'side', newCategoryName: null }, map);
    expect(next.additionalRatings[0]).toMatchObject({ ratingCategory: 'side', score: expected });
    expect(next.additionalRatings[0].linkedFields).not.toContain('score');
  });

  it('leaves a score you already typed yourself', () => {
    const form = formWithRerating({ score: '6', linkedFields: [] });
    const next = applyRatingCategory(form, 1, { ratingCategory: 'side', newCategoryName: null }, map);
    expect(next.additionalRatings[0].score).toBe('6');
  });

  it('only guesses for re-ratings, not separate ratings', () => {
    const form = formWithRerating({ isIdentical: false, groupId: '1' });
    const next = applyRatingCategory(form, 1, { ratingCategory: 'side', newCategoryName: null }, map);
    expect(next.additionalRatings[0].score).toBe('8');
  });

  it('does not guess for a brand-new category with no scale yet', () => {
    const next = applyRatingCategory(formWithRerating(), 1, { ratingCategory: '', newCategoryName: 'Snack' }, map);
    expect(next.additionalRatings[0].score).toBe('8');
  });
});

describe('text mode never fills in where you are', () => {
  const categories = [{ uuid: 'c-greek', restaurantName: 'greek', ratingCategory: '' }];
  const here = { location: 'Hampden, Denver', coordinates: '39.65432, -104.91234' };
  const suggestFor = () => here;

  /** What commitText does: apply the box, then mark every rating as written. */
  function commit(form, text, lastAuto = new Map()) {
    const lines = generateTextLines(formToRatings(withoutGuessedLocations(form, lastAuto)), categories);
    const { form: next } = applyTextToForm(form, text, categories, lines);
    return { form: next, dismissed: new Set(ratingIdsOf(next)) };
  }

  /** What the dialog does after: try to guess for everything new. */
  function guessAfter({ form, dismissed }, lastAuto = new Map()) {
    return applyAutoLocations(form, suggestFor, lastAuto, { dismissed }).form;
  }

  const locations = (form) => [form.location, ...form.additionalRatings.map((r) => r.location)];

  it('leaves a pasted block with no location line without a location', () => {
    const form = guessAfter(commit(makeForm([]), ['Zorbas', 'Gyro 8 greek'].join('\n')));
    expect(form.restaurantName).toBe('Zorbas');
    expect(form.location).toBe('');
    expect(form.coordinates || '').toBe('');
  });

  it('leaves every one of several pasted restaurants without a location', () => {
    const text = ['Zorbas', 'Gyro 8 greek', '', 'Izzio', 'Tart 9', '', 'In-N-Out', 'Fries 7'].join('\n');
    const form = guessAfter(commit(makeForm([]), text));
    expect(form.additionalRatings.length).toBeGreaterThanOrEqual(2);
    expect(locations(form).every((l) => l === '')).toBe(true);
  });

  it('keeps a location line that was written', () => {
    const text = ['Zorbas', 'Denver', 'Gyro 8 greek', '', 'Izzio', 'Tart 9'].join('\n');
    const form = guessAfter(commit(makeForm([]), text));
    expect(locations(form)).toEqual(['Denver', '']);
  });

  it('is the text-mode marking that stops the guess (without it, here would be filled in)', () => {
    const { form } = commit(makeForm([]), ['Zorbas', 'Gyro 8 greek'].join('\n'));
    expect(applyAutoLocations(form, suggestFor, new Map()).form.location).toBe('Hampden, Denver');
  });

  it("doesn't write a guessed location into the box", () => {
    const guessed = applyAutoLocations(makeForm([]), suggestFor, new Map());
    expect(guessed.form.location).toBe('Hampden, Denver');
    const shown = generateTextLines(formToRatings(withoutGuessedLocations(guessed.form, guessed.lastAuto)), categories)
      .map((l) => l.text).join('\n');
    expect(shown).not.toContain('Hampden');
  });

  it('drops a guess once the box is edited, but keeps a location you typed', () => {
    const guessed = applyAutoLocations(makeForm([]), suggestFor, new Map());
    const lines = generateTextLines(formToRatings(withoutGuessedLocations(guessed.form, guessed.lastAuto)), categories);
    const edited = lines.map((l) => l.text).join('\n').replace('Guess', 'Zorba');
    const { form } = applyTextToForm(guessed.form, edited, categories, lines);
    expect(form.location).toBe('');

    const typed = { ...makeForm([]), location: 'Hampden, Denver' };
    const shown = generateTextLines(formToRatings(withoutGuessedLocations(typed, new Map())), categories)
      .map((l) => l.text).join('\n');
    expect(shown).toContain('Hampden, Denver');
  });
});

describe('[here] in the Text tab', () => {
  const categories = [{ uuid: 'c-greek', restaurantName: 'greek', ratingCategory: '' }];
  const here = { location: 'Hampden, Denver', coordinates: '39.65432, -104.91234' };

  function fromText(text) {
    const lines = generateTextLines(formToRatings(makeForm([])), categories);
    return applyTextToForm(makeForm([]), text, categories, lines).form;
  }
  const locations = (form) => [form.location, ...form.additionalRatings.map((r) => r.location)];

  it('is read however it is cased or spaced, and only on its own', () => {
    expect(isHereLocation('[here]')).toBe(true);
    expect(isHereLocation('  [Here] ')).toBe(true);
    expect(isHereLocation('here')).toBe(false);
    expect(isHereLocation('[here] Denver')).toBe(false);
    expect(isHereLocation('')).toBe(false);
  });

  it('fills in where you are, with the coordinates', () => {
    const form = fillHereLocations(fromText(['Zorbas', '[here]', 'Gyro 8 greek'].join('\n')), here);
    expect(form.location).toBe('Hampden, Denver');
    expect(form.coordinates).toBe('39.65432, -104.91234');
    expect(hasHereLocations(form)).toBe(false);
  });

  it('fills in only the blocks that ask for it', () => {
    const text = ['Zorbas', 'Gyro 8 greek', '', 'Izzio', '[here]', 'Tart 9', '', 'In-N-Out', 'Aurora', 'Fries 7'].join('\n');
    const parsed = fromText(text);
    expect(hasHereLocations(parsed)).toBe(true);
    expect(locations(fillHereLocations(parsed, here))).toEqual(['', 'Hampden, Denver', 'Aurora']);
  });

  it('fills every rating under a [here] block', () => {
    const parsed = fromText(['Zorbas', '[here]', 'Gyro 8 greek', 'Fries 5'].join('\n'));
    expect(locations(fillHereLocations(parsed, here))).toEqual(['Hampden, Denver', 'Hampden, Denver']);
  });

  it('leaves no location, never the placeholder, when where you are is unknown', () => {
    const form = fillHereLocations(fromText(['Zorbas', '[here]', 'Gyro 8 greek'].join('\n')), null);
    expect(form.location).toBe('');
    expect(form.coordinates).toBe('');
    expect(hasHereLocations(form)).toBe(false);
  });

  it('carries to linked ratings as any location change does', () => {
    const form = { ...makeForm([follower(1, 'primary', { location: '[here]' })]), location: '[here]' };
    const next = fillHereLocations(form, here);
    expect(locations(next)).toEqual(['Hampden, Denver', 'Hampden, Denver']);
    expect(next.additionalRatings[0].linkParentId).toBe('primary');
  });

  it('leaves a form without [here] as it was', () => {
    const form = fromText(['Zorbas', 'Denver', 'Gyro 8 greek'].join('\n'));
    expect(hasHereLocations(form)).toBe(false);
    expect(fillHereLocations(form, here)).toBe(form);
  });
});
