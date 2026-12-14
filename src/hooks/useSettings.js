import { useState, useEffect, useCallback, useRef } from 'react';
import * as settingsService from '../services/settingsService';
import { loadNotesCache, saveNotesCache, mergeNotes } from '../utils/notesCache';

export function useSettings(folderId) {
  const [bulkAdds, setBulkAdds] = useState([]);
  const [following, setFollowing] = useState([]);           // [{ email, displayName, fileId }]
  const [requestedToFollow, setRequestedToFollow] = useState([]); // [{ email, displayName }]
  const [sharedWith, setSharedWith] = useState([]);         // [{ email, displayName }]
  const [showAdvancedByDefault, setShowAdvancedByDefault] = useState(false);
  // Notes open with what this device had last time, rather than empty while
  // Drive loads, and can be written in meanwhile; see notesCache.
  const [notes, setNotes] = useState(() => loadNotesCache().text);
  const [searchVocabulary, setSearchVocabulary] = useState('');
  const [fileId, setFileId] = useState(null);
  // True once the settings file has been read: until then `notes` is this device's copy, not yet checked against Drive.
  const [loaded, setLoaded] = useState(false);

  const fileIdRef = useRef(null);
  // Single ref tracking the authoritative settings state, used when writing
  // to ensure we never lose fields that were updated in a sibling callback.
  const stateRef = useRef({ bulkAdds: [], following: [], requestedToFollow: [], sharedWith: [], showAdvancedByDefault: false, notes: loadNotesCache().text, searchVocabulary: '' });
  const vocabularyDebounceRef = useRef(null);
  // Per-field refs so callbacks can read current values without stale closures.
  const followingRef = useRef([]);
  const requestedRef = useRef([]);
  const notesDebounceRef = useRef(null);

  useEffect(() => { fileIdRef.current = fileId; }, [fileId]);
  useEffect(() => { followingRef.current = following; }, [following]);
  useEffect(() => { requestedRef.current = requestedToFollow; }, [requestedToFollow]);

  useEffect(() => {
    if (!folderId) {
      setFileId(null);
      fileIdRef.current = null;
      // No folder yet — still signing in, or signed out (which clears the
      // device's copy). Notes keep whatever this device has.
      const cachedNotes = loadNotesCache().text;
      const empty = { bulkAdds: [], following: [], requestedToFollow: [], sharedWith: [], showAdvancedByDefault: false, notes: cachedNotes, searchVocabulary: '' };
      stateRef.current = empty;
      setBulkAdds([]);
      setFollowing([]);
      setRequestedToFollow([]);
      setSharedWith([]);
      setShowAdvancedByDefault(false);
      setNotes(cachedNotes);
      setSearchVocabulary('');
      setLoaded(false);
      return;
    }
    let cancelled = false;
    setLoaded(false);
    async function init() {
      try {
        const id = await settingsService.getOrCreateSettingsFile(folderId);
        if (cancelled) return;
        setFileId(id);
        fileIdRef.current = id;
        const settings = await settingsService.readSettings(id);
        if (cancelled) return;
        const s = {
          bulkAdds: settings.bulkAdds || [],
          following: settings.following || [],
          requestedToFollow: settings.requestedToFollow || [],
          sharedWith: settings.sharedWith || [],
          showAdvancedByDefault: settings.showAdvancedByDefault ?? false,
          notes: settings.notes || '',
          searchVocabulary: settings.searchVocabulary || '',
        };
        // What's been written here while Drive loaded, or since this device
        // last reached it, is kept; see mergeNotes.
        const remoteNotes = s.notes;
        s.notes = mergeNotes({ base: loadNotesCache().base, local: stateRef.current.notes, remote: remoteNotes });
        saveNotesCache({ text: s.notes, base: remoteNotes });
        stateRef.current = s;
        followingRef.current = s.following;
        requestedRef.current = s.requestedToFollow;
        setBulkAdds(s.bulkAdds);
        setFollowing(s.following);
        setRequestedToFollow(s.requestedToFollow);
        setSharedWith(s.sharedWith);
        setShowAdvancedByDefault(s.showAdvancedByDefault);
        setNotes(s.notes);
        setSearchVocabulary(s.searchVocabulary);
        setLoaded(true);
        if (s.notes !== remoteNotes) write();
      } catch (err) {
        console.error('Settings load failed:', err);
      }
    }
    init();
    return () => { cancelled = true; };
  }, [folderId]);

  /**
   * Write the settings as they stand. Once Drive has them, the notes written
   * are what it holds, which is what tells this device's copy it's caught up.
   */
  function write() {
    const id = fileIdRef.current;
    if (!id) return;
    const written = stateRef.current;
    settingsService.writeSettings(id, written)
      .then(() => saveNotesCache({ text: stateRef.current.notes, base: written.notes }))
      .catch(console.error);
  }

  function persist(updates) {
    stateRef.current = { ...stateRef.current, ...updates };
    write();
  }

  const addBulkAdd = useCallback((uuids) => {
    if (!uuids || uuids.length === 0) return;
    setBulkAdds((prev) => {
      const next = [uuids, ...prev];
      persist({ bulkAdds: next });
      return next;
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Sync local bulkAdds state WITHOUT persisting — for when something else
   * (dataService.addBulkRating, called directly) already wrote the settings
   * file, and this is just reflecting that result in the UI.
   */
  const setBulkAddsLocal = useCallback((next) => {
    setBulkAdds(next);
    stateRef.current = { ...stateRef.current, bulkAdds: next };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const updateBulkAdd = useCallback((anchorUuid, newUuids) => {
    if (!newUuids || newUuids.length === 0) return;
    setBulkAdds((prev) => {
      const idx = prev.findIndex((group) => group.includes(anchorUuid));
      if (idx === -1) return prev;
      const next = prev.map((group, i) =>
        i === idx ? [...group, ...newUuids.filter((u) => !group.includes(u))] : group
      );
      persist({ bulkAdds: next });
      return next;
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const addToFollowing = useCallback((friend) => {
    // friend: { email, displayName, fileId }
    setFollowing((prev) => {
      if (prev.some((f) => f.email === friend.email)) return prev;
      const next = [...prev, friend];
      followingRef.current = next;
      persist({ following: next });
      return next;
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const removeFromFollowing = useCallback((email) => {
    setFollowing((prev) => {
      const next = prev.filter((f) => f.email !== email);
      followingRef.current = next;
      persist({ following: next });
      return next;
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const addToRequestedToFollow = useCallback((person) => {
    // person: { email, displayName }
    setRequestedToFollow((prev) => {
      if (prev.some((p) => p.email === person.email)) return prev;
      const next = [...prev, person];
      requestedRef.current = next;
      persist({ requestedToFollow: next });
      return next;
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const removeFromRequestedToFollow = useCallback((email) => {
    setRequestedToFollow((prev) => {
      const next = prev.filter((p) => p.email !== email);
      requestedRef.current = next;
      persist({ requestedToFollow: next });
      return next;
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Move a person from requestedToFollow → following once they've shared their file.
  const promoteToFollowing = useCallback((email, friendFileId) => {
    const person = requestedRef.current.find((p) => p.email === email);
    const nextRequested = requestedRef.current.filter((p) => p.email !== email);
    const nextFollowing = followingRef.current.some((f) => f.email === email)
      ? followingRef.current
      : [...followingRef.current, { ...(person || { email, displayName: email }), fileId: friendFileId }];

    requestedRef.current = nextRequested;
    followingRef.current = nextFollowing;
    setRequestedToFollow(nextRequested);
    setFollowing(nextFollowing);
    persist({ requestedToFollow: nextRequested, following: nextFollowing });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const addToSharedWith = useCallback((person) => {
    // person: { email, displayName }
    setSharedWith((prev) => {
      if (prev.some((p) => p.email === person.email)) return prev;
      const next = [...prev, person];
      persist({ sharedWith: next });
      return next;
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const updateShowAdvancedByDefault = useCallback((value) => {
    setShowAdvancedByDefault(value);
    persist({ showAdvancedByDefault: value });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const updateNotes = useCallback((value) => {
    setNotes(value);
    stateRef.current = { ...stateRef.current, notes: value };
    // Kept on the device straight away; Drive gets it once typing pauses, or,
    // while it's still loading, when it's in (see the load above).
    saveNotesCache({ text: value, base: loadNotesCache().base });
    if (notesDebounceRef.current) clearTimeout(notesDebounceRef.current);
    notesDebounceRef.current = setTimeout(write, 1000);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Typed a keystroke at a time like notes, so written the same debounced way.
  const updateSearchVocabulary = useCallback((value) => {
    setSearchVocabulary(value);
    stateRef.current = { ...stateRef.current, searchVocabulary: value };
    if (vocabularyDebounceRef.current) clearTimeout(vocabularyDebounceRef.current);
    vocabularyDebounceRef.current = setTimeout(write, 1000);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    fileId,
    loaded,
    searchVocabulary, updateSearchVocabulary,
    bulkAdds, addBulkAdd, updateBulkAdd, setBulkAddsLocal,
    following, addToFollowing, removeFromFollowing, promoteToFollowing,
    requestedToFollow, addToRequestedToFollow, removeFromRequestedToFollow,
    sharedWith, addToSharedWith,
    showAdvancedByDefault, updateShowAdvancedByDefault,
    notes, updateNotes,
  };
}
