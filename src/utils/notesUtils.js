/**
 * The Notes page as a running log of ratings, written the way the Add Entry
 * Text tab reads them (see textModeUtils). Newest goes at the top: each day
 * the page opens with that day's date line there, a blank line either side,
 * and what you write above a date is dated by it.
 *
 * A restaurant block with enough in it to save — a name and at least one
 * rating, every rating scored and every line readable — is "complete"; the
 * page offers to make those ratings, and once made the block is taken out of
 * the notes. A date line with nothing above it back to the previous date has
 * nothing left to date, so it goes too (today's, at the top, excepted: that's
 * where you're about to write).
 */
import { parseText, parseDateLine } from './textModeUtils';

const isBlank = (line) => line.trim() === '';

function isoDay(now) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Today as a date line: `11/28`. */
export function todayLine(now = new Date()) {
  return `${now.getMonth() + 1}/${now.getDate()}`;
}

/**
 * Drop date lines with nothing above them back to the previous date (or the
 * top), along with the blank line that came with each. Today's date stays
 * when it's the first date in the notes.
 */
export function tidyNoteDates(text, now = new Date()) {
  const today = isoDay(now);
  const out = [];
  let contentAbove = false;
  let firstDate = true;
  let skipBlank = false;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (isBlank(line)) {
      if (!skipBlank) out.push(line);
      skipBlank = false;
      continue;
    }
    skipBlank = false;
    const date = parseDateLine(line, now);
    if (date) {
      const keep = contentAbove || (firstDate && date === today);
      firstDate = false;
      if (keep) {
        // Notes are a log of what's been eaten, so a bare `11/28` that reads
        // as later than today was written last year: say so before it's
        // taken for this year's.
        const bare = /^\s*\d{1,2}\/\d{1,2}\s*$/.test(line);
        out.push(bare && date > today ? `${line.trim()}/${now.getFullYear() - 1}` : line);
        contentAbove = false;
      } else {
        // The blank line that spaced it out goes with it.
        skipBlank = out.length === 0 || isBlank(out[out.length - 1]);
      }
      continue;
    }
    contentAbove = true;
    out.push(line);
  }
  return out.join('\n');
}

/**
 * Make sure today's date is at the top, with a blank line either side — the
 * one above is where you write. Already there (as the first date), it's left
 * alone apart from the spacing.
 */
export function ensureTodayAtTop(text, now = new Date()) {
  const today = isoDay(now);
  const lines = String(text ?? '').split(/\r?\n/);
  const firstDateAt = lines.findIndex((line) => !isBlank(line) && parseDateLine(line, now));
  const firstContentAt = lines.findIndex((line) => !isBlank(line));

  if (firstDateAt !== -1 && parseDateLine(lines[firstDateAt], now) === today) {
    // Something already written above today's date: that's today's, leave it be.
    if (firstContentAt !== firstDateAt) return lines.join('\n');
    const rest = lines.slice(firstDateAt + 1);
    return ['', lines[firstDateAt], ...(rest.length && isBlank(rest[0]) ? rest : ['', ...rest])].join('\n');
  }

  const rest = lines[0] !== undefined && isBlank(lines[0]) ? lines.slice(1) : lines;
  const body = rest.length === 1 && rest[0] === '' ? [] : rest;
  return ['', todayLine(now), '', ...body].join('\n');
}

/** What the page does to the notes when it opens: clear empty dates, put today's on top. */
export function prepareNotes(text, now = new Date()) {
  return ensureTodayAtTop(tidyNoteDates(text, now), now);
}

/**
 * The restaurant blocks in the notes, each with the lines it spans and
 * whether it's complete. A block is a run of non-blank lines; date lines at
 * the start of a run stand alone (they date what's above), and date lines at
 * its end are left out of the span — they may date blocks above too — though
 * they're part of the text handed to Add Entry.
 *
 * `start`/`end` are 0-based line indexes, inclusive. `text` is the block as
 * Add Entry's Text tab should get it, carrying the date that applies to it.
 */
export function findNoteBlocks(text, categories = [], now = new Date()) {
  const lines = String(text ?? '').split(/\r?\n/);
  const { ratings, errors } = parseText(text, categories, { now });
  const isDate = (i) => !isBlank(lines[i]) && !!parseDateLine(lines[i], now);

  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    if (isBlank(lines[i])) { i++; continue; }
    let start = i;
    while (start < lines.length && !isBlank(lines[start]) && isDate(start)) start++;
    let runEnd = start;
    while (runEnd < lines.length && !isBlank(lines[runEnd])) runEnd++;
    i = runEnd;
    if (runEnd === start) continue;

    let end = runEnd - 1;
    while (end > start && isDate(end)) end--;

    const within = (lineNumber) => lineNumber - 1 >= start && lineNumber - 1 < runEnd;
    const blockRatings = ratings.filter((r) => within(r.lineNumber));
    const blockErrors = errors.filter((e) => within(e.lineNumber));
    const complete = blockRatings.length > 0
      && blockErrors.length === 0
      && !!blockRatings[0].restaurantName
      && blockRatings.every((r) => r.score !== '');

    // The date that applies, written into the block so Add Entry sees it too:
    // one already closing or opening the block does; else the nearest below.
    const own = lines.slice(start, runEnd);
    const hasOwnDate = runEnd - 1 > end || (start + 1 < runEnd && isDate(start + 1));
    if (!hasOwnDate) {
      for (let j = runEnd; j < lines.length; j++) {
        if (isDate(j)) { own.push(lines[j].trim()); break; }
      }
    }

    blocks.push({
      start,
      end,
      lines: lines.slice(start, end + 1),
      text: own.join('\n'),
      complete,
      restaurantName: blockRatings[0]?.restaurantName || lines[start].trim(),
      ratingCount: blockRatings.length,
    });
  }
  return blocks;
}

/**
 * Take a block out of the notes once its ratings are made, then tidy up:
 * dates it leaves with nothing above them go too. Looks the block up by its
 * text if the notes moved under it; gone entirely, the notes are unchanged.
 */
export function removeNoteBlock(text, block, now = new Date()) {
  const lines = String(text ?? '').split(/\r?\n/);
  const same = (at) => block.lines.every((line, k) => lines[at + k] === line);
  let at = same(block.start) ? block.start : -1;
  for (let k = 0; at === -1 && k + block.lines.length <= lines.length; k++) if (same(k)) at = k;
  if (at === -1) return text;

  const next = [...lines.slice(0, at), ...lines.slice(at + block.lines.length)];
  // Don't leave two blank lines where the block was.
  if (at > 0 && isBlank(next[at - 1] ?? 'x') && isBlank(next[at] ?? 'x')) next.splice(at, 1);
  return prepareNotes(next.join('\n'), now);
}
