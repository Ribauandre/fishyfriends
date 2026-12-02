import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ImageLightbox from './ImageLightbox';

test('the lightbox renders into the body, outside the card that opened it, and closes once', async () => {
  const onClose = jest.fn();
  const { container } = render(<div className="profile-card"><ImageLightbox src="https://example.com/bass.jpg" alt="A bass" label="Andre's photo" onClose={onClose} /></div>);
  const dialog = screen.getByRole('dialog', { name: "Andre's photo" });
  // Portalled: not a descendant of the card, so the card's stacking context can't trap it.
  expect(container.contains(dialog)).toBe(false);
  expect(dialog.parentElement).toBe(document.body);
  // Tapping the photo itself doesn't close it; the close button does, once.
  await userEvent.click(screen.getByAltText('A bass'));
  expect(onClose).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: /close expanded image/i }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

// A catch's "Spot caught" rides under its photo when the photo is opened full screen.
test('a caption sits under the photo, and a tap on it is the caption\'s, not a tap to close', async () => {
  const onClose = jest.fn();
  const onCaption = jest.fn();
  render(<ImageLightbox src="https://example.com/bass.jpg" alt="A bass" label="Andre's photo" onClose={onClose} caption={<button type="button" onClick={onCaption}>Spot caught</button>} />);
  const dialog = screen.getByRole('dialog', { name: "Andre's photo" });
  expect(dialog).toHaveClass('has-caption');
  const caption = dialog.querySelector('.lightbox-caption');
  // After the photo in the page, so under it on the screen.
  expect(screen.getByAltText('A bass').compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Spot caught' }));
  expect(onCaption).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  // Nor does a tap on the strip the caption sits in.
  await userEvent.click(caption);
  expect(onClose).not.toHaveBeenCalled();
});

test('with no caption the photo has the whole screen, as before', () => {
  render(<ImageLightbox src="https://example.com/bass.jpg" alt="A bass" label="Andre's photo" onClose={jest.fn()} />);
  const dialog = screen.getByRole('dialog', { name: "Andre's photo" });
  expect(dialog).not.toHaveClass('has-caption');
  expect(dialog.querySelector('.lightbox-caption')).toBeNull();
});
