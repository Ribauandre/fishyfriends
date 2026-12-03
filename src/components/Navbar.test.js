import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import Navbar from './Navbar';
import SectionTabs from './SectionTabs';
import { useAuth } from '../context/AuthContext';
import { resetNavMemory } from '../utils/navSections';

jest.mock('../context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('./NotificationBell', () => () => <button type="button">Notifications</button>);

function Where() {
  const { pathname } = useLocation();
  return <output data-testid="where">{pathname}</output>;
}

function renderAt(path) {
  return render(<MemoryRouter initialEntries={[path]}><Navbar /><SectionTabs /><Routes><Route path="*" element={<Where />} /></Routes></MemoryRouter>);
}

beforeEach(() => {
  resetNavMemory();
  useAuth.mockReturnValue({ user: { id: 'u1', email: 'someone@example.com' }, profile: { display_name: 'Andre', avatar_url: '' }, isMember: true });
});

const mainNav = () => within(screen.getByRole('navigation', { name: 'Main' }));

test('shows five section tabs, with the profile and bell beside them', () => {
  renderAt('/home');
  expect(mainNav().getAllByRole('link').map((link) => link.textContent.replace(/^\d+\s*/, ''))).toEqual(['Home', 'Compete', 'Plan', 'Water', 'Game']);
  expect(screen.getByRole('link', { name: /your profile/i })).toHaveAttribute('href', '/profile');
  expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
});

test('the tab for the section you are in is marked current, detail pages included', () => {
  renderAt('/trips/abc');
  expect(mainNav().getByRole('link', { name: /plan/i })).toHaveAttribute('aria-current', 'page');
  expect(mainNav().getByRole('link', { name: /compete/i })).not.toHaveAttribute('aria-current');
});

test('a section with two pages shows sub-tabs on those pages, and its tab remembers the last one', async () => {
  renderAt('/fish-year');
  const subTabs = within(screen.getByRole('navigation', { name: 'Compete' }));
  await userEvent.click(subTabs.getByRole('link', { name: 'Tournaments' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/tournaments');

  await userEvent.click(mainNav().getByRole('link', { name: /plan/i }));
  expect(screen.getByTestId('where')).toHaveTextContent('/trips');
  expect(within(screen.getByRole('navigation', { name: 'Plan' })).getByRole('link', { name: 'Trips' })).toHaveClass('active');

  await userEvent.click(mainNav().getByRole('link', { name: /compete/i }));
  expect(screen.getByTestId('where')).toHaveTextContent('/tournaments');
});

test('no sub-tabs on a single-page section or a detail page', () => {
  const { unmount } = renderAt('/home');
  expect(screen.getAllByRole('navigation')).toHaveLength(1);
  unmount();
  renderAt('/trips/abc');
  expect(screen.getAllByRole('navigation')).toHaveLength(1);
});

test('the crew is a page of Compete, and the forecast and gauges are Water', async () => {
  renderAt('/anglers');
  expect(mainNav().getByRole('link', { name: /compete/i })).toHaveAttribute('aria-current', 'page');
  expect(within(screen.getByRole('navigation', { name: 'Compete' })).getAllByRole('link').map((link) => link.textContent)).toEqual(['Fish Year', 'Tournaments', 'Crew']);
  expect(within(screen.getByRole('navigation', { name: 'Compete' })).getByRole('link', { name: 'Crew' })).toHaveClass('active');

  await userEvent.click(mainNav().getByRole('link', { name: /water/i }));
  expect(screen.getByTestId('where')).toHaveTextContent('/forecast');
  const water = within(screen.getByRole('navigation', { name: 'Water' }));
  expect(water.getAllByRole('link').map((link) => link.textContent)).toEqual(['Forecast', 'Gauges']);
  await userEvent.click(water.getByRole('link', { name: 'Gauges' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/gauges');
  expect(mainNav().getByRole('link', { name: /water/i })).toHaveAttribute('aria-current', 'page');
});

test('Profile has two pages, You and Account, with sub-tabs of the same kind', async () => {
  renderAt('/profile');
  const tabs = within(screen.getByRole('navigation', { name: 'Profile' }));
  expect(tabs.getAllByRole('link').map((link) => link.textContent)).toEqual(['You', 'Account']);
  expect(tabs.getByRole('link', { name: 'You' })).toHaveClass('active');
  await userEvent.click(tabs.getByRole('link', { name: 'Account' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/profile/account');
  expect(tabs.getByRole('link', { name: 'Account' })).toHaveClass('active');
  expect(tabs.getByRole('link', { name: 'You' })).not.toHaveClass('active');
  // No tab of the nav is lit: Profile is behind the avatar.
  expect(mainNav().getAllByRole('link').filter((link) => link.getAttribute('aria-current'))).toHaveLength(0);
});

test('the top bar steps aside on the game, leaving the tabs', () => {
  renderAt('/fishing-game');
  expect(screen.getByRole('banner')).toHaveClass('is-game');
  expect(mainNav().getByRole('link', { name: /game/i })).toHaveAttribute('aria-current', 'page');
});

test('nothing renders signed out', () => {
  useAuth.mockReturnValue({ user: null, profile: {} });
  renderAt('/fish-year');
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

test('nothing renders for an account the admin hasn\'t let in', () => {
  useAuth.mockReturnValue({ user: { id: 'u9', email: 'new@example.com' }, profile: { display_name: 'New' }, isMember: false });
  renderAt('/fish-year');
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  expect(screen.queryByRole('banner')).not.toBeInTheDocument();
});

test('nothing renders while a member is setting a new password from a reset link', () => {
  useAuth.mockReturnValue({ user: { id: 'u1', email: 'andre@example.com' }, profile: { display_name: 'Andre' }, isMember: true, passwordRecovery: true });
  renderAt('/home');
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  expect(screen.queryByRole('banner')).not.toBeInTheDocument();
});
