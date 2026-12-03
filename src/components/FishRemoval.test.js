import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useFishRemoval } from './FishRemoval';
import { useAuth } from '../context/AuthContext';

jest.mock('../context/AuthContext', () => ({ useAuth: jest.fn() }));

// A page with one catch on it and a Delete button, the way the four real ones use the hook.
function Board({ row, removeHere, onRemoved, here = { kind: 'fishYear', label: 'Fish Year' } }) {
  const removal = useFishRemoval();
  return <>
    <button type="button" onClick={() => removal.remove({ row, here, removeHere, onRemoved })}>Delete</button>
    {removal.dialog}
  </>;
}

const FISH = '0b9f4c1e-4e0f-4b0a-9a51-2f6f1c7d1a11';
const mine = { id: 'fy-1', user_id: 'me', species: 'Striped Bass', fish_id: FISH };
const everywhere = [
  { kind: 'fishYear', id: 'fy-1', label: 'Fish Year 2026' },
  { kind: 'personalBest', id: 'pb-1', label: 'Personal bests' },
  { kind: 'tournament', id: 'e-1', label: 'Fall Classic' },
  { kind: 'trip', id: 'c-1', label: 'Montauk run' },
];

function makeAuth(overrides = {}) {
  return {
    user: { id: 'me' },
    listFishPlaces: jest.fn().mockResolvedValue(everywhere),
    removeFishPlace: jest.fn().mockResolvedValue({ error: null }),
    ...overrides,
  };
}

const setUp = (auth = makeAuth(), props = {}) => {
  useAuth.mockReturnValue(auth);
  const removeHere = jest.fn().mockResolvedValue({ error: null });
  const onRemoved = jest.fn();
  render(<Board row={mine} removeHere={removeHere} onRemoved={onRemoved} {...props} />);
  return { auth, removeHere, onRemoved };
};

test('a catch that is nowhere else is deleted without a question', async () => {
  const { auth, removeHere, onRemoved } = setUp(makeAuth({ listFishPlaces: jest.fn().mockResolvedValue([everywhere[0]]) }));
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(removeHere).toHaveBeenCalledTimes(1));
  expect(auth.listFishPlaces).toHaveBeenCalledWith(FISH);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onRemoved).toHaveBeenCalledWith([]);
});

test('a catch logged before fish ids is deleted as it always was: nothing is looked up', async () => {
  const { auth, removeHere } = setUp(makeAuth(), { row: { id: 'fy-1', user_id: 'me', species: 'Striped Bass', fish_id: null } });
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(removeHere).toHaveBeenCalledTimes(1));
  expect(auth.listFishPlaces).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('somebody else\'s catch (a trip\'s organiser taking one down) takes down only that one', async () => {
  const { auth, removeHere } = setUp(makeAuth(), { row: { ...mine, user_id: 'kev' }, here: { kind: 'trip', label: 'Montauk run' } });
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(removeHere).toHaveBeenCalledTimes(1));
  expect(auth.listFishPlaces).not.toHaveBeenCalled();
  expect(auth.removeFishPlace).not.toHaveBeenCalled();
});

test('a fish that counts in other places asks first, naming them and not the one it is being deleted from', async () => {
  const { removeHere } = setUp();
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const dialog = await screen.findByRole('dialog', { name: /delete this catch/i });
  expect(removeHere).not.toHaveBeenCalled();
  expect(dialog).toHaveTextContent(/you logged this striped bass once, and besides fish year it went to/i);
  expect(within(dialog).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Personal bests', 'Fall Classic', 'Montauk run']);
});

test('"Delete it everywhere" takes it off this board and each of the others', async () => {
  const { auth, removeHere, onRemoved } = setUp();
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await userEvent.click(await screen.findByRole('button', { name: /delete it everywhere/i }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(removeHere).toHaveBeenCalledTimes(1);
  expect(auth.removeFishPlace.mock.calls.map(([place]) => place.id)).toEqual(['pb-1', 'e-1', 'c-1']);
  expect(onRemoved).toHaveBeenCalledWith(everywhere.slice(1));
});

test('"Only from…" leaves the others where they are', async () => {
  const { auth, removeHere, onRemoved } = setUp();
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await userEvent.click(await screen.findByRole('button', { name: /only from fish year/i }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(removeHere).toHaveBeenCalledTimes(1);
  expect(auth.removeFishPlace).not.toHaveBeenCalled();
  expect(onRemoved).toHaveBeenCalledWith([]);
});

test('closing the question deletes nothing', async () => {
  const { auth, removeHere } = setUp();
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await userEvent.click(await screen.findByRole('button', { name: /cancel deleting this catch/i }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(removeHere).not.toHaveBeenCalled();
  expect(auth.removeFishPlace).not.toHaveBeenCalled();
});

test('if it can\'t be deleted here, nothing else is touched and the reason is shown', async () => {
  const { auth } = setUp(makeAuth(), { removeHere: jest.fn().mockResolvedValue({ error: new Error('You are offline.') }) });
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await userEvent.click(await screen.findByRole('button', { name: /delete it everywhere/i }));
  expect(await screen.findByText('You are offline.')).toBeInTheDocument();
  expect(auth.removeFishPlace).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: /delete this catch/i })).toBeInTheDocument();
});

test('a place it couldn\'t be taken off stays named, so it isn\'t thought gone', async () => {
  const removeFishPlace = jest.fn((place) => Promise.resolve(place.kind === 'trip' ? { error: new Error('offline') } : { error: null }));
  const { onRemoved } = setUp(makeAuth({ removeFishPlace }));
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await userEvent.click(await screen.findByRole('button', { name: /delete it everywhere/i }));
  expect(await screen.findByText(/couldn't take it off montauk run\. delete it there\./i)).toBeInTheDocument();
  const dialog = screen.getByRole('dialog', { name: /delete this catch/i });
  expect(within(dialog).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Montauk run']);
  expect(onRemoved).toHaveBeenCalledWith(everywhere.slice(1, 3));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a lookup that fails is no reason not to delete the catch', async () => {
  const { removeHere } = setUp(makeAuth({ listFishPlaces: jest.fn().mockRejectedValue(new Error('down')) }));
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(removeHere).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('dialog')).toBeNull();
});
