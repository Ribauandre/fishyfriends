import React from 'react';
import { act, render } from '@testing-library/react';
import { announceCatches, catchAt, onCatches, useCatchEvents } from './catchEvents';

const fish = [{ key: 'fishYear', label: 'Fish Year 2026', result: { catchEntry: { id: 'fy-1' } } }, { key: 'trip:t1', label: 'Montauk run', result: { tripCatch: { id: 'c-1' } } }];

test('what the form wrote reaches whoever is listening, until they stop', () => {
  const heard = jest.fn();
  const stop = onCatches(heard);
  announceCatches('logged', fish);
  expect(heard).toHaveBeenCalledWith('logged', fish);
  stop();
  announceCatches('undone', fish);
  expect(heard).toHaveBeenCalledTimes(1);
});

test('nothing written is nothing said', () => {
  const heard = jest.fn();
  const stop = onCatches(heard);
  announceCatches('logged', []);
  announceCatches('undone', null);
  expect(heard).not.toHaveBeenCalled();
  stop();
});

test('one listener that throws doesn\'t stop the form or the others', () => {
  const heard = jest.fn();
  const stops = [onCatches(() => { throw new Error('a page fell over'); }), onCatches(heard)];
  expect(() => announceCatches('logged', fish)).not.toThrow();
  expect(heard).toHaveBeenCalledTimes(1);
  stops.forEach((stop) => stop());
});

test('a page hears a fish logged and a fish taken back, with the handlers it has now, and nothing once it is gone', () => {
  const calls = [];
  function Page({ name }) {
    useCatchEvents({ onLogged: (results) => calls.push(`${name} logged ${results.length}`), onUndone: (results) => calls.push(`${name} undone ${results.length}`) });
    return null;
  }
  const view = render(<Page name="first" />);
  act(() => announceCatches('logged', fish));
  view.rerender(<Page name="second" />);
  act(() => announceCatches('undone', fish.slice(0, 1)));
  view.unmount();
  announceCatches('logged', fish);
  expect(calls).toEqual(['first logged 2', 'second undone 1']);
});

test('catchAt finds one place\'s entry by its key', () => {
  expect(catchAt(fish, 'trip:t1').result.tripCatch.id).toBe('c-1');
  expect(catchAt(fish, 'personalBest')).toBeNull();
  expect(catchAt(null, 'fishYear')).toBeNull();
});
