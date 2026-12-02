// Who the Year of Fish is shown to is one constant, REVIEW_AUDIENCE in utils/reviewSeason.js,
// so that opening it to the crew is a single deliberate edit. A test that has to see both
// sides of it (the admin's preview, and everybody) swaps that module for this one:
//
//   jest.mock('./utils/reviewSeason', () => require('./test-utils/reviewAudience').seasonFor());
//   import { audience } from './test-utils/reviewAudience';
//   beforeEach(() => audience.is('members'));
//
// Everything in the module stays the real thing, the two rules included: they are only asked
// about the audience the test named instead of the one written in the file. They are plain
// functions and not jest.fn, which CRA would reset between tests. What is actually shipped is
// held by utils/reviewSeason.test.js, against the real module.
const named = { audience: null };

export const audience = {
  is(name) { named.audience = name; },
};

export function seasonFor() {
  const actual = jest.requireActual('../utils/reviewSeason');
  const current = () => named.audience || actual.REVIEW_AUDIENCE;
  return {
    __esModule: true,
    ...actual,
    reviewOpenTo: (who, asked = current()) => actual.reviewOpenTo(who, asked),
    reviewIsPreview: (asked = current()) => actual.reviewIsPreview(asked),
    reviewAvailable: (who, today, asked = current()) => actual.reviewAvailable(who, today, asked),
  };
}
