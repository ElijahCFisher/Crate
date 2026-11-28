import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import { alpha, useTheme } from '@mui/material/styles';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import { findNoteBlocks, prepareNotes } from '../../utils/notesUtils';

// The textarea and the highlight layer behind it must lay text out identically.
const TEXT_STYLE = {
  fontFamily: 'monospace',
  fontSize: '0.85rem',
  lineHeight: 1.6,
  padding: '12px 14px',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderRadius: 1,
  boxSizing: 'border-box',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'break-word',
  wordBreak: 'normal',
  letterSpacing: 'normal',
  tabSize: 8,
  margin: 0,
  width: '100%',
};

/**
 * Notes, written the way Add Entry's Text tab reads them. Each day starts with
 * that day's date at the top to write above; a restaurant with enough written
 * to save turns green, with a button beside it that opens Add Entry with those
 * ratings. Saving them takes the block out of the notes.
 */
export default function NotesPanel({ notes, onChange, loaded = true, categories = [], onMakeEntries }) {
  const theme = useTheme();
  const text = notes ?? '';
  const textRef = useRef(text);
  textRef.current = text;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Once the saved notes are in: clear dates with nothing to date and put
  // today's on top. Again whenever the page comes back into view, since a
  // phone can leave it open overnight.
  useEffect(() => {
    if (!loaded) return undefined;
    function prepare() {
      const next = prepareNotes(textRef.current);
      if (next !== textRef.current) onChangeRef.current(next);
    }
    prepare();
    function onVisible() {
      if (document.visibilityState === 'visible') prepare();
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loaded]);

  const blocks = useMemo(() => findNoteBlocks(text, categories), [text, categories]);
  const complete = useMemo(() => blocks.filter((b) => b.complete), [blocks]);

  const areaRef = useRef(null);
  const layerRef = useRef(null);
  const [marks, setMarks] = useState([]);

  // Grow with the text (the page scrolls, not the box), then line the buttons
  // up with the highlighted blocks.
  useLayoutEffect(() => {
    const area = areaRef.current;
    const layer = layerRef.current;
    if (!area || !layer) return undefined;
    function measure() {
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight + 2}px`;
      const found = [...layer.querySelectorAll('[data-block]')].map((el) => ({
        index: Number(el.dataset.block),
        top: el.offsetTop,
      }));
      setMarks((prev) => (JSON.stringify(prev) === JSON.stringify(found) ? prev : found));
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area.parentElement);
    return () => observer.disconnect();
  }, [text, complete]);

  // The layer behind the text: every line, with complete blocks shaded.
  const lines = text.split('\n');
  const layer = [];
  for (let i = 0; i < lines.length; i++) {
    const block = complete.find((b) => b.start === i);
    if (block) {
      layer.push(
        <Box
          key={`b${i}`}
          data-block={complete.indexOf(block)}
          sx={{
            bgcolor: alpha(theme.palette.success.main, theme.palette.mode === 'dark' ? 0.2 : 0.12),
            borderRadius: 0.5,
            mx: '-6px',
            px: '6px',
          }}
        >
          {lines.slice(block.start, block.end + 1).map((line, k) => <div key={k}>{line || ' '}</div>)}
        </Box>,
      );
      i = block.end;
    } else {
      layer.push(<div key={i}>{lines[i] || ' '}</div>);
    }
  }

  return (
    <Box>
      <Typography variant="h6" gutterBottom>Notes</Typography>
      <Divider sx={{ mb: 2 }} />
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
        <Box sx={{ position: 'relative', flex: 1, minWidth: 0 }}>
          <Box
            ref={layerRef}
            aria-hidden
            sx={{
              ...TEXT_STYLE,
              position: 'absolute',
              inset: 0,
              color: 'transparent',
              borderColor: 'transparent',
              pointerEvents: 'none',
              overflow: 'hidden',
            }}
          >
            {layer}
          </Box>
          <Box
            component="textarea"
            ref={areaRef}
            value={text}
            onChange={(e) => onChange(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            placeholder={"Zorba's\nDenver\nGyro 8 greek really tender\n  Fries 5 too salty"}
            aria-label="Notes"
            sx={{
              ...TEXT_STYLE,
              position: 'relative',
              display: 'block',
              resize: 'none',
              overflow: 'hidden',
              minHeight: 240,
              bgcolor: 'transparent',
              color: 'text.primary',
              borderColor: 'divider',
              outline: 'none',
              '&:hover': { borderColor: 'text.secondary' },
              '&:focus': { borderColor: 'primary.main', boxShadow: `inset 0 0 0 1px ${theme.palette.primary.main}` },
            }}
          />
        </Box>
        <Box sx={{ position: 'relative', width: 36, flexShrink: 0, alignSelf: 'stretch' }}>
          {marks.map(({ index, top }) => {
            const block = complete[index];
            if (!block) return null;
            const what = `${block.ratingCount} rating${block.ratingCount === 1 ? '' : 's'} at ${block.restaurantName}`;
            return (
              <Tooltip key={`${block.start}-${index}`} title={`Add ${what}`} placement="left">
                <IconButton
                  size="small"
                  color="success"
                  aria-label={`Add ${what}`}
                  onClick={() => onMakeEntries?.(block)}
                  sx={{ position: 'absolute', top: Math.max(0, top - 4), left: 2 }}
                >
                  <PlaylistAddCheckIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            );
          })}
        </Box>
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block', maxWidth: 640 }}>
        Written like Add Entry&apos;s Text tab: restaurant, location, then one rating per line. Each day,
        today&apos;s date goes at the top: write above it. A restaurant with every rating scored turns
        green, and the button beside it opens Add Entry with those ratings; saving them takes them out of
        here. Dates with nothing left above them are cleared away.
      </Typography>
    </Box>
  );
}
