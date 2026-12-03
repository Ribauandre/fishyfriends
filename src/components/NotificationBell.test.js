import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import NotificationBell from './NotificationBell';
import { useAuth } from '../context/AuthContext';

jest.mock('../context/AuthContext', () => ({ useAuth: jest.fn() }));

const notifications = [
  { id: 'n-1', type: 'like', target_type: 'personal_best', target_id: 'pb-1', actor_name: 'Kevin', preview: '', read: false, created_at: '2026-01-01' },
  { id: 'n-2', type: 'comment', target_type: 'fish_year_catch', target_id: 'fy-1', actor_name: 'Sam', preview: 'Nice one!', read: true, created_at: '2026-01-02' },
  { id: 'n-3', type: 'like', target_type: 'tournament_entry', target_id: 'te-1', actor_name: 'Andres', preview: '', read: true, created_at: '2026-01-03' },
];

function makeBaseAuth(overrides = {}) {
  return {
    listNotifications: jest.fn().mockResolvedValue([]),
    markNotificationRead: jest.fn().mockResolvedValue({ error: null }),
    markAllNotificationsRead: jest.fn().mockResolvedValue({ error: null }),
    getTournamentEntry: jest.fn().mockResolvedValue({ id: 'te-1', tournament_id: 't-1' }),
    ...overrides,
  };
}

function renderBell(overrides) {
  useAuth.mockReturnValue(makeBaseAuth(overrides));
  return render(<MemoryRouter initialEntries={['/home']}>
    <Routes>
      <Route path="*" element={<><NotificationBell /><LocationProbe /></>} />
    </Routes>
  </MemoryRouter>);
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}{location.search}{location.hash}</div>;
}

afterEach(() => { jest.useRealTimers(); });

test('shows an unread badge count matching unread notifications', async () => {
  renderBell({ listNotifications: jest.fn().mockResolvedValue(notifications) });
  await waitFor(() => expect(screen.getByRole('button', { name: /notifications, 1 unread/i })).toBeInTheDocument());
});

test('shows no badge when there are no unread notifications', async () => {
  renderBell({ listNotifications: jest.fn().mockResolvedValue([{ ...notifications[1] }]) });
  await waitFor(() => expect(screen.getByRole('button', { name: /^notifications$/i })).toBeInTheDocument());
});

test('opening the bell lists notifications with actor and preview text', async () => {
  renderBell({ listNotifications: jest.fn().mockResolvedValue(notifications) });
  await waitFor(() => expect(screen.getByRole('button', { name: /notifications/i })).toBeInTheDocument());
  await userEvent.click(screen.getByRole('button', { name: /notifications/i }));
  expect(screen.getByText(/kevin liked your personal best/i)).toBeInTheDocument();
  expect(screen.getByText(/sam commented on your catch/i)).toBeInTheDocument();
  expect(screen.getByText('"Nice one!"')).toBeInTheDocument();
});

test('shows an empty state when there are no notifications at all', async () => {
  renderBell();
  await userEvent.click(screen.getByRole('button', { name: /notifications/i }));
  expect(screen.getByText(/nothing yet/i)).toBeInTheDocument();
});

test('clicking a notification marks it read and navigates to its target', async () => {
  const markNotificationRead = jest.fn().mockResolvedValue({ error: null });
  renderBell({ listNotifications: jest.fn().mockResolvedValue(notifications), markNotificationRead });
  await userEvent.click(screen.getByRole('button', { name: /notifications/i }));
  await userEvent.click(await screen.findByText(/kevin liked your personal best/i));
  expect(markNotificationRead).toHaveBeenCalledWith('n-1');
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/profile?best=pb-1'));
});

test('clicking an already-read notification navigates without marking it read again', async () => {
  const markNotificationRead = jest.fn();
  renderBell({ listNotifications: jest.fn().mockResolvedValue(notifications), markNotificationRead });
  await userEvent.click(screen.getByRole('button', { name: /notifications/i }));
  await userEvent.click(await screen.findByText(/sam commented on your catch/i));
  expect(markNotificationRead).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/fish-year?catch=fy-1'));
});

test('clicking a tournament entry notification looks up its tournament and navigates there', async () => {
  renderBell({ listNotifications: jest.fn().mockResolvedValue(notifications) });
  await userEvent.click(screen.getByRole('button', { name: /notifications/i }));
  await userEvent.click(await screen.findByText(/andres liked your tournament entry/i));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/tournaments/t-1?entry=te-1'));
});

test('a comment notification with a comment_id navigates with a &comment= param so the specific comment gets highlighted', async () => {
  const withComment = { id: 'n-4', type: 'comment', target_type: 'personal_best', target_id: 'pb-1', comment_id: 'c-9', actor_name: 'Sam', preview: 'Nice!', read: false, created_at: '2026-01-04' };
  renderBell({ listNotifications: jest.fn().mockResolvedValue([withComment]) });
  await userEvent.click(screen.getByRole('button', { name: /notifications/i }));
  await userEvent.click(await screen.findByText(/sam commented on your personal best/i));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/profile?best=pb-1&comment=c-9'));
});

test('a like notification (no comment_id) navigates without a &comment= param', async () => {
  renderBell({ listNotifications: jest.fn().mockResolvedValue(notifications) });
  await userEvent.click(screen.getByRole('button', { name: /notifications/i }));
  await userEvent.click(await screen.findByText(/kevin liked your personal best/i));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/profile?best=pb-1'));
  expect(screen.getByTestId('location')).not.toHaveTextContent('comment=');
});

test('the unread badge pulses when a poll reveals a newly-arrived notification, then stops', async () => {
  jest.useFakeTimers();
  const listNotifications = jest.fn()
    .mockResolvedValueOnce([notifications[1]])
    .mockResolvedValueOnce([notifications[1], notifications[0]]);
  renderBell({ listNotifications });
  // Flush the mount-time fetch (no pulse yet — there's no "previous" count to compare against).
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(document.querySelector('.notification-badge')).not.toBeInTheDocument();

  // Advance past the poll interval, then flush the microtasks its fetch resolves on.
  await act(async () => { jest.advanceTimersByTime(30000); await Promise.resolve(); await Promise.resolve(); });
  expect(document.querySelector('.notification-badge')).toHaveClass('is-pulsing');

  act(() => { jest.advanceTimersByTime(500); });
  expect(document.querySelector('.notification-badge')).not.toHaveClass('is-pulsing');

  jest.useRealTimers();
});

test('mark all read clears the unread badge and calls markAllNotificationsRead', async () => {
  const markAllNotificationsRead = jest.fn().mockResolvedValue({ error: null });
  renderBell({ listNotifications: jest.fn().mockResolvedValue(notifications), markAllNotificationsRead });
  await waitFor(() => expect(screen.getByRole('button', { name: /1 unread/i })).toBeInTheDocument());
  await userEvent.click(screen.getByRole('button', { name: /1 unread/i }));
  await userEvent.click(screen.getByRole('button', { name: /mark all read/i }));
  expect(markAllNotificationsRead).toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole('button', { name: /^notifications$/i })).toBeInTheDocument());
});

test('trip notifications read naturally and open the trip', async () => {
  renderBell({
    listNotifications: jest.fn().mockResolvedValue([
      { id: 'n-9', type: 'trip_expense', target_type: 'trip', target_id: 'trip-1', actor_name: 'Kevin', preview: 'Bait · $45.50', read: false, created_at: '2026-01-04' },
      { id: 'n-8', type: 'trip_join', target_type: 'trip', target_id: 'trip-1', actor_name: 'Sam', preview: 'Montauk run', read: true, created_at: '2026-01-03' },
    ]),
  });
  await userEvent.click(await screen.findByRole('button', { name: /notifications, 1 unread/i }));
  expect(screen.getByText('Sam is in for your trip')).toBeInTheDocument();
  expect(screen.getByText('Kevin added a trip expense')).toBeInTheDocument();

  // An expense opens the trip at its expenses, which are well down the page; someone joining, at the top.
  await userEvent.click(screen.getByText('Kevin added a trip expense'));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/trips/trip-1#expenses'));
  await userEvent.click(screen.getByRole('button', { name: /notifications/i }));
  await userEvent.click(await screen.findByText('Sam is in for your trip'));
  await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/trips/trip-1'));
});

// The admin's: the database writes it when somebody new reaches the waiting room (migration 0055).
test('somebody waiting to join reads naturally and opens the admin page, where the door is', async () => {
  renderBell({
    listNotifications: jest.fn().mockResolvedValue([
      { id: 'n-11', type: 'signup', target_type: 'club_member', target_id: 'account-9', actor_name: 'Sam', preview: '', read: false, created_at: '2026-12-03' },
    ]),
  });
  await userEvent.click(await screen.findByRole('button', { name: /notifications, 1 unread/i }));
  const row = screen.getByText('Sam is waiting to join');
  // No quoted preview under it: there is nothing to quote.
  expect(row.closest('button').querySelector('em')).toBeNull();
  await userEvent.click(row);
  await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/admin'));
});

test('a waypoint map invite reads naturally and opens Waypoints, where the invite is', async () => {
  renderBell({
    listNotifications: jest.fn().mockResolvedValue([
      { id: 'n-10', type: 'map_invite', target_type: 'waypoint_map', target_id: 'map-1', actor_name: 'Kevin', preview: 'Backwater Spots', read: false, created_at: '2026-01-05' },
    ]),
  });
  await userEvent.click(await screen.findByRole('button', { name: /notifications, 1 unread/i }));
  await userEvent.click(screen.getByText('Kevin invited you to a waypoint map'));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/waypoints'));
});
