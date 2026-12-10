import React, { useState, useEffect, useMemo, useRef } from 'react';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import Grid from '@mui/material/Grid';
import TextField from '@mui/material/TextField';
import Autocomplete from '@mui/material/Autocomplete';
import InputAdornment from '@mui/material/InputAdornment';
import CircularProgress from '@mui/material/CircularProgress';
import Alert from '@mui/material/Alert';
import Divider from '@mui/material/Divider';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import useMediaQuery from '@mui/material/useMediaQuery';
import MyLocationIcon from '@mui/icons-material/MyLocation';
import CloseIcon from '@mui/icons-material/Close';
import Box from '@mui/material/Box';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';
import AddIcon from '@mui/icons-material/Add';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import EditIcon from '@mui/icons-material/Edit';
import ReplayIcon from '@mui/icons-material/Replay';
import CameraAltIcon from '@mui/icons-material/CameraAlt';
import ClearIcon from '@mui/icons-material/Clear';
import LinkIcon from '@mui/icons-material/Link';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import PlaceIcon from '@mui/icons-material/Place';
import { CategorySelect } from '../Categories/CategorySelector';
import { uploadPhoto, findFileInFolder } from '../../services/driveService';
import DriveImage from '../DriveImage';
import ImageLightbox from '../ImageLightbox';
import { msToDateInput, dateInputToMs } from '../../utils/dateUtils';
import { evalAdditionalInfo, hasExpressions } from '../../utils/mathUtils';
import { LINKABLE_FIELDS } from '../../utils/linkUtils';
import { convertBetweenScales, roundToValidScore } from '../../utils/scaleUtils';
import { useDevicePreference } from '../../hooks/useDevicePreference';
import { useAutoLocation, AUTO_LOCATION_KEY, AUTO_LOCATION_VALUES } from '../../hooks/useAutoLocation';
import { parseText, generateTextLines, alignLines } from '../../utils/textModeUtils';
import {
  buildRestaurantLocations, orderLocationSuggestions,
} from '../../utils/restaurantLocations';
import {
  LABEL_RESTAURANT, LABEL_FOOD_NAME, LABEL_RATING, LABEL_CATEGORY,
  LABEL_LOCATION, LABEL_DATE, LABEL_ADDITIONAL_INFO, LABEL_PICTURE,
} from '../../constants/fieldLabels';

/** Read-only UUID field with a one-click copy-to-clipboard button. */
function CopyableUuidField({ uuid }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    navigator.clipboard.writeText(uuid).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <TextField
      label="UUID"
      value={uuid}
      InputProps={{
        readOnly: true,
        endAdornment: (
          <InputAdornment position="end">
            <Tooltip title={copied ? 'Copied!' : 'Copy UUID'}>
              <IconButton size="small" onClick={copy} edge="end">
                <ContentCopyIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </InputAdornment>
        ),
      }}
      fullWidth
      size="small"
      sx={{ '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: '0.72rem', color: 'text.secondary' } }}
    />
  );
}

// ── Shared helpers ────────────────────────────────────────────────────────────

const SHARED_DEFAULTS = {
  restaurantName: '',
  specifier: '',
  location: '',
  coordinates: '',
  dateRated: '',
  additionalInfo: '',
  picture: '',
  identicalsText: '',
};

function entryToForm(entry) {
  if (!entry) return {
    ...SHARED_DEFAULTS,
    dateRated: msToDateInput(Date.now()),
    dateRatedMs: Date.now(),
    primaryRating: { ratingCategory: '', newCategoryName: null, score: '' },
    additionalRatings: [],
  };
  return {
    restaurantName: entry.restaurantName || '',
    specifier: entry.specifier || '',
    location: entry.location || '',
    coordinates: entry.coordinates || '',
    dateRated: msToDateInput(entry.dateRated),
    additionalInfo: entry.additionalInfo || '',
    picture: entry.picture || '',
    identicalsText: formatIdenticalsForInput(entry.identicals),
    primaryRating: {
      ratingCategory: entry.ratingCategory || '',
      newCategoryName: null,
      score: entry.score != null ? String(entry.score) : '',
    },
    additionalRatings: [],
  };
}

/**
 * A new entry that starts as a copy of an existing one — same place, food,
 * category, score and notes — for rating the same thing again. It's a fresh
 * rating, so it's dated today and leaves the old one's photo and identicals.
 */
export function cloneEntryToForm(source) {
  return {
    ...entryToForm(source),
    dateRated: msToDateInput(Date.now()),
    dateRatedMs: Date.now(),
    picture: '',
    identicalsText: '',
  };
}

function formatIdenticalsForInput(identicals) {
  return (identicals || []).filter(Boolean).join('\n');
}

function parseIdenticalsInput(value, ownUuid) {
  const seen = new Set();
  return String(value || '')
    .split(/[\s,|]+/)
    .map((uuid) => uuid.trim())
    .filter((uuid) => uuid && uuid !== ownUuid)
    .filter((uuid) => {
      if (seen.has(uuid)) return false;
      seen.add(uuid);
      return true;
    });
}

function sameStringArray(a, b) {
  if (a.length !== b.length) return false;
  return a.every((value, i) => value === b[i]);
}

/**
 * Compute diff between original entry values and the current form submission.
 * primaryRating.ratingCategory should already be resolved to a UUID before calling.
 */
function computeDiff(original, formShared, primaryRating) {
  const updates = {};

  for (const field of ['restaurantName', 'specifier', 'location', 'coordinates', 'additionalInfo', 'picture']) {
    const fv = formShared[field] || '';
    const ov = original[field] || '';
    if (fv !== ov) updates[field] = fv;
  }

  const frc = primaryRating.ratingCategory || '';
  const orc = original.ratingCategory || '';
  if (frc !== orc) updates.ratingCategory = frc;

  const fScore = primaryRating.score !== '' ? primaryRating.score : null;
  const origScore = original.score != null ? String(original.score) : null;
  if (fScore !== origScore) updates.score = fScore;

  const fDateStr = formShared.dateRated;
  const oDateStr = msToDateInput(original.dateRated);
  if (fDateStr !== oDateStr) updates.dateRated = dateInputToMs(fDateStr);

  if ('identicalsText' in formShared) {
    const nextIdenticals = parseIdenticalsInput(formShared.identicalsText, original.uuid);
    const currentIdenticals = parseIdenticalsInput(formatIdenticalsForInput(original.identicals), original.uuid);
    if (!sameStringArray(nextIdenticals, currentIdenticals)) updates.identicals = nextIdenticals;
  }

  return updates;
}

// ── Field linking ────────────────────────────────────────────────────────────
//
// A rating created from another one starts out mirroring every field; typing
// into the follower's own input drops that one field from the link, and the
// leader's grey button drops it for every follower at once.

/** The primary rating's values are split across the form root and primaryRating. */
function applyPatchToPrimary(form, patch) {
  const next = { ...form };
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'score' || key === 'ratingCategory' || key === 'newCategoryName') {
      next.primaryRating = { ...next.primaryRating, [key]: value };
    } else {
      next[key] = value;
    }
  }
  return next;
}

/**
 * Write `patch` onto the rating identified by `sourceId`, then push it down the
 * link chain. A user edit on a follower severs that field from its own leader
 * first — but the follower keeps feeding its own followers.
 */
export function applyLinkedChange(form, sourceId, field, patch, { userEdit = true } = {}) {
  let next = { ...form, additionalRatings: [...form.additionalRatings] };

  if (userEdit && sourceId !== 'primary') {
    const i = next.additionalRatings.findIndex((r) => r.id === sourceId);
    if (i >= 0 && (next.additionalRatings[i].linkedFields || []).includes(field)) {
      next.additionalRatings[i] = {
        ...next.additionalRatings[i],
        linkedFields: next.additionalRatings[i].linkedFields.filter((f) => f !== field),
      };
    }
  }

  if (sourceId === 'primary') {
    next = applyPatchToPrimary(next, patch);
  } else {
    const i = next.additionalRatings.findIndex((r) => r.id === sourceId);
    if (i >= 0) next.additionalRatings[i] = { ...next.additionalRatings[i], ...patch };
  }

  const queue = [sourceId];
  const seen = new Set(queue);
  while (queue.length > 0) {
    const parentId = queue.shift();
    next.additionalRatings.forEach((r, i) => {
      if (r.linkParentId !== parentId || seen.has(r.id)) return;
      if (!(r.linkedFields || []).includes(field)) return;
      next.additionalRatings[i] = { ...r, ...patch };
      seen.add(r.id);
      queue.push(r.id);
    });
  }

  return next;
}

/**
 * Fill in guessed locations on a form. Only ratings being created get one —
 * never a saved entry being edited — and only where the location is empty or
 * still holds the last guess made for it, so anything you typed, in the form
 * or the text box, stays. A rating whose id is in `dismissed` is left alone
 * outright: emptying the field in the form is how you say you don't want one,
 * and a guess coming straight back would make the X useless. (Text mode blanks
 * locations of its own accord, which is why an empty field isn't enough on its
 * own to mean that.) Returns the form and the updated record of guesses.
 *
 * `suggestFor(restaurantName)` gives the current best guess as
 * { location, coordinates }, or null for none yet.
 */
/**
 * Every rating on a form, by id. Text-mode commits mark all of these as not to
 * be guessed at: the box says exactly what you meant, and a block with no
 * location line means no location — not where you are now.
 */
export function ratingIdsOf(form) {
  return ['primary', ...form.additionalRatings.map((r) => r.id)];
}

/**
 * The form as the text box should show it: a location that is still only a
 * guess (`lastAuto` holds the guesses by rating id) isn't something you wrote,
 * so it isn't written into the box.
 */
export function withoutGuessedLocations(form, lastAuto) {
  const isGuess = (id, location) => !!location && lastAuto.get(id) === location;
  return {
    ...form,
    ...(isGuess('primary', form.location) ? { location: '', coordinates: '' } : {}),
    additionalRatings: form.additionalRatings.map((r) =>
      isGuess(r.id, r.location) ? { ...r, location: '', coordinates: '' } : r),
  };
}

/**
 * What a location line in the Text tab says to mean where you are. A block
 * with no location line gets none; this is how to ask for yours.
 */
export const HERE_LOCATION = '[here]';

export function isHereLocation(location) {
  return String(location ?? '').trim().toLowerCase() === HERE_LOCATION;
}

/** Whether any rating on the form still says [here] rather than a place. */
export function hasHereLocations(form) {
  return ratingIdsOf(form).some((id) => isHereLocation(readRatingField(form, id, 'location')));
}

/**
 * Swap every [here] on the form for where you are — `here` is
 * { location, coordinates } — or for no location when that isn't known, so the
 * placeholder itself is never saved. Ratings are re-read as they go, since
 * filling in one can carry to the ratings linked to it.
 */
export function fillHereLocations(form, here) {
  const patch = here?.location
    ? { location: here.location, coordinates: here.coordinates || '' }
    : { location: '', coordinates: '' };
  let next = form;
  for (const id of ratingIdsOf(form)) {
    if (!isHereLocation(readRatingField(next, id, 'location'))) continue;
    next = applyLinkedChange(next, id, 'location', patch);
  }
  return next;
}

export function applyAutoLocations(form, suggestFor, lastAuto, { isEdit = false, dismissed = new Set() } = {}) {
  let next = form;
  const guesses = new Map(lastAuto);

  const candidates = [];
  if (!isEdit) {
    candidates.push({
      id: 'primary', restaurantName: form.restaurantName, location: form.location, coordinates: form.coordinates,
    });
  }
  for (const r of form.additionalRatings) {
    if (!r.originalUuid) {
      candidates.push({ id: r.id, restaurantName: r.restaurantName, location: r.location, coordinates: r.coordinates });
    }
  }

  for (const { id, restaurantName, location, coordinates } of candidates) {
    if (dismissed.has(id)) continue;
    const current = String(location ?? '');
    if (current !== '' && current !== guesses.get(id)) continue;
    const guess = suggestFor(restaurantName || '');
    if (!guess) continue;
    const name = guess.location || '';
    const point = guess.coordinates || '';
    if (!name && !point) continue;
    // Same as what's there already: say nothing, or re-applying would hand
    // back a new form on every render and never settle.
    if (name === current && point === String(coordinates ?? '')) continue;
    // A point with no name records where you were and leaves the field alone.
    next = applyLinkedChange(next, id, 'location',
      name ? { location: name, coordinates: point } : { coordinates: point },
      { userEdit: false });
    guesses.set(id, name);
  }
  return { form: next, lastAuto: guesses };
}

function readScoreAndCategory(form, id) {
  if (id === 'primary') return { score: form.primaryRating.score, ratingCategory: form.primaryRating.ratingCategory };
  const r = form.additionalRatings.find((x) => x.id === id);
  return r ? { score: r.score, ratingCategory: r.ratingCategory } : null;
}

/**
 * Move a rating to another category. A re-rating — the same food rated again
 * under a different category — starts out with the original's score, which
 * means something else on the new category's scale. So when its score is still
 * that untouched copy, it becomes the original score converted to the new
 * scale: a guess to adjust rather than a number to remember to fix.
 */
export function applyRatingCategory(form, ratingId, patch, categoriesMap) {
  const next = applyLinkedChange(form, ratingId, 'ratingCategory', patch);
  if (ratingId === 'primary' || !patch.ratingCategory || !categoriesMap) return next;

  const rating = form.additionalRatings.find((r) => r.id === ratingId);
  if (!rating?.isIdentical) return next;

  const leaderId = rating.linkParentId
    ?? (rating.groupId === 'primary'
      ? 'primary'
      : form.additionalRatings.find((r) => r.groupId === rating.groupId && !r.isIdentical)?.id);
  const leader = leaderId != null ? readScoreAndCategory(form, leaderId) : null;
  if (!leader || leader.score === '' || leader.score == null) return next;

  const untouched = rating.score === '' || String(rating.score) === String(leader.score)
    || (rating.linkedFields || []).includes('score');
  if (!untouched) return next;

  const converted = convertBetweenScales(leader.score, leader.ratingCategory || '', patch.ratingCategory, categoriesMap);
  if (!Number.isFinite(converted)) return next;
  const guess = String(roundToValidScore(converted));
  if (guess === String(rating.score)) return next;
  // Written as an edit, so the guess stops following the original's raw score.
  return applyLinkedChange(next, ratingId, 'score', { score: guess });
}

function hasLinkedChildren(form, ownerId, field) {
  return form.additionalRatings.some(
    (r) => r.linkParentId === ownerId && (r.linkedFields || []).includes(field)
  );
}

/**
 * Flatten the form's parent/child links into `{ parent, child, field }` triples
 * keyed by whatever `keyByRatingId` maps each rating to — a `uuid:…` key for
 * entries that already exist, a `new:group:index` position for ones this save
 * is about to create (their UUIDs don't exist until the write happens).
 */
export function buildLinkPlan(form, keyByRatingId) {
  const links = [];
  for (const r of form.additionalRatings) {
    if (!r.linkParentId || !(r.linkedFields || []).length) continue;
    const child = keyByRatingId.get(r.id);
    const parent = keyByRatingId.get(r.linkParentId);
    if (!child || !parent || child === parent) continue;
    for (const field of r.linkedFields) links.push({ parent, child, field });
  }
  // `keys` scopes the write: only ratings that were on screen get re-decided.
  return { links, keys: Array.from(keyByRatingId.values()) };
}

// ── Additional-rating field helpers ──────────────────────────────────────────

function getPrimarySource(form) {
  return {
    ratingCategory: form.primaryRating.ratingCategory,
    newCategoryName: form.primaryRating.newCategoryName,
    score: form.primaryRating.score,
    restaurantName: form.restaurantName,
    specifier: form.specifier,
    location: form.location,
    coordinates: form.coordinates,
    dateRated: form.dateRated,
    dateRatedMs: form.dateRatedMs ?? null,
    additionalInfo: form.additionalInfo,
    picture: form.picture,
  };
}

function makeAdditionalRating(source, linkParentId = null) {
  const id = Date.now() + Math.random();
  return {
    id,
    groupId: String(id),
    isIdentical: false,
    linkParentId,
    linkedFields: linkParentId ? [...LINKABLE_FIELDS] : [],
    ratingCategory: source.ratingCategory ?? '',
    newCategoryName: source.newCategoryName ?? null,
    score: source.score ?? '',
    restaurantName: source.restaurantName ?? '',
    specifier: source.specifier ?? '',
    location: source.location ?? '',
    coordinates: source.coordinates ?? '',
    dateRated: source.dateRated ?? '',
    dateRatedMs: source.dateRatedMs ?? null,
    additionalInfo: source.additionalInfo ?? '',
    picture: source.picture ?? '',
  };
}

function makeIdenticalRating(source, groupId, linkParentId = null) {
  return {
    id: Date.now() + Math.random(),
    groupId,
    isIdentical: true,
    linkParentId,
    linkedFields: linkParentId ? [...LINKABLE_FIELDS] : [],
    ratingCategory: source.ratingCategory ?? '',
    newCategoryName: source.newCategoryName ?? null,
    score: source.score ?? '',
    restaurantName: source.restaurantName ?? '',
    specifier: source.specifier ?? '',
    location: source.location ?? '',
    coordinates: source.coordinates ?? '',
    dateRated: source.dateRated ?? '',
    dateRatedMs: source.dateRatedMs ?? null,
    additionalInfo: source.additionalInfo ?? '',
    picture: source.picture ?? '',
  };
}

// ── Bulk-add reconstruction helpers ───────────────────────────────────────────

function buildIdenticalGroups(entries) {
  const byUuid = new Map(entries.map((e) => [e.uuid, e]));
  const visited = new Set();
  const groups = [];
  for (const entry of entries) {
    if (visited.has(entry.uuid)) continue;
    const group = [];
    const queue = [entry];
    while (queue.length > 0) {
      const curr = queue.shift();
      if (visited.has(curr.uuid)) continue;
      visited.add(curr.uuid);
      group.push(curr);
      for (const uid of (curr.identicals || [])) {
        const neighbor = byUuid.get(uid);
        if (neighbor && !visited.has(uid)) queue.push(neighbor);
      }
    }
    groups.push(group);
  }
  return groups;
}

function entriesToForm(entries) {
  if (!entries || entries.length === 0) return entryToForm(null);
  const groups = buildIdenticalGroups(entries);
  const primaryEntry = groups[0][0];

  const shared = {
    restaurantName: primaryEntry.restaurantName || '',
    specifier: primaryEntry.specifier || '',
    location: primaryEntry.location || '',
    coordinates: primaryEntry.coordinates || '',
    dateRated: msToDateInput(primaryEntry.dateRated),
    dateRatedMs: primaryEntry.dateRated ?? Date.now(),
    additionalInfo: primaryEntry.additionalInfo || '',
    picture: primaryEntry.picture || '',
  };

  const primaryRating = {
    ratingCategory: primaryEntry.ratingCategory || '',
    newCategoryName: null,
    score: primaryEntry.score != null ? String(primaryEntry.score) : '',
  };

  function entryToAdditional(e, groupId, isIdentical) {
    return {
      id: Date.now() + Math.random(),
      groupId,
      isIdentical,
      linkParentId: null,
      linkedFields: [],
      originalUuid: e.uuid,
      ratingCategory: e.ratingCategory || '',
      newCategoryName: null,
      score: e.score != null ? String(e.score) : '',
      restaurantName: e.restaurantName || '',
      specifier: e.specifier || '',
      location: e.location || '',
      coordinates: e.coordinates || '',
      dateRated: msToDateInput(e.dateRated),
      dateRatedMs: e.dateRated ?? Date.now(),
      additionalInfo: e.additionalInfo || '',
      picture: e.picture || '',
    };
  }

  const additionalRatings = [];

  for (const e of groups[0].slice(1)) {
    additionalRatings.push(entryToAdditional(e, 'primary', true));
  }

  for (const group of groups.slice(1)) {
    const groupId = String(Date.now() + Math.random());
    for (let i = 0; i < group.length; i++) {
      additionalRatings.push(entryToAdditional(group[i], groupId, i > 0));
    }
  }

  // Restore field links from the leaders' stored maps. They're persisted
  // leader → followers; the form needs the inverse, follower → leader + fields.
  const idByUuid = new Map([[primaryEntry.uuid, 'primary']]);
  for (const r of additionalRatings) idByUuid.set(r.originalUuid, r.id);

  const inbound = new Map(); // follower form id → { linkParentId, linkedFields }
  for (const e of entries) {
    const leaderId = idByUuid.get(e.uuid);
    if (leaderId === undefined) continue;
    for (const [field, followerUuids] of Object.entries(e.linkedFields || {})) {
      if (!LINKABLE_FIELDS.includes(field)) continue;
      for (const followerUuid of followerUuids) {
        const followerId = idByUuid.get(followerUuid);
        if (followerId === undefined || followerId === leaderId) continue;
        const existing = inbound.get(followerId);
        // An entry can only follow one leader; first one named wins.
        if (existing && existing.linkParentId !== leaderId) continue;
        if (existing) existing.linkedFields.push(field);
        else inbound.set(followerId, { linkParentId: leaderId, linkedFields: [field] });
      }
    }
  }

  const linked = additionalRatings.map((r) => {
    const link = inbound.get(r.id);
    return link ? { ...r, linkParentId: link.linkParentId, linkedFields: link.linkedFields } : r;
  });

  return { ...shared, primaryRating, primaryOriginalUuid: primaryEntry.uuid, additionalRatings: linked };
}

// ── Text mode ────────────────────────────────────────────────────────────────

/**
 * The fields text mode overwrites every time; picture and identicals stay in
 * the form. The date is handled apart from these because it's optional in the
 * text — no date line means "leave it as it is", not "clear it".
 */
const TEXT_FIELDS = ['restaurantName', 'location', 'specifier', 'score', 'ratingCategory', 'additionalInfo'];

function readRatingField(form, ratingId, field) {
  if (ratingId === 'primary') {
    if (field === 'score' || field === 'ratingCategory') return form.primaryRating[field] ?? '';
    return form[field] ?? '';
  }
  const rating = form.additionalRatings.find((r) => r.id === ratingId);
  return rating ? (rating[field] ?? '') : undefined;
}

/** Flatten the form into the neutral shape textModeUtils renders. */
export function formToRatings(form) {
  return [
    {
      id: 'primary',
      restaurantName: form.restaurantName || '',
      location: form.location || '',
      specifier: form.specifier || '',
      score: form.primaryRating.score || '',
      ratingCategory: form.primaryRating.ratingCategory || '',
      additionalInfo: form.additionalInfo || '',
      dateRated: form.dateRated || '',
    },
    ...form.additionalRatings.map((r) => ({
      id: r.id,
      restaurantName: r.restaurantName || '',
      location: r.location || '',
      specifier: r.specifier || '',
      score: r.score || '',
      ratingCategory: r.ratingCategory || '',
      additionalInfo: r.additionalInfo || '',
      dateRated: r.dateRated || '',
    })),
  ];
}

/**
 * Fold edited text back into the form. Each line is matched to the rating it
 * was rendered from, so editing a line edits that rating rather than making a
 * new one; lines with no match become new ratings. A rating whose line was
 * deleted is deliberately left alone — removing text never deletes data.
 *
 * Values are written through applyLinkedChange, so text edits respect field
 * links exactly like typing in the form does: changing a leader carries to its
 * followers, and giving a follower its own value unlinks that one field.
 */
export function applyTextToForm(form, text, categories, baselineLines) {
  const { ratings, errors, warnings, blocks } = parseText(text, categories);
  const currentTexts = String(text ?? '').split(/\r?\n/);
  const matched = alignLines(baselineLines.map((line) => line.text), currentTexts);

  let next = form;
  const idByLine = new Map();
  const pending = [];

  /**
   * Coordinates are where one location is, so a location rewritten in the box
   * leaves them behind — the same as writing in the field.
   */
  function patchFor(field, value) {
    return field === 'location' ? { location: value, coordinates: '' } : { [field]: value };
  }

  /** A block with no date line leaves whatever date the rating already had. */
  function applyDate(current, id, dateRated) {
    if (!dateRated || readRatingField(current, id, 'dateRated') === dateRated) return current;
    return applyLinkedChange(current, id, 'dateRated', {
      dateRated,
      dateRatedMs: dateInputToMs(dateRated),
    });
  }

  for (const parsed of ratings) {
    const baseIndex = matched[parsed.lineNumber - 1];
    const id = baseIndex >= 0 ? (baselineLines[baseIndex]?.id ?? null) : null;
    const values = {
      restaurantName: parsed.restaurantName,
      location: parsed.location,
      specifier: parsed.specifier,
      score: parsed.score,
      ratingCategory: parsed.ratingCategory,
      additionalInfo: parsed.additionalInfo,
    };

    const exists = id !== null && readRatingField(next, id, 'specifier') !== undefined;
    if (exists) {
      for (const field of TEXT_FIELDS) {
        if (readRatingField(next, id, field) === values[field]) continue;
        next = applyLinkedChange(next, id, field, patchFor(field, values[field]));
      }
      next = applyDate(next, id, parsed.dateRated);
      idByLine.set(parsed.lineNumber, id);
    } else {
      pending.push({ values, dateRated: parsed.dateRated, lineNumber: parsed.lineNumber });
    }
  }

  // A brand new entry starts with a blank primary rating and no line of its
  // own. Fill that slot first so typing in text mode doesn't leave an empty
  // rating stranded next to the one you actually wrote.
  const claimed = new Set(idByLine.values());
  const primaryIsBlank = !claimed.has('primary') &&
    ['specifier', 'score', 'ratingCategory', 'additionalInfo']
      .every((field) => !readRatingField(next, 'primary', field));

  if (primaryIsBlank && pending.length > 0) {
    const first = pending.shift();
    for (const field of TEXT_FIELDS) {
      if (readRatingField(next, 'primary', field) === first.values[field]) continue;
      next = applyLinkedChange(next, 'primary', field, patchFor(field, first.values[field]));
    }
    next = applyDate(next, 'primary', first.dateRated);
    idByLine.set(first.lineNumber, 'primary');
  } else if (primaryIsBlank) {
    // Only a restaurant/location typed so far — still worth keeping.
    const header = blocks.find((b) => b.ratingCount === 0);
    if (header) {
      for (const field of ['restaurantName', 'location']) {
        if (readRatingField(next, 'primary', field) === header[field]) continue;
        next = applyLinkedChange(next, 'primary', field, patchFor(field, header[field]));
      }
      next = applyDate(next, 'primary', header.dateRated);
    }
  }

  if (pending.length > 0) {
    const additions = pending.map(({ values, dateRated, lineNumber }) => {
      const rating = {
        ...makeAdditionalRating(values),
        dateRated: dateRated || form.dateRated,
        dateRatedMs: dateRated ? dateInputToMs(dateRated) : (form.dateRatedMs ?? null),
      };
      idByLine.set(lineNumber, rating.id);
      return rating;
    });
    next = { ...next, additionalRatings: [...next.additionalRatings, ...additions] };
  }

  const lines = currentTexts.map((lineText, i) => ({
    text: lineText,
    id: idByLine.get(i + 1) ?? null,
  }));

  return { form: next, errors, warnings, lines };
}

// ── Component ─────────────────────────────────────────────────────────────────


export default function AddEditEntryModal({
  open,
  entry,
  initialEntries,
  prefill,      // add mode only: an entry to start the new one from (Clone)
  prefillTitle, // add mode only: what to call the dialog when starting from `prefill`
  prefillText,  // add mode only: ratings written out as text (from Notes); opens on the Text tab with them
  categories,
  foodEntries = [],
  onSave,
  onClone,      // edit mode only: (entry) => void, closes this and opens a clone
  onSaveGroups,
  onBulkSave,
  onAddCategory,
  onClose,
  loading,
  saveError,
  showAdvancedByDefault = false,
  picturesFolderId,
}) {
  const isEdit = !!entry;
  const isBulkEdit = !!onBulkSave;

  const restaurantSuggestions = useMemo(() =>
    [...new Set(foodEntries.map((e) => e.restaurantName).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [foodEntries]);
  const foodNameSuggestions = useMemo(() =>
    [...new Set(foodEntries.map((e) => e.specifier).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [foodEntries]);
  const locationSuggestions = useMemo(() =>
    [...new Set(foodEntries.map((e) => e.location).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [foodEntries]);
  const restaurantLocations = useMemo(() => buildRestaurantLocations(foodEntries), [foodEntries]);

  // ── Location guesses ──────────────────────────────────────────────────────
  // Every rating being created with no location gets one: the nearest branch
  // of the restaurant named, else where it was last rated, else where you are.
  // `lastGuessRef` remembers what was guessed per rating, which is how a guess
  // is told apart from something you typed — only guesses get replaced.
  // A phone is where you are when you eat, so it guesses on its own; at a
  // computer the location button asks. `dismissedRef` holds the ratings whose
  // location you emptied — those stop being guessed at for the rest of the
  // dialog.
  const [autoLocationPref] = useDevicePreference(AUTO_LOCATION_KEY, 'on', AUTO_LOCATION_VALUES);
  const locationEnabled = autoLocationPref === 'on';
  const onDevice = useMediaQuery('(pointer: coarse)');
  const autoLocation = useAutoLocation({
    open,
    enabled: locationEnabled,
    auto: onDevice,
    knownLocations: locationSuggestions,
    restaurantLocations,
  });
  const lastGuessRef = useRef(new Map());
  const dismissedRef = useRef(new Set());
  // Which location each rating's coordinates describe: write somewhere else in
  // the field and they're no longer where that is.
  const coordsForRef = useRef(new Map());
  const [locating, setLocating] = useState(false);
  const [hereFailed, setHereFailed] = useState(false);
  const submittingRef = useRef(false);

  function fillGuessedLocations(target) {
    const result = applyAutoLocations(target, autoLocation.suggestFor, lastGuessRef.current, {
      isEdit,
      dismissed: dismissedRef.current,
    });
    lastGuessRef.current = result.lastAuto;
    for (const [id, location] of result.lastAuto) coordsForRef.current.set(id, location);
    return result.form;
  }

  /**
   * The location field's own edits. Coordinates are where one particular place
   * is, so writing a different place drops them, and emptying the field drops
   * them too.
   */
  function changeLocation(ownerId, value) {
    highlightedSuggestionsRef.current.location = '';
    if (value === '') {
      dismissedRef.current.add(ownerId);
      coordsForRef.current.delete(ownerId);
      setForm((f) => applyLinkedChange(f, ownerId, 'location', { location: '', coordinates: '' }));
      return;
    }
    dismissedRef.current.delete(ownerId);
    const keepCoordinates = value === coordsForRef.current.get(ownerId);
    setForm((f) => applyLinkedChange(f, ownerId, 'location', keepCoordinates
      ? { location: value }
      : { location: value, coordinates: '' }));
  }

  /** The location button: name where the device is, and record the point. */
  async function useCurrentLocation(ownerId) {
    setLocating(true);
    try {
      const guess = await autoLocation.locate();
      if (!guess?.location) return;
      // Asked for, so it counts as typed: a branch lookup landing later
      // mustn't move a location you pressed the button for.
      dismissedRef.current.delete(ownerId);
      lastGuessRef.current.delete(ownerId);
      coordsForRef.current.set(ownerId, guess.location);
      setForm((f) => applyLinkedChange(f, ownerId, 'location', {
        location: guess.location,
        coordinates: guess.coordinates || '',
      }));
    } finally {
      setLocating(false);
    }
  }
  const categoriesMap = useMemo(() => new Map(categories.map((c) => [c.uuid, c])), [categories]);

  const [form, setForm] = useState(entryToForm(null));
  const [showAdvanced, setShowAdvanced] = useState(showAdvancedByDefault);
  const [showIdenticalsEditor, setShowIdenticalsEditor] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [filenameLookup, setFilenameLookup] = useState('');
  const [filenameLookupStatus, setFilenameLookupStatus] = useState(null); // 'found' | 'not_found' | 'searching'
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lastUnlink, setLastUnlink] = useState(null);
  const [mode, setMode] = useState('form');
  const [text, setText] = useState('');
  const [textErrors, setTextErrors] = useState([]);
  const [textWarnings, setTextWarnings] = useState([]);
  const textRef = useRef('');
  const textBaselineRef = useRef([]);
  const textDirtyRef = useRef(false);
  const photoInputRef = useRef(null);
  const photoGalleryRef = useRef(null);
  const highlightedSuggestionsRef = useRef({});

  useEffect(() => {
    if (open) {
      // A clone carries a category, which lives in the advanced fields in add
      // mode — show them so what's being copied isn't hidden.
      setShowAdvanced(showAdvancedByDefault || (!entry && !!prefill));
      setShowIdenticalsEditor(false);
      setLastUnlink(null);
      setMode('form');
      setTextErrors([]);
      setTextWarnings([]);
      setHereFailed(false);
      textDirtyRef.current = false;
      lastGuessRef.current = new Map();
      dismissedRef.current = new Set();
      coordsForRef.current = new Map();
      setFormKey((k) => k + 1);
      if (!entry && initialEntries && initialEntries.length > 0) {
        setForm(entriesToForm(initialEntries));
      } else if (!entry && prefill) {
        setForm(cloneEntryToForm(prefill));
      } else {
        setForm(entryToForm(entry));
      }
      // Written elsewhere: start on the Text tab with it, as if just typed
      // there, so switching tabs or saving reads it in.
      if (!entry && prefillText) {
        textBaselineRef.current = [];
        textRef.current = prefillText;
        textDirtyRef.current = true;
        setText(prefillText);
        setMode('text');
      }
    }
  }, [open, entry, initialEntries, prefill, prefillText, showAdvancedByDefault]);

  // Once typing settles, look up branches for the restaurants named and fill
  // in guesses; again whenever a lookup lands. Returns the same form when
  // there's nothing to change, so this doesn't loop.
  const newRestaurantNames = [
    ...(isEdit ? [] : [form.restaurantName]),
    ...form.additionalRatings.filter((r) => !r.originalUuid).map((r) => r.restaurantName),
  ].filter(Boolean);
  const newNamesKey = JSON.stringify(newRestaurantNames);
  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => {
      autoLocation.request(JSON.parse(newNamesKey));
      setForm((f) => fillGuessedLocations(f));
    }, 700);
    return () => clearTimeout(timer);
  }, [open, form, newNamesKey, autoLocation.suggestFor, autoLocation.request]); // eslint-disable-line react-hooks/exhaustive-deps

  function setShared(field, value) {
    setForm((f) => applyLinkedChange(f, 'primary', field, { [field]: value }));
  }

  function setPrimary(field, value) {
    setForm((f) => applyLinkedChange(f, 'primary', field, { [field]: value }));
  }

  function setAdditional(idx, field, value) {
    setForm((f) => {
      const target = f.additionalRatings[idx];
      if (!target) return f;
      return applyLinkedChange(f, target.id, field, { [field]: value });
    });
  }

  function setDate(ownerId, value) {
    setForm((f) => applyLinkedChange(f, ownerId, 'dateRated', {
      dateRated: value,
      dateRatedMs: dateInputToMs(value),
    }));
  }

  // ── Link toggling ───────────────────────────────────────────────────────────

  function unlinkField(ownerId, field) {
    const childIds = form.additionalRatings
      .filter((r) => r.linkParentId === ownerId && (r.linkedFields || []).includes(field))
      .map((r) => r.id);
    if (childIds.length === 0) return;
    setForm((f) => ({
      ...f,
      additionalRatings: f.additionalRatings.map((r) =>
        childIds.includes(r.id)
          ? { ...r, linkedFields: r.linkedFields.filter((x) => x !== field) }
          : r
      ),
    }));
    setLastUnlink({ ownerId, field, childIds });
  }

  function undoUnlink() {
    if (!lastUnlink) return;
    const { field, childIds } = lastUnlink;
    setForm((f) => ({
      ...f,
      additionalRatings: f.additionalRatings.map((r) =>
        childIds.includes(r.id) && !(r.linkedFields || []).includes(field)
          ? { ...r, linkedFields: [...(r.linkedFields || []), field] }
          : r
      ),
    }));
    setLastUnlink(null);
  }

  /**
   * The subtle grey button that lives inside a leader's input: unlinks that one
   * field from every rating following it. Sticks around as an undo right after
   * a click, then disappears once you unlink something else or close.
   */
  function linkAdornment(ownerId, field) {
    const linked = hasLinkedChildren(form, ownerId, field);
    const undoable = !linked && lastUnlink?.ownerId === ownerId && lastUnlink?.field === field;
    if (!linked && !undoable) return null;
    const count = form.additionalRatings.filter(
      (r) => r.linkParentId === ownerId && (r.linkedFields || []).includes(field)
    ).length;
    return (
      <Tooltip title={linked
        ? `Also changes ${count} linked rating${count === 1 ? '' : 's'} — click to unlink`
        : 'Undo unlink'}>
        <IconButton
          size="small"
          tabIndex={-1}
          onClick={() => (linked ? unlinkField(ownerId, field) : undoUnlink())}
          sx={{ color: 'text.disabled', p: 0.25, '&:hover': { color: 'text.secondary' } }}
        >
          {linked ? <LinkIcon sx={{ fontSize: '1rem' }} /> : <LinkOffIcon sx={{ fontSize: '1rem' }} />}
        </IconButton>
      </Tooltip>
    );
  }

  /** InputProps carrying the link button, or undefined when there's nothing to show. */
  function linkInputProps(ownerId, field, adornmentSx) {
    const button = linkAdornment(ownerId, field);
    if (!button) return undefined;
    return {
      endAdornment: <InputAdornment position="end" sx={adornmentSx}>{button}</InputAdornment>,
    };
  }

  /** Append the link button to an Autocomplete's existing end adornment. */
  function withLinkAdornment(params, ownerId, field) {
    const button = linkAdornment(ownerId, field);
    if (!button) return params.InputProps;
    return {
      ...params.InputProps,
      endAdornment: (
        <>
          {button}
          {params.InputProps?.endAdornment}
        </>
      ),
    };
  }

  function suggestionCommitProps(field, onChange) {
    return {
      onHighlightChange: (_, option) => {
        highlightedSuggestionsRef.current[field] = option || '';
      },
      onKeyDown: (event) => {
        if (event.key !== 'Tab') return;
        const option = highlightedSuggestionsRef.current[field];
        if (option) onChange(field, option);
      },
    };
  }

  async function handleFilenameLookup(onChange) {
    const name = filenameLookup.trim();
    if (!name || !picturesFolderId) return;
    setFilenameLookupStatus('searching');
    try {
      const fileId = await findFileInFolder(picturesFolderId, name);
      if (fileId) {
        onChange('picture', fileId);
        setFilenameLookup('');
        setFilenameLookupStatus('found');
        setTimeout(() => setFilenameLookupStatus(null), 2000);
      } else {
        setFilenameLookupStatus('not_found');
      }
    } catch {
      setFilenameLookupStatus('not_found');
    }
  }

  async function handlePhotoSelect(file, onChange) {
    if (!file || !picturesFolderId) return;
    setPhotoUploading(true);
    try {
      const fileId = await uploadPhoto(picturesFolderId, crypto.randomUUID(), file);
      onChange('picture', fileId);
    } catch (err) {
      console.error('Photo upload failed:', err);
    } finally {
      setPhotoUploading(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  }

  function addAdditionalRating() {
    setForm((f) => ({
      ...f,
      additionalRatings: [...f.additionalRatings, makeAdditionalRating(getPrimarySource(f), 'primary')],
    }));
  }

  function addIdenticalRating() {
    setForm((f) => ({
      ...f,
      additionalRatings: [
        ...f.additionalRatings,
        makeIdenticalRating(getPrimarySource(f), 'primary', 'primary'),
      ],
    }));
  }

  function addAdditionalFromEntry(idx) {
    setForm((f) => {
      const src = f.additionalRatings[idx];
      if (!src) return f;
      return { ...f, additionalRatings: [...f.additionalRatings, makeAdditionalRating(src, src.id)] };
    });
  }

  function addIdenticalOfEntry(idx) {
    setForm((f) => {
      const src = f.additionalRatings[idx];
      if (!src) return f;
      return {
        ...f,
        additionalRatings: [...f.additionalRatings, makeIdenticalRating(src, src.groupId, src.id)],
      };
    });
  }

  function removeAdditionalRating(idx) {
    setForm((f) => {
      const removed = f.additionalRatings[idx];
      const next = [...f.additionalRatings];
      next.splice(idx, 1);
      // Anything that was following the removed rating is on its own now.
      return {
        ...f,
        additionalRatings: next.map((r) =>
          removed && r.linkParentId === removed.id
            ? { ...r, linkParentId: null, linkedFields: [] }
            : r
        ),
      };
    });
  }

  // ── Category selection ──────────────────────────────────────────────────────

  /** Category and its pending new-category name always move together. */
  function setCategory(target, patch) {
    setForm((f) => {
      if (target === 'primary') return applyLinkedChange(f, 'primary', 'ratingCategory', patch);
      const idx = parseInt(target.replace('additional-', ''), 10);
      const rating = f.additionalRatings[idx];
      if (!rating) return f;
      return applyRatingCategory(f, rating.id, patch, categoriesMap);
    });
  }

  function applyCategory(target, uuid) {
    setCategory(target, { ratingCategory: uuid, newCategoryName: null });
  }

  function applyNewCategoryName(target, name) {
    setCategory(target, { ratingCategory: '', newCategoryName: name || null });
  }

  function makeRatingCategoryChangeHandler(target) {
    return (uuid, newName) => {
      if (newName) {
        applyNewCategoryName(target, newName);
      } else {
        applyCategory(target, uuid || '');
      }
    };
  }

  // ── Text mode ───────────────────────────────────────────────────────────────

  /** Render the current ratings into the box and remember what each line was. */
  function enterTextMode() {
    const lines = generateTextLines(formToRatings(withoutGuessedLocations(form, lastGuessRef.current)), categories);
    const rendered = lines.map((line) => line.text).join('\n');
    textBaselineRef.current = lines;
    textRef.current = rendered;
    textDirtyRef.current = false;
    setText(rendered);
    setTextErrors([]);
    setTextWarnings([]);
    setMode('text');
  }

  /**
   * Fold any pending text edits into the form and hand back the updated form,
   * so the submit path can use it without waiting for the state to flush.
   */
  function commitText() {
    if (!textDirtyRef.current) return form;
    const result = applyTextToForm(form, textRef.current, categories, textBaselineRef.current);
    textBaselineRef.current = result.lines;
    textDirtyRef.current = false;
    setTextErrors(result.errors);
    setTextWarnings(result.warnings);
    // What the box says is what you meant: a block with no location line has
    // no location, so nothing written here is ever guessed at afterwards.
    for (const id of ratingIdsOf(result.form)) dismissedRef.current.add(id);
    // Unless it says [here]: that's asking for where you are. Known already,
    // it's filled in now; otherwise the form shows [here] until it's found.
    let next = result.form;
    setHereFailed(false);
    if (hasHereLocations(next)) {
      if (autoLocation.here?.location) next = fillHereLocations(next, autoLocation.here);
      else locateForHere();
    }
    setForm(next);
    return next;
  }

  /** Find where you are for the ratings still saying [here]. */
  async function locateForHere() {
    setLocating(true);
    try {
      const here = await autoLocation.locate();
      if (!here?.location) setHereFailed(true);
      setForm((f) => fillHereLocations(f, here));
      return here;
    } finally {
      setLocating(false);
    }
  }

  function handleModeChange(nextMode) {
    if (nextMode === mode) return;
    if (nextMode === 'text') enterTextMode();
    else { commitText(); setMode('form'); }
  }

  function renderTextMode() {
    return (
      <Box>
        <TextField
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            textRef.current = e.target.value;
            textDirtyRef.current = true;
          }}
          onBlur={commitText}
          fullWidth
          multiline
          minRows={10}
          spellCheck={false}
          autoComplete="off"
          InputProps={{ sx: { fontFamily: 'monospace', fontSize: '0.85rem', lineHeight: 1.6 } }}
          placeholder={"Zorba's\nDenver\nGyro 8 greek really tender\n  Fries 5 too salty\n9/1"}
        />
        <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
          Restaurant, then location, then one rating per line:
          {' '}<Box component="span" sx={{ fontFamily: 'monospace' }}>food  score  category  notes</Box>.
          Indent a line to log it as part of the rating above it. A blank line starts a new restaurant.
          {' '}<Box component="span" sx={{ fontFamily: 'monospace' }}>?</Box>
          {' '}stands in for a score you haven't decided on yet.
          Categories are only matched to ones you already have — never created; a name used in
          more than one place means the one fewest steps in, so write
          {' '}<Box component="span" sx={{ fontFamily: 'monospace' }}>breakfast &gt; egg</Box>
          {' '}for another. Square brackets say where the category ends —
          {' '}<Box component="span" sx={{ fontFamily: 'monospace' }}>[french toast]</Box>{' '}— and
          {' '}<Box component="span" sx={{ fontFamily: 'monospace' }}>[]</Box>{' '}means none, leaving
          the rest as notes. A line of its own holding nothing but a date —
          {' '}<Box component="span" sx={{ fontFamily: 'monospace' }}>9/1</Box>{' '}(this year) or
          {' '}<Box component="span" sx={{ fontFamily: 'monospace' }}>9/1/25</Box>{' '}— dates what is
          above it: the one rating it sits under, the whole restaurant when it closes one, or every
          restaurant above it that hasn't said otherwise. A backslash makes the next character plain
          text —{' '}<Box component="span" sx={{ fontFamily: 'monospace' }}>{'\\3 cheese pasta 8'}</Box>{' '}is
          a food called "3 cheese pasta", not a score of 3.
        </Typography>
        {autoLocationPref === 'on' && (
          <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <PlaceIcon sx={{ fontSize: '0.9rem' }} />
            <span>
              A block with no location line is saved without one. Write
              {' '}<Box component="span" sx={{ fontFamily: 'monospace' }}>{HERE_LOCATION}</Box>{' '}
              as the location line to use where you are.
            </span>
          </Typography>
        )}
        {textErrors.length > 0 && (
          <Alert severity="warning" sx={{ mt: 1.5 }}>
            {textErrors.map((err) => (
              <div key={err.lineNumber}>Line {err.lineNumber}: {err.message}</div>
            ))}
          </Alert>
        )}
        {textWarnings.length > 0 && (
          <Alert severity="info" sx={{ mt: 1.5 }}>
            {textWarnings.map((warning) => (
              <div key={warning.lineNumber}>Line {warning.lineNumber}: {warning.message}</div>
            ))}
          </Alert>
        )}
      </Box>
    );
  }

  // ── Submit ──────────────────────────────────────────────────────────────────

  async function handleSubmit(e) {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      // Text edits are folded in first, so both tabs save the same thing.
      // Guesses too, in case a restaurant was named less than a moment ago.
      let form = fillGuessedLocations(commitText());
      // A [here] still waiting on where you are is waited for, never saved.
      if (hasHereLocations(form)) form = fillHereLocations(form, await locateForHere());
      saveForm(form);
    } finally {
      submittingRef.current = false;
    }
  }

  function saveForm(form) {

    // Resolve a pending new-category name to a UUID, deduped by lowercase name.
    const newCatCache = new Map();
    function resolveCategory(newCategoryName, existingUuid) {
      if (!newCategoryName) return existingUuid || '';
      const key = newCategoryName.trim().toLowerCase();
      if (newCatCache.has(key)) return newCatCache.get(key);
      const cat = onAddCategory({ name: newCategoryName.trim(), dateRated: Date.now() });
      const uuid = cat?.uuid || '';
      newCatCache.set(key, uuid);
      return uuid;
    }

    function toNewEntry(r) {
      return {
        restaurantName: r.restaurantName,
        specifier: r.specifier,
        location: r.location,
        coordinates: r.coordinates || '',
        dateRated: r.dateRatedMs ?? dateInputToMs(r.dateRated),
        additionalInfo: r.additionalInfo,
        picture: r.picture,
        ratingCategory: resolveCategory(r.newCategoryName, r.ratingCategory),
        score: r.score !== '' ? r.score : null,
      };
    }

    if (isEdit) {
      const resolvedCategoryUuid = resolveCategory(
        form.primaryRating.newCategoryName,
        form.primaryRating.ratingCategory,
      );
      const resolvedPrimary = { ...form.primaryRating, ratingCategory: resolvedCategoryUuid };
      const updates = computeDiff(entry, form, resolvedPrimary);

      const primaryNew = form.additionalRatings.filter((r) => r.groupId === 'primary');
      const otherNewByGroup = new Map();
      for (const r of form.additionalRatings.filter((r) => r.groupId !== 'primary')) {
        if (!otherNewByGroup.has(r.groupId)) otherNewByGroup.set(r.groupId, []);
        otherNewByGroup.get(r.groupId).push(r);
      }
      const newGroupData = [];
      const newGroupRatings = [];
      if (primaryNew.length > 0) {
        newGroupData.push({ entries: primaryNew.map(toNewEntry), existingUuids: [entry.uuid] });
        newGroupRatings.push(primaryNew);
      }
      for (const [, g] of otherNewByGroup) {
        newGroupData.push({ entries: g.map(toNewEntry), existingUuids: [] });
        newGroupRatings.push(g);
      }

      // Existing followers of this entry aren't in the form, so links can only
      // appear here alongside newly created ratings.
      const keyByRatingId = new Map([['primary', `uuid:${entry.uuid}`]]);
      newGroupRatings.forEach((members, gi) =>
        members.forEach((r, ei) => keyByRatingId.set(r.id, `new:${gi}:${ei}`)));
      const linkPlan = buildLinkPlan(form, keyByRatingId);

      if (Object.keys(updates).length === 0 && newGroupData.length === 0) { onClose(); return; }
      onSave(updates, newGroupData, linkPlan);
    } else if (isBulkEdit) {
      const byUuid = new Map((initialEntries || []).map((orig) => [orig.uuid, orig]));
      const changes = [];

      if (form.primaryOriginalUuid) {
        const orig = byUuid.get(form.primaryOriginalUuid);
        if (orig) {
          const resolvedPrimary = {
            ...form.primaryRating,
            ratingCategory: resolveCategory(form.primaryRating.newCategoryName, form.primaryRating.ratingCategory),
          };
          const diff = computeDiff(orig, form, resolvedPrimary);
          if (Object.keys(diff).length > 0) changes.push({ uuid: form.primaryOriginalUuid, updates: diff });
        }
      }
      for (const r of form.additionalRatings) {
        if (!r.originalUuid) continue;
        const orig = byUuid.get(r.originalUuid);
        if (orig) {
          const resolvedUuid = resolveCategory(r.newCategoryName, r.ratingCategory);
          const diff = computeDiff(orig, r, { ratingCategory: resolvedUuid, score: r.score });
          if (Object.keys(diff).length > 0) changes.push({ uuid: r.originalUuid, updates: diff });
        }
      }

      // Collect new entries (no originalUuid) grouped by their linked existing UUIDs
      function toNewEntry(r) {
        return {
          restaurantName: r.restaurantName,
          specifier: r.specifier,
          location: r.location,
          coordinates: r.coordinates || '',
          dateRated: r.dateRatedMs ?? dateInputToMs(r.dateRated),
          additionalInfo: r.additionalInfo,
          picture: r.picture,
          ratingCategory: resolveCategory(r.newCategoryName, r.ratingCategory),
          score: r.score !== '' ? r.score : null,
        };
      }

      const newGroupData = [];
      const newGroupRatings = [];

      const primaryNew = form.additionalRatings.filter((r) => r.groupId === 'primary' && !r.originalUuid);
      if (primaryNew.length > 0) {
        newGroupData.push({
          entries: primaryNew.map(toNewEntry),
          existingUuids: form.primaryOriginalUuid ? [form.primaryOriginalUuid] : [],
        });
        newGroupRatings.push(primaryNew);
      }

      const otherNewByGroup = new Map();
      for (const r of form.additionalRatings) {
        if (r.groupId === 'primary') continue;
        if (!otherNewByGroup.has(r.groupId)) {
          otherNewByGroup.set(r.groupId, { entries: [], existingUuids: [], ratings: [] });
        }
        const g = otherNewByGroup.get(r.groupId);
        if (r.originalUuid) {
          g.existingUuids.push(r.originalUuid);
        } else {
          g.entries.push(toNewEntry(r));
          g.ratings.push(r);
        }
      }
      for (const [, g] of otherNewByGroup) {
        if (g.entries.length === 0) continue;
        newGroupData.push({ entries: g.entries, existingUuids: g.existingUuids });
        newGroupRatings.push(g.ratings);
      }

      const keyByRatingId = new Map();
      if (form.primaryOriginalUuid) keyByRatingId.set('primary', `uuid:${form.primaryOriginalUuid}`);
      for (const r of form.additionalRatings) {
        if (r.originalUuid) keyByRatingId.set(r.id, `uuid:${r.originalUuid}`);
      }
      newGroupRatings.forEach((members, gi) =>
        members.forEach((r, ei) => keyByRatingId.set(r.id, `new:${gi}:${ei}`)));
      const linkPlan = buildLinkPlan(form, keyByRatingId);

      // Always call: unlinking two existing entries produces no field diff and
      // no new entries, but still has to be written.
      onBulkSave(changes, newGroupData, linkPlan);
    } else {
      function toEntry(r, scoreField, resolvedCategoryUuid) {
        return {
          restaurantName: r.restaurantName,
          specifier: r.specifier,
          location: r.location,
          coordinates: r.coordinates || '',
          dateRated: r.dateRatedMs ?? dateInputToMs(r.dateRated),
          additionalInfo: r.additionalInfo,
          picture: r.picture,
          ratingCategory: resolvedCategoryUuid,
          score: scoreField !== '' ? scoreField : null,
        };
      }

      const primaryCatUuid = resolveCategory(form.primaryRating.newCategoryName, form.primaryRating.ratingCategory);
      const primaryEntry = toEntry(form, form.primaryRating.score, primaryCatUuid);

      const primaryGroupRatings = form.additionalRatings.filter((r) => r.groupId === 'primary');
      const primaryGroupExtras = primaryGroupRatings
        .map((r) => toEntry(r, r.score, resolveCategory(r.newCategoryName, r.ratingCategory)));

      const otherAdditionals = form.additionalRatings.filter((r) => r.groupId !== 'primary');
      const groupsMap = new Map();
      for (const r of otherAdditionals) {
        if (!groupsMap.has(r.groupId)) groupsMap.set(r.groupId, []);
        groupsMap.get(r.groupId).push(r);
      }
      const otherGroupRatings = Array.from(groupsMap.values());
      const otherGroups = otherGroupRatings.map((g) =>
        g.map((r) => toEntry(r, r.score, resolveCategory(r.newCategoryName, r.ratingCategory)))
      );

      // Nothing exists yet, so every rating is keyed by its position in the
      // groups about to be written.
      const ratingsByGroup = [[null, ...primaryGroupRatings], ...otherGroupRatings];
      const keyByRatingId = new Map([['primary', 'new:0:0']]);
      ratingsByGroup.forEach((members, gi) =>
        members.forEach((r, ei) => { if (r) keyByRatingId.set(r.id, `new:${gi}:${ei}`); }));
      const linkPlan = buildLinkPlan(form, keyByRatingId);

      if (onSaveGroups) {
        onSaveGroups([[primaryEntry, ...primaryGroupExtras], ...otherGroups], linkPlan);
      } else {
        onSave([primaryEntry, ...primaryGroupExtras]);
        for (const group of otherGroups) onSave(group);
      }
    }
    onClose();
  }

  // ── Field render helpers ──────────────────────────────────────────────────

  function renderSimpleSharedFields(values, onChange, autoFocusFirst = false, ownerId = 'primary') {
    return (
      <>
        <Grid item xs={12} sm={6}>
          <Autocomplete
            freeSolo
            options={restaurantSuggestions}
            inputValue={values.restaurantName}
            onInputChange={(_, v) => {
              highlightedSuggestionsRef.current.restaurantName = '';
              onChange('restaurantName', v);
            }}
            {...suggestionCommitProps('restaurantName', onChange)}
            renderInput={(params) => (
              <TextField {...params}
                InputProps={withLinkAdornment(params, ownerId, 'restaurantName')}
                label={LABEL_RESTAURANT} size="small" fullWidth autoFocus={autoFocusFirst} />
            )}
          />
        </Grid>
        <Grid item xs={12} sm={6}>
          <Autocomplete
            freeSolo
            options={foodNameSuggestions}
            inputValue={values.specifier}
            onInputChange={(_, v) => {
              highlightedSuggestionsRef.current.specifier = '';
              onChange('specifier', v);
            }}
            {...suggestionCommitProps('specifier', onChange)}
            renderInput={(params) => (
              <TextField {...params}
                InputProps={withLinkAdornment(params, ownerId, 'specifier')}
                label={LABEL_FOOD_NAME} placeholder="e.g. Chocolate" size="small" fullWidth />
            )}
          />
        </Grid>
      </>
    );
  }

  function renderAdvancedSharedFields(values, onChange, onDateChange, ownerId = 'primary') {
    return (
      <>
        <Grid item xs={12} sm={8}>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
            <Autocomplete
              freeSolo
              // The built-in clear button only shows on hover or focus and
              // puts the cursor in the field; the one beside it does neither.
              disableClearable
              sx={{ flex: 1, minWidth: 0 }}
              options={orderLocationSuggestions(locationSuggestions, restaurantLocations, values.restaurantName)}
              inputValue={values.location}
              onInputChange={(_, v) => changeLocation(ownerId, v)}
              {...suggestionCommitProps('location', (_field, v) => changeLocation(ownerId, v))}
              renderInput={(params) => (
                <TextField {...params}
                  InputProps={withLinkAdornment(params, ownerId, 'location')}
                  label={LABEL_LOCATION} placeholder="e.g. Denver" size="small" fullWidth />
              )}
            />
            {values.location && (
              <Tooltip title="Clear location">
                <IconButton
                  size="small"
                  // Keep focus where it was, so clearing never opens the keyboard.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => changeLocation(ownerId, '')}
                  aria-label="Clear location"
                  sx={{ mt: 0.5 }}
                >
                  <ClearIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            {locationEnabled && (
              <Tooltip title={onDevice ? 'Use where I am' : 'Use where this computer is'}>
                <IconButton
                  size="small"
                  onClick={() => useCurrentLocation(ownerId)}
                  disabled={locating}
                  aria-label="Use my current location"
                  sx={{ mt: 0.5 }}
                >
                  {locating ? <CircularProgress size={18} /> : <MyLocationIcon fontSize="small" />}
                </IconButton>
              </Tooltip>
            )}
          </Box>
          {values.coordinates && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25, ml: 0.5 }}>
              {values.coordinates}
              <Tooltip title="Forget these coordinates">
                <IconButton size="small" sx={{ p: 0.25 }} aria-label="Forget coordinates"
                  onClick={() => onChange('coordinates', '')}>
                  <CloseIcon sx={{ fontSize: 14 }} />
                </IconButton>
              </Tooltip>
            </Typography>
          )}
        </Grid>
        <Grid item xs={12} sm={4}>
          <TextField label={LABEL_DATE} type="date"
            value={values.dateRated}
            onChange={(e) => onDateChange(e.target.value)}
            InputProps={linkInputProps(ownerId, 'dateRated')}
            fullWidth size="small" InputLabelProps={{ shrink: true }} />
        </Grid>
        <Grid item xs={12}>
          <TextField label={LABEL_ADDITIONAL_INFO}
            value={values.additionalInfo}
            onChange={(e) => onChange('additionalInfo', e.target.value)}
            InputProps={linkInputProps(ownerId, 'additionalInfo', { alignSelf: 'flex-start', mt: 1 })}
            fullWidth multiline rows={2} size="small" />
          {hasExpressions(values.additionalInfo) && (
            <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
              Preview: {evalAdditionalInfo(values.additionalInfo)}
            </Typography>
          )}
        </Grid>
        <Grid item xs={12}>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={(e) => handlePhotoSelect(e.target.files?.[0], onChange)}
          />
          <input
            ref={photoGalleryRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => handlePhotoSelect(e.target.files?.[0], onChange)}
          />
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                {LABEL_PICTURE}
              </Typography>
              {linkAdornment(ownerId, 'picture')}
              {photoUploading ? (
                <CircularProgress size={20} />
              ) : (
                <>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<CameraAltIcon fontSize="small" />}
                    onClick={() => photoInputRef.current?.click()}
                    disabled={!picturesFolderId}
                  >
                    Camera
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => photoGalleryRef.current?.click()}
                    disabled={!picturesFolderId}
                  >
                    {values.picture ? 'Replace' : 'Upload'}
                  </Button>
                </>
              )}
              {values.picture && !photoUploading && (
                <IconButton size="small" onClick={() => onChange('picture', '')}>
                  <ClearIcon fontSize="small" />
                </IconButton>
              )}
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <TextField
                size="small"
                placeholder="Or paste filename from Drive folder…"
                value={filenameLookup}
                onChange={(e) => { setFilenameLookup(e.target.value); setFilenameLookupStatus(null); }}
                onKeyDown={(e) => e.key === 'Enter' && handleFilenameLookup(onChange)}
                disabled={!picturesFolderId || filenameLookupStatus === 'searching'}
                sx={{ flex: 1 }}
                error={filenameLookupStatus === 'not_found'}
                helperText={
                  filenameLookupStatus === 'not_found' ? 'File not found in Pictures folder' :
                  filenameLookupStatus === 'found' ? 'Linked!' : undefined
                }
                FormHelperTextProps={{ sx: { color: filenameLookupStatus === 'found' ? 'success.main' : undefined } }}
              />
              <Button
                size="small"
                variant="outlined"
                onClick={() => handleFilenameLookup(onChange)}
                disabled={!filenameLookup.trim() || !picturesFolderId || filenameLookupStatus === 'searching'}
              >
                {filenameLookupStatus === 'searching' ? <CircularProgress size={16} /> : 'Link'}
              </Button>
            </Box>
            {values.picture && !values.picture.startsWith('http') && (
              <DriveImage
                fileId={values.picture}
                height={160}
                style={{ maxWidth: '100%', cursor: 'zoom-in' }}
                onClick={() => setLightboxOpen(true)}
              />
            )}
            {values.picture && values.picture.startsWith('http') && (
              <img
                src={values.picture}
                alt="Rating photo"
                onClick={() => setLightboxOpen(true)}
                style={{ maxHeight: 160, maxWidth: '100%', borderRadius: 4, display: 'block', cursor: 'zoom-in' }}
              />
            )}
          </Box>
        </Grid>
      </>
    );
  }

  function renderIdenticalsEditor() {
    const identicals = parseIdenticalsInput(form.identicalsText, entry?.uuid);
    return (
      <Grid item xs={12}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: showIdenticalsEditor ? 1 : 0 }}>
          <Typography variant="body2" color="text.secondary">
            Identicals: {identicals.length}
          </Typography>
          <Button
            size="small"
            variant="outlined"
            startIcon={<EditIcon fontSize="small" />}
            onClick={() => setShowIdenticalsEditor((v) => !v)}
          >
            {showIdenticalsEditor ? 'Hide' : 'Edit'}
          </Button>
        </Box>
        {showIdenticalsEditor && (
          <TextField
            label="Identicals"
            value={form.identicalsText}
            onChange={(e) => setShared('identicalsText', e.target.value)}
            helperText="Enter entry UUIDs separated by spaces, commas, pipes, or new lines."
            fullWidth
            multiline
            minRows={3}
            size="small"
          />
        )}
      </Grid>
    );
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <>
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <form onSubmit={handleSubmit}>
        <DialogTitle>{isEdit ? 'Edit Entry' : isBulkEdit ? 'Bulk Add' : prefill ? (prefillTitle || 'Add Entry (cloned)') : 'Add Entry'}</DialogTitle>
        <DialogContent dividers>
          {saveError && <Alert severity="error" sx={{ mb: 2 }}>{saveError}</Alert>}

          <Tabs
            value={mode}
            onChange={(_, v) => handleModeChange(v)}
            sx={{ mb: 2, borderBottom: 1, borderColor: 'divider', minHeight: 36 }}
          >
            <Tab label="Form" value="form" sx={{ minHeight: 36, py: 0 }} />
            <Tab label="Text" value="text" sx={{ minHeight: 36, py: 0 }} />
          </Tabs>

          {hereFailed && (
            <Alert severity="warning" sx={{ mb: 2 }} onClose={() => setHereFailed(false)}>
              {autoLocationPref === 'on'
                ? `Couldn't tell where you are, so ${HERE_LOCATION} was left without a location.`
                : `Location is turned off, so ${HERE_LOCATION} was left without a location.`}
            </Alert>
          )}

          {mode === 'text' && renderTextMode()}

          {/* Kept mounted so switching tabs doesn't lose focus or scroll position. */}
          <Box sx={{ display: mode === 'form' ? 'block' : 'none' }}>
          <Grid container spacing={2}>
            {/* ── Primary Rating ──────────────────────────────────────── */}
            <Grid item xs={12}>
              <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 0.5 }}>
                {isEdit ? 'Rating' : form.additionalRatings.length > 0 ? 'Rating 1' : 'Rating'}
              </Typography>
            </Grid>

            {/* Simple shared fields: Restaurant/Brand + Food Name */}
            {/* In add mode: shown here (before score). In edit mode: shown after divider below. */}
            {!isEdit && renderSimpleSharedFields(form, setShared, true)}

            {/* Category: always in edit, advanced-only in add */}
            {(isEdit || showAdvanced) && (
              <Grid item xs={12} sm={7}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Box sx={{ flex: 1 }}>
                    <CategorySelect
                      key={`primary-cat-${formKey}`}
                      categories={categories}
                      value={form.primaryRating.ratingCategory}
                      newCategoryName={form.primaryRating.newCategoryName}
                      onChange={makeRatingCategoryChangeHandler('primary')}
                      label={LABEL_CATEGORY}
                    />
                  </Box>
                  {linkAdornment('primary', 'ratingCategory')}
                </Box>
              </Grid>
            )}

            {/* Rating (score) — always visible */}
            <Grid item xs={9} sm={(isEdit || showAdvanced) ? 3 : 4}>
              <TextField
                label={LABEL_RATING}
                value={form.primaryRating.score}
                onChange={(e) => setPrimary('score', e.target.value)}
                InputProps={linkInputProps('primary', 'score')}
                fullWidth size="small"
              />
            </Grid>

            {/* Add / re-rate buttons */}
            <Grid item xs={3} sm={2} sx={{ display: 'flex', alignItems: 'center' }}>
              <Tooltip title="Add another item from this visit (separate entry)">
                <IconButton size="small" onClick={addAdditionalRating} color="primary">
                  <AddIcon />
                </IconButton>
              </Tooltip>
              <Tooltip title="Add a re-rating of this entry (linked as identical — same item, different visit)">
                <IconButton size="small" onClick={addIdenticalRating} sx={{ color: 'text.secondary' }}>
                  <ReplayIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Grid>

            {/* Show / Hide Advanced toggle (add/bulk-edit mode only) */}
            {!isEdit && (
              <Grid item xs={12}>
                <Button
                  size="small"
                  variant="text"
                  sx={{ textTransform: 'none', color: 'text.secondary', p: 0, minWidth: 0 }}
                  onClick={() => setShowAdvanced((v) => !v)}
                >
                  {showAdvanced ? 'Hide Advanced' : 'Show Advanced'}
                </Button>
                {/* The location lives in the advanced fields; a guess made while
                    they're hidden is still shown, so nothing is saved unseen. */}
                {!showAdvanced && form.location && lastGuessRef.current.get('primary') === form.location && (
                  <Typography variant="caption" color="text.secondary" sx={{ ml: 1.5, display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                    <PlaceIcon sx={{ fontSize: '0.9rem' }} />
                    {form.location}
                    {form.coordinates ? ` (${form.coordinates})` : ''}
                  </Typography>
                )}
              </Grid>
            )}

            {/* Advanced fields: divider + (restaurant/food name in edit) + location/date/notes/picture */}
            {(isEdit || showAdvanced) && (
              <>
                <Grid item xs={12}><Divider /></Grid>
                {isEdit && renderSimpleSharedFields(form, setShared, true, 'primary')}
                {renderAdvancedSharedFields(form, setShared, (v) => setDate('primary', v), 'primary')}
                {isEdit && renderIdenticalsEditor()}
              </>
            )}

            {/* ── Additional ratings ───────────────────────────────────── */}
            {(() => {
              const idxById = new Map(form.additionalRatings.map((r, i) => [r.id, i]));

              const seen = new Set(['primary']);
              const nonPrimaryGroupOrder = [];
              for (const r of form.additionalRatings) {
                if (!seen.has(r.groupId)) { seen.add(r.groupId); nonPrimaryGroupOrder.push(r.groupId); }
              }

              const leaderNumber = new Map(nonPrimaryGroupOrder.map((gid, i) => [gid, i + 2]));

              function renderAdditionalBlock(r, indented) {
                const idx = idxById.get(r.id);
                const label = r.isIdentical ? 'Re-rating' : `Rating ${leaderNumber.get(r.groupId)}`;

                const inner = (
                  <Grid container spacing={2}>
                    <Grid item xs={12}>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                          {r.isIdentical && (
                            <Tooltip title="Re-rating: linked as identical — same item, different visit">
                              <ReplayIcon sx={{ fontSize: '0.9rem', color: 'primary.main' }} />
                            </Tooltip>
                          )}
                          <Typography variant="subtitle2" color="text.secondary">{label}</Typography>
                        </Box>
                        <IconButton size="small" onClick={() => removeAdditionalRating(idx)} color="error">
                          <RemoveCircleOutlineIcon fontSize="small" />
                        </IconButton>
                      </Box>
                      <Divider sx={{ mt: 0.5 }} />
                    </Grid>

                    {/* Simple shared fields */}
                    {renderSimpleSharedFields(r, (field, value) => setAdditional(idx, field, value), false, r.id)}

                    {/* Category: advanced-only */}
                    {(isEdit || showAdvanced) && (
                      <Grid item xs={12} sm={7}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                          <Box sx={{ flex: 1 }}>
                            <CategorySelect
                              key={`additional-cat-${formKey}-${r.id}`}
                              categories={categories}
                              value={r.ratingCategory}
                              newCategoryName={r.newCategoryName}
                              onChange={makeRatingCategoryChangeHandler(`additional-${idx}`)}
                              label={LABEL_CATEGORY}
                            />
                          </Box>
                          {linkAdornment(r.id, 'ratingCategory')}
                        </Box>
                      </Grid>
                    )}

                    {/* Rating (score) — always visible */}
                    <Grid item xs={9} sm={(isEdit || showAdvanced) ? 3 : 4}>
                      <TextField
                        label={LABEL_RATING}
                        value={r.score}
                        onChange={(e) => setAdditional(idx, 'score', e.target.value)}
                        InputProps={linkInputProps(r.id, 'score')}
                        fullWidth size="small"
                      />
                    </Grid>

                    <Grid item xs={3} sm={2} sx={{ display: 'flex', alignItems: 'center' }}>
                      <Tooltip title="Add another item from this visit (separate entry)">
                        <IconButton size="small" onClick={() => addAdditionalFromEntry(idx)} color="primary">
                          <AddIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Add a re-rating of this entry (linked as identical — same item, different visit)">
                        <IconButton size="small" onClick={() => addIdenticalOfEntry(idx)} sx={{ color: 'text.secondary' }}>
                          <ReplayIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Grid>

                    {/* Advanced shared fields */}
                    {(isEdit || showAdvanced) && renderAdvancedSharedFields(
                      r,
                      (field, value) => setAdditional(idx, field, value),
                      (v) => setDate(r.id, v),
                      r.id,
                    )}
                  </Grid>
                );

                return (
                  <Grid item xs={12} key={r.id}>
                    {indented ? (
                      <Box sx={{ ml: 3, pl: 1.5, borderLeft: '3px solid', borderColor: 'primary.main', mt: 1 }}>
                        {inner}
                      </Box>
                    ) : inner}
                  </Grid>
                );
              }

              const primaryReratings = form.additionalRatings.filter((r) => r.groupId === 'primary');
              const otherGroups = nonPrimaryGroupOrder.map((gid) =>
                form.additionalRatings.filter((r) => r.groupId === gid)
              );

              return (
                <>
                  {primaryReratings.map((r) => renderAdditionalBlock(r, true))}
                  {otherGroups.map((members) => (
                    <React.Fragment key={members[0].groupId}>
                      {renderAdditionalBlock(members[0], false)}
                      {members.slice(1).map((r) => renderAdditionalBlock(r, true))}
                    </React.Fragment>
                  ))}
                </>
              );
            })()}

            {/* ── UUID (read-only, edit mode only) — reference, so it sits last ── */}
            {isEdit && entry?.uuid && (
              <Grid item xs={12}>
                <CopyableUuidField uuid={entry.uuid} />
              </Grid>
            )}
          </Grid>
          </Box>
        </DialogContent>
        <DialogActions>
          {isEdit && onClone && (
            <Tooltip title="Start a new entry from this one (dated today)">
              <Button
                onClick={() => onClone(entry)}
                disabled={loading}
                startIcon={<ContentCopyIcon />}
                sx={{ mr: 'auto' }}
              >
                Clone
              </Button>
            </Tooltip>
          )}
          <Button onClick={onClose} disabled={loading}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={loading || locating}
            startIcon={loading ? <CircularProgress size={16} color="inherit" /> : null}>
            {loading ? 'Saving…' : 'Save'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
    <ImageLightbox
      open={lightboxOpen}
      onClose={() => setLightboxOpen(false)}
      src={form.picture?.startsWith('http') ? form.picture : undefined}
      fileId={form.picture && !form.picture.startsWith('http') ? form.picture : undefined}
    />
    </>
  );
}
