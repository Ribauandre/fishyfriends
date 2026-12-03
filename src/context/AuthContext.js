import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase, supabaseProjectUrl, arrivedBy, fetchAuthSettings } from '../lib/supabase';
import { SPECIES_OPTIONS } from '../utils/speciesOptions';
import { canonicalSpecies } from '../utils/speciesNames';
import compressImage, { readBytes } from '../utils/compressImage';
import { stripImageMetadata, MIME_FOR_KIND } from '../utils/stripImageMetadata';
import { normalizeUsPhone, normalizeZelle } from '../utils/payContacts';
import { upgradeCost, UPGRADE_TRACKS, MAX_UPGRADE_LEVEL, MAX_REBUILDS, rebuildCost, CHARTER_CLUB_COST } from '../utils/gameUpgrades';
import { charterFare } from '../utils/gameBiomes';
import { isNewRecord, speciesLabel, sizeLabel, rarityOf, JUNK_ROSTER } from '../utils/gameSpecies';
import { advanceWeekly, weeklyFor, bountyStatus, weeklyState, clubRecords } from '../utils/gameWeekly';
import { advanceQuests, QUEST_BY_KEY, questState } from '../utils/gameQuests';
import { rankDerby, previousDerby } from '../utils/gameDerby';
import { LURES, FLY_ROD } from '../utils/gameLures';
import { WARDROBE, normalizeLook } from '../utils/anglerLook';
import { createPhotoLinker, parseStoredPhoto, PHOTO_BUCKETS, PHOTO_LINK_SECONDS } from '../utils/photoLinks';
import { SPOT_COLUMNS, applySpotChange, attachSpots, cleanSpot, roughSpot } from '../utils/catchSpots';
import { WEATHER_COLUMNS, attachWeather, weatherFromRow, weatherToRow } from '../utils/catchWeather';
import { passwordProblem, breachCount, breachMessage } from '../utils/passwordCheck';
import { browserCanUsePasskeys, passkeyProblem, recallPasskeysOn, rememberPasskeysOn, rememberPasskeyHere, sortPasskeys, PASSKEY_NAME_MAX } from '../utils/passkeys';
import { openLiveChannel, testLiveChannels, liveChannelVerdict, recallLiveVerdict, rememberLiveVerdict, DOCK_TOPIC, ACTIVITY_TOPIC } from '../utils/liveChannels';
import { KINDS as FISHING_PLACE_KINDS } from '../utils/fishingKinds';

const AuthContext = createContext(null);
// The kinds of water a fishing place can be (migration 0051; the database holds the same list).
const FISHING_KINDS = new Set(FISHING_PLACE_KINDS.map((kind) => kind.key));
// The four tables a catch is logged to, and what each is called when the crew's recent
// catches are folded back into fish (listCrewCatches).
const CREW_CATCH_TABLES = [['fish_year_catches', 'fish_year'], ['personal_bests', 'best'], ['tournament_entries', 'tournament'], ['trip_catches', 'trip']];
const defaultProfile = { display_name: 'New angler', home_water: '', favorite_species: '', bio: '', avatar_url: '', venmo_handle: '', tour_completed_at: null };
const TOUR_STORAGE_KEY = 'fishyfriends:tour-done';

function tourSeenLocally() {
  try { return window.localStorage.getItem(TOUR_STORAGE_KEY) === '1'; } catch (storageError) { return false; }
}
// Set when a sign-in used a password that is in breach dumps, so the nudge to change it
// survives a reload; it names the account, never the password.
const PASSWORD_WARNING_KEY = 'fishyfriends:password-warning';
function warnedLocally(userId) {
  try { return Boolean(userId) && window.localStorage.getItem(PASSWORD_WARNING_KEY) === userId; } catch (storageError) { return false; }
}
function rememberWarning(userId) {
  try { if (userId) window.localStorage.setItem(PASSWORD_WARNING_KEY, userId); else window.localStorage.removeItem(PASSWORD_WARNING_KEY); } catch (storageError) { /* nothing to keep */ }
}
const KNOWN_SPECIES = new Set(SPECIES_OPTIONS.map((option) => option.label.toLowerCase()));
// How long a checked password stands for adding a passkey (see addPasskey).
const PASSWORD_CHECK_LASTS_MS = 5 * 60 * 1000;

const LIKE_TABLES = { personal_best: 'personal_best_likes', fish_year_catch: 'fish_year_catch_likes', tournament_entry: 'tournament_entry_likes' };
const LIKE_COLUMNS = { personal_best: 'personal_best_id', fish_year_catch: 'catch_id', tournament_entry: 'tournament_entry_id' };
// The comments on the same three kinds of post, keyed by the same columns.
const COMMENT_TABLES = { personal_best: 'personal_best_comments', fish_year_catch: 'fish_year_catch_comments', tournament_entry: 'tournament_entry_comments' };

// A reset link in progress, kept for the tab: a reload after the link has signed the account
// in (its tokens are gone from the address by then) must still ask for the new password,
// or its owner is in the app with a password they don't know and no way to set one.
const RECOVERY_KEY = 'fishyfriends:password-recovery';
function recoveryPending() {
  try { return window.sessionStorage.getItem(RECOVERY_KEY) === '1'; } catch (storageError) { return false; }
}
function rememberRecovery(pending) {
  try { if (pending) window.sessionStorage.setItem(RECOVERY_KEY, '1'); else window.sessionStorage.removeItem(RECOVERY_KEY); } catch (storageError) { /* this tab only, then */ }
}

// Signed links to stored photos (utils/photoLinks.js). One for the whole app, outside the
// provider, so every <Photo> shares its cache and a page of photos goes out as one request a
// bucket. Signing is a read of the object, which the database allows members only.
const photoLinks = createPhotoLinker({
  projectUrl: supabaseProjectUrl,
  sign: async (bucket, paths) => {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, PHOTO_LINK_SECONDS);
    return error || !Array.isArray(data) ? [] : data;
  },
});

// Spot caught (migration 0050): rows of one kind of catch with their spots on them (`spot`).
// The shared ones and the asking account's own are all the database hands over (row-level
// security; nothing here filters). One more read per list, a long list asked
// about eighty ids at a time (an address only holds so many); and never the reason a list
// fails — no spots is what any failure here looks like.
async function withSpots(kind, rows) {
  const list = Array.isArray(rows) ? rows : [];
  const ids = list.map((row) => row?.id).filter(Boolean);
  if (!ids.length || !isSupabaseConfigured) return list;
  const column = SPOT_COLUMNS[kind];
  try {
    const pieces = [];
    for (let start = 0; start < ids.length; start += 80) pieces.push(supabase.from('catch_spots').select(`id, user_id, ${column}, lat, lng, is_private, is_rough`).in(column, ids.slice(start, start + 80)));
    const spots = (await Promise.all(pieces)).flatMap((result) => (Array.isArray(result?.data) ? result.data : []));
    return attachSpots(list, spots, column);
  } catch (spotError) {
    return list;
  }
}

// Catch weather (migration 0052): rows of one kind of catch with the weather logged beside
// them (`weather`). It is the whole club's to read — it holds no place — and comes with the
// same lists a spot does, as one more read; like a spot it is never the reason a list fails.
async function withWeather(kind, rows) {
  const list = Array.isArray(rows) ? rows : [];
  const ids = list.map((row) => row?.id).filter(Boolean);
  if (!ids.length || !isSupabaseConfigured) return list;
  const column = SPOT_COLUMNS[kind];
  try {
    const pieces = [];
    for (let start = 0; start < ids.length; start += 80) pieces.push(supabase.from('catch_weather').select(`${WEATHER_COLUMNS}, ${column}`).in(column, ids.slice(start, start + 80)));
    const records = (await Promise.all(pieces)).flatMap((result) => (Array.isArray(result?.data) ? result.data : []));
    return attachWeather(list, records, column);
  } catch (weatherError) {
    return list;
  }
}

// What a list of catches brings with it where a page shows them: each one's spot caught and
// the weather it was caught in, asked for side by side.
async function withSpotsAndWeather(kind, rows) {
  const [spotted, weathered] = await Promise.all([withSpots(kind, rows), withWeather(kind, rows)]);
  return spotted.map((row, index) => (weathered[index]?.weather ? { ...row, weather: weathered[index].weather } : row));
}

function profileFromUser(user) {
  return { ...defaultProfile, display_name: user?.user_metadata?.display_name || user?.email?.split('@')[0] || defaultProfile.display_name };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(defaultProfile);
  const [personalBests, setPersonalBests] = useState([]);
  const [customSpecies, setCustomSpecies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(() => (arrivedBy.problem ? 'That email link has expired or was already used. Ask for a new one.' : ''));
  // A password-reset link signs the account in and nothing more: until a new password is
  // set, the app shows only the form for one (App's ProtectedRoute).
  const [passwordRecovery, setRecoveryState] = useState(() => {
    if (arrivedBy.recovery) rememberRecovery(true);
    return Boolean(arrivedBy.recovery) || recoveryPending();
  });
  function setPasswordRecovery(pending) { rememberRecovery(pending); setRecoveryState(pending); }
  const [passwordWarning, setPasswordWarning] = useState(false);
  // Having an account isn't being in the club: the admin approves each sign-up (migration
  // 0042). 'approved' | 'pending' | 'declined', or 'unknown' when it couldn't be asked. The
  // database enforces it on every table; this only decides what the app shows.
  const [membership, setMembership] = useState({ status: null, isAdmin: false });
  const isMember = membership.status === 'approved';

  async function loadPersonalBests(userId) {
    const { data } = await supabase.from('personal_bests').select('*').eq('user_id', userId).order('created_at', { ascending: true });
    const bests = data || [];
    setPersonalBests(bests);
    // Their spots caught and their weather follow, without the app's first screen being held
    // for them. They are put on whatever bests are in hand by then — the same ones, almost
    // always; none, if the account has signed out meanwhile — and never over a spot or a
    // weather record that is already there.
    withSpotsAndWeather('personal_best', bests).then((found) => {
      const extras = new Map(found.filter((best) => best?.spot || best?.weather).map((best) => [best.id, best]));
      if (!extras.size) return;
      setPersonalBests((current) => {
        let touched = false;
        const next = current.map((best) => {
          const extra = best && extras.get(best.id);
          if (!extra) return best;
          const spot = best.spot || extra.spot;
          const weather = best.weather || extra.weather;
          if (spot === best.spot && weather === best.weather) return best;
          touched = true;
          return { ...best, ...(spot ? { spot } : {}), ...(weather ? { weather } : {}) };
        });
        return touched ? next : current;
      });
    });
  }

  // The shared species list is members-only like everything else, so it loads once someone
  // is in — on mount it would be asked for signed out, refused, and never asked for again.
  useEffect(() => {
    if (!isSupabaseConfigured || !isMember) { setCustomSpecies([]); return undefined; }
    let active = true;
    supabase.from('custom_species').select('name').order('name').then(({ data }) => {
      if (active) setCustomSpecies((data || []).map((row) => row.name));
    });
    return () => { active = false; };
  }, [isMember, user?.id]);

  async function fetchMembership() {
    const { data, error } = await supabase.rpc('my_membership');
    if (error || !data) return { status: 'unknown', isAdmin: false };
    const status = ['approved', 'pending', 'declined'].includes(data.status) ? data.status : 'unknown';
    return { status, isAdmin: status === 'approved' && data.is_admin === true };
  }

  // Asked again by the waiting screen, so being approved lets someone in without a reload.
  async function refreshMembership() {
    if (!isSupabaseConfigured || !user) return membership;
    const next = await fetchMembership();
    setMembership(next);
    if (next.status === 'approved' && membership.status !== 'approved') await loadPersonalBests(user.id);
    return next;
  }

  // Adds a newly typed species to the shared list so it shows up as a suggestion for
  // everyone else too, instead of staying a one-off value only this catch/best used.
  async function registerSpecies(name) {
    const trimmed = canonicalSpecies(name, customSpecies);
    if (!trimmed || !isSupabaseConfigured) return;
    if (KNOWN_SPECIES.has(trimmed.toLowerCase())) return;
    if (customSpecies.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) return;
    const { error } = await supabase.from('custom_species').upsert({ name: trimmed }, { onConflict: 'name', ignoreDuplicates: true });
    if (!error) setCustomSpecies((previous) => [...previous, trimmed].sort((a, b) => a.localeCompare(b)));
  }

  useEffect(() => {
    let mounted = true;
    async function loadProfile(currentUser) {
      const { data } = await supabase.from('profiles').select('*').eq('id', currentUser.id).maybeSingle();
      if (data) {
        // A later refetch (e.g. after a token refresh) can race the completeTour() write and
        // read the row before it lands, coming back with tour_completed_at still null. Once
        // this client has seen it set, keep treating the tour as done rather than letting a
        // stale read revive it.
        if (mounted) setProfile((previous) => ({ ...defaultProfile, ...data, tour_completed_at: data.tour_completed_at || previous.tour_completed_at || null }));
      } else {
        // No profiles row yet (never saved Settings) — anyone in this state can still post
        // catches and personal bests since those only need the auth user id, but the
        // Anglers directory is built from public.profiles, so they'd otherwise be invisible
        // there forever. Persist a row now so every signed-in user shows up.
        const fallback = profileFromUser(currentUser);
        if (mounted) setProfile(fallback);
        await supabase.from('profiles').upsert({ id: currentUser.id, ...fallback, updated_at: new Date().toISOString() });
      }
      // The profile row comes first even for someone waiting: it is the name the admin sees.
      const next = await fetchMembership();
      if (!mounted) return;
      setMembership(next);
      if (next.status === 'approved') await loadPersonalBests(currentUser.id);
      else setPersonalBests([]);
    }
    async function loadSession() {
      if (!isSupabaseConfigured) {
        if (mounted) setLoading(false);
        return;
      }
      const { data } = await supabase.auth.getSession();
      if (mounted) {
        lastUserId = data.session?.user?.id || null;
        photoLinks.belongTo(lastUserId);
        // A reset link that was dead on arrival signs nobody in: drop the flag, or the next
        // ordinary sign-in on this tab would be asked for a new password.
        if (!data.session) setPasswordRecovery(false);
        setPasswordWarning(warnedLocally(lastUserId));
        setUser(data.session?.user || null);
        if (data.session?.user) await loadProfile(data.session.user);
        setLoading(false);
      }
    }
    // Membership belongs to an account: when a different one signs in on this tab, the last
    // one's answer is dropped at once rather than standing in until the new one arrives. (The
    // same account refreshing its token keeps what it had, so nothing flickers.)
    let lastUserId = null;
    loadSession();
    if (!isSupabaseConfigured) return () => { mounted = false; };
    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!mounted) return;
      const nextUserId = session?.user?.id || null;
      if (nextUserId !== lastUserId) setMembership({ status: null, isAdmin: false });
      lastUserId = nextUserId;
      photoLinks.belongTo(nextUserId);
      if (_event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (!nextUserId) setPasswordRecovery(false);
      setPasswordWarning(warnedLocally(nextUserId));
      setUser(session?.user || null);
      if (session?.user) await loadProfile(session.user);
      else { setProfile(defaultProfile); setPersonalBests([]); setMembership({ status: null, isAdmin: false }); }
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, []);

  // The club's totals for the sign-in page (anglers, Fish Year fish this year, which year),
  // through club_stats() — profiles themselves are members-only. Null when it can't be had,
  // so the page shows nothing rather than a made-up figure.
  async function getClubStats() {
    if (!isSupabaseConfigured) return null;
    const { data, error } = await supabase.rpc('club_stats');
    if (error || !data || !Number.isFinite(Number(data.anglers))) return null;
    return { anglers: Number(data.anglers), fish: Number(data.fish) || 0, year: Number(data.year) || new Date().getFullYear() };
  }

  async function signIn(email, password) {
    if (!isSupabaseConfigured) {
      const error = new Error('Authentication is not configured for this deployment.');
      setNotice(error.message);
      return { error };
    }
    const result = await supabase.auth.signInWithPassword({ email, password });
    if (result.error) setNotice(result.error.message);
    else {
      // The password just worked, so it is this account's: if it is in breach dumps, say so
      // (Home and Profile carry the nudge). Never in the way of signing in.
      const accountId = result.data?.user?.id;
      breachCount(password).then((count) => {
        if (count > 0 && accountId) { rememberWarning(accountId); setPasswordWarning(true); }
      });
    }
    return result;
  }

  async function signUp(email, password, displayName) {
    if (!isSupabaseConfigured) {
      const error = new Error('Authentication is not configured for this deployment.');
      setNotice(error.message);
      return { error };
    }
    const problem = passwordProblem(password, { email, displayName });
    if (problem) return { error: new Error(problem) };
    const breaches = await breachCount(password);
    if (breaches > 0) return { error: new Error(breachMessage(breaches)) };
    const result = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName },
        emailRedirectTo: `${window.location.origin}/`,
      },
    });
    if (result.error) setNotice(result.error.message);
    else if (!result.data.session) setNotice('Confirmation email sent. Open it on this device, then return here to sign in.');
    return result;
  }

  function forgetAccount() {
    photoLinks.belongTo(null);
    setUser(null);
    setProfile(defaultProfile);
    setMembership({ status: null, isAdmin: false });
    setPasswordRecovery(false);
  }

  async function signOut() {
    if (isSupabaseConfigured) await supabase.auth.signOut();
    forgetAccount();
  }

  // Every device, not just this one: a lost phone, a shared computer. The other devices are
  // out as soon as their current pass runs out, which is within the hour.
  async function signOutEverywhere() {
    if (isSupabaseConfigured) {
      const { error } = await supabase.auth.signOut({ scope: 'global' });
      if (error) { setNotice(error.message); return { error }; }
    }
    forgetAccount();
    return { error: null };
  }

  // A reset link by email. It answers the same way whether or not the address has an account,
  // so the form can't be used to find out who is a member; what it does report (too many
  // tries, the mail service down) says nothing about anyone.
  async function requestPasswordReset(email) {
    if (!isSupabaseConfigured) return { error: new Error('Authentication is not configured for this deployment.') };
    const address = String(email || '').trim();
    if (!address) return { error: new Error('Type the email you signed up with.') };
    const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: `${window.location.origin}/` });
    return { error: error || null };
  }

  async function applyNewPassword(password) {
    const breaches = await breachCount(password);
    if (breaches > 0) return { error: new Error(breachMessage(breaches)) };
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { error };
    // Whoever else is signed in to this account — another phone, or somebody who shouldn't
    // be — is signed out. This device stays in.
    try { await supabase.auth.signOut({ scope: 'others' }); } catch (signOutError) { /* the password is changed either way */ }
    rememberWarning(null);
    setPasswordWarning(false);
    return { error: null };
  }

  // After a reset link: the link itself was the proof, so no old password is asked for.
  async function setRecoveredPassword(password) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Open the reset link from your email again.') };
    const problem = passwordProblem(password, { email: user.email, displayName: profile.display_name });
    if (problem) return { error: new Error(problem) };
    const result = await applyNewPassword(password);
    if (!result.error) setPasswordRecovery(false);
    return result;
  }

  // From the profile page. The current password is asked for and checked, so a phone left
  // unlocked isn't enough to lock its owner out.
  async function changePassword(currentPassword, nextPassword) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    if (!currentPassword) return { error: new Error('Type your current password.') };
    if (currentPassword === nextPassword) return { error: new Error('That\'s the password you already have.') };
    const problem = passwordProblem(nextPassword, { email: user.email, displayName: profile.display_name });
    if (problem) return { error: new Error(problem) };
    const check = await supabase.auth.signInWithPassword({ email: user.email, password: currentPassword });
    if (check.error) return { error: new Error('That isn\'t your current password.') };
    return applyNewPassword(nextPassword);
  }

  // --- Passkeys: Face ID, Touch ID, a screen lock or a security key instead of the password
  // (utils/passkeys.js). They are offered only where the project's owner has switched them
  // on — its public settings say so — and the browser can do it. `passkeysOn` starts from
  // what this device last heard, so the sign-in page doesn't grow a button a moment late,
  // and is asked for once a visit by the two places that offer them (checkPasskeys).
  const [passkeysOn, setPasskeysOn] = useState(() => isSupabaseConfigured && recallPasskeysOn());
  const passkeysAsked = useRef(null);
  // The current password, checked a moment ago: adding a passkey asks for it once, and a
  // second try (the device's prompt was closed, or the browser wouldn't show it without a
  // fresh tap) doesn't ask again. Kept for the visit only, as whose it was and until when —
  // never the password — so it is no use to the next account to sign in on this tab.
  const passwordChecked = useRef({ userId: null, until: 0 });
  const canUsePasskeys = passkeysOn && browserCanUsePasskeys();

  function checkPasskeys() {
    if (!isSupabaseConfigured) return Promise.resolve(false);
    if (!passkeysAsked.current) {
      passkeysAsked.current = fetchAuthSettings().then((settings) => {
        // Settings that couldn't be read change nothing: what was last heard stands.
        if (!settings) { passkeysAsked.current = null; return recallPasskeysOn(); }
        const on = settings.passkeys_enabled === true;
        rememberPasskeysOn(on);
        setPasskeysOn(on);
        return on;
      });
    }
    return passkeysAsked.current;
  }

  // What a refusal means for the app, and the words for it.
  function passkeyRefused(error, doing) {
    const problem = passkeyProblem(error, doing);
    if (problem.switchedOff) { rememberPasskeysOn(false); setPasskeysOn(false); }
    if (problem.gone) rememberPasskeyHere(false);
    return { error: new Error(problem.message), cancelled: problem.cancelled };
  }

  // The device asks for a face, a finger or its PIN, and Supabase checks the answer against
  // the passkey it has on file. No email is typed: the passkey says whose account it is. On
  // success the same SIGNED_IN that a password produces does the rest.
  async function signInWithPasskey() {
    if (!isSupabaseConfigured) return { error: new Error('Authentication is not configured for this deployment.') };
    let result;
    try { result = await supabase.auth.signInWithPasskey(); } catch (thrown) { result = { data: null, error: thrown }; }
    if (result.error) return passkeyRefused(result.error, 'signin');
    if (!result.data?.session) return passkeyRefused(null, 'signin');
    rememberPasskeyHere(true);
    return { error: null };
  }

  // The account's passkeys, newest first: { passkeys } or { error }.
  async function listPasskeys() {
    if (!isSupabaseConfigured || !user) return { passkeys: [], error: null };
    let result;
    try { result = await supabase.auth.passkey.list(); } catch (thrown) { result = { data: null, error: thrown }; }
    if (result.error) return { passkeys: null, ...passkeyRefused(result.error, 'list') };
    return { passkeys: sortPasskeys(result.data), error: null };
  }

  // Adds one for the device (or password manager) in hand. The current password is asked for
  // and checked first, as it is to change the password: an unlocked phone, or a computer
  // somebody walked away from, isn't enough to leave a way back in. A later try within a few
  // minutes may come without it (see passwordChecked).
  async function addPasskey(currentPassword) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    if (currentPassword) {
      const check = await supabase.auth.signInWithPassword({ email: user.email, password: currentPassword });
      if (check.error) return { error: new Error('That isn\'t your current password.') };
      passwordChecked.current = { userId: user.id, until: Date.now() + PASSWORD_CHECK_LASTS_MS };
    } else if (passwordChecked.current.userId !== user.id || Date.now() >= passwordChecked.current.until) {
      return { error: new Error('Type your current password.'), needsPassword: true };
    }
    // From here on the password has been checked, whatever the device then says
    // (`passwordOk`, so the form can stop asking for it).
    let result;
    try { result = await supabase.auth.registerPasskey(); } catch (thrown) { result = { data: null, error: thrown }; }
    if (result.error) return { ...passkeyRefused(result.error, 'add'), passwordOk: true };
    passwordChecked.current = { userId: null, until: 0 };
    rememberPasskeyHere(true);
    return { error: null, passkey: result.data || null, passwordOk: true };
  }

  async function renamePasskey(passkeyId, name) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const friendlyName = String(name || '').replace(/\s+/g, ' ').trim().slice(0, PASSKEY_NAME_MAX);
    if (!friendlyName) return { error: new Error('Give it a name you\'ll recognise, like "My iPhone".') };
    let result;
    try { result = await supabase.auth.passkey.update({ passkeyId, friendlyName }); } catch (thrown) { result = { data: null, error: thrown }; }
    if (result.error) return passkeyRefused(result.error, 'rename');
    return { error: null, passkey: result.data || { id: passkeyId, friendly_name: friendlyName } };
  }

  // Takes one off the account: the device that held it has to use the password, or another
  // passkey, from then on. `last` is whether it was the account's only one.
  async function removePasskey(passkeyId, { last = false } = {}) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    let result;
    try { result = await supabase.auth.passkey.delete({ passkeyId }); } catch (thrown) { result = { data: null, error: thrown }; }
    if (result.error) return passkeyRefused(result.error, 'remove');
    if (last) rememberPasskeyHere(false);
    return { error: null };
  }

  async function updateProfile(rawProfile) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Authentication is not configured for this deployment.') };
    const nextProfile = rawProfile.favorite_species ? { ...rawProfile, favorite_species: canonicalSpecies(rawProfile.favorite_species, customSpecies) } : rawProfile;
    setProfile(nextProfile);
    const { error } = await supabase.from('profiles').upsert({ id: user.id, ...nextProfile, updated_at: new Date().toISOString() });
    if (error) setNotice(error.message);
    else if (nextProfile.favorite_species) registerSpecies(nextProfile.favorite_species);
    return { error };
  }

  // The feature tour runs once per person. The profile row is the source of truth so it
  // doesn't replay on a second device, but the timestamp is mirrored into localStorage so a
  // returning user never gets a flash of the tour in the moment before their profile loads.
  async function completeTour() {
    try { window.localStorage.setItem(TOUR_STORAGE_KEY, '1'); } catch (storageError) { /* private mode */ }
    setProfile((previous) => ({ ...previous, tour_completed_at: new Date().toISOString() }));
    if (!isSupabaseConfigured || !user) return { error: null };
    const { error } = await supabase.from('profiles').update({ tour_completed_at: new Date().toISOString() }).eq('id', user.id);
    return { error: error || null };
  }

  // A photo goes up redrawn or with its metadata removed, never as the camera wrote it (see
  // compressImage); one that can't be read is turned away here rather than uploaded raw.
  async function preparePhoto(rawFile) {
    if (!rawFile) return { file: null };
    try { return { file: await compressImage(rawFile) }; } catch (error) { return { error }; }
  }

  // Deleting a catch deletes its photo. The row used to go and the file stay, at an address
  // that kept working for anyone who had it. Only files in your own folder can be removed
  // (the database says so too), so a catch somebody else removes for you — a trip's creator
  // can — leaves its file to its owner; and a failure here never fails the delete itself.
  async function removeStoredPhoto(photoUrl) {
    const stored = parseStoredPhoto(photoUrl, supabaseProjectUrl);
    if (!stored || !user || stored.bucket === 'photos' || !stored.path.startsWith(`${user.id}/`)) return;
    try { await supabase.storage.from(stored.bucket).remove([stored.path]); } catch (storageError) { /* the row is gone either way */ }
    photoLinks.forget(photoUrl);
  }
  function removePhotosOf(rows) {
    (Array.isArray(rows) ? rows : []).forEach((row) => { if (row?.user_id === user?.id && row.photo_url) removeStoredPhoto(row.photo_url); });
  }

  // --- Spot caught (migration 0050; utils/catchSpots.js, components/SpotCaught.js) -----------
  // Where a catch was landed, when its photo said so. The Log a catch form reads the position
  // off the photo before the photo is redrawn (utils/photoLocation.js) — the stored file still
  // carries nothing — shows it to whoever is posting, and hands it to the writer with their
  // choice: shared with the club, or private. It is kept in a table of its own, where a
  // private spot is a row nobody else's read returns. That is the database's doing (row-level
  // security), not this code's: nothing here filters what comes back. (Reading them back with
  // a list of catches is withSpots, above the provider.)

  // Puts a spot on a catch this account has just written. `spot` is what the form handed over
  // ({ lat, lng, isPrivate, isRough }) or nothing. With `replacing`, whatever spot the catch had goes
  // first: a personal best keeps its row when it is beaten, and the old photo's position is
  // not the new photo's. It never fails the catch: it answers with the spot as saved, or with
  // `failed` when one was asked for and couldn't be kept (the form says so).
  async function saveSpot(kind, catchId, spot, { replacing = false } = {}) {
    const column = SPOT_COLUMNS[kind];
    // A rough spot is snapped to its grid point here, before it is sent (utils/catchSpots.js),
    // whatever the caller handed over: the exact place never goes up under a rough label.
    const isRough = Boolean(spot?.isRough);
    const place = spot ? (isRough ? roughSpot(spot) : cleanSpot(spot.lat, spot.lng)) : null;
    if (!catchId || !user) return { spot: null, failed: Boolean(place) };
    try {
      if (replacing) await supabase.from('catch_spots').delete().eq(column, catchId).eq('user_id', user.id);
      if (!place) return { spot: null };
      const row = { user_id: user.id, [column]: catchId, lat: place.lat, lng: place.lng, is_private: Boolean(spot.isPrivate), is_rough: isRough };
      const { data, error } = await supabase.from('catch_spots').insert(row).select('id, user_id, lat, lng, is_private, is_rough').maybeSingle();
      if (error || !data) return { spot: null, failed: true };
      const kept = cleanSpot(data.lat, data.lng) || place;
      return { spot: { id: data.id, user_id: data.user_id || user.id, lat: kept.lat, lng: kept.lng, is_private: Boolean(data.is_private), is_rough: data.is_rough === undefined ? isRough : Boolean(data.is_rough) } };
    } catch (spotError) {
      return { spot: null, failed: Boolean(place) };
    }
  }
  const withSavedSpot = (row, saved) => (row && saved.spot ? { ...row, spot: saved.spot } : row);
  const spotOutcome = (saved) => (saved.failed ? { spotFailed: true } : {});

  // --- Catch weather (migration 0052; utils/catchWeather.js, components/CatchWeather.js) ------
  // What the weather was where and when a catch's photo was taken. The Log a catch form asks
  // Open-Meteo (about a position rounded to a kilometre, and a date), shows the answer to
  // whoever is posting, and hands it to the writer unless they leave it off. Like a spot it
  // is put on a catch this account has just written, never fails the catch (`failed` when one
  // was asked for and couldn't be kept), and with `replacing` whatever the catch had goes
  // first: a personal best keeps its row when it is beaten, and the old photo's weather is
  // not the new photo's.
  async function saveWeather(kind, catchId, weather, { replacing = false } = {}) {
    const column = SPOT_COLUMNS[kind];
    const record = weather ? weatherToRow(weather) : null;
    if (!catchId || !user) return { weather: null, failed: Boolean(record) };
    try {
      if (replacing) await supabase.from('catch_weather').delete().eq(column, catchId).eq('user_id', user.id);
      if (!record) return { weather: null };
      const { data, error } = await supabase.from('catch_weather').insert({ user_id: user.id, [column]: catchId, ...record }).select(WEATHER_COLUMNS).maybeSingle();
      if (error || !data) return { weather: null, failed: true };
      return { weather: weatherFromRow(data) || weatherFromRow({ ...record, id: data.id, user_id: user.id }) };
    } catch (weatherError) {
      return { weather: null, failed: Boolean(record) };
    }
  }
  const withSavedWeather = (row, kept) => (row && kept.weather ? { ...row, weather: kept.weather } : row);
  const weatherOutcome = (kept) => (kept.failed ? { weatherFailed: true } : {});
  // A catch's spot and its weather both come off its photo, so there is neither without one;
  // they are saved side by side once the catch is in.
  async function saveSpotAndWeather(kind, catchId, { spot, weather, hasPhoto }) {
    const [saved, kept] = await Promise.all([saveSpot(kind, catchId, hasPhoto ? spot : null), saveWeather(kind, catchId, hasPhoto ? weather : null)]);
    return { saved, kept };
  }

  // Whether a spot is private is a matter of the place, not of the post: one fish is logged
  // to every board it counts on, and "keep this spot private" that left it showing on two of
  // them would be worse than no switch at all. So both of these act on every spot of this
  // account's at that position, and answer with the `change` a page applies to whatever it is
  // showing (applySpotChange). A spot of somebody else's is not theirs to change: the
  // database refuses, and nothing comes back.
  async function changeSpots(spot, write, change, failure) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const place = spot ? cleanSpot(spot.lat, spot.lng) : null;
    if (!place) return { error: new Error('That spot has no position.') };
    const isRough = Boolean(spot.is_rough);
    const { data, error } = await write(supabase.from('catch_spots')).eq('user_id', user.id).eq('lat', place.lat).eq('lng', place.lng).eq('is_rough', isRough).select('id');
    if (error) return { error };
    if (!Array.isArray(data) || !data.length) return { error: new Error(failure) };
    const applied = { userId: user.id, lat: place.lat, lng: place.lng, isRough, ...change };
    setPersonalBests((previous) => applySpotChange(previous, applied));
    return { error: null, change: applied, count: data.length };
  }
  function setCatchSpotPrivate(spot, makePrivate) {
    const isPrivate = Boolean(makePrivate);
    return changeSpots(spot, (table) => table.update({ is_private: isPrivate }), { isPrivate }, 'That spot couldn\'t be changed. Reload the page and try again.');
  }
  function removeCatchSpot(spot) {
    return changeSpots(spot, (table) => table.delete(), { removed: true }, 'That spot couldn\'t be taken off. Reload the page and try again.');
  }

  async function uploadAvatar(rawFile) {
    if (!rawFile?.type.startsWith('image/')) return { error: new Error('Choose an image file.') };
    const { file, error: photoError } = await preparePhoto(rawFile);
    if (photoError) return { error: photoError };
    if (file.size > 5 * 1024 * 1024) return { error: new Error('Profile photos must be smaller than 5 MB.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before uploading a profile photo.') };
    const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
    const path = `${user.id}/avatar.${extension}`;
    const { error: uploadError } = await supabase.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
    if (uploadError) return uploadRefused(uploadError);
    const { data } = supabase.storage.from('avatars').getPublicUrl(path);
    const avatarUrl = `${data.publicUrl}?v=${Date.now()}`;
    const previousUrl = profile.avatar_url;
    const result = await updateProfile({ ...profile, avatar_url: avatarUrl });
    if (!result.error) {
      setNotice('Profile photo updated.');
      // A photo in another format lands beside the old one rather than over it.
      const before = parseStoredPhoto(previousUrl, supabaseProjectUrl);
      if (before && before.path !== path) removeStoredPhoto(previousUrl);
    }
    return { ...result, avatarUrl };
  }

  async function uploadPersonalBest({ species: typedSpecies, sizeLabel, caughtAt, file: rawFile, spot, weather, fishId }) {
    const species = canonicalSpecies(typedSpecies, customSpecies);
    if (!species) return { error: new Error('Name the species you caught.') };
    if (rawFile && !rawFile.type.startsWith('image/')) return { error: new Error('Choose an image file.') };
    const { file, error: photoError } = await preparePhoto(rawFile);
    if (photoError) return { error: photoError };
    if (file && file.size > 5 * 1024 * 1024) return { error: new Error('Catch photos must be smaller than 5 MB.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before logging a personal best.') };

    let photoUrl;
    if (file) {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const slug = species.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const path = `${user.id}/${slug}-${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from('personal-bests').upload(path, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
      if (uploadError) return uploadRefused(uploadError);
      const { data } = supabase.storage.from('personal-bests').getPublicUrl(path);
      photoUrl = `${data.publicUrl}?v=${Date.now()}`;
    }

    const existing = personalBests.find((best) => canonicalSpecies(best.species, customSpecies) === species);
    // (A best that is replaced becomes the new fish: it takes that fish's id with its size and date.)
    const row = { user_id: user.id, species: species.trim(), size_label: sizeLabel || '', caught_at: caughtAt || null, ...(photoUrl ? { photo_url: photoUrl } : {}), ...(fishId ? { fish_id: fishId } : {}) };
    const { data, error } = existing
      ? await supabase.from('personal_bests').update(row).eq('id', existing.id).select().maybeSingle()
      : await supabase.from('personal_bests').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    if (existing && photoUrl && existing.photo_url && existing.photo_url !== photoUrl) removeStoredPhoto(existing.photo_url);
    // A spot goes with its photo: a new photo brings its own or none, and the one the old photo
    // had is dropped; a best saved again with no new photo keeps the spot it had.
    // (The weather goes the same way: it is the weather of where and when the photo was taken.)
    const [saved, kept] = photoUrl
      ? await Promise.all([saveSpot('personal_best', data?.id, spot, { replacing: Boolean(existing) }), saveWeather('personal_best', data?.id, weather, { replacing: Boolean(existing) })])
      : [{ spot: existing?.spot || null }, { weather: existing?.weather || null }];
    const best = withSavedWeather(withSavedSpot(data, saved), kept);
    setPersonalBests((previous) => existing ? previous.map((entry) => (entry.id === existing.id ? best : entry)) : [...previous, best]);
    setNotice('Personal best saved.');
    registerSpecies(species);
    // `replaced`: this wrote over an older best, which is gone (and its photo with it) and can't be undone.
    return { error: null, bestEntry: best, replaced: Boolean(existing), ...spotOutcome(saved), ...weatherOutcome(kept) };
  }

  async function deletePersonalBest(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before removing a personal best.') };
    const { data: removed, error } = await supabase.from('personal_bests').delete().eq('id', id).select('user_id, photo_url');
    if (error) { setNotice(error.message); return { error }; }
    removePhotosOf(removed);
    setPersonalBests((previous) => previous.filter((best) => best.id !== id));
    return { error: null };
  }

  // `spots`: bring each best's spot caught and its weather with it (the Crew page shows them;
  // a list of names to invite to a map has no use for them, and isn't made to ask).
  async function listAnglers({ spots = false } = {}) {
    if (!isSupabaseConfigured) return [];
    const [{ data: profiles }, { data: rawBests }] = await Promise.all([
      supabase.from('profiles').select('*'),
      supabase.from('personal_bests').select('*'),
    ]);
    const bests = spots ? await withSpotsAndWeather('personal_best', rawBests || []) : rawBests;
    return (profiles || []).map((anglerProfile) => ({
      profile: anglerProfile,
      personalBests: (bests || []).filter((best) => best.user_id === anglerProfile.id),
    }));
  }

  async function listComments(personalBestId) {
    if (!isSupabaseConfigured) return [];
    const { data } = await supabase.from('personal_best_comments').select('*').eq('personal_best_id', personalBestId).order('created_at', { ascending: true });
    return data || [];
  }

  async function addComment(personalBestId, body, ownerId) {
    if (!body?.trim()) return { error: new Error('Say something first.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before commenting.') };
    const authorName = profile.display_name || user?.email?.split('@')[0] || 'Angler';
    const trimmedBody = body.trim();
    const row = { personal_best_id: personalBestId, user_id: user.id, author_name: authorName, body: trimmedBody };
    const { data, error } = await supabase.from('personal_best_comments').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    notifyIfNeeded({ recipientId: ownerId, type: 'comment', targetType: 'personal_best', targetId: personalBestId, preview: trimmedBody, commentId: data.id });
    return { error: null, comment: data };
  }

  async function deleteComment(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before removing a comment.') };
    const { error } = await supabase.from('personal_best_comments').delete().eq('id', id);
    if (error) { setNotice(error.message); return { error }; }
    return { error: null };
  }

  async function listFishYearComments(catchId) {
    if (!isSupabaseConfigured) return [];
    const { data } = await supabase.from('fish_year_catch_comments').select('*').eq('catch_id', catchId).order('created_at', { ascending: true });
    return data || [];
  }

  async function addFishYearComment(catchId, body, ownerId) {
    if (!body?.trim()) return { error: new Error('Say something first.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before commenting.') };
    const authorName = profile.display_name || user?.email?.split('@')[0] || 'Angler';
    const trimmedBody = body.trim();
    const row = { catch_id: catchId, user_id: user.id, author_name: authorName, body: trimmedBody };
    const { data, error } = await supabase.from('fish_year_catch_comments').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    notifyIfNeeded({ recipientId: ownerId, type: 'comment', targetType: 'fish_year_catch', targetId: catchId, preview: trimmedBody, commentId: data.id });
    return { error: null, comment: data };
  }

  async function deleteFishYearComment(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before removing a comment.') };
    const { error } = await supabase.from('fish_year_catch_comments').delete().eq('id', id);
    if (error) { setNotice(error.message); return { error }; }
    return { error: null };
  }

  async function listLikes(targetType, targetId) {
    if (!isSupabaseConfigured) return [];
    const { data } = await supabase.from(LIKE_TABLES[targetType]).select('user_id').eq(LIKE_COLUMNS[targetType], targetId);
    return data || [];
  }

  async function likeTarget(targetType, targetId, ownerId) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before liking a post.') };
    const row = { [LIKE_COLUMNS[targetType]]: targetId, user_id: user.id };
    const { error } = await supabase.from(LIKE_TABLES[targetType]).insert(row);
    if (error) { setNotice(error.message); return { error }; }
    notifyIfNeeded({ recipientId: ownerId, type: 'like', targetType, targetId, preview: '' });
    return { error: null };
  }

  async function unlikeTarget(targetType, targetId) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before unliking a post.') };
    const { error } = await supabase.from(LIKE_TABLES[targetType]).delete().eq(LIKE_COLUMNS[targetType], targetId).eq('user_id', user.id);
    if (error) { setNotice(error.message); return { error }; }
    return { error: null };
  }

  // Fires right after a like/comment succeeds so the recipient sees it in their bell —
  // fire-and-forget (not awaited by callers) since a failed notification insert shouldn't
  // block or error out the like/comment action that triggered it. Never notifies yourself:
  // the DB's own insert policy (actor_id <> recipient_id) would reject it anyway, but
  // checking here avoids a pointless round trip when you like or comment on your own post.
  async function notifyIfNeeded({ recipientId, type, targetType, targetId, preview, commentId }) {
    if (!isSupabaseConfigured || !user || !recipientId || recipientId === user.id) return;
    const actorName = profile.display_name || user.email?.split('@')[0] || 'Angler';
    await supabase.from('notifications').insert({
      recipient_id: recipientId,
      actor_id: user.id,
      actor_name: actorName,
      type,
      target_type: targetType,
      target_id: targetId,
      comment_id: commentId || null,
      // A preview, not the comment: the database holds 600 characters here, and a long
      // comment would otherwise lose its notification altogether.
      preview: (preview || '').slice(0, 280),
    });
  }

  async function listNotifications() {
    if (!isSupabaseConfigured || !user) return [];
    const { data } = await supabase.from('notifications').select('*').eq('recipient_id', user.id).order('created_at', { ascending: false }).limit(50);
    return data || [];
  }

  async function markNotificationRead(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('notifications').update({ read: true }).eq('id', id);
    return { error: error || null };
  }

  async function markAllNotificationsRead() {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('notifications').update({ read: true }).eq('recipient_id', user.id).eq('read', false);
    return { error: error || null };
  }

  // `spots`: the board shows each catch's spot caught and the weather it was caught in; Home's
  // to-do list and Profile's checklist read the same catches and don't.
  async function listFishYearCatches(year, { spots = false } = {}) {
    if (!isSupabaseConfigured) return [];
    const { data } = await supabase.from('fish_year_catches').select('*').eq('year', year).order('created_at', { ascending: true });
    return spots ? withSpotsAndWeather('fish_year_catch', data || []) : data || [];
  }

  async function logFishYearCatch({ year, month, species, caughtAt, file: rawFile, spot, weather, fishId }) {
    const trimmedSpecies = canonicalSpecies(species, customSpecies);
    if (!trimmedSpecies) return { error: new Error('Name the species you caught.') };
    if (rawFile && !rawFile.type.startsWith('image/')) return { error: new Error('Choose an image file.') };
    const { file, error: photoError } = await preparePhoto(rawFile);
    if (photoError) return { error: photoError };
    if (file && file.size > 5 * 1024 * 1024) return { error: new Error('Catch photos must be smaller than 5 MB.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before logging a catch.') };

    // Catches the accidental double-submit (a slow upload gets re-tapped, or the form is
    // reopened and filled out again) rather than a deliberate second fish of the same
    // species — same angler, same species, same day already on the board reads as one
    // catch entered twice. A transient failure here just skips the check, not the catch.
    if (caughtAt) {
      const { data: existing } = await supabase.from('fish_year_catches').select('id').eq('user_id', user.id).eq('year', year).eq('caught_at', caughtAt).ilike('species', trimmedSpecies).maybeSingle();
      if (existing) return { error: new Error(`You already logged a ${trimmedSpecies} on ${caughtAt} — that catch's already on the board.`) };
    }

    let photoUrl = '';
    if (file) {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const slug = trimmedSpecies.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const path = `${user.id}/${slug}-${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from('fish-year-catches').upload(path, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
      if (uploadError) return uploadRefused(uploadError);
      const { data } = supabase.storage.from('fish-year-catches').getPublicUrl(path);
      photoUrl = `${data.publicUrl}?v=${Date.now()}`;
    }

    const authorName = profile.display_name || user.email?.split('@')[0] || 'Angler';
    const row = { user_id: user.id, angler_name: authorName, angler_avatar_url: profile.avatar_url || '', year, month, species: trimmedSpecies, caught_at: caughtAt || null, photo_url: photoUrl, ...(fishId ? { fish_id: fishId } : {}) };
    const { data, error } = await supabase.from('fish_year_catches').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    registerSpecies(trimmedSpecies);
    const { saved, kept } = await saveSpotAndWeather('fish_year_catch', data?.id, { spot, weather, hasPhoto: Boolean(file) });
    return { error: null, catchEntry: withSavedWeather(withSavedSpot(data, saved), kept), ...spotOutcome(saved), ...weatherOutcome(kept) };
  }

  async function deleteFishYearCatch(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before removing a catch.') };
    const { data: removed, error } = await supabase.from('fish_year_catches').delete().eq('id', id).select('user_id, photo_url');
    if (error) { setNotice(error.message); return { error }; }
    removePhotosOf(removed);
    return { error: null };
  }

  async function listTournaments() {
    if (!isSupabaseConfigured) return [];
    const { data } = await supabase.from('tournaments').select('*').order('starts_on', { ascending: false });
    return data || [];
  }

  async function getTournament(id) {
    if (!isSupabaseConfigured) return null;
    const { data } = await supabase.from('tournaments').select('*').eq('id', id).maybeSingle();
    return data;
  }

  async function createTournament({ name, rules, unit, startsOn, endsOn }) {
    if (!name?.trim()) return { error: new Error('Name the tournament.') };
    if (!startsOn || !endsOn) return { error: new Error('Set both a start and end date.') };
    if (endsOn < startsOn) return { error: new Error('The end date has to be on or after the start date.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before starting a tournament.') };
    const authorName = profile.display_name || user.email?.split('@')[0] || 'Angler';
    const row = { name: name.trim(), rules: rules?.trim() || '', unit: unit === 'lb' ? 'lb' : 'in', starts_on: startsOn, ends_on: endsOn, created_by: user.id, created_by_name: authorName };
    const { data, error } = await supabase.from('tournaments').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, tournament: data };
  }

  async function deleteTournament(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before removing a tournament.') };
    const { error } = await supabase.from('tournaments').delete().eq('id', id);
    if (error) { setNotice(error.message); return { error }; }
    return { error: null };
  }

  // `spots`: a tournament's own page shows each entry's spot caught and its weather; Home,
  // which only asks who has entered, doesn't.
  async function listTournamentEntries(tournamentId, { spots = false } = {}) {
    if (!isSupabaseConfigured) return [];
    const { data } = await supabase.from('tournament_entries').select('*').eq('tournament_id', tournamentId).order('size', { ascending: false });
    return spots ? withSpotsAndWeather('tournament_entry', data || []) : data || [];
  }

  async function getTournamentEntry(id) {
    if (!isSupabaseConfigured) return null;
    const { data } = await supabase.from('tournament_entries').select('*').eq('id', id).maybeSingle();
    return data;
  }

  async function submitTournamentEntry({ tournamentId, species: typedSpecies, size, caughtAt, file: rawFile, spot, weather, fishId }) {
    const species = canonicalSpecies(typedSpecies, customSpecies);
    if (!species) return { error: new Error('Name the species you caught.') };
    const numericSize = Number(size);
    if (!size || Number.isNaN(numericSize) || numericSize <= 0) return { error: new Error('Enter the size of your catch.') };
    if (rawFile && !rawFile.type.startsWith('image/')) return { error: new Error('Choose an image file.') };
    const { file, error: photoError } = await preparePhoto(rawFile);
    if (photoError) return { error: photoError };
    if (file && file.size > 5 * 1024 * 1024) return { error: new Error('Catch photos must be smaller than 5 MB.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before logging a tournament entry.') };

    let photoUrl = '';
    if (file) {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const slug = species.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const path = `${user.id}/${slug}-${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from('tournament-entries').upload(path, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
      if (uploadError) return uploadRefused(uploadError);
      const { data } = supabase.storage.from('tournament-entries').getPublicUrl(path);
      photoUrl = `${data.publicUrl}?v=${Date.now()}`;
    }

    const authorName = profile.display_name || user.email?.split('@')[0] || 'Angler';
    const row = { tournament_id: tournamentId, user_id: user.id, angler_name: authorName, angler_avatar_url: profile.avatar_url || '', species: species.trim(), size: numericSize, caught_at: caughtAt || null, photo_url: photoUrl, ...(fishId ? { fish_id: fishId } : {}) };
    const { data, error } = await supabase.from('tournament_entries').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    registerSpecies(species);
    const { saved, kept } = await saveSpotAndWeather('tournament_entry', data?.id, { spot, weather, hasPhoto: Boolean(file) });
    return { error: null, entry: withSavedWeather(withSavedSpot(data, saved), kept), ...spotOutcome(saved), ...weatherOutcome(kept) };
  }

  async function deleteTournamentEntry(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before removing a tournament entry.') };
    const { data: removed, error } = await supabase.from('tournament_entries').delete().eq('id', id).select('user_id, photo_url');
    if (error) { setNotice(error.message); return { error }; }
    removePhotosOf(removed);
    return { error: null };
  }

  async function listTournamentEntryComments(entryId) {
    if (!isSupabaseConfigured) return [];
    const { data } = await supabase.from('tournament_entry_comments').select('*').eq('tournament_entry_id', entryId).order('created_at', { ascending: true });
    return data || [];
  }

  async function addTournamentEntryComment(entryId, body, ownerId) {
    if (!body?.trim()) return { error: new Error('Say something first.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before commenting.') };
    const authorName = profile.display_name || user?.email?.split('@')[0] || 'Angler';
    const trimmedBody = body.trim();
    const row = { tournament_entry_id: entryId, user_id: user.id, author_name: authorName, body: trimmedBody };
    const { data, error } = await supabase.from('tournament_entry_comments').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    notifyIfNeeded({ recipientId: ownerId, type: 'comment', targetType: 'tournament_entry', targetId: entryId, preview: trimmedBody, commentId: data.id });
    return { error: null, comment: data };
  }

  async function deleteTournamentEntryComment(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before removing a comment.') };
    const { error } = await supabase.from('tournament_entry_comments').delete().eq('id', id);
    if (error) { setNotice(error.message); return { error }; }
    return { error: null };
  }

  const GAME_DEFAULT_PROFILE = { tackle_points: 0, rod_level: 1, line_level: 1, reel_level: 1, bait_level: 1, owned_lures: [], fly_rod: false, records: {}, quests: {}, bounties_claimed: [], derby_wins: [], look: {}, wardrobe: [], rebuilds: {}, charter_member: false, tags: [], junk_found: [], weekly: {}, bounty_stamps: 0 };
  const FISH_YEAR_BOUNTY_POINTS = 15;

  // Cast & Catch's tackle profile: spendable points plus gear levels. Fetch-on-demand, same
  // as everything else here — the minigame page loads it itself rather than this provider
  // holding it in global state. No row yet just means a brand-new player.
  async function getGameProfile() {
    if (!isSupabaseConfigured || !user) return null;
    const { data } = await supabase.from('game_profiles').select('*').eq('user_id', user.id).maybeSingle();
    if (data) return data;
    const fallback = { user_id: user.id, ...GAME_DEFAULT_PROFILE };
    await supabase.from('game_profiles').upsert({ ...fallback, updated_at: new Date().toISOString() });
    return fallback;
  }

  // The trophy case hangs one fish per species — the biggest you've landed — and that is
  // what game_profiles.records already names, catch_id by species, so the wall is those rows
  // by id: one small query however long the catch log grows, instead of the last fifty catches.
  // The log itself keeps every catch, because the weekly derby (this week's biggest, whether
  // or not it beat your all-time best) and the legendary feed are read off it. A record whose
  // row never came back from its insert still hangs, off the record alone.
  async function listMyTrophies(records = {}) {
    if (!isSupabaseConfigured || !user) return [];
    const entries = Object.entries(records || {}).filter(([, record]) => record && typeof record === 'object');
    const ids = entries.map(([, record]) => record.catch_id).filter(Boolean);
    const { data } = ids.length ? await supabase.from('game_catches').select('*').eq('user_id', user.id).in('id', ids) : { data: [] };
    const rowById = new Map((data || []).map((row) => [row.id, row]));
    return entries
      .map(([species, record]) => rowById.get(record.catch_id) || {
        id: `record-${species}`, species, rarity: rarityOf(species), size_in: Number(record.size_in) || 0,
        size_label: sizeLabel(Number(record.size_in) || 0), points_earned: null, created_at: record.at || null,
      })
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  }

  // Logs the catch and credits its points to the tackle balance, then rolls the
  // catch into the almanac (a new species or a bigger one than before is a record) and every
  // open NPC quest, all in the same profile write. Purely a fun side game — this never
  // touches fish_year_catches or tournament_entries.
  // `tagged` is the page's roll (TAG_CHANCE in FishingGame): a tagged fish is one another
  // member caught before — the most recent catch of that species by someone else — and the
  // tag (who, when, which catch) goes on the profile's `tags` as a collection. No row for the
  // species by anyone else means no tag, however the roll went.
  async function logGameCatch({ species, rarity, sizeLabel: label, pointsEarned, sizeIn = 0, biome = '', tagged = false, period = 'day' }) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before logging a catch.') };
    const authorName = profile.display_name || user.email?.split('@')[0] || 'Angler';
    const row = { user_id: user.id, angler_name: authorName, species, rarity, size_label: label || '', points_earned: pointsEarned || 0, size_in: sizeIn || 0, biome };
    const { data, error } = await supabase.from('game_catches').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    const currentGameProfile = await getGameProfile();
    const nextPoints = (currentGameProfile?.tackle_points || 0) + (pointsEarned || 0);
    const records = { ...(currentGameProfile?.records || {}) };
    const isRecord = isNewRecord(records, species, sizeIn);
    if (isRecord) records[species] = { size_in: sizeIn, catch_id: data?.id || null, at: new Date().toISOString() };
    const { quests, completed } = advanceQuests(currentGameProfile?.quests || {}, { species, sizeIn, biome });
    const { weekly, completed: completedWeekly } = advanceWeekly(currentGameProfile?.weekly, { species, rarity, biome, period });
    let tag = null;
    let tags = currentGameProfile?.tags || [];
    if (tagged) {
      const { data: earlier } = await supabase.from('game_catches').select('id, user_id, angler_name, created_at').eq('species', species).neq('user_id', user.id).order('created_at', { ascending: false }).limit(1);
      const theirs = earlier?.[0];
      if (theirs) {
        tag = { species, from: theirs.angler_name || 'A club member', from_id: theirs.user_id, at: theirs.created_at, catch_id: theirs.id, found_at: new Date().toISOString() };
        tags = [...tags, tag];
      }
    }
    const { data: updatedProfile, error: profileError } = await supabase.from('game_profiles')
      .update({ tackle_points: nextPoints, records, quests, tags, weekly, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (profileError) return { error: null, catchEntry: data, gameProfile: currentGameProfile, isRecord, completedQuests: completed, completedWeekly, tag };
    return { error: null, catchEntry: data, gameProfile: updatedProfile, isRecord, completedQuests: completed, completedWeekly, tag };
  }

  // Flotsam landed goes on the shelf (junk_found), once each; nothing else is written.
  async function logJunk(species) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    if (!JUNK_ROSTER.includes(species)) return { error: new Error('Not flotsam.') };
    const currentGameProfile = await getGameProfile();
    const found = currentGameProfile?.junk_found || [];
    if (found.includes(species)) return { error: null, gameProfile: currentGameProfile, isNew: false };
    const { data, error } = await supabase.from('game_profiles')
      .update({ junk_found: [...found, species], updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data, isNew: true };
  }

  // Turns in a finished quest with its giver for the points it promised. Unlock rewards
  // (The Canyon) need no turn-in — they're live the moment the quest is done.
  async function claimQuestReward(questKey) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before turning in a quest.') };
    const quest = QUEST_BY_KEY[questKey];
    if (!quest?.reward?.points) return { error: new Error('Nothing to turn in for that.') };
    const currentGameProfile = await getGameProfile();
    const state = questState(currentGameProfile?.quests, questKey);
    if (!state.done) return { error: new Error("That one's not finished yet.") };
    if (state.claimed) return { error: new Error('Already turned in.') };
    const quests = { ...(currentGameProfile?.quests || {}), [questKey]: { ...state, claimed: true } };
    const nextPoints = (currentGameProfile?.tackle_points || 0) + quest.reward.points;
    const { data, error } = await supabase.from('game_profiles')
      .update({ quests, tackle_points: nextPoints, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data, points: quest.reward.points };
  }

  // This week's club derby: everyone's catches of the target species since Monday, ranked
  // one row per angler (see utils/gameDerby.js). game_catches snapshots angler_name; avatars
  // come from profiles so the board looks like the rest of the site's leaderboards.
  async function listDerbyLeaders({ species, since, until = null }) {
    if (!isSupabaseConfigured) return [];
    let query = supabase.from('game_catches').select('*').eq('species', species).gte('created_at', since);
    if (until) query = query.lt('created_at', until);
    const [catchesRes, profilesRes] = await Promise.all([
      query.order('size_in', { ascending: false }).limit(200),
      supabase.from('profiles').select('id, display_name, avatar_url'),
    ]);
    const profileById = new Map((profilesRes.data || []).map((row) => [row.id, row]));
    const rows = (catchesRes.data || []).map((row) => ({ ...row, avatar_url: profileById.get(row.user_id)?.avatar_url || '' }));
    return rankDerby(rows);
  }

  // The derby's prize. Checks last week's final board; if you topped it and haven't been paid
  // for that week yet, the week key goes on your derby_wins and the Golden Pennant is yours
  // for this week (utils/gameDerby.isChampion). Only ever writes your own row.
  async function claimDerbyWin(now = new Date()) {
    if (!isSupabaseConfigured || !user) return { won: false };
    const last = previousDerby(now);
    const currentGameProfile = await getGameProfile();
    const wins = currentGameProfile?.derby_wins || [];
    if (wins.includes(last.key)) return { won: false, alreadyClaimed: true, derby: last };
    const leaders = await listDerbyLeaders({ species: last.species, since: last.since, until: last.until });
    const winner = leaders[0];
    if (!winner || winner.userId !== user.id) return { won: false, derby: last, winner: winner || null };
    const { data, error } = await supabase.from('game_profiles')
      .update({ derby_wins: [...wins, last.key], updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { won: false, error }; }
    return { won: true, derby: last, sizeIn: winner.sizeIn, gameProfile: data };
  }

  // Real Fish Year catches pay a tackle-point bounty in the game, once each. The angler in
  // Cast & Catch is the real person, so the real logbook is worth something at Sal's.
  async function listFishYearBounties() {
    if (!isSupabaseConfigured || !user) return [];
    const [catchesRes, currentGameProfile] = await Promise.all([
      supabase.from('fish_year_catches').select('id, species, month, year, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
      getGameProfile(),
    ]);
    const claimed = new Set(currentGameProfile?.bounties_claimed || []);
    return (catchesRes.data || []).filter((row) => !claimed.has(row.id)).map((row) => ({ id: row.id, species: row.species, month: row.month, year: row.year, points: FISH_YEAR_BOUNTY_POINTS }));
  }

  async function claimFishYearBounties() {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before claiming a bounty.') };
    const unclaimed = await listFishYearBounties();
    if (unclaimed.length === 0) return { error: new Error('Nothing new to claim — log a real catch first.') };
    const currentGameProfile = await getGameProfile();
    const points = unclaimed.length * FISH_YEAR_BOUNTY_POINTS;
    const { data, error } = await supabase.from('game_profiles').update({
      tackle_points: (currentGameProfile?.tackle_points || 0) + points,
      bounties_claimed: [...(currentGameProfile?.bounties_claimed || []), ...unclaimed.map((row) => row.id)],
      updated_at: new Date().toISOString(),
    }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data, claimed: unclaimed.length, points };
  }

  // Spends tackle points to bump one gear track a level. Every track only smooths the
  // existing cast/hookset/reel-in skill checks (see utils/gameUpgrades.js) — it never
  // auto-lands a fish for you.
  async function purchaseUpgrade(trackKey) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before upgrading your gear.') };
    const track = UPGRADE_TRACKS.find((candidate) => candidate.key === trackKey);
    if (!track) return { error: new Error('Unknown upgrade.') };
    const currentGameProfile = await getGameProfile();
    const currentLevel = currentGameProfile?.[track.column] || 1;
    if (currentLevel >= MAX_UPGRADE_LEVEL) return { error: new Error('That gear is already maxed out.') };
    const cost = upgradeCost(currentLevel);
    if ((currentGameProfile?.tackle_points || 0) < cost) return { error: new Error('Not enough tackle points yet.') };
    const nextPoints = currentGameProfile.tackle_points - cost;
    const { data, error } = await supabase.from('game_profiles')
      .update({ [track.column]: currentLevel + 1, tackle_points: nextPoints, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data };
  }

  // Turns in one of this week's bounties (utils/gameWeekly.js) for its points and a stamp.
  async function claimWeeklyBounty(slot) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before turning in a bounty.') };
    const bounty = weeklyFor().bounties.find((candidate) => candidate.slot === slot);
    if (!bounty) return { error: new Error("That's not on this week's board.") };
    const currentGameProfile = await getGameProfile();
    const status = bountyStatus(bounty, currentGameProfile?.weekly);
    if (!status.done) return { error: new Error("That one's not finished yet.") };
    if (status.claimed) return { error: new Error('Already turned in.') };
    const state = weeklyState(currentGameProfile?.weekly);
    const weekly = { ...state, claimed: [...state.claimed, slot] };
    const { data, error } = await supabase.from('game_profiles')
      .update({ weekly, tackle_points: (currentGameProfile?.tackle_points || 0) + bounty.points, bounty_stamps: (currentGameProfile?.bounty_stamps || 0) + 1, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data, points: bounty.points };
  }

  // The club records board: everyone's biggest of every species (utils/gameWeekly.js
  // clubRecords), from the catch table's biggest rows.
  async function listClubRecords() {
    if (!isSupabaseConfigured) return [];
    const { data } = await supabase.from('game_catches').select('id, species, size_in, angler_name, user_id, created_at').order('size_in', { ascending: false }).limit(1500);
    return clubRecords(data || []);
  }

  // Rebuilds a maxed track: back to level 1 for a permanent bonus (utils/gameUpgrades.js).
  async function rebuildTrack(trackKey) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before rebuilding your gear.') };
    const track = UPGRADE_TRACKS.find((candidate) => candidate.key === trackKey);
    if (!track) return { error: new Error('Unknown upgrade.') };
    const currentGameProfile = await getGameProfile();
    if ((currentGameProfile?.[track.column] || 1) < MAX_UPGRADE_LEVEL) return { error: new Error('Max it out first — a rebuild starts from the top.') };
    const rebuilds = { ...(currentGameProfile?.rebuilds || {}) };
    const done = rebuilds[trackKey] || 0;
    if (done >= MAX_REBUILDS) return { error: new Error("That one's been rebuilt as far as it goes.") };
    const cost = rebuildCost(done);
    if ((currentGameProfile?.tackle_points || 0) < cost) return { error: new Error('Not enough tackle points yet.') };
    rebuilds[trackKey] = done + 1;
    const { data, error } = await supabase.from('game_profiles')
      .update({ [track.column]: 1, rebuilds, tackle_points: currentGameProfile.tackle_points - cost, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data, rebuilds: done + 1 };
  }

  // The charter club: one purchase, every charter free from then on.
  async function joinCharterClub() {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before joining the club.') };
    const currentGameProfile = await getGameProfile();
    if (currentGameProfile?.charter_member) return { error: new Error("You're already a member.") };
    if ((currentGameProfile?.tackle_points || 0) < CHARTER_CLUB_COST) return { error: new Error('Not enough tackle points yet.') };
    const { data, error } = await supabase.from('game_profiles')
      .update({ charter_member: true, tackle_points: currentGameProfile.tackle_points - CHARTER_CLUB_COST, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data };
  }

  // Spends tackle points to charter a boat for an offshore trip — the epic/legendary species
  // only spawn out there (see utils/gameBiomes.js). One charter covers however many casts the
  // trip lasts; FishingGame only calls this again once the player has left and come back.
  async function charterBoat(biome = 'offshore') {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before chartering a boat.') };
    const currentGameProfile = await getGameProfile();
    const cost = charterFare(biome, currentGameProfile?.records || {}, { member: Boolean(currentGameProfile?.charter_member) });
    if (cost === 0) return { error: null, gameProfile: currentGameProfile, free: true };
    if ((currentGameProfile?.tackle_points || 0) < cost) return { error: new Error('Not enough tackle points to charter a boat.') };
    const nextPoints = currentGameProfile.tackle_points - cost;
    const { data, error } = await supabase.from('game_profiles')
      .update({ tackle_points: nextPoints, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data };
  }

  // One-time lure unlock, paid in tackle points. Live bait is free and never needs unlocking;
  // which lure is currently tied on is a per-session choice FishingGame keeps to itself.
  async function purchaseLure(lureKey) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before buying a lure.') };
    const lure = LURES[lureKey];
    if (!lure) return { error: new Error('Unknown lure.') };
    const currentGameProfile = await getGameProfile();
    const owned = currentGameProfile?.owned_lures || [];
    if (lure.cost === 0 || owned.includes(lureKey)) return { error: new Error('You already have that lure.') };
    if (lure.rod === 'fly' && !currentGameProfile?.fly_rod) return { error: new Error('You need the fly rod before you can fish flies.') };
    if ((currentGameProfile?.tackle_points || 0) < lure.cost) return { error: new Error('Not enough tackle points yet.') };
    const nextPoints = currentGameProfile.tackle_points - lure.cost;
    const { data, error } = await supabase.from('game_profiles')
      .update({ owned_lures: [...owned, lureKey], tackle_points: nextPoints, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data };
  }

  // The fly rod, once: a flag on the profile (migration 0021) that lets flies be bought and
  // tied on. Flies themselves go through purchaseLure like any other lure.
  async function purchaseFlyRod() {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before buying a rod.') };
    const currentGameProfile = await getGameProfile();
    if (currentGameProfile?.fly_rod) return { error: new Error('You already own the fly rod.') };
    if ((currentGameProfile?.tackle_points || 0) < FLY_ROD.cost) return { error: new Error('Not enough tackle points yet.') };
    const nextPoints = currentGameProfile.tackle_points - FLY_ROD.cost;
    const { data, error } = await supabase.from('game_profiles')
      .update({ fly_rod: true, tackle_points: nextPoints, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data };
  }

  // Marina's Outfitters: an apparel item is bought once with tackle points (wardrobe on the
  // profile); the look is what's worn, validated against what's owned before it's saved.
  async function purchaseApparel(itemKey) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before shopping.') };
    const item = WARDROBE[itemKey];
    if (!item) return { error: new Error('Unknown item.') };
    const currentGameProfile = await getGameProfile();
    const owned = currentGameProfile?.wardrobe || [];
    if (item.cost === 0 || owned.includes(itemKey)) return { error: new Error('You already own that.') };
    if ((currentGameProfile?.tackle_points || 0) < item.cost) return { error: new Error('Not enough tackle points yet.') };
    const nextPoints = currentGameProfile.tackle_points - item.cost;
    const { data, error } = await supabase.from('game_profiles')
      .update({ wardrobe: [...owned, itemKey], tackle_points: nextPoints, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data };
  }

  async function saveLook(look) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before changing your look.') };
    const currentGameProfile = await getGameProfile();
    const safe = normalizeLook(look, currentGameProfile?.wardrobe || []);
    const { data, error } = await supabase.from('game_profiles')
      .update({ look: safe, updated_at: new Date().toISOString() }).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, gameProfile: data, look: safe };
  }

  async function submitBugReport({ body }) {
    if (!body?.trim()) return { error: new Error('Describe what went wrong first.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before reporting a bug.') };
    const authorName = profile.display_name || user.email?.split('@')[0] || 'Angler';
    const row = { user_id: user.id, angler_name: authorName, body: body.trim().slice(0, 10000), page_url: window.location.pathname.slice(0, 600) };
    const { data, error } = await supabase.from('bug_reports').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, report: data };
  }

  // An upload that storage turned down. Usually that is the connection or the file. But one
  // account may only keep so many files, and add so many in a day (migration 0047), and
  // storage reports hitting that ceiling as a bare policy error — so the database is asked
  // which it was, and the member is told in words what to do about it.
  async function uploadRefused(uploadError) {
    let error = uploadError;
    const { data: room } = await supabase.rpc('storage_room');
    if (room && room.room === false) {
      error = new Error(room.why === 'today'
        ? `That's ${room.day_limit} files added today, the most one account can add in a day. Try again tomorrow.`
        : `Your file space is full (${Number(room.file_limit).toLocaleString('en-US')} files or ${Math.round(Number(room.byte_limit) / (1024 * 1024))} MB). Delete catches or photos you no longer need, then try again.`);
    }
    setNotice(error.message);
    return { error };
  }

  // How stored photos are served (migration 0043): true when the photo buckets are private and
  // a photo only loads through a signed link, false while its address alone opens it, null
  // when it couldn't be asked. The switch is the admin's; the database refuses anyone else.
  async function getPhotoPrivacy() {
    if (!isSupabaseConfigured || !user) return null;
    const { data, error } = await supabase.rpc('photo_privacy');
    return error || typeof data !== 'boolean' ? null : data;
  }
  async function setPhotoPrivacy(makePrivate) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.rpc('set_photo_privacy', { make_private: Boolean(makePrivate) });
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, isPrivate: Boolean(makePrivate) };
  }

  // Before the photo buckets are closed: prove on this device that a signed link really opens
  // a stored photo, so the switch can't leave the crew looking at broken images. The smallest
  // stored photo is signed for a minute and loaded. 'works', 'failed', or 'none' when there is
  // nothing stored to try it on.
  async function testPhotoLink() {
    if (!isSupabaseConfigured || !user) return 'failed';
    const photos = (await listStoredPhotos()).filter((photo) => photo.size > 0).sort((a, b) => a.size - b.size);
    if (photos.length === 0) return 'none';
    const { data, error } = await supabase.storage.from(photos[0].bucket).createSignedUrl(photos[0].path, 60);
    if (error || !data?.signedUrl) return 'failed';
    return new Promise((resolve) => {
      const image = new Image();
      const timer = setTimeout(() => resolve('failed'), 20000);
      image.onload = () => { clearTimeout(timer); resolve('works'); };
      image.onerror = () => { clearTimeout(timer); resolve('failed'); };
      image.src = data.signedUrl;
    });
  }

  // The nightly backups (migration 0046, supabase/backup/), as the admin sees them: which key
  // they are sealed to and when the last one was kept. null when it couldn't be asked. The
  // key itself is made in the browser (utils/backupKey.js); only its public half is saved,
  // and the database answers with the fingerprint IT worked out, for the page to hold
  // against the one the browser made.
  async function getBackupStatus() {
    if (!isSupabaseConfigured || !user) return null;
    const { data, error } = await supabase.rpc('backup_status');
    if (error || !data || typeof data !== 'object') return null;
    return {
      key: data.key ? { fingerprint: data.key.fingerprint, createdAt: data.key.created_at } : null,
      lastRun: data.last_run ? { finishedAt: data.last_run.finished_at, fingerprint: data.last_run.fingerprint, bytes: Number(data.last_run.bytes) || 0, rows: Number(data.last_run.rows) || 0, tables: Number(data.last_run.tables) || 0 } : null,
      runs30d: Number(data.runs_30d) || 0,
    };
  }
  async function saveBackupKey(publicKey) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { data, error } = await supabase.rpc('set_backup_key', { new_public_key: publicKey });
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, fingerprint: data };
  }

  // The admin's side of membership (migration 0042). Both go through functions that check
  // is_admin() in the database; for anyone else they are refused there, not here.
  async function listClubAccounts() {
    if (!isSupabaseConfigured || !user) return [];
    const { data, error } = await supabase.rpc('list_club_accounts');
    if (error) { setNotice(error.message); return []; }
    return data || [];
  }

  // status: 'approved' lets them in; 'declined' turns a sign-up down or removes a member.
  async function setClubMembership(accountId, status) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.rpc('set_club_membership', { target: accountId, new_status: status });
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  // Photos stored before uploads stripped their metadata still carry it (where they were
  // taken, among other things). The admin can list the photo buckets and write a photo back
  // over itself (storage policies in 0042), so the clean-up runs here in the admin's
  // browser: read each file, cut the metadata out without touching the picture, put it
  // back at the same path so every link to it keeps working. The license bucket is not
  // among them and the admin can't read it.

  async function listStoredPhotos() {
    if (!isSupabaseConfigured || !user) return [];
    const found = [];
    async function walk(bucket, prefix, depth) {
      const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000 });
      if (error || !data) return;
      for (const entry of data) {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        // A folder comes back with no id; files carry their size.
        if (!entry.id) { if (depth < 3) await walk(bucket, path, depth + 1); } else found.push({ bucket, path, size: entry.metadata?.size || 0 });
      }
    }
    for (const bucket of PHOTO_BUCKETS) await walk(bucket, '', 0);
    return found;
  }

  // 'cleaned' | 'clean' (nothing to remove) | 'unreadable' (not a photo it knows) | 'failed'
  async function cleanStoredPhoto({ bucket, path }) {
    if (!isSupabaseConfigured || !user) return 'failed';
    const { data: blob, error } = await supabase.storage.from(bucket).download(path);
    if (error || !blob) return 'failed';
    let result;
    try { result = stripImageMetadata(await readBytes(blob)); } catch (readError) { return 'failed'; }
    if (!result) return 'unreadable';
    if (!result.changed) return 'clean';
    const type = MIME_FOR_KIND[result.kind];
    const { error: writeError } = await supabase.storage.from(bucket).update(path, new Blob([result.bytes], { type }), { contentType: type, cacheControl: '3600' });
    return writeError ? 'failed' : 'cleaned';
  }

  // Only the admin's policy makes this return more than the caller's own reports — everyone
  // else still only ever sees their own rows via the reporter-only policy.
  async function listBugReports() {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase.from('bug_reports').select('*').order('created_at', { ascending: false });
    if (error) { setNotice(error.message); return []; }
    return data || [];
  }

  // The fishing-licenses bucket is private (unlike every other photo bucket in this app,
  // license numbers aren't crew business), so a stored path needs a fresh signed URL on every
  // read rather than the permanent public URL the other upload* functions save straight to
  // the row — nothing durable gets cached here, it's regenerated each time.
  async function signedLicenseUrl(path) {
    if (!path) return '';
    const { data } = await supabase.storage.from('fishing-licenses').createSignedUrl(path, 3600);
    return data?.signedUrl || '';
  }

  async function listFishingLicenses() {
    if (!isSupabaseConfigured || !user) return [];
    const { data, error } = await supabase.from('fishing_licenses').select('*').eq('user_id', user.id).order('expires_at', { ascending: true });
    if (error) { setNotice(error.message); return []; }
    return Promise.all((data || []).map(async (license) => ({ ...license, photo_url: await signedLicenseUrl(license.photo_path) })));
  }

  // A scanned license is often a PDF, not a photo — only images go through compressImage,
  // which assumes it can decode the file as a bitmap. Shared by upload and update so a
  // renewed license is validated exactly like a freshly added one.
  async function prepareLicenseFile(rawFile) {
    if (!rawFile) return { file: null };
    const isImage = rawFile.type.startsWith('image/');
    const isPdf = rawFile.type === 'application/pdf';
    if (!isImage && !isPdf) return { error: new Error('Choose an image or PDF file.') };
    const { file, error: photoError } = isImage ? await preparePhoto(rawFile) : { file: rawFile };
    if (photoError) return { error: photoError };
    if (file.size > 5 * 1024 * 1024) return { error: new Error('License files must be smaller than 5 MB.') };
    return { file };
  }

  async function uploadFishingLicense({ state, licenseNumber, issuedAt, expiresAt, file: rawFile }) {
    const trimmedState = state?.trim();
    if (!trimmedState) return { error: new Error('Choose which state this license is for.') };
    if (!expiresAt) return { error: new Error('Add the expiration date.') };
    const { file, error: fileError } = await prepareLicenseFile(rawFile);
    if (fileError) return { error: fileError };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before adding a license.') };
    let photoPath = '';
    if (file) {
      photoPath = `${user.id}/${Date.now()}-${file.name}`;
      const { error: uploadError } = await supabase.storage.from('fishing-licenses').upload(photoPath, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
      if (uploadError) return uploadRefused(uploadError);
    }
    const row = { user_id: user.id, state: trimmedState, license_number: licenseNumber?.trim() || '', issued_at: issuedAt || null, expires_at: expiresAt, photo_path: photoPath };
    const { data, error } = await supabase.from('fishing_licenses').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, license: { ...data, photo_url: await signedLicenseUrl(data.photo_path) } };
  }

  // Renews or edits a license in place (id and previousPhotoPath describe the existing row)
  // rather than making the caller delete and re-add one — a state's new license keeps the
  // same row so its history doesn't reset, and only the fields actually filled in change.
  async function updateFishingLicense({ id, previousPhotoPath, state, licenseNumber, issuedAt, expiresAt, file: rawFile }) {
    const trimmedState = state?.trim();
    if (!trimmedState) return { error: new Error('Choose which state this license is for.') };
    if (!expiresAt) return { error: new Error('Add the expiration date.') };
    const { file, error: fileError } = await prepareLicenseFile(rawFile);
    if (fileError) return { error: fileError };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before updating a license.') };
    const updates = { state: trimmedState, license_number: licenseNumber?.trim() || '', issued_at: issuedAt || null, expires_at: expiresAt };
    if (file) {
      updates.photo_path = `${user.id}/${Date.now()}-${file.name}`;
      const { error: uploadError } = await supabase.storage.from('fishing-licenses').upload(updates.photo_path, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
      if (uploadError) return uploadRefused(uploadError);
    }
    const { data, error } = await supabase.from('fishing_licenses').update(updates).eq('id', id).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    // Only drop the old file once the new row has actually committed, so a failed update
    // never orphans the license that's still current.
    if (file && previousPhotoPath) await supabase.storage.from('fishing-licenses').remove([previousPhotoPath]);
    return { error: null, license: { ...data, photo_url: await signedLicenseUrl(data.photo_path) } };
  }

  async function deleteFishingLicense(id, photoPath) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before managing licenses.') };
    if (photoPath) await supabase.storage.from('fishing-licenses').remove([photoPath]);
    const { error } = await supabase.from('fishing_licenses').delete().eq('id', id).eq('user_id', user.id);
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  // Waypoint maps: private by default, visible only to their owner and anglers who have
  // *accepted* an invitation (enforced by RLS via is_waypoint_map_collaborator — a pending
  // invite grants nothing). listMyWaypointMaps only sees rows RLS lets through, so no extra
  // client-side filtering is needed on top of it.
  async function listMyWaypointMaps() {
    if (!isSupabaseConfigured || !user) return [];
    const { data: maps, error } = await supabase.from('waypoint_maps').select('*').order('created_at', { ascending: false });
    if (error) { setNotice(error.message); return []; }
    if (!maps?.length) return [];
    const mapIds = maps.map((map) => map.id);
    const [{ data: waypoints }, { data: members }] = await Promise.all([
      supabase.from('waypoints').select('id, map_id').in('map_id', mapIds),
      supabase.from('waypoint_map_members').select('map_id, status').in('map_id', mapIds),
    ]);
    return maps.map((map) => ({
      ...map,
      isOwner: map.owner_id === user.id,
      waypointCount: (waypoints || []).filter((w) => w.map_id === map.id).length,
      memberCount: (members || []).filter((m) => m.map_id === map.id && m.status === 'accepted').length,
    }));
  }

  async function getWaypointMap(id) {
    if (!isSupabaseConfigured || !user) return null;
    const { data } = await supabase.from('waypoint_maps').select('*').eq('id', id).maybeSingle();
    if (!data) return null;
    return { ...data, isOwner: data.owner_id === user.id };
  }

  async function createWaypointMap({ name, description }) {
    const trimmedName = name?.trim();
    if (!trimmedName) return { error: new Error('Name the map first.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before creating a map.') };
    const row = { owner_id: user.id, name: trimmedName, description: description?.trim() || '' };
    const { data, error } = await supabase.from('waypoint_maps').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, map: { ...data, isOwner: true, waypointCount: 0, memberCount: 0 } };
  }

  async function deleteWaypointMap(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('waypoint_maps').delete().eq('id', id).eq('owner_id', user.id);
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  // profiles has an open "select using (true)" policy (it's how the Anglers directory works),
  // so joining against it here is safe even for a collaborator who can't otherwise see much
  // about the other members yet.
  async function listMapMembers(mapId) {
    if (!isSupabaseConfigured) return [];
    const { data: members, error } = await supabase.from('waypoint_map_members').select('*').eq('map_id', mapId).order('created_at', { ascending: true });
    if (error) { setNotice(error.message); return []; }
    if (!members?.length) return [];
    const { data: profiles } = await supabase.from('profiles').select('id, display_name, avatar_url').in('id', members.map((member) => member.user_id));
    return members.map((member) => ({ ...member, profile: (profiles || []).find((profile) => profile.id === member.user_id) || null }));
  }

  async function inviteToWaypointMap(mapId, mapName, userId) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before inviting anyone.') };
    const row = { map_id: mapId, map_name: mapName, user_id: userId, invited_by: user.id, status: 'pending' };
    const { data, error } = await supabase.from('waypoint_map_members').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    // Never .select()ed: only the recipient can read a notification.
    supabase.from('notifications').insert({ recipient_id: userId, actor_id: user.id, actor_name: myName(), type: 'map_invite', target_type: 'waypoint_map', target_id: mapId, preview: (mapName || '').slice(0, 280) }).then(() => {});
    return { error: null, member: data };
  }

  async function removeMapMember(memberId) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('waypoint_map_members').delete().eq('id', memberId);
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  // Declining an invite just removes the row (it's the invitee's own row, per RLS) rather
  // than tracking a third status — there's nothing useful to keep once it's turned down.
  async function respondToWaypointInvite(memberId, accept) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    if (!accept) {
      const { error } = await supabase.from('waypoint_map_members').delete().eq('id', memberId).eq('user_id', user.id);
      if (error) setNotice(error.message);
      return { error: error || null };
    }
    const { data, error } = await supabase.from('waypoint_map_members').update({ status: 'accepted' }).eq('id', memberId).eq('user_id', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, member: data };
  }

  async function listMyWaypointInvites() {
    if (!isSupabaseConfigured || !user) return [];
    const { data: invites, error } = await supabase.from('waypoint_map_members').select('*').eq('user_id', user.id).eq('status', 'pending').order('created_at', { ascending: false });
    if (error) { setNotice(error.message); return []; }
    if (!invites?.length) return [];
    const { data: profiles } = await supabase.from('profiles').select('id, display_name').in('id', invites.map((invite) => invite.invited_by));
    return invites.map((invite) => ({ ...invite, inviterName: (profiles || []).find((profile) => profile.id === invite.invited_by)?.display_name || 'Someone' }));
  }

  async function listWaypoints(mapId) {
    if (!isSupabaseConfigured) return [];
    const { data, error } = await supabase.from('waypoints').select('*').eq('map_id', mapId).order('created_at', { ascending: true });
    if (error) { setNotice(error.message); return []; }
    return data || [];
  }

  async function addWaypoint({ mapId, name, lat, lng, notes }) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before adding a waypoint.') };
    const authorName = profile.display_name || user.email?.split('@')[0] || 'Angler';
    const row = { map_id: mapId, created_by: user.id, created_by_name: authorName, name: (name?.trim() || 'Waypoint').slice(0, 200), lat, lng, notes: (notes?.trim() || '').slice(0, 4000), source: 'manual' };
    const { data, error } = await supabase.from('waypoints').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, waypoint: data };
  }

  // points come pre-parsed from parseGpx/parseKml (name/lat/lng/notes) — one bulk insert
  // rather than one round trip per pin, since a chartplotter export can easily hold a few
  // hundred.
  async function importWaypoints({ mapId, points, source = 'gpx' }) {
    if (!points?.length) return { error: new Error('No waypoints to import.') };
    if (source !== 'gpx' && source !== 'kml') return { error: new Error('Unknown import source.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before importing waypoints.') };
    const authorName = profile.display_name || user.email?.split('@')[0] || 'Angler';
    // A chartplotter's export can carry a paragraph per pin; the database holds a name to 200
    // characters and notes to 4,000, and one over-long pin would refuse the whole file.
    const rows = points.map((point) => ({ map_id: mapId, created_by: user.id, created_by_name: authorName, name: String(point.name || 'Waypoint').slice(0, 200), lat: point.lat, lng: point.lng, notes: String(point.notes || '').slice(0, 4000), source }));
    const { data, error } = await supabase.from('waypoints').insert(rows).select();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, waypoints: data || [] };
  }

  async function deleteWaypoint(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('waypoints').delete().eq('id', id);
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  // River gauges (migration 0048): the club's shared list of USGS stream gauges. Only the
  // list is kept here — which gauges, and what to call them. The readings are asked of USGS
  // by the page each time (utils/riverGauges.js). Any member adds one; whoever added it, or
  // the admin, removes it; nobody edits one (the database has no update to give).
  async function listRiverGauges() {
    if (!isSupabaseConfigured || !user) return [];
    const { data, error } = await supabase.from('river_gauges').select('*').order('position', { ascending: true }).order('created_at', { ascending: true });
    if (error) { setNotice(error.message); return []; }
    return data || [];
  }

  async function addRiverGauge({ siteNo, river, place, state }) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before adding a gauge.') };
    const row = {
      site_no: String(siteNo || '').trim(), river: String(river || '').trim().slice(0, 80), place: String(place || '').trim().slice(0, 120),
      state: String(state || '').trim().toUpperCase(), added_by: user.id, added_by_name: profile.display_name || user.email?.split('@')[0] || 'Angler',
    };
    if (!/^\d{8,15}$/.test(row.site_no)) return { error: new Error('A USGS station number is 8 to 15 digits.') };
    if (!row.river) return { error: new Error('Give the gauge a river name.') };
    if (!/^[A-Z]{2}$/.test(row.state)) return { error: new Error('Pick the state the gauge is in.') };
    const { data, error } = await supabase.from('river_gauges').insert(row).select().maybeSingle();
    if (error) {
      const said = error.code === '23505' ? new Error('That gauge is already on the club\'s list.') : error;
      setNotice(said.message);
      return { error: said };
    }
    return { error: null, gauge: data };
  }

  async function removeRiverGauge(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { data, error } = await supabase.from('river_gauges').delete().eq('id', id).select('id');
    if (error) { setNotice(error.message); return { error }; }
    // The database quietly removes nothing for a gauge that is somebody else's.
    if (!data || data.length === 0) {
      const refused = new Error('Only whoever added a gauge, or the admin, can remove it.');
      setNotice(refused.message);
      return { error: refused };
    }
    return { error: null };
  }

  // Fishing places (migration 0051): the club's shared list of waters for the forecast page
  // (Water > Forecast). Only the list is kept here — which places, what to call them and what
  // kind of water each is. The forecast is asked of Open-Meteo by the page each time
  // (utils/fishingForecast.js). Any member adds one; whoever added it, or the admin, removes
  // it; nobody edits one (the database has no update to give).
  async function listFishingPlaces() {
    if (!isSupabaseConfigured || !user) return [];
    const { data, error } = await supabase.from('fishing_places').select('*').order('position', { ascending: true }).order('created_at', { ascending: true });
    if (error) { setNotice(error.message); return []; }
    // (A numeric column comes back as text: the page does arithmetic on these.)
    return (data || []).map((row) => ({ ...row, lat: Number(row.lat), lng: Number(row.lng) }));
  }

  // `gaugeSiteNo`: for a river, the station number of the gauge on it, if it is one on the
  // club's gauge list (migration 0054; the database refuses any other).
  async function addFishingPlace({ name, kind, lat, lng, gaugeSiteNo }) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before adding a place.') };
    const latitude = Number(lat);
    const longitude = Number(lng);
    const row = {
      name: String(name || '').trim().replace(/\s+/g, ' ').slice(0, 80), kind: String(kind || ''),
      // About a hundred metres: a forecast is for miles of water, and the whole club sees this list.
      lat: Math.round(latitude * 1000) / 1000, lng: Math.round(longitude * 1000) / 1000,
      added_by: user.id, added_by_name: profile.display_name || user.email?.split('@')[0] || 'Angler',
      ...(kind === 'river' && gaugeSiteNo ? { gauge_site_no: String(gaugeSiteNo) } : {}),
    };
    if (!row.name) return { error: new Error('Give the place a name.') };
    if (!FISHING_KINDS.has(row.kind)) return { error: new Error('Say what kind of water it is.') };
    if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '' || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      return { error: new Error('Put the pin on the map where the place is.') };
    }
    const { data, error } = await supabase.from('fishing_places').insert(row).select().maybeSingle();
    if (error) {
      const said = error.code === '23505' ? new Error('That place is already on the club\'s list.') : error;
      setNotice(said.message);
      return { error: said };
    }
    return { error: null, place: data ? { ...data, lat: Number(data.lat), lng: Number(data.lng) } : null };
  }

  // Pair a river place with a gauge on the club's list, or (null) take the pairing off. It is
  // the one thing about a place that can be changed, and only by whoever added the place or
  // the admin: for anyone else the database changes nothing, and this says so.
  async function setFishingPlaceGauge(id, siteNo) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { data, error } = await supabase.from('fishing_places').update({ gauge_site_no: siteNo ? String(siteNo) : null }).eq('id', id).select();
    if (error) {
      const said = error.code === '23503' ? new Error('That gauge isn\'t on the club\'s list any more.') : error.code === '23514' ? new Error('Only a river can be paired with a gauge.') : error;
      setNotice(said.message);
      return { error: said };
    }
    if (!data || data.length === 0) {
      const refused = new Error('Only whoever added a place, or the admin, can pair it with a gauge.');
      setNotice(refused.message);
      return { error: refused };
    }
    return { error: null, place: { ...data[0], lat: Number(data[0].lat), lng: Number(data[0].lng) } };
  }

  async function removeFishingPlace(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { data, error } = await supabase.from('fishing_places').delete().eq('id', id).select('id');
    if (error) { setNotice(error.message); return { error }; }
    // The database quietly removes nothing for a place that is somebody else's.
    if (!data || data.length === 0) {
      const refused = new Error('Only whoever added a place, or the admin, can remove it.');
      setNotice(refused.message);
      return { error: refused };
    }
    return { error: null };
  }

  // What the crew has caught since a day ('YYYY-MM-DD'), for the forecast page's "what the
  // crew has been catching": one entry a row of the four catch tables, { userId, species,
  // day, source } — the page folds them into fish (a fish logged to three boards is three
  // rows) and counts them. Only what every member can already see on those boards; a table
  // that can't be read costs its rows and nothing else.
  async function listCrewCatches(sinceDay) {
    if (!isSupabaseConfigured || !user || !/^\d{4}-\d{2}-\d{2}$/.test(String(sinceDay || ''))) return [];
    const read = (table) => supabase.from(table).select('user_id, species, caught_at').gte('caught_at', sinceDay).order('caught_at', { ascending: false }).limit(300);
    const answers = await Promise.all(CREW_CATCH_TABLES.map(([table]) => read(table)));
    const rows = [];
    answers.forEach(({ data, error }, index) => {
      if (error) return;
      for (const row of data || []) if (row.species && row.caught_at) rows.push({ userId: row.user_id, species: row.species, day: String(row.caught_at).slice(0, 10), source: CREW_CATCH_TABLES[index][1] });
    });
    return rows;
  }

  // Trips (migration 0028): the crew sees every trip and anyone can opt in; the creator edits
  // it and can remove people; expenses and payments are visible to people on the trip only.
  function myName() {
    return profile.display_name || user.email?.split('@')[0] || 'Angler';
  }

  // Validated here rather than trusted from the form: the accommodation link is rendered as
  // an <a href>, so anything but http(s) (a javascript: URL, say) is refused outright.
  function tripRowFrom(fields) {
    const name = fields.name?.trim();
    if (!name) return { error: new Error('Name the trip.') };
    if (!fields.startsOn || !fields.endsOn) return { error: new Error('Set both a start and end date.') };
    if (fields.endsOn < fields.startsOn) return { error: new Error('The end date has to be on or after the start date.') };
    if (fields.rsvpBy && fields.rsvpBy > fields.endsOn) return { error: new Error('The RSVP deadline has to be on or before the trip ends.') };
    const spots = String(fields.maxSpots ?? '').trim();
    if (spots && !/^[1-9]\d*$/.test(spots)) return { error: new Error('Spots has to be a whole number, or blank for no limit.') };
    let accommodationUrl = fields.accommodationUrl?.trim() || '';
    if (accommodationUrl && !/^[a-z][a-z0-9+.-]*:/i.test(accommodationUrl)) accommodationUrl = `https://${accommodationUrl}`;
    if (accommodationUrl && !/^https?:\/\/[^\s]+$/i.test(accommodationUrl)) return { error: new Error('The accommodation link has to be a web address.') };
    return {
      error: null,
      row: {
        name,
        location: fields.location?.trim() || '',
        state: fields.state || '',
        starts_on: fields.startsOn,
        ends_on: fields.endsOn,
        target_species: [...new Set((fields.targetSpecies || []).map((species) => canonicalSpecies(species, customSpecies)).filter(Boolean))],
        accommodation: fields.accommodation?.trim() || '',
        accommodation_url: accommodationUrl,
        notes: fields.notes?.trim() || '',
        max_spots: spots ? Number(spots) : null,
        rsvp_by: fields.rsvpBy || null,
      },
    };
  }

  async function listTrips() {
    if (!isSupabaseConfigured || !user) return [];
    const [{ data: trips, error }, { data: attendees }] = await Promise.all([
      supabase.from('trips').select('*').order('starts_on', { ascending: true }),
      supabase.from('trip_attendees').select('id, trip_id, user_id, created_at'),
    ]);
    if (error) { setNotice(error.message); return []; }
    return (trips || []).map((trip) => ({ ...trip, attendees: (attendees || []).filter((attendee) => attendee.trip_id === trip.id) }));
  }

  async function getTrip(id) {
    if (!isSupabaseConfigured || !user) return null;
    const { data } = await supabase.from('trips').select('*').eq('id', id).maybeSingle();
    return data || null;
  }

  async function createTrip(fields) {
    const parsed = tripRowFrom(fields);
    if (parsed.error) return { error: parsed.error };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before planning a trip.') };
    const { data: trip, error } = await supabase.from('trips').insert({ ...parsed.row, created_by: user.id, created_by_name: myName() }).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    // The creator is going on their own trip; if this fails the trip still exists and they can opt in.
    await supabase.from('trip_attendees').insert({ trip_id: trip.id, user_id: user.id, angler_name: myName() });
    return { error: null, trip };
  }

  async function updateTrip(id, fields) {
    const parsed = tripRowFrom(fields);
    if (parsed.error) return { error: parsed.error };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { data, error } = await supabase.from('trips').update(parsed.row).eq('id', id).eq('created_by', user.id).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, trip: data };
  }

  async function deleteTrip(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('trips').delete().eq('id', id).eq('created_by', user.id);
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  async function listTripAttendees(tripId) {
    if (!isSupabaseConfigured || !user) return [];
    const { data, error } = await supabase.from('trip_attendees').select('*').eq('trip_id', tripId).order('created_at', { ascending: true });
    if (error) { setNotice(error.message); return []; }
    return data || [];
  }

  // Trip notifications go to several people at once and are never read back: a notification
  // is only visible to its recipient, so an insert that returned the row would fail RLS.
  // Fire-and-forget, like notifyIfNeeded: a missed notification never undoes the action.
  async function notifyTrip({ recipientIds, type, tripId, preview }) {
    const rows = [...new Set(recipientIds || [])].filter((id) => id && id !== user.id).map((recipientId) => ({
      recipient_id: recipientId, actor_id: user.id, actor_name: myName(), type, target_type: 'trip', target_id: tripId, preview: (preview || '').slice(0, 280),
    }));
    if (rows.length) await supabase.from('notifications').insert(rows);
  }

  async function joinTrip(tripId, { creatorId, tripName } = {}) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before joining a trip.') };
    const { data, error } = await supabase.from('trip_attendees').insert({ trip_id: tripId, user_id: user.id, angler_name: myName() }).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    notifyTrip({ recipientIds: [creatorId], type: 'trip_join', tripId, preview: tripName });
    return { error: null, attendee: data };
  }

  async function leaveTrip(tripId) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('trip_attendees').delete().eq('trip_id', tripId).eq('user_id', user.id);
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  async function removeTripAttendee(attendeeId) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('trip_attendees').delete().eq('id', attendeeId);
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  async function listTripExpenses(tripId) {
    if (!isSupabaseConfigured || !user) return [];
    const { data, error } = await supabase.from('trip_expenses').select('*').eq('trip_id', tripId).order('created_at', { ascending: true });
    if (error) { setNotice(error.message); return []; }
    return data || [];
  }

  async function addTripExpense({ tripId, description, amountCents, notifyUserIds = [] }) {
    const trimmed = description?.trim();
    if (!trimmed) return { error: new Error('Say what the expense was for.') };
    if (!Number.isInteger(amountCents) || amountCents <= 0) return { error: new Error('Enter an amount like 85 or 85.50.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const row = { trip_id: tripId, paid_by: user.id, paid_by_name: myName(), description: trimmed, amount_cents: amountCents };
    const { data, error } = await supabase.from('trip_expenses').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    notifyTrip({ recipientIds: notifyUserIds, type: 'trip_expense', tripId, preview: `${trimmed} · $${(amountCents / 100).toFixed(2)}` });
    return { error: null, expense: data };
  }

  async function deleteTripExpense(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('trip_expenses').delete().eq('id', id);
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  async function listTripSettlements(tripId) {
    if (!isSupabaseConfigured || !user) return [];
    const { data, error } = await supabase.from('trip_settlements').select('*').eq('trip_id', tripId).order('created_at', { ascending: true });
    if (error) { setNotice(error.message); return []; }
    return data || [];
  }

  // "from" paid "to" back; either of them can record it.
  async function recordTripSettlement({ tripId, from, to, amountCents }) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const row = { trip_id: tripId, from_user: from.userId, from_name: from.name, to_user: to.userId, to_name: to.name, amount_cents: amountCents, created_by: user.id };
    const { data, error } = await supabase.from('trip_settlements').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, settlement: data };
  }

  async function deleteTripSettlement(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('trip_settlements').delete().eq('id', id);
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  async function listVenmoHandles(userIds) {
    if (!isSupabaseConfigured || !user || !userIds?.length) return {};
    const { data } = await supabase.from('profiles').select('id, venmo_handle').in('id', userIds);
    return Object.fromEntries((data || []).filter((row) => row.venmo_handle).map((row) => [row.id, row.venmo_handle]));
  }

  // Zelle / Apple Cash details (migration 0032): readable only by people on a trip with you.
  async function getMyPaymentContacts() {
    if (!isSupabaseConfigured || !user) return { zelle: '', apple_cash_phone: '' };
    const { data } = await supabase.from('payment_contacts').select('zelle, apple_cash_phone').eq('user_id', user.id).maybeSingle();
    return data || { zelle: '', apple_cash_phone: '' };
  }

  async function saveMyPaymentContacts({ zelle, appleCashPhone }) {
    const zelleResult = normalizeZelle(zelle);
    if (zelleResult.error) return { error: new Error(zelleResult.error) };
    const phoneResult = normalizeUsPhone(appleCashPhone);
    if (phoneResult.error) return { error: new Error(phoneResult.error) };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const row = { user_id: user.id, zelle: zelleResult.zelle, apple_cash_phone: phoneResult.phone, updated_at: new Date().toISOString() };
    const { error } = await supabase.from('payment_contacts').upsert(row);
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, contacts: { zelle: row.zelle, apple_cash_phone: row.apple_cash_phone } };
  }

  async function listPaymentContacts(userIds) {
    if (!isSupabaseConfigured || !user || !userIds?.length) return {};
    const { data } = await supabase.from('payment_contacts').select('user_id, zelle, apple_cash_phone').in('user_id', userIds);
    return Object.fromEntries((data || []).map((row) => [row.user_id, { zelle: row.zelle, appleCashPhone: row.apple_cash_phone }]));
  }

  async function listTripItems(tripId) {
    if (!isSupabaseConfigured || !user) return [];
    const { data, error } = await supabase.from('trip_items').select('*').eq('trip_id', tripId).order('created_at', { ascending: true });
    if (error) { setNotice(error.message); return []; }
    return data || [];
  }

  async function addTripItem({ tripId, name }) {
    const trimmed = name?.trim();
    if (!trimmed) return { error: new Error('Name the item.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { data, error } = await supabase.from('trip_items').insert({ trip_id: tripId, name: trimmed, created_by: user.id }).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    return { error: null, item: data };
  }

  // Claim it for yourself, or let go of one you claimed; RLS won't let you touch anyone else's claim.
  async function setTripItemClaim(itemId, claim) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const change = claim ? { claimed_by: user.id, claimed_by_name: myName() } : { claimed_by: null, claimed_by_name: '' };
    const { data, error } = await supabase.from('trip_items').update(change).eq('id', itemId).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    if (!data) return { error: new Error('Someone else already has that one.') };
    return { error: null, item: data };
  }

  async function deleteTripItem(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { error } = await supabase.from('trip_items').delete().eq('id', id);
    if (error) setNotice(error.message);
    return { error: error || null };
  }

  async function listTripCatches(tripId) {
    if (!isSupabaseConfigured || !user) return [];
    const { data, error } = await supabase.from('trip_catches').select('*').eq('trip_id', tripId).order('created_at', { ascending: true });
    if (error) { setNotice(error.message); return []; }
    return withSpotsAndWeather('trip_catch', data || []);
  }

  async function logTripCatch({ tripId, species: typedSpecies, lengthIn, caughtAt, file: rawFile, spot, weather, fishId }) {
    const species = canonicalSpecies(typedSpecies, customSpecies);
    if (!species) return { error: new Error('Name the species you caught.') };
    const length = String(lengthIn ?? '').trim();
    if (length && !(Number(length) > 0)) return { error: new Error('Length has to be a number of inches, or blank.') };
    if (rawFile && !rawFile.type.startsWith('image/')) return { error: new Error('Choose an image file.') };
    const { file, error: photoError } = await preparePhoto(rawFile);
    if (photoError) return { error: photoError };
    if (file && file.size > 5 * 1024 * 1024) return { error: new Error('Catch photos must be smaller than 5 MB.') };
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in before logging a catch.') };

    let photoUrl = '';
    if (file) {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const slug = species.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const path = `${user.id}/${slug}-${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from('trip-catches').upload(path, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
      if (uploadError) return uploadRefused(uploadError);
      const { data } = supabase.storage.from('trip-catches').getPublicUrl(path);
      photoUrl = `${data.publicUrl}?v=${Date.now()}`;
    }

    const row = { trip_id: tripId, user_id: user.id, angler_name: myName(), species: species.trim(), length_in: length ? Number(length) : null, caught_at: caughtAt || null, photo_url: photoUrl, ...(fishId ? { fish_id: fishId } : {}) };
    const { data, error } = await supabase.from('trip_catches').insert(row).select().maybeSingle();
    if (error) { setNotice(error.message); return { error }; }
    registerSpecies(species.trim());
    const { saved, kept } = await saveSpotAndWeather('trip_catch', data?.id, { spot, weather, hasPhoto: Boolean(file) });
    return { error: null, tripCatch: withSavedWeather(withSavedSpot(data, saved), kept), ...spotOutcome(saved), ...weatherOutcome(kept) };
  }

  async function deleteTripCatch(id) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in first.') };
    const { data: removed, error } = await supabase.from('trip_catches').delete().eq('id', id).select('user_id, photo_url');
    if (error) setNotice(error.message);
    else removePhotosOf(removed);
    return { error: error || null };
  }

  // --- One fish, the places it counts -----------------------------------------------------------
  // A fish logged once can sit on up to four boards, a row on each, tied by the `fish_id` the
  // Log a catch form gave them (migration 0053). `listFishPlaces` finds the caller's own rows
  // for one fish, so that deleting it from one place can offer the rest (components/
  // FishRemoval.js); `removeFishPlace` takes one of them off, by the deleter its board already
  // has. The id is whatever a browser wrote, so it is only ever read beside user_id.
  async function listFishPlaces(fishId) {
    if (!isSupabaseConfigured || !user || !fishId) return [];
    const mine = (table, columns) => supabase.from(table).select(columns).eq('fish_id', fishId).eq('user_id', user.id);
    const [board, bests, entries, tripRows] = await Promise.all([
      mine('fish_year_catches', 'id, year'), mine('personal_bests', 'id'),
      mine('tournament_entries', 'id, tournament_id'), mine('trip_catches', 'id, trip_id'),
    ]);
    const named = async (table, ids) => {
      if (!ids.length) return {};
      const { data } = await supabase.from(table).select('id, name').in('id', [...new Set(ids)]);
      return Object.fromEntries((data || []).map((row) => [row.id, row.name]));
    };
    const [tournamentNames, tripNames] = await Promise.all([
      named('tournaments', (entries.data || []).map((row) => row.tournament_id)),
      named('trips', (tripRows.data || []).map((row) => row.trip_id)),
    ]);
    return [
      ...(board.data || []).map((row) => ({ kind: 'fishYear', id: row.id, label: `Fish Year ${row.year}` })),
      ...(bests.data || []).map((row) => ({ kind: 'personalBest', id: row.id, label: 'Personal bests' })),
      ...(entries.data || []).map((row) => ({ kind: 'tournament', id: row.id, label: tournamentNames[row.tournament_id] || 'A tournament' })),
      ...(tripRows.data || []).map((row) => ({ kind: 'trip', id: row.id, label: tripNames[row.trip_id] || 'A trip' })),
    ];
  }

  function removeFishPlace(place) {
    if (place?.kind === 'fishYear') return deleteFishYearCatch(place.id);
    if (place?.kind === 'personalBest') return deletePersonalBest(place.id);
    if (place?.kind === 'tournament') return deleteTournamentEntry(place.id);
    if (place?.kind === 'trip') return deleteTripCatch(place.id);
    return Promise.resolve({ error: new Error('That isn\'t a place a catch is kept.') });
  }

  // --- Year of Fish (src/YearOfFish.js; what it says is utils/yearReview.js) -----------------
  // Everything a member's year in review is worked out from, read in two rounds: their own
  // rows and the club's lists, then what hangs off those — the boards of the tournaments they
  // entered, who was on the trips, the likes and comments on what they posted. It is all
  // something the member can already see, so there is no table, function or grant behind it,
  // and nothing is written: not even the game profile a first visit to the game would make.
  // The year is the viewer's own (midnight to midnight where they are) for rows that carry
  // only an instant; a catch with its date goes by the date.
  async function getYearReview(year) {
    if (!isSupabaseConfigured || !user) return { error: new Error('Sign in to see your year.') };
    const me = user.id;
    const first = `${year}-01-01`;
    const last = `${year}-12-31`;
    const from = new Date(year, 0, 1).toISOString();
    const until = new Date(year + 1, 0, 1).toISOString();
    const inYear = (query) => query.gte('created_at', from).lt('created_at', until);
    const howMany = (table, column) => inYear(supabase.from(table).select(column, { count: 'exact', head: true }).eq(column, me));
    const [profilesRes, boardRes, bestsRes, tournamentsRes, myEntriesRes, tripsRes, tripCatchesRes, waypointsRes, gameCountRes, gameNotableRes, gameProfileRes, ...givenRes] = await Promise.all([
      supabase.from('profiles').select('id, display_name, avatar_url'),
      supabase.from('fish_year_catches').select('id, user_id, year, month, species, caught_at, photo_url, created_at').eq('year', year),
      supabase.from('personal_bests').select('*').eq('user_id', me),
      supabase.from('tournaments').select('id, name, unit, starts_on, ends_on').lte('starts_on', last).gte('ends_on', first),
      supabase.from('tournament_entries').select('id, tournament_id').eq('user_id', me),
      supabase.from('trips').select('id, name, location, starts_on, ends_on, max_spots').lte('starts_on', last).gte('ends_on', first),
      supabase.from('trip_catches').select('*').eq('user_id', me),
      howMany('waypoints', 'created_by'),
      // The game's log can run to thousands of rows a year: it is counted where it is, and
      // only the catches worth naming are fetched.
      howMany('game_catches', 'user_id'),
      inYear(supabase.from('game_catches').select('id, species, rarity, size_in, created_at').eq('user_id', me).in('rarity', ['legendary', 'epic'])).order('size_in', { ascending: false }).limit(200),
      supabase.from('game_profiles').select('derby_wins').eq('user_id', me).maybeSingle(),
      ...Object.values(LIKE_TABLES).map((table) => howMany(table, 'user_id')),
    ]);
    // Without the catches there is no year to tell; anything else missing only costs its slide.
    const failed = [boardRes, bestsRes, tournamentsRes, tripsRes, tripCatchesRes].find((result) => result.error);
    if (failed) return { error: failed.error };

    const tournaments = tournamentsRes.data || [];
    const entered = [...new Set((myEntriesRes.data || []).map((row) => row.tournament_id))].filter((id) => tournaments.some((tournament) => tournament.id === id));
    const trips = tripsRes.data || [];
    const mine = {
      fish_year_catch: (boardRes.data || []).filter((row) => row.user_id === me).map((row) => row.id),
      personal_best: (bestsRes.data || []).map((row) => row.id),
      tournament_entry: (myEntriesRes.data || []).filter((row) => entered.includes(row.tournament_id)).map((row) => row.id),
    };
    // An address only holds so many ids: a long list is asked for a piece at a time.
    const among = async (table, columns, column, ids) => {
      const pieces = [];
      for (let start = 0; start < ids.length; start += 80) pieces.push(supabase.from(table).select(columns).in(column, ids.slice(start, start + 80)));
      return (await Promise.all(pieces)).flatMap((result) => result.data || []);
    };
    const reactions = (tables) => Promise.all(Object.keys(LIKE_TABLES).map(async (kind) => (await among(tables[kind], `${LIKE_COLUMNS[kind]}, user_id, created_at`, LIKE_COLUMNS[kind], mine[kind]))
      .map((row) => ({ kind, targetId: row[LIKE_COLUMNS[kind]], userId: row.user_id, createdAt: row.created_at })))).then((lists) => lists.flat());
    const [tournamentEntries, tripAttendees, likesReceived, commentsReceived] = await Promise.all([
      among('tournament_entries', '*', 'tournament_id', entered),
      among('trip_attendees', 'id, trip_id, user_id, angler_name, created_at', 'trip_id', trips.map((trip) => trip.id)),
      reactions(LIKE_TABLES),
      reactions(COMMENT_TABLES),
    ]);

    return {
      error: null,
      data: {
        profiles: profilesRes.data || [],
        fishYearCatches: boardRes.data || [],
        personalBests: bestsRes.data || [],
        tournaments, tournamentEntries, trips, tripAttendees,
        tripCatches: tripCatchesRes.data || [],
        likesReceived, commentsReceived,
        likesGiven: givenRes.reduce((sum, result) => sum + (Number(result.count) || 0), 0),
        waypoints: Number(waypointsRes.count) || 0,
        game: { total: Number(gameCountRes.count) || 0, notable: gameNotableRes.data || [], derbyWins: gameProfileRes.data?.derby_wins || [] },
      },
    };
  }

  // Merges the crew's three kinds of posts into one reverse-chronological feed for the Home
  // page. personal_bests doesn't snapshot an angler_name/avatar the way the other two do, so
  // it's joined against profiles here; tournament_entries needs its parent tournament's name
  // and unit to read as more than a bare number.
  async function listRecentActivity(limit = 30) {
    if (!isSupabaseConfigured) return [];
    const [catchesRes, bestsRes, entriesRes, profilesRes, tournamentsRes, gameRes] = await Promise.all([
      supabase.from('fish_year_catches').select('*').order('created_at', { ascending: false }).limit(limit),
      supabase.from('personal_bests').select('*').order('created_at', { ascending: false }).limit(limit),
      supabase.from('tournament_entries').select('*').order('created_at', { ascending: false }).limit(limit),
      supabase.from('profiles').select('id, display_name, avatar_url'),
      supabase.from('tournaments').select('id, name, unit'),
      supabase.from('game_catches').select('*').eq('rarity', 'legendary').order('created_at', { ascending: false }).limit(limit),
    ]);
    const profileById = new Map((profilesRes.data || []).map((row) => [row.id, row]));
    const tournamentById = new Map((tournamentsRes.data || []).map((row) => [row.id, row]));

    const catches = (catchesRes.data || []).map((row) => ({
      kind: 'fish_year_catch', id: row.id, userId: row.user_id, anglerName: row.angler_name, avatarUrl: row.angler_avatar_url,
      species: row.species, photoUrl: row.photo_url, caughtAt: row.caught_at, createdAt: row.created_at,
      month: row.month, href: `/fish-year?catch=${row.id}`,
    }));
    const bests = (bestsRes.data || []).map((row) => {
      const profile = profileById.get(row.user_id);
      return {
        kind: 'personal_best', id: row.id, userId: row.user_id, anglerName: profile?.display_name || 'Angler', avatarUrl: profile?.avatar_url || '',
        species: row.species, photoUrl: row.photo_url, caughtAt: row.caught_at, createdAt: row.created_at,
        sizeLabel: row.size_label, href: `/anglers?best=${row.id}`,
      };
    });
    const entries = (entriesRes.data || []).map((row) => {
      const tournament = tournamentById.get(row.tournament_id);
      return {
        kind: 'tournament_entry', id: row.id, userId: row.user_id, anglerName: row.angler_name, avatarUrl: row.angler_avatar_url,
        species: row.species, photoUrl: row.photo_url, caughtAt: row.caught_at, createdAt: row.created_at,
        size: row.size, unit: tournament?.unit || 'in', tournamentName: tournament?.name || 'a tournament',
        href: `/tournaments/${row.tournament_id}?entry=${row.id}`,
      };
    });

    // Only legendary game catches make the feed — a club-wide "did you see that?" moment,
    // not every bluegill from the minigame.
    const gameCatches = (gameRes?.data || []).map((row) => gameCatchActivity(row, profileById.get(row.user_id)));

    return [...catches, ...bests, ...entries, ...gameCatches]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, limit);
  }

  function gameCatchActivity(row, profileRow) {
    return {
      kind: 'game_catch', id: row.id, userId: row.user_id, anglerName: row.angler_name, avatarUrl: profileRow?.avatar_url || '',
      species: speciesLabel(row.species), photoUrl: '', caughtAt: row.created_at, createdAt: row.created_at,
      sizeLabel: row.size_in ? sizeLabel(row.size_in) : row.size_label, rarity: row.rarity, href: '/fishing-game',
    };
  }

  // Gives Home's activity feed a "someone just posted" feel via Supabase Realtime instead
  // of only refreshing on the next page load. Builds each pushed item into the exact same
  // shape listRecentActivity returns, so ActivityFeed doesn't need to know the difference.
  // fish_year_catches and tournament_entries snapshot the poster's name/avatar on the row
  // itself, same as listRecentActivity relies on; personal_bests doesn't, so that one needs
  // a follow-up profile lookup, and tournament_entries needs its parent tournament's name/
  // unit the same way listRecentActivity's own query joins it in.
  //
  // The channel is a members-only one (utils/liveChannels.js, migration 0045); which rows it
  // is sent is still each table's own row-level security, as before.
  function subscribeToActivity(onInsert) {
    if (!isSupabaseConfigured || !user) return () => {};
    const live = openLiveChannel(supabase, ACTIVITY_TOPIC, { bind: (channel) => channel
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'fish_year_catches' }, ({ new: row }) => {
        onInsert({
          kind: 'fish_year_catch', id: row.id, userId: row.user_id, anglerName: row.angler_name, avatarUrl: row.angler_avatar_url,
          species: row.species, photoUrl: row.photo_url, caughtAt: row.caught_at, createdAt: row.created_at,
          month: row.month, href: `/fish-year?catch=${row.id}`,
        });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'personal_bests' }, async ({ new: row }) => {
        const { data: profileRow } = await supabase.from('profiles').select('display_name, avatar_url').eq('id', row.user_id).maybeSingle();
        onInsert({
          kind: 'personal_best', id: row.id, userId: row.user_id, anglerName: profileRow?.display_name || 'Angler', avatarUrl: profileRow?.avatar_url || '',
          species: row.species, photoUrl: row.photo_url, caughtAt: row.caught_at, createdAt: row.created_at,
          sizeLabel: row.size_label, href: `/anglers?best=${row.id}`,
        });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'game_catches' }, async ({ new: row }) => {
        if (row.rarity !== 'legendary') return;
        const { data: profileRow } = await supabase.from('profiles').select('display_name, avatar_url').eq('id', row.user_id).maybeSingle();
        onInsert(gameCatchActivity(row, profileRow));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tournament_entries' }, async ({ new: row }) => {
        const tournament = await getTournament(row.tournament_id);
        onInsert({
          kind: 'tournament_entry', id: row.id, userId: row.user_id, anglerName: row.angler_name, avatarUrl: row.angler_avatar_url,
          species: row.species, photoUrl: row.photo_url, caughtAt: row.caught_at, createdAt: row.created_at,
          size: row.size, unit: tournament?.unit || 'in', tournamentName: tournament?.name || 'a tournament',
          href: `/tournaments/${row.tournament_id}?entry=${row.id}`,
        });
      }) });
    return () => live.leave();
  }

  // Cast & Catch presence: everyone with the game open shares one Realtime presence channel,
  // keyed by user id, carrying where they are and what they're doing. Nothing is stored —
  // Presence is in-memory on the Realtime server and vanishes when the tab closes — so this is
  // the one piece of the game that is deliberately not a table. onSync gets everyone but you.
  //
  // The channel is a members-only one (utils/liveChannels.js, migration 0045) — but a project
  // goes on accepting open channels until its owner turns them off, and an open channel can
  // be joined by anybody holding the site's public key, to watch or to announce themselves
  // under any key. So nothing personal travels on it — no name, no photo — only an account id
  // and what that angler is doing. Names and photos are looked up in profiles, which only
  // members can read, and an id that isn't a member's is not shown: a stranger listening
  // learns nothing, and can't put a made-up name on anyone's dock.
  function joinDock(initial, onSync) {
    if (!isSupabaseConfigured || !user) return { update: () => {}, leave: () => {} };
    let live = null;
    const impersonal = ({ name, avatarUrl, ...rest } = {}) => rest;
    let latest = impersonal(initial);
    let left = false;
    let roster = null;
    let rosterAsked = 0;
    const loadRoster = () => {
      rosterAsked += 1;
      return supabase.from('profiles').select('id, display_name, avatar_url').then(({ data }) => {
        if (left || !Array.isArray(data)) return;
        roster = new Map(data.map((row) => [row.id, row]));
        sync();
      });
    };
    function sync() {
      const channel = live?.channel();
      if (!channel) return;
      const state = channel.presenceState() || {};
      const present = Object.entries(state).filter(([key]) => key !== user.id);
      // Someone the roster doesn't know yet (they joined the club after it was read): ask
      // again, but only a few times, so an id that is nobody's can't keep it re-reading.
      if (roster && rosterAsked < 4 && present.some(([key]) => !roster.has(key))) loadRoster();
      const others = present
        .filter(([key]) => roster?.has(key))
        .map(([key, metas]) => ({
          ...impersonal(metas[metas.length - 1]),
          userId: key,
          name: roster.get(key).display_name || 'Angler',
          avatarUrl: roster.get(key).avatar_url || '',
        }));
      onSync(others);
    }
    // An announcement that can't be made (the socket dropped a moment ago) is not an error
    // anyone can act on: the next join announces again.
    const announce = (channel) => { try { Promise.resolve(channel.track({ ...latest, at: Date.now() })).catch(() => {}); } catch (problem) { /* the same */ } };
    loadRoster();
    live = openLiveChannel(supabase, DOCK_TOPIC, {
      config: { presence: { key: user.id } },
      bind: (channel) => channel.on('presence', { event: 'sync' }, sync),
      // Fires again after a reconnect, so what we're doing is re-announced then too.
      onJoined: announce,
    });
    return {
      // Until the channel has been joined the handle just holds the latest payload (the
      // client throws on anything sent before the join has gone out); the join announces it.
      update: (payload) => { latest = impersonal(payload); const channel = live.channel(); if (channel && live.joined()) announce(channel); },
      leave: () => { left = true; live.leave(); },
    };
  }

  // Where the live channels stand, for the admin (utils/liveChannels.js): can a member join a
  // members-only channel from this device, and does the project still take open ones. The
  // verdict is 'closed', 'open', 'not-ready', 'broken' or 'unknown'; `fresh: false` settles
  // for an answer this device got in the last day, which is what Home's reminder asks for.
  async function checkLiveChannels({ fresh = true } = {}) {
    if (!isSupabaseConfigured || !user) return { verdict: 'unknown', membersOnly: null, open: null };
    // Reaching for storage can itself throw where it is switched off; then nothing is kept.
    const storage = () => { try { return window.localStorage; } catch (problem) { return null; } };
    if (!fresh) {
      const recalled = recallLiveVerdict(storage());
      if (recalled) return { verdict: recalled, membersOnly: null, open: null };
    }
    const result = await testLiveChannels(supabase);
    const verdict = liveChannelVerdict(result);
    rememberLiveVerdict(storage(), verdict);
    return { verdict, ...result };
  }

  const shouldShowTour = Boolean(user) && isMember && !loading && !passwordRecovery && !profile.tour_completed_at && !tourSeenLocally();

  return <AuthContext.Provider value={{
    user, profile, personalBests, customSpecies, loading, notice, setNotice,
    membershipStatus: membership.status, isMember, isAdmin: membership.isAdmin, refreshMembership,
    listClubAccounts, setClubMembership, listStoredPhotos, cleanStoredPhoto,
    photoLinks, getPhotoPrivacy, setPhotoPrivacy, testPhotoLink, checkLiveChannels, getBackupStatus, saveBackupKey,
    shouldShowTour, completeTour,
    signIn, signUp, signOut, updateProfile, uploadAvatar, getClubStats,
    passwordRecovery, passwordWarning, requestPasswordReset, setRecoveredPassword, changePassword, signOutEverywhere,
    passkeysOn, canUsePasskeys, checkPasskeys, signInWithPasskey, listPasskeys, addPasskey, renamePasskey, removePasskey,
    uploadPersonalBest, deletePersonalBest, listAnglers,
    listComments, addComment, deleteComment,
    listFishYearCatches, logFishYearCatch, deleteFishYearCatch,
    listFishYearComments, addFishYearComment, deleteFishYearComment,
    listTournaments, getTournament, createTournament, deleteTournament,
    listTournamentEntries, getTournamentEntry, submitTournamentEntry, deleteTournamentEntry,
    listTournamentEntryComments, addTournamentEntryComment, deleteTournamentEntryComment,
    subscribeToActivity,
    listRecentActivity, getYearReview,
    listLikes, likeTarget, unlikeTarget,
    listNotifications, markNotificationRead, markAllNotificationsRead,
    submitBugReport, listBugReports,
    listFishingLicenses, uploadFishingLicense, updateFishingLicense, deleteFishingLicense,
    listMyWaypointMaps, getWaypointMap, createWaypointMap, deleteWaypointMap,
    listMapMembers, inviteToWaypointMap, removeMapMember, respondToWaypointInvite, listMyWaypointInvites,
    listWaypoints, addWaypoint, importWaypoints, deleteWaypoint,
    listRiverGauges, addRiverGauge, removeRiverGauge,
    listFishingPlaces, addFishingPlace, setFishingPlaceGauge, removeFishingPlace, listCrewCatches,
    listTrips, getTrip, createTrip, updateTrip, deleteTrip,
    listTripAttendees, joinTrip, leaveTrip, removeTripAttendee,
    listTripExpenses, addTripExpense, deleteTripExpense,
    listTripSettlements, recordTripSettlement, deleteTripSettlement,
    listVenmoHandles, listTripItems, addTripItem, setTripItemClaim, deleteTripItem,
    getMyPaymentContacts, saveMyPaymentContacts, listPaymentContacts,
    listTripCatches, logTripCatch, deleteTripCatch, listFishPlaces, removeFishPlace,
    setCatchSpotPrivate, removeCatchSpot,
    getGameProfile, listMyTrophies, logGameCatch, logJunk, purchaseUpgrade, rebuildTrack, joinCharterClub, claimWeeklyBounty, listClubRecords, charterBoat, purchaseLure, purchaseFlyRod, purchaseApparel, saveLook,
    claimQuestReward, listDerbyLeaders, listFishYearBounties, claimFishYearBounties, joinDock, claimDerbyWin,
    isSupabaseConfigured,
  }}>{children}</AuthContext.Provider>;
}

export function useAuth() { return useContext(AuthContext); }
