import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CatchWeather from './CatchWeather';

const atNine = { id: 'w1', user_id: 'kev', day: '2026-11-28', hour: 9, tempF: 47.7, highF: 57, lowF: 44, windMph: 22.9, gustMph: 30.4, windDir: 262, cloudPct: 100, code: 61, rainIn: 0.12, pressureHpa: 1009.5, pressureChange: -2.5 };
const allDay = { ...atNine, hour: null, tempF: null, windMph: 19.4, gustMph: 31, windDir: 228, code: 3, pressureChange: null };
const factsOf = (dialog) => [...dialog.querySelectorAll('.weather-facts > div')].map((row) => `${row.querySelector('dt').textContent}: ${row.querySelector('dd').textContent.trim()}`);

test('a catch with weather wears it as a label: the air and the sky', () => {
  render(<CatchWeather weather={atNine} title="Kevin's Fluke" />);
  const label = screen.getByRole('button', { name: 'Weather at 9 AM: 48°F · Light rain' });
  expect(label).toHaveTextContent(/^48°F · Light rain$/);
  expect(label).toHaveClass('catch-weather');
  // (Its own label, not the spot's: a card can wear both.)
  expect(label).not.toHaveClass('spot-caught');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('a whole day\'s weather says the day\'s range', () => {
  render(<CatchWeather weather={allDay} title="Kevin's Fluke" />);
  expect(screen.getByRole('button', { name: 'Weather that day: 44 to 57°F · Overcast' })).toBeInTheDocument();
});

test('a catch with none wears nothing', () => {
  const { container } = render(<><CatchWeather weather={null} title="x" /><CatchWeather title="x" /><CatchWeather weather={{ day: '2026-11-28', hour: null, tempF: null, highF: null, lowF: null, code: null }} title="x" /></>);
  expect(container).toBeEmptyDOMElement();
});

test('the label opens everything that was kept, a line a fact, with that day\'s moon and whose numbers they are', async () => {
  render(<CatchWeather weather={atNine} title="Kevin's Fluke" />);
  await userEvent.click(screen.getByRole('button', { name: /weather at 9 am/i }));
  const dialog = screen.getByRole('dialog', { name: "Weather: Kevin's Fluke" });
  expect(within(dialog).getByText('WEATHER AT 9 AM')).toBeInTheDocument();
  expect(within(dialog).getByRole('heading', { name: "Kevin's Fluke" })).toBeInTheDocument();
  expect(dialog).toHaveTextContent('Saturday, November 28, 2026, about 9 AM. Looked up when the catch was logged, for where its photo was taken.');
  // (The moon arrives a moment after the rest: its tables are loaded when a sheet is first opened.)
  await waitFor(() => expect(factsOf(dialog)).toHaveLength(6));
  expect(factsOf(dialog)).toEqual([
    'Air: 48°F, 44 to 57°F that day',
    'Wind: W 23 mph, gusts 30',
    'Sky: Light rain, 100% cloud',
    'Rain that day: 0.12 in',
    'Barometer: 29.81 inHg, falling',
    // (The last quarter fell on 1 December 2026: three days before it the moon is waning gibbous.)
    'Moon: Waning gibbous',
  ]);
  expect(dialog.querySelector('.weather-facts svg.moon-icon')).not.toBeNull();
  const credit = within(dialog).getByRole('link', { name: 'Weather data by Open-Meteo.com' });
  expect(credit).toHaveAttribute('href', 'https://open-meteo.com/');
  expect(credit).toHaveAttribute('rel', 'noopener noreferrer');
  // It holds no place, and nothing here is for its poster alone: there is nothing to change.
  expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
  expect(dialog).not.toHaveTextContent(/°\s?[NSEW]\b|private/i);
});

test('a whole day\'s is said as a day, and the day of a phase names it', async () => {
  // The full moon of 24 December 2026 is at 01:28 UT: the evening of the 23rd in the Americas, the 24th from London east.
  render(<CatchWeather weather={{ ...allDay, day: '2026-12-09' }} title="Marta's Tautog" />);
  await userEvent.click(screen.getByRole('button', { name: /weather that day/i }));
  const dialog = screen.getByRole('dialog', { name: "Weather: Marta's Tautog" });
  expect(within(dialog).getByText('WEATHER THAT DAY')).toBeInTheDocument();
  expect(dialog).toHaveTextContent('Wednesday, December 9, 2026. Looked up when the catch was logged');
  expect(factsOf(dialog).slice(0, 2)).toEqual(['Air: 44 to 57°F', 'Wind: SW up to 19 mph, gusts 31']);
  expect(factsOf(dialog).find((fact) => fact.startsWith('Barometer'))).toBe('Barometer: 29.81 inHg');
  await waitFor(() => expect(factsOf(dialog).find((fact) => fact.startsWith('Moon'))).toMatch(/^Moon: (New moon|Waning crescent|Waxing crescent)$/));
});

test('it closes from its cross and from the backdrop, and a tap on the label doesn\'t reach the card under it', async () => {
  const onCard = jest.fn();
  render(<div onClick={onCard}><CatchWeather weather={atNine} title="Kevin's Fluke" /></div>);
  await userEvent.click(screen.getByRole('button', { name: /weather at 9 am/i }));
  expect(onCard).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Close the weather' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /weather at 9 am/i }));
  await userEvent.click(document.querySelector('.spot-sheet-backdrop'));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(onCard).not.toHaveBeenCalled();
});

test('the sheet is drawn over the whole page, not inside the card it was opened from', async () => {
  render(<div className="catch-card" data-testid="card"><CatchWeather weather={atNine} title="Kevin's Fluke" /></div>);
  await userEvent.click(screen.getByRole('button', { name: /weather at 9 am/i }));
  expect(screen.getByTestId('card')).not.toContainElement(screen.getByRole('dialog'));
  expect(document.body.querySelector(':scope > .catch-modal-backdrop.spot-sheet-backdrop')).not.toBeNull();
});
