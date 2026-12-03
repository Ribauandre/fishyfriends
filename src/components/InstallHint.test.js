import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import InstallHint from './InstallHint';

beforeEach(() => window.localStorage.clear());

it('shows the three steps in an iPhone browser', () => {
  render(<InstallHint kind="browser" />);
  expect(screen.getByRole('heading', { name: 'Make Fishy Friends an app' })).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  expect(screen.getByText('Add to Home Screen')).toBeInTheDocument();
});

it('sends someone inside another app to Safari instead', () => {
  render(<InstallHint kind="in-app" />);
  expect(screen.getByText(/open it in Safari/i)).toBeInTheDocument();
  expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
});

it('shows nothing where there is nothing to install', () => {
  const { container } = render(<InstallHint kind={null} />);
  expect(container).toBeEmptyDOMElement();
});

it('stays hidden on the device once hidden', () => {
  const { unmount } = render(<InstallHint kind="browser" />);
  userEvent.click(screen.getByRole('button', { name: 'Hide this' }));
  expect(screen.queryByRole('heading', { name: 'Make Fishy Friends an app' })).not.toBeInTheDocument();
  unmount();
  const { container } = render(<InstallHint kind="browser" />);
  expect(container).toBeEmptyDOMElement();
});

it('reads the browser itself when not told (jsdom is no iPhone)', () => {
  const { container } = render(<InstallHint />);
  expect(container).toBeEmptyDOMElement();
});
