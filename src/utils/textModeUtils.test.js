import { describe, it, expect } from 'vitest';
import {
  buildCategoryIndex,
  resolveCategoryPhrase,
  resolveCategoryMatches,
  parseDateLine,
  parseText,
  generateText,
  generateTextLines,
  alignLines,
  categoryLabel,
} from './textModeUtils';

describe('categoryLabel', () => {
  const cats = [
    { uuid: 'food', restaurantName: 'food', ratingCategory: '' },
    { uuid: 'sandwich', restaurantName: 'sandwich', ratingCategory: 'food' },
    { uuid: 'wings', restaurantName: 'Wings', ratingCategory: 'food' },
    { uuid: 'sandwich-chicken', restaurantName: 'chicken', ratingCategory: 'sandwich' },
    { uuid: 'wings-chicken', restaurantName: 'Chicken', ratingCategory: 'wings' },
    { uuid: 'a', restaurantName: 'a', ratingCategory: 'food' },
    { uuid: 'b', restaurantName: 'b', ratingCategory: 'food' },
    { uuid: 'a-x', restaurantName: 'x', ratingCategory: 'a' },
    { uuid: 'a-x-y', restaurantName: 'y', ratingCategory: 'a-x' },
    { uuid: 'b-x', restaurantName: 'x', ratingCategory: 'b' },
    { uuid: 'b-x-y', restaurantName: 'y', ratingCategory: 'b-x' },
  ];
  const idx = buildCategoryIndex(cats);

  it('leaves a unique name alone', () => {
    expect(categoryLabel('sandwich', idx)).toBe('sandwich');
  });

  it('puts the parent in front of a shared name, whatever its case', () => {
    expect(categoryLabel('sandwich-chicken', idx)).toBe('sandwich/chicken');
    expect(categoryLabel('wings-chicken', idx)).toBe('Wings/Chicken');
  });

  it('goes up further when the parents share a name too', () => {
    expect(categoryLabel('a-x-y', idx)).toBe('a/x/y');
    expect(categoryLabel('b-x', idx)).toBe('b/x');
  });

  it('returns nothing for an unknown category', () => {
    expect(categoryLabel('nope', idx)).toBe('');
  });
});

// "sandwich" > "chicken", plus a couple of flat ones.
const categories = [
  { uuid: 'c-sandwich', restaurantName: 'sandwich', ratingCategory: '' },
  { uuid: 'c-chicken', restaurantName: 'chicken', ratingCategory: 'c-sandwich' },
  { uuid: 'c-greek', restaurantName: 'greek', ratingCategory: '' },
  { uuid: 'c-ice-cream', restaurantName: 'ice cream', ratingCategory: '' },
];

const index = buildCategoryIndex(categories);

describe('resolveCategoryPhrase', () => {
  it('matches an exact name', () => {
    expect(resolveCategoryPhrase('greek', index)).toBe('c-greek');
  });

  it('matches case- and space-insensitively', () => {
    expect(resolveCategoryPhrase('  GREEK ', index)).toBe('c-greek');
  });

  it('matches a multi-word category name', () => {
    expect(resolveCategoryPhrase('ice cream', index)).toBe('c-ice-cream');
  });

  it('falls back to "chicken within sandwich" for "chicken sandwich"', () => {
    expect(resolveCategoryPhrase('chicken sandwich', index)).toBe('c-chicken');
  });

  it('never invents a category', () => {
    expect(resolveCategoryPhrase('elk tartare', index)).toBeNull();
    expect(resolveCategoryPhrase('', index)).toBeNull();
  });

  it('does not match a nesting that does not exist', () => {
    expect(resolveCategoryPhrase('greek sandwich', index)).toBeNull();
  });
});

describe('parseText', () => {
  it('reads restaurant, location and a rating line', () => {
    const { ratings, errors } = parseText("Zorba's\nDenver\nGyro 8 greek really tender", categories);
    expect(errors).toEqual([]);
    expect(ratings).toHaveLength(1);
    expect(ratings[0]).toMatchObject({
      restaurantName: "Zorba's",
      location: 'Denver',
      specifier: 'Gyro',
      score: '8',
      ratingCategory: 'c-greek',
      additionalInfo: 'really tender',
    });
  });

  it('treats line 2 as a rating when it has a score, leaving location blank', () => {
    const { ratings } = parseText("Zorba's\nGyro 8", categories);
    expect(ratings[0]).toMatchObject({ location: '', specifier: 'Gyro', score: '8' });
  });

  it('leaves category blank and keeps the words as notes when nothing matches', () => {
    const { ratings } = parseText("Zorba's\nDenver\nGyro 8 was pretty dry", categories);
    expect(ratings[0].ratingCategory).toBe('');
    expect(ratings[0].additionalInfo).toBe('was pretty dry');
  });

  it('prefixes an indented line with "From <the food above>"', () => {
    const text = "Zorba's\nDenver\nCombo platter 7\n  Fries 5 too salty";
    const { ratings } = parseText(text, categories);
    expect(ratings[1]).toMatchObject({
      specifier: 'Fries',
      score: '5',
      additionalInfo: 'From Combo platter too salty',
    });
  });

  it('accepts a tab as the indent and works with no notes of its own', () => {
    const { ratings } = parseText("Zorba's\nDenver\nCombo 7\n\tFries 5", categories);
    expect(ratings[1].additionalInfo).toBe('From Combo');
  });

  it('keeps pointing at the most recent un-indented food', () => {
    const text = "Z\nDenver\nPlatter 7\n  Fries 5\nGyro 9\n  Sauce 6";
    const { ratings } = parseText(text, categories);
    expect(ratings[1].additionalInfo).toBe('From Platter');
    expect(ratings[3].additionalInfo).toBe('From Gyro');
  });

  it('starts a new restaurant after a blank line', () => {
    const text = "Zorba's\nDenver\nGyro 8\n\nPho Place\nAurora\nPho 9";
    const { ratings } = parseText(text, categories);
    expect(ratings).toHaveLength(2);
    expect(ratings[1]).toMatchObject({ restaurantName: 'Pho Place', location: 'Aurora', specifier: 'Pho' });
  });

  it('reports a line with no score instead of guessing', () => {
    const { ratings, errors } = parseText("Zorba's\nDenver\nGyro was good", categories);
    expect(ratings).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0].lineNumber).toBe(3);
  });

  it('ignores numbers above 10 when looking for the score', () => {
    const { ratings } = parseText("Zorba's\nSuite 200\nGyro 8", categories);
    expect(ratings[0]).toMatchObject({ location: 'Suite 200', score: '8' });
  });

  it('handles decimal scores', () => {
    const { ratings } = parseText("Z\nDenver\nGyro 7.5", categories);
    expect(ratings[0].score).toBe('7.5');
  });

  it('resolves a nested category written as two words', () => {
    const { ratings } = parseText('Deli\nDenver\nSpicy Deluxe 8 chicken sandwich so good', categories);
    expect(ratings[0]).toMatchObject({
      specifier: 'Spicy Deluxe',
      ratingCategory: 'c-chicken',
      additionalInfo: 'so good',
    });
  });

  it('returns nothing for empty input', () => {
    expect(parseText('', categories).ratings).toEqual([]);
    expect(parseText(null, categories).ratings).toEqual([]);
  });
});

describe('generateText', () => {
  const ratings = [
    { id: 'a', restaurantName: "Zorba's", location: 'Denver', specifier: 'Gyro', score: '8', ratingCategory: 'c-greek', additionalInfo: 'tender' },
    { id: 'b', restaurantName: "Zorba's", location: 'Denver', specifier: 'Fries', score: '5', ratingCategory: '', additionalInfo: 'From Gyro salty' },
    { id: 'c', restaurantName: 'Pho Place', location: '', specifier: 'Pho', score: '9', ratingCategory: '', additionalInfo: '' },
  ];

  it('renders blocks, indentation and a blank line between restaurants', () => {
    expect(generateText(ratings, categories)).toBe(
      "Zorba's\nDenver\nGyro 8 greek tender\n  Fries 5 salty\n\nPho Place\nPho 9"
    );
  });

  it('tags each line with the rating it came from', () => {
    const lines = generateTextLines(ratings, categories);
    expect(lines.map((l) => l.id)).toEqual([null, null, 'a', 'b', null, null, 'c']);
  });

  it('round-trips back to the same values', () => {
    const { ratings: reparsed } = parseText(generateText(ratings, categories), categories);
    expect(reparsed.map((r) => ({
      restaurantName: r.restaurantName,
      location: r.location,
      specifier: r.specifier,
      score: r.score,
      ratingCategory: r.ratingCategory,
      additionalInfo: r.additionalInfo,
    }))).toEqual(ratings.map(({ id, ...rest }) => rest));
  });

  it('omits fields that are empty', () => {
    const bare = [{ id: 'x', restaurantName: 'R', location: '', specifier: 'Thing', score: '6', ratingCategory: '', additionalInfo: '' }];
    expect(generateText(bare, categories)).toBe('R\nThing 6');
  });
});

describe('alignLines', () => {
  it('keeps untouched lines pointing at themselves', () => {
    expect(alignLines(['a', 'b', 'c'], ['a', 'b', 'c'])).toEqual([0, 1, 2]);
  });

  it('maps a line edited in place back to its original', () => {
    expect(alignLines(['a', 'b', 'c'], ['a', 'b EDITED', 'c'])).toEqual([0, 1, 2]);
  });

  it('marks an inserted line as new without shifting its neighbours', () => {
    expect(alignLines(['a', 'b'], ['a', 'NEW', 'b'])).toEqual([0, -1, 1]);
  });

  it('marks appended lines as new', () => {
    expect(alignLines(['a'], ['a', 'b', 'c'])).toEqual([0, -1, -1]);
  });

  it('does not misattribute when a line is removed', () => {
    expect(alignLines(['a', 'b', 'c'], ['a', 'c'])).toEqual([0, 2]);
  });

  it('handles an empty baseline', () => {
    expect(alignLines([], ['a', 'b'])).toEqual([-1, -1]);
  });
});

// "egg" lives in two places, which is the whole reason paths exist.
const shared = [
  { uuid: 'c-breakfast', restaurantName: 'breakfast', ratingCategory: '' },
  { uuid: 'c-breakfast-egg', restaurantName: 'egg', ratingCategory: 'c-breakfast' },
  { uuid: 'c-side', restaurantName: 'side', ratingCategory: '' },
  { uuid: 'c-side-egg', restaurantName: 'egg', ratingCategory: 'c-side' },
  { uuid: 'c-greek', restaurantName: 'greek', ratingCategory: '' },
];
const sharedIndex = buildCategoryIndex(shared);

describe('category paths', () => {
  it('picks the subcategory named by the path', () => {
    expect(resolveCategoryPhrase('breakfast > egg', sharedIndex)).toBe('c-breakfast-egg');
    expect(resolveCategoryPhrase('side > egg', sharedIndex)).toBe('c-side-egg');
  });

  it('accepts -> and / and no spaces at all', () => {
    expect(resolveCategoryPhrase('side -> egg', sharedIndex)).toBe('c-side-egg');
    expect(resolveCategoryPhrase('side/egg', sharedIndex)).toBe('c-side-egg');
    expect(resolveCategoryPhrase('side>egg', sharedIndex)).toBe('c-side-egg');
  });

  it('skips levels — a path names ancestors, not just parents', () => {
    const deep = buildCategoryIndex([
      { uuid: 'c-food', restaurantName: 'food', ratingCategory: '' },
      { uuid: 'c-breakfast', restaurantName: 'breakfast', ratingCategory: 'c-food' },
      { uuid: 'c-egg', restaurantName: 'egg', ratingCategory: 'c-breakfast' },
    ]);
    expect(resolveCategoryPhrase('food > egg', deep)).toBe('c-egg');
    expect(resolveCategoryPhrase('food > breakfast > egg', deep)).toBe('c-egg');
    expect(resolveCategoryPhrase('egg > breakfast', deep)).toBeNull();
  });

  // The same leaf name sitting BOTH directly under a parent and deeper under it:
  // "main > chicken" and "main > sandwich > chicken". Both have "main" above
  // them, so a path that only checks ancestry cannot tell them apart.
  const nested = [
    { uuid: 'c-main', restaurantName: 'main', ratingCategory: '' },
    { uuid: 'c-sandwich2', restaurantName: 'sandwich', ratingCategory: 'c-main' },
    { uuid: 'c-main-chicken', restaurantName: 'chicken', ratingCategory: 'c-main' },
    { uuid: 'c-sandwich-chicken', restaurantName: 'chicken', ratingCategory: 'c-sandwich2' },
  ];
  const nestedIndex = buildCategoryIndex(nested);

  it('prefers the real parent chain over a name merely somewhere above', () => {
    expect(resolveCategoryMatches('main/chicken', nestedIndex)).toEqual(['c-main-chicken']);
    expect(resolveCategoryMatches('sandwich/chicken', nestedIndex)).toEqual(['c-sandwich-chicken']);
    expect(resolveCategoryMatches('main > sandwich > chicken', nestedIndex))
      .toEqual(['c-sandwich-chicken']);
  });

  it('resolves a full path on a rating line without warning', () => {
    const { ratings, warnings } = parseText(
      'Diner\nDenver\nChicken nugget 8 main/chicken Left overs (reheated via air fryer)',
      nested,
    );
    expect(warnings).toEqual([]);
    expect(ratings[0]).toMatchObject({
      specifier: 'Chicken nugget',
      ratingCategory: 'c-main-chicken',
      additionalInfo: 'Left overs (reheated via air fryer)',
    });
  });

  it('reports every category a bare name could mean', () => {
    expect(resolveCategoryMatches('egg', sharedIndex)).toEqual(['c-breakfast-egg', 'c-side-egg']);
    expect(resolveCategoryMatches('greek', sharedIndex)).toEqual(['c-greek']);
  });

  it('reads a path on a rating line and keeps the rest as notes', () => {
    const { ratings, warnings } = parseText('Diner\nDenver\nOmelet 8 breakfast > egg fluffy', shared);
    expect(warnings).toEqual([]);
    expect(ratings[0]).toMatchObject({
      specifier: 'Omelet',
      ratingCategory: 'c-breakfast-egg',
      additionalInfo: 'fluffy',
    });
  });

  it('warns instead of silently picking when a bare name is ambiguous', () => {
    const { ratings, warnings } = parseText('Diner\nDenver\nOmelet 8 egg fluffy', shared);
    expect(ratings[0].ratingCategory).toBe('c-breakfast-egg');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].lineNumber).toBe(3);
    expect(warnings[0].message).toContain('breakfast > egg');
    expect(warnings[0].message).toContain('side > egg');
  });

  it('warns when a path was clearly meant but matches nothing', () => {
    const { ratings, warnings } = parseText('Diner\nDenver\nOmelet 8 lunch > egg', shared);
    expect(ratings[0].ratingCategory).toBe('');
    expect(ratings[0].additionalInfo).toBe('lunch > egg');
    expect(warnings[0].message).toContain('No category matches');
  });

  it('writes an ambiguous category back as a path, and a unique one as its name', () => {
    const ratings = [
      { id: 'a', restaurantName: 'Diner', specifier: 'Omelet', score: '8', ratingCategory: 'c-side-egg', additionalInfo: '' },
      { id: 'b', restaurantName: 'Diner', specifier: 'Gyro', score: '7', ratingCategory: 'c-greek', additionalInfo: '' },
    ];
    expect(generateText(ratings, shared)).toBe('Diner\nOmelet 8 side > egg\nGyro 7 greek');
  });

  it('reads a bare name as the category fewest steps in', () => {
    // "main > chicken" and "main > sandwich > chicken" both exist; plain
    // "chicken" is the broader one.
    expect(resolveCategoryMatches('chicken', nestedIndex)).toEqual(['c-main-chicken', 'c-sandwich-chicken']);
    const { ratings, warnings } = parseText('Diner\nDenver\nWings 6 chicken', nested);
    expect(ratings[0].ratingCategory).toBe('c-main-chicken');
    expect(warnings[0].message).toContain('used main > chicken');
    expect(warnings[0].message).toContain('to pick another');
  });

  it('round-trips the path it wrote', () => {
    const ratings = [
      { id: 'a', restaurantName: 'Diner', specifier: 'Omelet', score: '8', ratingCategory: 'c-side-egg', additionalInfo: 'runny' },
    ];
    const { ratings: reparsed, warnings } = parseText(generateText(ratings, shared), shared);
    expect(warnings).toEqual([]);
    expect(reparsed[0]).toMatchObject({ ratingCategory: 'c-side-egg', additionalInfo: 'runny' });
  });
});

describe('a category in square brackets', () => {
  const spaced = [
    { uuid: 'c-breakfast', restaurantName: 'breakfast', ratingCategory: '' },
    { uuid: 'c-french-toast', restaurantName: 'french toast', ratingCategory: 'c-breakfast' },
    { uuid: 'c-chicken', restaurantName: 'chicken', ratingCategory: '' },
  ];

  function rating(line) {
    const { ratings, warnings } = parseText(`Diner\nDenver\n${line}`, spaced);
    return { ...ratings[0], warning: warnings[0]?.message || null };
  }

  it('takes everything in the brackets as the category, spaces and all', () => {
    expect(rating('Gyro 8 [french toast] really tender')).toMatchObject({
      ratingCategory: 'c-french-toast', additionalInfo: 'really tender', warning: null,
    });
  });

  it('takes a path in brackets too', () => {
    expect(rating('Gyro 8 [breakfast > french toast]')).toMatchObject({
      ratingCategory: 'c-french-toast', additionalInfo: '', warning: null,
    });
  });

  it('reads empty brackets as no category, whatever the notes say', () => {
    expect(rating('Fries 7 [] chicken was dry')).toMatchObject({
      ratingCategory: '', additionalInfo: 'chicken was dry', warning: null,
    });
  });

  it('keeps brackets that name nothing as notes, and says so', () => {
    const parsed = rating('Toast 5 [not a category] with jam');
    expect(parsed).toMatchObject({ ratingCategory: '', additionalInfo: 'not a category with jam' });
    expect(parsed.warning).toContain('No category matches "not a category"');
  });

  it('still guesses when there are no brackets', () => {
    expect(rating('Gyro 8 french toast really tender')).toMatchObject({
      ratingCategory: 'c-french-toast', additionalInfo: 'really tender',
    });
  });
});

describe('what the box opens with', () => {
  it('writes nothing for the blank rating a new entry starts with', () => {
    const blank = [{ id: 'primary', restaurantName: '', location: '', specifier: '', score: '', ratingCategory: '', additionalInfo: '' }];
    expect(generateText(blank, shared)).toBe('');
  });

  it('writes nothing for a guessed location with nothing else', () => {
    // The location is filled in for you; on its own it isn't something you
    // typed, and writing it would open the box with a placeholder restaurant.
    const guessed = [{ id: 'primary', restaurantName: '', location: 'Hampden, Denver', specifier: '', score: '', ratingCategory: '', additionalInfo: '' }];
    expect(generateText(guessed, shared)).toBe('');
  });

  it('still writes a restaurant typed ahead of what you ate there', () => {
    const header = [{ id: 'primary', restaurantName: "Zorba's", location: 'Denver', specifier: '', score: '', ratingCategory: '', additionalInfo: '' }];
    expect(generateText(header, shared)).toBe("Zorba's" + String.fromCharCode(10) + 'Denver');
  });
});

describe('ratings that are missing a piece', () => {
  it('marks a rating with no score so it cannot be read as the location', () => {
    const ratings = [
      { id: 'a', restaurantName: "Zorba's", location: 'Denver', specifier: 'Omelet', score: '', ratingCategory: 'c-greek', additionalInfo: '' },
      { id: 'b', restaurantName: "Zorba's", location: 'Denver', specifier: 'Fries', score: '5', ratingCategory: '', additionalInfo: '' },
    ];
    expect(generateText(ratings, categories)).toBe("Zorba's\nDenver\nOmelet ? greek\nFries 5");
  });

  it('reads the placeholder back as a rating with no score, location intact', () => {
    const { ratings, errors } = parseText("Zorba's\nDenver\nOmelet ? greek\nFries 5", categories);
    expect(errors).toEqual([]);
    expect(ratings).toHaveLength(2);
    expect(ratings[0]).toMatchObject({ specifier: 'Omelet', score: '', ratingCategory: 'c-greek', location: 'Denver' });
    expect(ratings[1]).toMatchObject({ specifier: 'Fries', score: '5', location: 'Denver' });
  });

  it('keeps an unscored rating in one block instead of splitting the restaurant in two', () => {
    const ratings = [
      { id: 'a', restaurantName: "Zorba's", location: 'Denver', specifier: 'Omelet', score: '', ratingCategory: '', additionalInfo: '' },
      { id: 'b', restaurantName: "Zorba's", location: 'Denver', specifier: 'Fries', score: '5', ratingCategory: '', additionalInfo: '' },
    ];
    const text = generateText(ratings, categories);
    const { ratings: reparsed } = parseText(text, categories);
    expect(reparsed.map((r) => [r.restaurantName, r.location, r.specifier, r.score])).toEqual([
      ["Zorba's", 'Denver', 'Omelet', ''],
      ["Zorba's", 'Denver', 'Fries', '5'],
    ]);
    expect(generateText(reparsed.map((r, i) => ({ ...r, id: ratings[i].id })), categories)).toBe(text);
  });

  it('gives a block with no restaurant a header to stand on', () => {
    const ratings = [{ id: 'a', restaurantName: '', location: 'Denver', specifier: 'Gyro', score: '8', ratingCategory: '', additionalInfo: '' }];
    const text = generateText(ratings, categories);
    expect(text).toBe('?\nDenver\nGyro 8');
    const { ratings: reparsed } = parseText(text, categories);
    expect(reparsed[0]).toMatchObject({ restaurantName: '', location: 'Denver', specifier: 'Gyro', score: '8' });
  });

  it('writes nothing at all for a rating that is entirely blank', () => {
    const blank = [{ id: 'a', restaurantName: '', location: '', specifier: '', score: '', ratingCategory: '', additionalInfo: '' }];
    expect(generateText(blank, categories)).toBe('');
    expect(generateTextLines(blank, categories)).toEqual([]);
  });

  it('still refuses a line that names neither a score nor the placeholder', () => {
    const { errors } = parseText("Zorba's\nDenver\nGyro 8\nFries was fine", categories);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('?');
  });
});

describe('which ratings a date line covers', () => {
  const now = new Date(2026, 8, 16); // Sep 16, 2026
  const cats = [
    { uuid: 'c-cookie', restaurantName: 'cookie', ratingCategory: '' },
    { uuid: 'c-ice-cream', restaurantName: 'ice cream', ratingCategory: '' },
  ];
  const dates = (text) => parseText(text, cats, { now }).ratings.map((r) => r.dateRated);

  it('covers every restaurant above it when it stands alone at the bottom', () => {
    const text = [
      'Tiny Rino Treat House',
      'Central Market, Denver',
      'Warm grand cookie a la mode (caramel, fior di latte) 8 cookie',
      '  4 ice cream',
      '  9 cookie',
      '',
      'Izzio',
      'Central Market, Denver',
      'Lemon meringue tart 9',
      'The crown - creme brulee 7',
      '9/15',
    ].join('\n');

    const { ratings, errors } = parseText(text, cats, { now });
    expect(errors).toEqual([]);
    expect(ratings.map((r) => [r.restaurantName, r.specifier, r.score, r.dateRated])).toEqual([
      ['Tiny Rino Treat House', 'Warm grand cookie a la mode (caramel, fior di latte)', '8', '2026-09-15'],
      ['Tiny Rino Treat House', '', '4', '2026-09-15'],
      ['Tiny Rino Treat House', '', '9', '2026-09-15'],
      ['Izzio', 'Lemon meringue tart', '9', '2026-09-15'],
      ['Izzio', 'The crown - creme brulee', '7', '2026-09-15'],
    ]);
  });

  it('1. a date directly under one rating is that rating\'s alone', () => {
    expect(dates('Z\nDenver\nGyro 8\n9/1\nFries 5\n9/2')).toEqual(['2026-09-01', '2026-09-02']);
  });

  it('2. a date under the group covers the ratings that have none of their own', () => {
    expect(dates('Z\nDenver\nGyro 8\nFries 5\nBaklava 9\n9/1')).toEqual(['2026-09-01', '2026-09-01', '2026-09-01']);
    // The one with its own date keeps it; the group's date covers the others.
    expect(dates('Z\nDenver\nGyro 8\n9/1\nFries 5\nBaklava 9\n9/2')).toEqual(['2026-09-01', '2026-09-02', '2026-09-02']);
  });

  it('3. a date under the restaurant name covers that restaurant', () => {
    expect(dates('Z\n9/1\nDenver\nGyro 8\nFries 5')).toEqual(['2026-09-01', '2026-09-01']);
    // Still beaten by a date of the group's own, below.
    expect(dates('Z\n9/1\nDenver\nGyro 8\n9/2')).toEqual(['2026-09-02']);
  });

  it('4. otherwise the nearest date below, wherever it is', () => {
    const text = 'A\nGyro 8\n\nB\nPho 9\n9/1\n\nC\nTaco 7\n9/2';
    expect(dates(text)).toEqual(['2026-09-01', '2026-09-01', '2026-09-02']);
  });

  it('5. a rating with no date below it keeps the date it already has', () => {
    expect(dates('A\nGyro 8\n9/1\n\nB\nPho 9')).toEqual(['2026-09-01', '']);
    expect(dates('A\nGyro 8\nFries 5')).toEqual(['', '']);
  });

  it('reads a date standing alone after a blank line as a date, not a restaurant', () => {
    const { ratings, blocks } = parseText('A\nGyro 8\n\n9/1', cats, { now });
    expect(ratings.map((r) => r.dateRated)).toEqual(['2026-09-01']);
    expect(blocks).toHaveLength(1);
  });

  it('writes one date line under a run of restaurants sharing a date', () => {
    const ratings = [
      { id: 'a', restaurantName: 'Tiny Rino Treat House', location: 'Central Market, Denver', specifier: 'Cookie', score: '8', dateRated: '2026-09-15' },
      { id: 'b', restaurantName: 'Izzio', location: 'Central Market, Denver', specifier: 'Tart', score: '9', dateRated: '2026-09-15' },
    ];
    expect(generateText(ratings, cats, { now })).toBe(
      'Tiny Rino Treat House\nCentral Market, Denver\nCookie 8\n\nIzzio\nCentral Market, Denver\nTart 9\n9/15'
    );
  });

  it('round-trips ratings dated on different days', () => {
    const ratings = [
      { id: 'a', restaurantName: 'A', specifier: 'Gyro', score: '8', dateRated: '2026-09-01' },
      { id: 'b', restaurantName: 'A', specifier: 'Fries', score: '5', dateRated: '2026-09-02' },
      { id: 'c', restaurantName: 'B', specifier: 'Pho', score: '9', dateRated: '2026-09-02' },
    ];
    const text = generateText(ratings, cats, { now });
    expect(text).toBe('A\nGyro 8\n9/1\nFries 5\n\nB\nPho 9\n9/2');
    expect(dates(text)).toEqual(['2026-09-01', '2026-09-02', '2026-09-02']);
  });

  it('leaves today unwritten only where nothing below could claim it', () => {
    const lastIsToday = [
      { id: 'a', restaurantName: 'A', specifier: 'Gyro', score: '8', dateRated: '2026-09-01' },
      { id: 'b', restaurantName: 'A', specifier: 'Fries', score: '5', dateRated: '2026-09-16' },
    ];
    expect(generateText(lastIsToday, cats, { now })).toBe('A\nGyro 8\n9/1\nFries 5');
    expect(dates(generateText(lastIsToday, cats, { now }))).toEqual(['2026-09-01', '']);

    // Today first: leaving it out would let the 9/1 below claim it.
    const todayFirst = [
      { id: 'a', restaurantName: 'A', specifier: 'Gyro', score: '8', dateRated: '2026-09-16' },
      { id: 'b', restaurantName: 'A', specifier: 'Fries', score: '5', dateRated: '2026-09-01' },
    ];
    expect(generateText(todayFirst, cats, { now })).toBe('A\nGyro 8\n9/16\nFries 5\n9/1');
    expect(dates(generateText(todayFirst, cats, { now }))).toEqual(['2026-09-16', '2026-09-01']);
  });
});

describe('date lines', () => {
  const now = new Date(2026, 8, 7); // Sep 7, 2026

  it('reads the formats and rejects everything else', () => {
    expect(parseDateLine('9/1', now)).toBe('2026-09-01');
    expect(parseDateLine('9/1/25', now)).toBe('2025-09-01');
    expect(parseDateLine('9/1/2025', now)).toBe('2025-09-01');
    expect(parseDateLine('2025-09-01', now)).toBe('2025-09-01');
    expect(parseDateLine('2/30', now)).toBeNull();
    expect(parseDateLine('13/1', now)).toBeNull();
    expect(parseDateLine('Denver', now)).toBeNull();
    expect(parseDateLine('Gyro 8', now)).toBeNull();
    expect(parseDateLine('', now)).toBeNull();
  });

  it('dates every rating in the block it sits in', () => {
    const text = "Zorba's\nDenver\nGyro 8\n  Fries 5\n9/1";
    const { ratings, errors } = parseText(text, categories, { now });
    expect(errors).toEqual([]);
    expect(ratings.map((r) => r.dateRated)).toEqual(['2026-09-01', '2026-09-01']);
  });

  it('leaves the date blank when no line says one', () => {
    const { ratings } = parseText("Zorba's\nDenver\nGyro 8", categories, { now });
    expect(ratings[0].dateRated).toBe('');
  });

  it('dates only its own block', () => {
    const text = "Zorba's\nGyro 8\n9/1\n\nPho Place\nPho 9";
    const { ratings } = parseText(text, categories, { now });
    expect(ratings.map((r) => r.dateRated)).toEqual(['2026-09-01', '']);
  });

  it('does not take the location slot', () => {
    const { ratings } = parseText("Zorba's\n9/1\nDenver\nGyro 8", categories, { now });
    expect(ratings[0]).toMatchObject({ location: 'Denver', dateRated: '2026-09-01' });
  });

  it('is still a plain rating line when a date has words after it', () => {
    const { errors } = parseText("Zorba's\nDenver\nGyro 8\n9/1 stuff", categories, { now });
    expect(errors).toHaveLength(1);
  });

  it('writes the date at the bottom of the block, dropping the year when it is this one', () => {
    const ratings = [
      { id: 'a', restaurantName: 'Z', specifier: 'Gyro', score: '8', dateRated: '2026-09-01' },
      { id: 'b', restaurantName: 'Pho', specifier: 'Pho', score: '9', dateRated: '2025-03-04' },
    ];
    expect(generateText(ratings, categories, { now })).toBe('Z\nGyro 8\n9/1\n\nPho\nPho 9\n3/4/2025');
  });

  it('leaves out a date that is just today', () => {
    const ratings = [{ id: 'a', restaurantName: 'Z', specifier: 'Gyro', score: '8', dateRated: '2026-09-07' }];
    expect(generateText(ratings, categories, { now })).toBe('Z\nGyro 8');
  });

  it('dates ratings of one restaurant separately, in the one block', () => {
    const ratings = [
      { id: 'a', restaurantName: 'Z', location: 'Denver', specifier: 'Gyro', score: '8', dateRated: '2026-09-01' },
      { id: 'b', restaurantName: 'Z', location: 'Denver', specifier: 'Fries', score: '5', dateRated: '2026-09-02' },
    ];
    expect(generateText(ratings, categories, { now })).toBe('Z\nDenver\nGyro 8\n9/1\nFries 5\n9/2');
  });

  it('round-trips a dated block', () => {
    const ratings = [
      { id: 'a', restaurantName: 'Z', location: 'Denver', specifier: 'Gyro', score: '8', ratingCategory: 'c-greek', additionalInfo: 'tender', dateRated: '2025-09-01' },
    ];
    const text = generateText(ratings, categories, { now });
    const { ratings: reparsed } = parseText(text, categories, { now });
    expect(reparsed[0]).toMatchObject({
      restaurantName: 'Z',
      location: 'Denver',
      specifier: 'Gyro',
      score: '8',
      ratingCategory: 'c-greek',
      additionalInfo: 'tender',
      dateRated: '2025-09-01',
    });
  });
});

describe('a backslash makes the next character plain text', () => {
  const read = (text) => parseText(text, categories);
  const fields = (r) => ({
    restaurantName: r.restaurantName,
    location: r.location,
    specifier: r.specifier,
    score: r.score,
    ratingCategory: r.ratingCategory,
    additionalInfo: r.additionalInfo,
  });

  it('keeps a number in the food name from being the score', () => {
    const { ratings, errors } = read(['Pasta Place', 'Denver', '\\3 cheese pasta 8 really good'].join('\n'));
    expect(errors).toEqual([]);
    expect(ratings[0]).toMatchObject({ specifier: '3 cheese pasta', score: '8', additionalInfo: 'really good' });
  });

  it('works on a number anywhere in the name', () => {
    const { ratings } = read(['Wings', 'Denver', 'Wings \\6 piece 7'].join('\n'));
    expect(ratings[0]).toMatchObject({ specifier: 'Wings 6 piece', score: '7' });
  });

  it('escapes a ? so it is not a missing score', () => {
    const { ratings } = read(['Diner', 'Denver', 'Mystery \\? meat 4'].join('\n'));
    expect(ratings[0]).toMatchObject({ specifier: 'Mystery ? meat', score: '4' });
  });

  it('says there is no score when every number is escaped', () => {
    const { ratings, errors } = read(['Pasta Place', 'Denver', '\\3 cheese pasta'].join('\n'));
    expect(ratings).toEqual([]);
    expect(errors).toHaveLength(1);
  });

  it('keeps a location with a number in it as the location', () => {
    const { ratings } = read(['Fish Shack', 'Pier \\9', 'Cod 8'].join('\n'));
    expect(ratings[0]).toMatchObject({ location: 'Pier 9', specifier: 'Cod', score: '8' });
  });

  it('keeps a restaurant that looks like a date or a ? as its name', () => {
    expect(read(['\\9/1', 'Denver', 'Toast 6'].join('\n')).ratings[0].restaurantName).toBe('9/1');
    expect(read(['\\?', 'Denver', 'Toast 6'].join('\n')).ratings[0].restaurantName).toBe('?');
  });

  it('keeps an escaped word out of the category', () => {
    const { ratings, warnings } = read(['Diner', 'Denver', 'Fries 7 \\chicken was dry'].join('\n'));
    expect(ratings[0]).toMatchObject({ ratingCategory: '', additionalInfo: 'chicken was dry' });
    expect(warnings).toEqual([]);
  });

  it('stops the category at an escaped word', () => {
    const { ratings } = read(['Ice', 'Denver', 'Scoop 9 ice \\cream again'].join('\n'));
    expect(ratings[0]).toMatchObject({ ratingCategory: '', additionalInfo: 'ice cream again' });
  });

  it('makes an escaped bracket text, not a category', () => {
    const { ratings } = read(['Diner', 'Denver', 'Fries 7 \\[greek] style'].join('\n'));
    expect(ratings[0]).toMatchObject({ ratingCategory: '', additionalInfo: '[greek] style' });
  });

  it('reads a doubled backslash as a backslash', () => {
    const { ratings } = read(['Diner', 'Denver', 'Fries 7 left\\\\right'].join('\n'));
    expect(ratings[0].additionalInfo).toBe('left\\right');
  });

  it('changes nothing in a line without one', () => {
    const { ratings } = read(["Zorba's", 'Denver', 'Gyro 8 greek really tender'].join('\n'));
    expect(ratings[0]).toMatchObject({ specifier: 'Gyro', score: '8', ratingCategory: 'c-greek', additionalInfo: 'really tender' });
  });

  describe('rendering escapes what needs it', () => {
    const ratings = [
      { id: 'a', restaurantName: 'Pasta Place', location: 'Pier 9', specifier: '3 cheese pasta', score: '8', ratingCategory: '', additionalInfo: '' },
      { id: 'b', restaurantName: 'Pasta Place', location: 'Pier 9', specifier: 'Fries', score: '7', ratingCategory: '', additionalInfo: 'chicken was dry' },
      { id: 'c', restaurantName: '9/1', location: '', specifier: 'Toast', score: '6', ratingCategory: 'c-greek', additionalInfo: 'ice cream on top' },
      { id: 'd', restaurantName: 'Back\\slash', location: '', specifier: 'Mystery ? meat', score: '', ratingCategory: '', additionalInfo: '[not] a category' },
      { id: 'e', restaurantName: 'Back\\slash', location: '', specifier: 'Gyro', score: '8', ratingCategory: '', additionalInfo: 'greek style' },
    ];

    it('writes the escapes', () => {
      expect(generateText(ratings, categories).split('\n')).toEqual([
        'Pasta Place',
        'Pier \\9',
        '\\3 cheese pasta 8',
        'Fries 7 \\chicken was dry',
        '',
        '\\9/1',
        'Toast 6 greek ice cream on top',
        '',
        'Back\\\\slash',
        'Mystery \\? meat ? \\[not] a category',
        'Gyro 8 \\greek style',
      ]);
    });

    it('reads back as what it was made from', () => {
      const { ratings: reparsed, errors } = parseText(generateText(ratings, categories), categories);
      expect(errors).toEqual([]);
      expect(reparsed.map(fields)).toEqual(ratings.map(({ id, ...rest }) => rest));
    });

    it('leaves ordinary ratings as they were', () => {
      const plain = [{ id: 'a', restaurantName: "Zorba's", location: 'Denver', specifier: 'Gyro', score: '8', ratingCategory: 'c-greek', additionalInfo: 'tender' }];
      expect(generateText(plain, categories)).toBe("Zorba's\nDenver\nGyro 8 greek tender");
    });
  });
});
