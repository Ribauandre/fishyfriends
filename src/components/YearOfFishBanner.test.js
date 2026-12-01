import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Route, Routes, useLocation } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import YearOfFishBanner, { rememberYearOfFishSeen, yearOfFishSeen } from './YearOfFishBanner';

const show = (today, userId = 'user-1') => render(<MemoryRouter><YearOfFishBanner today={today} userId={userId} /></MemoryRouter>);

beforeEach(() => { window.localStorage.clear(); });

test('through December it offers the year that is ending, and says it is still counting', () => {
  show('2026-12-01');
  const banner = screen.getByRole('link', { name: /Your 2026 Year of Fish is in/ });
  expect(banner).toHaveAttribute('href', '/year-of-fish');
  expect(banner).toHaveTextContent('2026 · so far');
  expect(banner).toHaveTextContent('Every fish, trip and tournament of your year, a slide at a time.');
  expect(banner).toHaveTextContent('See how it went');
  expect(banner).not.toHaveClass('is-seen');
});

test('through January it offers the year that just ended', () => {
  show('2027-01-31');
  const banner = screen.getByRole('link', { name: /Your 2026 Year of Fish is in/ });
  expect(banner).toHaveTextContent('2026 · the books are closed');
});

test('the rest of the year it isn\'t there at all', () => {
  const { container, unmount } = show('2027-02-01');
  expect(container).toBeEmptyDOMElement();
  unmount();
  expect(show('2026-11-30').container).toBeEmptyDOMElement();
});

test('once it has been opened on this device, it is a quiet line to watch it again', () => {
  rememberYearOfFishSeen('user-1', 2026);
  show('2026-12-15');
  const banner = screen.getByRole('link', { name: /Your 2026 Year of Fish/ });
  expect(banner).toHaveClass('is-seen');
  expect(banner).toHaveTextContent('It\'s still counting: watch it again');
  expect(banner).not.toHaveTextContent('is in');
  expect(banner).toHaveAttribute('href', '/year-of-fish');
});

test('in January the quiet line no longer says it is counting', () => {
  rememberYearOfFishSeen('user-1', 2026);
  show('2027-01-05');
  expect(screen.getByRole('link', { name: /Your 2026 Year of Fish/ })).toHaveTextContent('Watch it again');
  expect(screen.getByRole('link')).not.toHaveTextContent('still counting');
});

test('what one account opened says nothing about another on the same device, nor about another year', () => {
  rememberYearOfFishSeen('user-1', 2026);
  expect(yearOfFishSeen('user-1', 2026)).toBe(true);
  expect(yearOfFishSeen('user-2', 2026)).toBe(false);
  expect(yearOfFishSeen('user-1', 2027)).toBe(false);
  expect(yearOfFishSeen(undefined, 2026)).toBe(false);
  show('2026-12-15', 'user-2');
  expect(screen.getByRole('link', { name: /is in/ })).not.toHaveClass('is-seen');
});

test('a device that won\'t keep anything just goes on offering it', () => {
  const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  expect(() => rememberYearOfFishSeen('user-1', 2026)).not.toThrow();
  show('2026-12-15');
  expect(screen.getByRole('link', { name: /is in/ })).toBeInTheDocument();
  getItem.mockRestore();
  setItem.mockRestore();
});

test('either way it tells the story it was opened from inside the app, so closing it can step back', () => {
  let arrived;
  function Story() { arrived = useLocation(); return <p>The story</p>; }
  const routed = (today) => render(<MemoryRouter><Routes><Route path="/" element={<YearOfFishBanner today={today} userId="user-1" />} /><Route path="/year-of-fish" element={<Story />} /></Routes></MemoryRouter>);
  const first = routed('2026-12-15');
  userEvent.click(screen.getByRole('link'));
  expect(arrived.state).toEqual({ fromApp: true });
  first.unmount();
  rememberYearOfFishSeen('user-1', 2026);
  routed('2026-12-15');
  userEvent.click(screen.getByRole('link'));
  expect(arrived.state).toEqual({ fromApp: true });
});
