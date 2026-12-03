import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SpotCaught from './SpotCaught';
import { useAuth } from '../context/AuthContext';

jest.mock('../context/AuthContext', () => ({ useAuth: jest.fn() }));

const place = { lat: 40.4612, lng: -73.9977 };
const kevs = { id: 's1', user_id: 'kev', ...place, is_private: false };
const mine = { id: 's2', user_id: 'me', ...place, is_private: false };

function makeAuth(overrides = {}) {
  return {
    user: { id: 'me' },
    setCatchSpotPrivate: jest.fn(async (spot, isPrivate) => ({ error: null, change: { userId: 'me', lat: spot.lat, lng: spot.lng, isPrivate }, count: 1 })),
    removeCatchSpot: jest.fn(async (spot) => ({ error: null, change: { userId: 'me', lat: spot.lat, lng: spot.lng, removed: true }, count: 1 })),
    ...overrides,
  };
}
const label = () => screen.getByRole('button', { name: /spot caught/i });
const sheet = () => screen.getByRole('dialog', { name: /spot caught/i });
const open = async () => { await userEvent.click(label()); return sheet(); };

beforeEach(() => useAuth.mockReturnValue(makeAuth()));

test('a catch with no spot has nothing to show', () => {
  const { container } = render(<SpotCaught spot={null} title="Kev's Fluke" />);
  expect(container).toBeEmptyDOMElement();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

describe('somebody else\'s spot (which is here at all only because they shared it)', () => {
  test('is a label that opens the spot on a map, with where it is written out', async () => {
    render(<SpotCaught spot={kevs} title="Kev's Fluke" />);
    expect(label()).toHaveTextContent(/^Spot caught$/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const dialog = await open();
    expect(dialog).toHaveAccessibleName("Spot caught: Kev's Fluke");
    expect(within(dialog).getByRole('heading', { name: "Kev's Fluke" })).toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: "Map of where Kev's Fluke was caught" }).querySelectorAll('.leaflet-marker-icon')).toHaveLength(1);
    expect(within(dialog).getByText('40.46120° N, 73.99770° W')).toBeInTheDocument();
    expect(within(dialog).getByText('Read off the photo: where it was taken.')).toBeInTheDocument();
  });

  test('offers nothing to change: no box to tick, nothing to take off', async () => {
    render(<SpotCaught spot={kevs} title="Kev's Fluke" />);
    const dialog = await open();
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /take the spot off/i })).not.toBeInTheDocument();
  });

  test('closes by its cross, or by a tap outside it, and not by a tap on it', async () => {
    render(<SpotCaught spot={kevs} title="Kev's Fluke" />);
    let dialog = await open();
    await userEvent.click(within(dialog).getByText('40.46120° N, 73.99770° W'));
    expect(sheet()).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close the spot' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    dialog = await open();
    await userEvent.click(dialog.parentElement);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('your own spot', () => {
  test('shared: the sheet says the crew can see it, and offers to keep it private', async () => {
    render(<SpotCaught spot={mine} title="Your Fluke" />);
    expect(label()).not.toHaveTextContent(/private/i);
    const dialog = await open();
    expect(within(dialog).getByText('Read off your photo. The crew can see this spot on your catch.')).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: /keep this spot private/i })).not.toBeChecked();
    expect(within(dialog).getByRole('button', { name: /take the spot off/i })).toBeInTheDocument();
  });

  test('ticking the box makes it private, and the page is handed the change', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    const onChange = jest.fn();
    render(<SpotCaught spot={mine} title="Your Fluke" onChange={onChange} />);
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /keep this spot private/i }));

    expect(auth.setCatchSpotPrivate).toHaveBeenCalledWith(mine, true);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ userId: 'me', ...place, isPrivate: true }));
    // (It stays open: there is the map to look at, and the box to untick.)
    expect(sheet()).toBeInTheDocument();
  });

  test('private: the label and the sheet both say so, and unticking shares it again', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    const onChange = jest.fn();
    const hidden = { ...mine, is_private: true };
    render(<SpotCaught spot={hidden} title="Your Fluke" onChange={onChange} />);
    expect(label()).toHaveTextContent(/spot caught.*private/i);

    const dialog = await open();
    expect(within(dialog).getByText('Read off your photo. Only you can see this spot.')).toBeInTheDocument();
    const box = within(dialog).getByRole('checkbox', { name: /keep this spot private/i });
    expect(box).toBeChecked();
    await userEvent.click(box);
    expect(auth.setCatchSpotPrivate).toHaveBeenCalledWith(hidden, false);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ userId: 'me', ...place, isPrivate: false }));
  });

  test('taking it off closes the sheet and hands the page the removal', async () => {
    const auth = makeAuth();
    useAuth.mockReturnValue(auth);
    const onChange = jest.fn();
    render(<SpotCaught spot={mine} title="Your Fluke" onChange={onChange} />);
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole('button', { name: /take the spot off/i }));

    expect(auth.removeCatchSpot).toHaveBeenCalledWith(mine);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ userId: 'me', ...place, removed: true }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('a change that doesn\'t go through is said, and the page is told nothing', async () => {
    const auth = makeAuth({ setCatchSpotPrivate: jest.fn().mockResolvedValue({ error: new Error('That spot couldn\'t be changed. Reload the page and try again.') }) });
    useAuth.mockReturnValue(auth);
    const onChange = jest.fn();
    render(<SpotCaught spot={mine} title="Your Fluke" onChange={onChange} />);
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /keep this spot private/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That spot couldn\'t be changed. Reload the page and try again.');
    expect(onChange).not.toHaveBeenCalled();
    // The box is what the spot is, not what was asked for.
    expect(within(dialog).getByRole('checkbox', { name: /keep this spot private/i })).not.toBeChecked();
  });

  test('a removal that fails leaves the sheet open with the reason', async () => {
    useAuth.mockReturnValue(makeAuth({ removeCatchSpot: jest.fn().mockResolvedValue({ error: new Error('permission denied') }) }));
    const onChange = jest.fn();
    render(<SpotCaught spot={mine} title="Your Fluke" onChange={onChange} />);
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole('button', { name: /take the spot off/i }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('permission denied');
    expect(sheet()).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  test('while one change is on its way, a second is not sent', async () => {
    let finish;
    const setCatchSpotPrivate = jest.fn(() => new Promise((resolve) => { finish = resolve; }));
    useAuth.mockReturnValue(makeAuth({ setCatchSpotPrivate }));
    render(<SpotCaught spot={mine} title="Your Fluke" />);
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /keep this spot private/i }));
    expect(within(dialog).getByRole('checkbox', { name: /keep this spot private/i })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /take the spot off/i })).toBeDisabled();
    finish({ error: null, change: { userId: 'me', ...place, isPrivate: true } });
    await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: /keep this spot private/i })).not.toBeDisabled());
    expect(setCatchSpotPrivate).toHaveBeenCalledTimes(1);
  });
});

test('a tap on the label is the label\'s alone: a card it sits in doesn\'t take it for its own', async () => {
  const onCard = jest.fn();
  // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
  render(<div onClick={onCard}><SpotCaught spot={kevs} title="Kev's Fluke" /></div>);
  const dialog = await open();
  await userEvent.click(within(dialog).getByText('40.46120° N, 73.99770° W'));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Close the spot' }));
  expect(onCard).not.toHaveBeenCalled();
});

test('the sheet is put on the page itself, not inside the card that opened it', async () => {
  const { container } = render(<div className="catch-card"><SpotCaught spot={kevs} title="Kev's Fluke" /></div>);
  const dialog = await open();
  expect(container).not.toContainElement(dialog);
  expect(document.body).toContainElement(dialog);
  // And over a photo opened full screen, which is one place it is opened from.
  expect(dialog.parentElement).toHaveClass('catch-modal-backdrop', 'spot-sheet-backdrop');
});

test('signed out (or with no provider at all) it is still only a label and a map', async () => {
  useAuth.mockReturnValue(null);
  render(<SpotCaught spot={mine} title="A Fluke" />);
  const dialog = await open();
  expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
});

describe('a rough spot (the area, not the spot)', () => {
  const roughKevs = { id: 's3', user_id: 'kev', lat: 40.46, lng: -74, is_private: false, is_rough: true };
  test('says so on the label, and the sheet draws the circle with no pin', async () => {
    render(<SpotCaught spot={roughKevs} title="Kev's Fluke" />);
    expect(label()).toHaveTextContent(/^Spot caughtRough$/);
    const dialog = await open();
    expect(within(dialog).getByRole('group', { name: "Map of where Kev's Fluke was caught" }).querySelectorAll('.leaflet-marker-icon')).toHaveLength(0);
    expect(within(dialog).getByText('Within a mile of 40.46° N, 74.00° W')).toBeInTheDocument();
    expect(within(dialog).getByText('Somewhere in this circle: the area was shared, not the spot.')).toBeInTheDocument();
  });

  test('its poster is told the crew sees the circle, and can still keep it private', async () => {
    render(<SpotCaught spot={{ ...roughKevs, user_id: 'me' }} title="Your Fluke" />);
    const dialog = await open();
    expect(within(dialog).getByText(/the crew sees the circle, not the spot/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: /keep this spot private/i })).not.toBeChecked();
  });
});
