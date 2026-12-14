/**
 * Notes kept on this device, so the Notes page opens with what was there last
 * time instead of empty while Drive loads, and can be written in meanwhile.
 *
 * Stored as { text, base }: `text` is the notes as they are on this device,
 * `base` what Drive was last known to hold (null before it ever has been).
 * Where they differ, this device has changes Drive hasn't got yet.
 *
 * The key starts with food_ratings_ so signing out clears it with the rest.
 */
export const NOTES_CACHE_KEY = 'food_ratings_notes_v1';

export function loadNotesCache() {
  try {
    const stored = JSON.parse(localStorage.getItem(NOTES_CACHE_KEY) || 'null');
    if (stored && typeof stored.text === 'string') {
      return { text: stored.text, base: typeof stored.base === 'string' ? stored.base : null };
    }
  } catch {}
  return { text: '', base: null };
}

export function saveNotesCache({ text, base }) {
  try { localStorage.setItem(NOTES_CACHE_KEY, JSON.stringify({ text, base })); } catch {}
}

/** Whether this device has notes Drive hasn't got yet. */
export function hasUnsyncedNotes() {
  const { text, base } = loadNotesCache();
  return base === null ? text !== '' : text !== base;
}

/** Restaurants and the like: the runs of lines between blank lines. */
function chunks(text) {
  return String(text ?? '').split(/\n\s*\n/).map((c) => c.trim()).filter(Boolean);
}

/**
 * The notes to keep once Drive's copy is in. `local` is this device's,
 * `base` what Drive held when this device last heard from it, `remote` what
 * it holds now.
 *
 * Whichever side changed wins. Should both have — written here while away,
 * and on another device too — this device's notes are kept as written, and
 * whatever the other device added that isn't here is put at the bottom, so
 * nothing written anywhere is lost.
 */
export function mergeNotes({ base, local, remote }) {
  const here = String(local ?? '');
  const there = String(remote ?? '');
  if (here === there) return there;
  if (base === null || base === undefined) {
    if (here.trim() === '') return there;
    if (there.trim() === '') return here;
  } else {
    if (here === base) return there;
    if (there === base) return here;
  }
  const kept = new Set([...chunks(here), ...chunks(base)]);
  const added = chunks(there).filter((c) => !kept.has(c));
  if (added.length === 0) return here;
  return [here.replace(/\s+$/, ''), ...added].filter(Boolean).join('\n\n');
}
