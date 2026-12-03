import { useEffect, useRef } from 'react';

// A catch is logged through one form (components/LogCatchModal), opened from the header on any
// page or from a page's own button. The pages that show catches keep their own lists, so the
// form says what it wrote, and what an Undo took back, to whoever is listening: the page under
// it puts the fish on its board, or takes it off, without a reload, whichever button opened
// the form. Nothing here is kept: it is a word passed between components on one screen.
//
// `results` is what the form wrote, one entry a place: { key, label, result }, with `key` one of
// 'fishYear', 'personalBest', `tournament:<id>`, `trip:<id>` and `result` what that place's
// writer answered (catchEntry, bestEntry, entry, tripCatch).
const listeners = new Set();

export function announceCatches(kind, results) {
  if (!results || !results.length) return;
  listeners.forEach((listener) => { try { listener(kind, results); } catch (problem) { /* one page's trouble is not the form's */ } });
}

export function onCatches(listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// For a page: `onLogged(results)` when a fish has just been logged, `onUndone(results)` when one
// just logged has been taken back. The handlers may change every render; the newest is called.
export function useCatchEvents({ onLogged, onUndone }) {
  const handlers = useRef({ onLogged, onUndone });
  handlers.current = { onLogged, onUndone };
  useEffect(() => onCatches((kind, results) => {
    if (kind === 'logged') handlers.current.onLogged?.(results);
    else if (kind === 'undone') handlers.current.onUndone?.(results);
  }), []);
}

// One place's entry out of what was announced, by its key.
export const catchAt = (results, key) => (results || []).find((entry) => entry.key === key) || null;
