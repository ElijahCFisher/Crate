import React, { useState, useMemo, useEffect, useRef, useDeferredValue } from 'react';
import Box from '@mui/material/Box';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TableSortLabel from '@mui/material/TableSortLabel';
import Paper from '@mui/material/Paper';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import Chip from '@mui/material/Chip';
import LinearProgress from '@mui/material/LinearProgress';
import TablePagination from '@mui/material/TablePagination';
import TextField from '@mui/material/TextField';
import Checkbox from '@mui/material/Checkbox';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import FindReplaceIcon from '@mui/icons-material/FindReplace';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import FilterBar from '../Filters/FilterBar';
import ResultsMenu from './ResultsMenu';
import DriveImage from '../DriveImage';
import ImageLightbox from '../ImageLightbox';
import BulkEditDialog from './BulkEditDialog';
import {
  applyFilterLogicGroup,
  applyFilters,
  getFilterLogicGroups,
  getFilterLogicState,
  getActiveFilters,
  describeFilter,
  makeDefaultFilter,
  parseSearchVocabulary,
  remapFilterLogic,
} from '../Filters/FilterBuilder';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import { formatDate } from '../../utils/dateUtils';
import { evalAdditionalInfo } from '../../utils/mathUtils';
import { convertToBaseScore, getBaseCategory } from '../../utils/scaleUtils';
import { buildCategoryIndex, categoryLabel } from '../../utils/textModeUtils';
import {
  LABEL_RESTAURANT, LABEL_FOOD_NAME, LABEL_RATING,
  LABEL_CATEGORY, LABEL_LOCATION, LABEL_DATE, LABEL_NOTES,
} from '../../constants/fieldLabels';

const TABLE_PREFS_KEY = 'food_ratings_table_prefs_v1';
function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(TABLE_PREFS_KEY) || 'null'); } catch { return null; }
}
function savePrefs(prefs) {
  try { localStorage.setItem(TABLE_PREFS_KEY, JSON.stringify(prefs)); } catch {}
}

const COLUMNS = [
  { id: 'ratingCategory', label: LABEL_CATEGORY, sortable: true },
  { id: 'restaurantName', label: LABEL_RESTAURANT, sortable: true },
  { id: 'specifier', label: LABEL_FOOD_NAME, sortable: true },
  { id: 'location', label: LABEL_LOCATION, sortable: true },
  { id: 'score', label: LABEL_RATING, sortable: true, align: 'center' },
  { id: 'dateRated', label: LABEL_DATE, sortable: true },
  { id: 'additionalInfo', label: LABEL_NOTES, sortable: false },
];

// Total column count = select cell + expand cell + picture cell + data columns + actions column
const TOTAL_COLS = COLUMNS.length + 4;
const TOTAL_COLS_READONLY = COLUMNS.length + 2;

function ScoreBadge({ score, displayScore }) {
  if (score == null) return <Typography variant="body2" color="text.disabled">—</Typography>;
  const shown = displayScore ?? score;
  const num = parseFloat(shown);
  const color = !isNaN(num) ? (num >= 8 ? 'success' : num >= 5 ? 'warning' : 'error') : undefined;
  const label = typeof shown === 'number' ? shown.toFixed(2).replace(/\.?0+$/, '') : shown;
  return (
    <Chip
      label={label}
      size="small"
      color={color}
      variant="outlined"
      sx={{ fontWeight: 700, minWidth: 40 }}
    />
  );
}

function NotesCell({ text }) {
  if (!text) return <Typography variant="body2" color="text.disabled">—</Typography>;
  const evaluated = evalAdditionalInfo(text);
  const truncated = evaluated.length > 40 ? evaluated.slice(0, 40) + '…' : evaluated;
  return (
    <Tooltip title={evaluated} placement="top-start">
      <Typography variant="body2" sx={{ cursor: 'default', maxWidth: 180, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {truncated}
      </Typography>
    </Tooltip>
  );
}

function getScoreStats(entries, categoryFullMap) {
  const scores = entries
    .map((entry) => {
      const raw = parseFloat(entry.score);
      if (!Number.isFinite(raw)) return NaN;
      return categoryFullMap
        ? convertToBaseScore(raw, entry.ratingCategory, categoryFullMap)
        : raw;
    })
    .filter((score) => Number.isFinite(score));

  if (!scores.length) return { average: null, weightedAverage: null, count: 0 };

  const total = scores.reduce((sum, score) => sum + score, 0);
  const average = total / scores.length;

  const weightFn = (x) => 10 / (10.5 - x);
  const totalWeight = scores.reduce((sum, score) => sum + weightFn(score), 0);
  const weightedTotal = scores.reduce((sum, score) => sum + score * weightFn(score), 0);
  const weightedAverage = weightedTotal / totalWeight;

  return { average, weightedAverage, count: scores.length };
}

function formatAverage(value) {
  if (value == null) return 'N/A';
  return value.toFixed(2).replace(/\.?0+$/, '');
}

function ScoreSummary({ summary, baseLabel }) {
  if (!summary?.hasActiveFilter) return null;

  return (
    <Box sx={{ mt: 1, mb: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="body2" color="text.secondary">
          Filtered average{baseLabel ? ` (${baseLabel})` : ''}
        </Typography>
        <Chip
          label={`${formatAverage(summary.overall.weightedAverage)} (${formatAverage(summary.overall.average)}) · ${summary.overall.count} rating${summary.overall.count === 1 ? '' : 's'}`}
          size="small"
          color={summary.overall.average == null ? 'default' : 'primary'}
          variant="outlined"
          sx={{ fontWeight: 700 }}
        />
      </Box>
    </Box>
  );
}

export default function EntryTable({
  foodEntries,
  categories,
  loading,
  onAdd,
  onEdit,
  onDelete,
  onClone,
  onOpenCategory,
  onOpenFindReplace,
  onBulkEdit,
  searchVocabulary = '',
  readOnly = false,
}) {
  const [filters, setFilters] = useState(() => loadPrefs()?.filters || [makeDefaultFilter()]);
  const [filterLogic, setFilterLogic] = useState(() => loadPrefs()?.filterLogic || '');
  const [order, setOrder] = useState(() => loadPrefs()?.order || 'desc');
  const [orderBy, setOrderBy] = useState(() => loadPrefs()?.orderBy || 'dateRated');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(() => loadPrefs()?.rowsPerPage || 20);
  const [showBaseScores, setShowBaseScores] = useState(() => loadPrefs()?.showBaseScores || false);
  const [lightboxPicture, setLightboxPicture] = useState(null);
  const [selectedUuids, setSelectedUuids] = useState(() => new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const canSelect = !readOnly && !!onBulkEdit;

  useEffect(() => {
    savePrefs({ filters, filterLogic, order, orderBy, rowsPerPage, showBaseScores });
  }, [filters, filterLogic, order, orderBy, rowsPerPage, showBaseScores]);
  const [pageInput, setPageInput] = useState('1');
  const [expandedGroups, setExpandedGroups] = useState(new Set());
  const deferredFilters = useDeferredValue(filters);
  const deferredFilterLogic = useDeferredValue(filterLogic);

  // Display names: a name two categories share gets its parent in front ("sandwich/chicken").
  const categoryMap = useMemo(() => {
    const index = buildCategoryIndex(categories);
    const m = new Map();
    for (const c of categories) m.set(c.uuid, categoryLabel(c.uuid, index));
    return m;
  }, [categories]);

  const categoryFullMap = useMemo(() => {
    const m = new Map();
    for (const c of categories) m.set(c.uuid, c);
    return m;
  }, [categories]);

  const baseCategoryName = useMemo(() => {
    // Find the name of the root category by sampling any category in the tree
    if (!categories.length) return null;
    const rootCat = getBaseCategory(categories[0].uuid, categoryFullMap);
    return rootCat?.restaurantName || null;
  }, [categories, categoryFullMap]);

  // Full map of all food entries by UUID — used to look up identical entries
  const allEntriesMap = useMemo(
    () => new Map(foodEntries.map((e) => [e.uuid, e])),
    [foodEntries]
  );

  // Forget selected entries that no longer exist (deleted, or synced away).
  useEffect(() => {
    setSelectedUuids((prev) => {
      if (![...prev].some((uuid) => !allEntriesMap.has(uuid))) return prev;
      return new Set([...prev].filter((uuid) => allEntriesMap.has(uuid)));
    });
  }, [allEntriesMap]);

  const selectedEntries = useMemo(
    () => [...selectedUuids].map((uuid) => allEntriesMap.get(uuid)).filter(Boolean),
    [selectedUuids, allEntriesMap]
  );

  // Entries + categories, for following linked fields in a bulk edit.
  const combinedForBulk = useMemo(() => {
    const m = new Map(allEntriesMap);
    for (const c of categories) m.set(c.uuid, c);
    return m;
  }, [allEntriesMap, categories]);

  const vocabulary = useMemo(
    () => (searchVocabulary.trim() ? parseSearchVocabulary(searchVocabulary) : null),
    [searchVocabulary]
  );
  const filterOptions = useMemo(() => ({ vocabulary }), [vocabulary]);

  const searchedEntries = useMemo(
    () => applyFilters(foodEntries, deferredFilters, categories, deferredFilterLogic, filterOptions),
    [foodEntries, deferredFilters, categories, deferredFilterLogic, filterOptions]
  );

  const logicState = useMemo(
    () => getFilterLogicState(filters, filterLogic),
    [filters, filterLogic]
  );

  const scoreSummary = useMemo(() => {
    const hasActiveFilter = getActiveFilters(deferredFilters).length > 0;
    if (!hasActiveFilter) return { hasActiveFilter: false };

    const groups = getFilterLogicGroups(deferredFilters, deferredFilterLogic).map((group) => {
      const entries = applyFilterLogicGroup(foodEntries, deferredFilters, categories, group.ast, filterOptions);
      return {
        lastFilterId: group.lastFilterId,
        stats: getScoreStats(entries, categoryFullMap),
      };
    });

    return {
      hasActiveFilter,
      overall: getScoreStats(searchedEntries, categoryFullMap),
      groups,
    };
  }, [deferredFilters, deferredFilterLogic, foodEntries, categories, searchedEntries, categoryFullMap, filterOptions]);

  const groupStatsByFilterId = useMemo(() => {
    const map = new Map();
    if (!scoreSummary?.hasActiveFilter || scoreSummary.groups.length <= 1) return map;

    for (const group of scoreSummary.groups) {
      if (!group.lastFilterId) continue;
      map.set(
        group.lastFilterId,
        `Avg ${formatAverage(group.stats.weightedAverage)} (${formatAverage(group.stats.average)}) · ${group.stats.count}`
      );
    }

    return map;
  }, [scoreSummary]);

  const sortedEntries = useMemo(() => {
    const parseLeadingNumber = (val) => {
      const str = String(val);
      const match = str.match(/^(-?\d+(\.\d+)?)(.*)/s);
      if (!match) return { num: null, rest: str };
      return { num: parseFloat(match[1]), rest: match[3] };
    };

    const compareValues = (aVal, bVal) => {
      const a = parseLeadingNumber(aVal ?? '');
      const b = parseLeadingNumber(bVal ?? '');
      if (a.num !== null && b.num !== null) {
        if (a.num !== b.num) return a.num - b.num;
        return a.rest < b.rest ? -1 : a.rest > b.rest ? 1 : 0;
      }
      return aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
    };

    return [...searchedEntries].sort((a, b) => {
      let aVal, bVal;
      if (orderBy === 'ratingCategory') {
        aVal = categoryMap.get(a.ratingCategory) || '';
        bVal = categoryMap.get(b.ratingCategory) || '';
      } else {
        aVal = a[orderBy] ?? '';
        bVal = b[orderBy] ?? '';
      }
      const cmp = compareValues(aVal, bVal);
      return order === 'asc' ? cmp : -cmp;
    });
  }, [searchedEntries, order, orderBy, categoryMap]);

  useEffect(() => {
    if (readOnly) return;
    function handleKeyDown(e) {
      if (
        e.key !== 'e' ||
        !sortedEntries.length ||
        document.activeElement.tagName === 'INPUT' ||
        document.activeElement.tagName === 'TEXTAREA' ||
        document.activeElement.isContentEditable ||
        document.activeElement.closest('[role="dialog"]')
      ) return;
      e.preventDefault();
      onEdit(sortedEntries[0]);
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [sortedEntries, onEdit, readOnly]);

  // ── Identicals grouping ────────────────────────────────────────────────────
  // Entries that share UUIDs in their `identicals` arrays are merged into a
  // single group. Only the "primary" entry appears as a standalone row; the
  // others are revealed via the expand arrow.
  //
  // "others" includes ALL identicals (from allEntriesMap), not just filter-
  // matching ones. This ensures UUID searches always expose the full group.
  const groups = useMemo(() => {
    const visited = new Set();
    const result = [];

    for (const entry of sortedEntries) {
      if (visited.has(entry.uuid)) continue;
      visited.add(entry.uuid);

      const others = (entry.identicals || [])
        .map((uuid) => allEntriesMap.get(uuid))
        .filter(Boolean);

      // Mark identicals as visited so they won't appear as separate primary rows
      for (const o of others) visited.add(o.uuid);

      result.push({ primary: entry, others });
    }

    // UUID-field search priority: if the active filter is a UUID-field filter
    // and an "other" has a better UUID match than the primary, promote it.
    let uuidFilterValue = null;
    for (const f of deferredFilters) {
      if (f.field === 'uuid' && f.value?.trim()) {
        uuidFilterValue = f.value.trim().toLowerCase();
        break;
      }
    }
    if (uuidFilterValue) {
      for (const group of result) {
        if (!group.others.length) continue;
        if (group.primary.uuid.toLowerCase() !== uuidFilterValue) {
          const better = group.others.find((o) =>
            o.uuid.toLowerCase() === uuidFilterValue
          );
          if (better) {
            group.others = [group.primary, ...group.others.filter((o) => o !== better)];
            group.primary = better;
          }
        }
      }
    }

    return result;
  }, [sortedEntries, allEntriesMap, deferredFilters]);

  const totalPages = Math.max(1, Math.ceil(groups.length / rowsPerPage));

  // What the filters actually select. Adding a blank row, deleting an unused
  // one, or anything else that doesn't change the query leaves this alone, so
  // none of those move you off the page you're on.
  const filterKey = useMemo(
    () => JSON.stringify([
      getActiveFilters(deferredFilters).map((f) => [f.connector, describeFilter(f), f.caseSensitive, f.useRegex]),
      deferredFilterLogic,
    ]),
    [deferredFilters, deferredFilterLogic]
  );

  // The entry at the top of the page you're looking at. When the query changes
  // and that entry is still in the results, the page follows it — so removing a
  // filter keeps you where you were instead of throwing you back to page 1.
  const anchorUuidRef = useRef(null);
  const prevFilterKeyRef = useRef(filterKey);
  const [lockedHeight, setLockedHeight] = useState(0);

  useEffect(() => {
    if (prevFilterKeyRef.current === filterKey) return;
    prevFilterKeyRef.current = filterKey;
    const anchor = anchorUuidRef.current;
    const idx = anchor
      ? groups.findIndex((g) => g.primary.uuid === anchor || g.others.some((o) => o.uuid === anchor))
      : -1;
    setPage(idx >= 0 ? Math.floor(idx / rowsPerPage) : 0);
    setLockedHeight(0);
  }, [filterKey, groups, rowsPerPage]);

  // A new sort order is a new list; starting from the top is what you expect.
  const sortKey = `${orderBy}:${order}`;
  const prevSortKeyRef = useRef(sortKey);
  useEffect(() => {
    if (prevSortKeyRef.current === sortKey) return;
    prevSortKeyRef.current = sortKey;
    setPage(0);
    setExpandedGroups(new Set());
    setLockedHeight(0);
  }, [sortKey]);

  // Data changes (an edit, a delete) keep the page, just not past the end.
  useEffect(() => {
    if (page > totalPages - 1) setPage(totalPages - 1);
  }, [page, totalPages]);

  // Keep pageInput in sync with page state
  useEffect(() => {
    setPageInput(String(page + 1));
  }, [page]);

  const pagedGroups = useMemo(
    () => groups.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [groups, page, rowsPerPage]
  );

  // Declared after the query effect above, so that effect still sees the
  // anchor from before the change.
  useEffect(() => {
    anchorUuidRef.current = pagedGroups[0]?.primary.uuid ?? null;
  }, [pagedGroups]);

  // Paging to a shorter page (the last one, or one without pictures) would
  // shrink the table and pull the pagination controls up under the mouse —
  // right onto a row's delete button. Hold the height while paging.
  const tableContainerRef = useRef(null);
  function holdTableHeight() {
    const h = tableContainerRef.current?.offsetHeight || 0;
    setLockedHeight((prev) => Math.max(prev, h));
  }

  function handleSort(col) {
    if (orderBy === col) {
      setOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    } else {
      setOrderBy(col);
      setOrder('asc');
    }
  }

  function handleFiltersChange(nextFilters, meta) {
    setFilters(nextFilters);
    if (meta?.previousFilters && meta?.nextFilters) {
      setFilterLogic((logic) => remapFilterLogic(logic, meta.previousFilters, meta.nextFilters));
    } else if (getActiveFilters(nextFilters).length === 0) {
      setFilterLogic('');
    }
  }

  function handlePageChange(_, newPage) {
    holdTableHeight();
    setPage(newPage);
  }

  function handleRowsPerPageChange(e) {
    setRowsPerPage(parseInt(e.target.value, 10));
    setPage(0);
    setLockedHeight(0);
  }

  function commitPageInput() {
    const n = parseInt(pageInput, 10);
    if (!isNaN(n) && n >= 1 && n <= totalPages) {
      if (n - 1 !== page) holdTableHeight();
      setPage(n - 1);
    } else {
      setPageInput(String(page + 1));
    }
  }

  function toggleSelected(uuid) {
    setSelectedUuids((prev) => {
      const next = new Set(prev);
      if (next.has(uuid)) next.delete(uuid);
      else next.add(uuid);
      return next;
    });
  }

  const selectedInResults = useMemo(
    () => searchedEntries.reduce((n, e) => n + (selectedUuids.has(e.uuid) ? 1 : 0), 0),
    [searchedEntries, selectedUuids]
  );
  const allResultsSelected = searchedEntries.length > 0 && selectedInResults === searchedEntries.length;

  /** The header box selects everything the filters found, across every page. */
  function toggleSelectAllResults() {
    setSelectedUuids((prev) => {
      const next = new Set(prev);
      if (allResultsSelected) for (const e of searchedEntries) next.delete(e.uuid);
      else for (const e of searchedEntries) next.add(e.uuid);
      return next;
    });
  }

  function handleBulkApply(edits) {
    onBulkEdit(edits);
    setSelectedUuids(new Set());
  }

  function toggleExpand(primaryUuid) {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(primaryUuid)) next.delete(primaryUuid);
      else next.add(primaryUuid);
      return next;
    });
  }

  function openPictureLightbox(picture) {
    if (!picture) return;
    setLightboxPicture(
      picture.startsWith('http')
        ? { src: picture }
        : { fileId: picture }
    );
  }

  // ── Row renderer ─────────────────────────────────────────────────────────
  // Used for both primary and secondary (expanded identical) rows.

  /**
   * Clicking anywhere on a row opens it for editing — except on something that
   * has its own click (a button, the category chip, the photo), or when the
   * click was the end of selecting text to copy.
   */
  function handleRowClick(e, entry) {
    if (readOnly) return;
    if (e.target.closest('button, a, input, img, [role="button"], .MuiChip-root')) return;
    if (window.getSelection?.().toString()) return;
    onEdit(entry);
  }

  function renderRow(entry, isPrimary, primaryUuid, othersCount, isExpanded) {
    return (
      <TableRow
        key={entry.uuid}
        hover
        selected={canSelect && selectedUuids.has(entry.uuid)}
        onClick={(e) => handleRowClick(e, entry)}
        sx={{
          ...(!readOnly && { cursor: 'pointer' }),
          ...(!isPrimary && { bgcolor: 'action.hover', '& td': { borderBottom: 'none' } }),
        }}
      >
        {canSelect && (
          <TableCell padding="checkbox" sx={{ width: 36 }}>
            <Checkbox
              size="small"
              checked={selectedUuids.has(entry.uuid)}
              onChange={() => toggleSelected(entry.uuid)}
              inputProps={{ 'aria-label': `Select ${[entry.restaurantName, entry.specifier].filter(Boolean).join(' ')}` }}
            />
          </TableCell>
        )}

        {/* Expand/collapse toggle — only on primary rows that have identicals */}
        <TableCell sx={{ width: 36, p: 0, pl: 0.5 }}>
          {isPrimary && othersCount > 0 ? (
            <Tooltip
              title={
                isExpanded
                  ? 'Hide identical ratings'
                  : `Show ${othersCount} identical rating${othersCount !== 1 ? 's' : ''}`
              }
            >
              <IconButton size="small" onClick={() => toggleExpand(primaryUuid)}>
                {isExpanded
                  ? <KeyboardArrowUpIcon fontSize="small" />
                  : <KeyboardArrowDownIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
          ) : null}
        </TableCell>

        {/* Picture thumbnail */}
        <TableCell sx={{ width: 52, p: 0.5 }}>
          {entry.picture && !entry.picture.startsWith('http') && (
            <DriveImage
              fileId={entry.picture}
              height={40}
              onClick={() => openPictureLightbox(entry.picture)}
              style={{ cursor: 'zoom-in' }}
            />
          )}
          {entry.picture && entry.picture.startsWith('http') && (
            <img
              src={entry.picture}
              alt=""
              onClick={() => openPictureLightbox(entry.picture)}
              style={{ height: 40, maxWidth: 52, objectFit: 'cover', borderRadius: 3, display: 'block', cursor: 'zoom-in' }}
            />
          )}
        </TableCell>

        <TableCell>
          {categoryMap.get(entry.ratingCategory) ? (
            <Chip
              label={categoryMap.get(entry.ratingCategory)}
              size="small"
              variant="outlined"
              color="primary"
              onClick={onOpenCategory ? () => onOpenCategory(entry.ratingCategory) : undefined}
            />
          ) : (
            <Typography variant="body2" color="text.disabled">—</Typography>
          )}
        </TableCell>
        <TableCell>{entry.restaurantName || '—'}</TableCell>
        <TableCell>{entry.specifier || '—'}</TableCell>
        <TableCell>{entry.location || '—'}</TableCell>
        <TableCell align="center">
          <ScoreBadge
            score={entry.score}
            displayScore={
              showBaseScores && entry.score != null
                ? convertToBaseScore(parseFloat(entry.score), entry.ratingCategory, categoryFullMap)
                : undefined
            }
          />
        </TableCell>
        <TableCell>{formatDate(entry.dateRated)}</TableCell>
        <TableCell><NotesCell text={entry.additionalInfo} /></TableCell>
        {!readOnly && (
          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
            <Tooltip title="Edit">
              <IconButton size="small" onClick={() => onEdit(entry)}>
                <EditIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            {onClone && (
              <Tooltip title="Clone — new entry from this one">
                <IconButton size="small" onClick={() => onClone(entry)}>
                  <ContentCopyIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            <Tooltip title="Delete">
              <IconButton size="small" onClick={() => onDelete(entry)} color="error">
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </TableCell>
        )}
      </TableRow>
    );
  }

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 2, flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="h6">
          Entries{' '}
          <Typography component="span" variant="body2" color="text.secondary">
            ({searchedEntries.length}{searchedEntries.length !== foodEntries.length ? ` / ${foodEntries.length}` : ''})
          </Typography>
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          {baseCategoryName && (
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={showBaseScores}
                  onChange={(e) => setShowBaseScores(e.target.checked)}
                />
              }
              label={
                <Typography variant="body2" color="text.secondary">
                  Show as {baseCategoryName}
                </Typography>
              }
            />
          )}
          <ResultsMenu entries={sortedEntries} categories={categories} />
          {!readOnly && onOpenFindReplace && (
            <Tooltip title="Find & Replace (Ctrl+H)">
              <Button variant="outlined" startIcon={<FindReplaceIcon />} onClick={onOpenFindReplace} size="small">
                Find &amp; Replace
              </Button>
            </Tooltip>
          )}
          {!readOnly && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={onAdd} size="small">
              Add Entry
            </Button>
          )}
        </Box>
      </Box>

      <FilterBar
        filters={filters}
        filterLogic={filterLogic}
        logicState={logicState}
        onFiltersChange={handleFiltersChange}
        onFilterLogicChange={setFilterLogic}
        groupStatsByFilterId={groupStatsByFilterId}
        entries={foodEntries}
        categories={categories}
        filterOptions={filterOptions}
      />
      <ScoreSummary summary={scoreSummary} baseLabel={baseCategoryName} />

      {canSelect && selectedUuids.size > 0 && (
        <Paper
          variant="outlined"
          sx={{
            display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap',
            px: 2, py: 1, mb: 1, bgcolor: 'action.selected',
          }}
        >
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {selectedUuids.size} selected
          </Typography>
          {selectedUuids.size > selectedInResults && (
            <Typography variant="body2" color="text.secondary">
              ({selectedUuids.size - selectedInResults} hidden by filters)
            </Typography>
          )}
          <Box sx={{ flex: 1 }} />
          <Button size="small" onClick={() => setSelectedUuids(new Set())}>
            Clear
          </Button>
          <Button size="small" variant="contained" startIcon={<EditIcon />} onClick={() => setBulkEditOpen(true)}>
            Edit selected
          </Button>
        </Paper>
      )}

      {loading && <LinearProgress sx={{ mb: 1 }} />}

      <TableContainer
        component={Paper}
        variant="outlined"
        ref={tableContainerRef}
        sx={{ minHeight: lockedHeight || undefined }}
      >
        <Table size="small">
          <TableHead>
            <TableRow>
              {canSelect && (
                <TableCell padding="checkbox" sx={{ width: 36 }}>
                  <Tooltip title={allResultsSelected ? 'Unselect all results' : `Select all ${searchedEntries.length} results`}>
                    <Checkbox
                      size="small"
                      checked={allResultsSelected}
                      indeterminate={selectedInResults > 0 && !allResultsSelected}
                      onChange={toggleSelectAllResults}
                      disabled={searchedEntries.length === 0}
                      inputProps={{ 'aria-label': 'Select all results' }}
                    />
                  </Tooltip>
                </TableCell>
              )}
              {/* Narrow expand-toggle column */}
              <TableCell sx={{ width: 36, p: 0 }} />
              {/* Picture thumbnail column */}
              <TableCell sx={{ width: 52, p: 0 }} />
              {COLUMNS.map((col) => (
                <TableCell key={col.id} align={col.align}>
                  {col.sortable ? (
                    <TableSortLabel
                      active={orderBy === col.id}
                      direction={orderBy === col.id ? order : 'asc'}
                      onClick={() => handleSort(col.id)}
                    >
                      {col.label}
                    </TableSortLabel>
                  ) : (
                    col.label
                  )}
                </TableCell>
              ))}
              {!readOnly && <TableCell align="right">Actions</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {groups.length === 0 && !loading && (
              <TableRow>
                <TableCell colSpan={readOnly ? TOTAL_COLS_READONLY : TOTAL_COLS - (canSelect ? 0 : 1)} align="center" sx={{ py: 4 }}>
                  <Typography variant="body2" color="text.secondary">
                    {foodEntries.length === 0
                      ? 'No entries yet. Click "Add Entry" to get started.'
                      : 'No entries match your filters.'}
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {pagedGroups.flatMap(({ primary, others }) => {
              const isExpanded = expandedGroups.has(primary.uuid);
              const rows = [
                renderRow(primary, true, primary.uuid, others.length, isExpanded),
              ];
              if (isExpanded) {
                for (const secondary of others) {
                  rows.push(renderRow(secondary, false, primary.uuid, 0, false));
                }
              }
              return rows;
            })}
          </TableBody>
        </Table>
      </TableContainer>

      {/* Pagination row — pinned to the bottom of the viewport while the table
          is taller than it, so paging never moves the controls. */}
      <Box
        sx={{
          display: 'flex', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap',
          position: 'sticky', bottom: 0, zIndex: 2, bgcolor: 'background.default',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1 }}>
          <Typography variant="body2" color="text.secondary">Page</Typography>
          <TextField
            size="small"
            type="number"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={commitPageInput}
            onKeyDown={(e) => { if (e.key === 'Enter') commitPageInput(); }}
            inputProps={{ min: 1, max: totalPages, style: { width: 48, textAlign: 'center', padding: '4px 6px' } }}
            sx={{ '& .MuiOutlinedInput-root': { height: 32 } }}
          />
          <Typography variant="body2" color="text.secondary">of {totalPages}</Typography>
        </Box>

        <TablePagination
          component="div"
          count={groups.length}
          page={page}
          onPageChange={handlePageChange}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={handleRowsPerPageChange}
          rowsPerPageOptions={[10, 20, 50, 100]}
        />
      </Box>

      {canSelect && (
        <BulkEditDialog
          open={bulkEditOpen}
          onClose={() => setBulkEditOpen(false)}
          selected={selectedEntries}
          categories={categories}
          combined={combinedForBulk}
          onApply={handleBulkApply}
        />
      )}

      <ImageLightbox
        open={!!lightboxPicture}
        onClose={() => setLightboxPicture(null)}
        src={lightboxPicture?.src}
        fileId={lightboxPicture?.fileId}
      />
    </Box>
  );
}
