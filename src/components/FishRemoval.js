import React, { useCallback, useState } from 'react';
import { useAuth } from '../context/AuthContext';

// One logged fish can count in several places: the Fish Year board, the personal bests, a
// tournament, a trip. It is a row in each, and they carry the same `fish_id` (the Log a catch
// form gives it; migration 0053). So deleting a catch from one place asks about the others,
// rather than leaving its owner to find and delete the same fish three more times.
//
//   const removal = useFishRemoval();
//   removal.remove({ row, here: { kind: 'fishYear', label: 'Fish Year' }, removeHere: () => ... });
//   ...{removal.dialog}
//
// `removeHere` is the delete the page already had; it returns `{ error }`. A catch that is
// nowhere else (or logged before fish_id, or somebody else's that a trip's organiser is taking
// down) is just deleted, with no question: `remove` then resolves to removeHere's own result.
// `onRemoved(elsewhere)` runs once it is gone, with the other places it was taken off.
export function useFishRemoval() {
  const { user, listFishPlaces, removeFishPlace } = useAuth();
  const [asking, setAsking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const remove = useCallback(async ({ row, here, removeHere, onRemoved }) => {
    const mine = row?.fish_id && row.user_id === user?.id && listFishPlaces;
    const found = mine ? await Promise.resolve(listFishPlaces(row.fish_id)).catch(() => []) : [];
    const others = (found || []).filter((place) => !(place.kind === here.kind && place.id === row.id));
    if (!others.length) {
      const result = await removeHere();
      if (!result?.error) onRemoved?.([]);
      return result;
    }
    setProblem('');
    setAsking({ row, here, others, removeHere, onRemoved });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  async function choose(everywhere) {
    setBusy(true); setProblem('');
    const result = await asking.removeHere();
    if (result?.error) { setBusy(false); setProblem(result.error.message || 'That couldn\'t be deleted. Try again.'); return; }
    const gone = []; const stuck = [];
    if (everywhere) {
      for (const place of asking.others) {
        // eslint-disable-next-line no-await-in-loop
        const taken = await removeFishPlace(place);
        if (taken?.error) stuck.push(place); else gone.push(place);
      }
    }
    setBusy(false);
    asking.onRemoved?.(gone);
    if (stuck.length) { setAsking({ ...asking, others: stuck, hereGone: true }); setProblem(`Couldn't take it off ${stuck.map((place) => place.label).join(', ')}. Delete it there.`); return; }
    setAsking(null);
  }

  const close = () => { if (!busy) setAsking(null); };
  const dialog = asking ? <div className="catch-modal-backdrop" role="presentation" onClick={close}>
    <div className="catch-modal fish-removal" role="dialog" aria-modal="true" aria-label="Delete this catch" onClick={(event) => event.stopPropagation()}>
      <div className="section-heading">
        <div><span className="eyebrow">DELETE CATCH</span><h2>{asking.hereGone ? 'Still on a board' : 'It counts in other places too'}</h2></div>
        <button className="modal-close" type="button" onClick={close} aria-label="Cancel deleting this catch">×</button>
      </div>
      {!asking.hereGone && <p>You logged this {asking.row.species || 'fish'} once, and besides {asking.here.label} it went to:</p>}
      <ul className="fish-removal-places">{asking.others.map((place) => <li key={`${place.kind}:${place.id}`}>{place.label}</li>)}</ul>
      {problem && <p className="form-error">{problem}</p>}
      {asking.hereGone
        ? <div className="form-actions"><button className="button button-quiet" type="button" onClick={close}>Close</button></div>
        : <div className="form-actions">
          <button className="button button-quiet" type="button" onClick={() => choose(false)} disabled={busy}>Only from {asking.here.label}</button>
          <button className="button button-danger" type="button" onClick={() => choose(true)} disabled={busy}>{busy ? 'Deleting...' : 'Delete it everywhere'}</button>
        </div>}
    </div>
  </div> : null;

  return { remove, dialog };
}
