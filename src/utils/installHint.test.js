import { hideInstallHint, installHintHidden, installKind, isAppleMobile } from './installHint';

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const IPHONE_INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0';
const IPAD_AS_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

describe('installKind', () => {
  it('offers the steps in an iPhone browser', () => {
    expect(installKind({ userAgent: IPHONE_SAFARI })).toBe('browser');
    expect(installKind({ userAgent: IPHONE_CHROME })).toBe('browser');
  });

  it('says to open Safari first inside another app', () => {
    expect(installKind({ userAgent: IPHONE_INSTAGRAM })).toBe('in-app');
    expect(installKind({ userAgent: `${IPHONE_SAFARI} FBAN/FBIOS` })).toBe('in-app');
  });

  it('knows an iPad that calls itself a Mac, and a Mac that does not', () => {
    expect(isAppleMobile({ userAgent: IPAD_AS_MAC, platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(installKind({ userAgent: IPAD_AS_MAC, platform: 'MacIntel', maxTouchPoints: 0 })).toBeNull();
  });

  it('says nothing once it is the installed app', () => {
    expect(installKind({ userAgent: IPHONE_SAFARI, standalone: true })).toBeNull();
    expect(installKind({ userAgent: IPHONE_SAFARI }, { standalone: true })).toBeNull();
  });

  it('says nothing anywhere else', () => {
    expect(installKind({ userAgent: ANDROID })).toBeNull();
    expect(installKind({})).toBeNull();
  });
});

describe('hiding it', () => {
  beforeEach(() => window.localStorage.clear());

  it('is remembered on the device', () => {
    expect(installHintHidden()).toBe(false);
    hideInstallHint();
    expect(installHintHidden()).toBe(true);
  });
});
