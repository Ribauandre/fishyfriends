import React, { useEffect, useRef, useState } from 'react';
import FishIllustration, { preloadPixelFish, pixelFishSize } from './components/FishIllustration';
import GameScene from './components/game/GameScene';
import Photo from './components/Photo';
import GameOverlay from './components/game/GameOverlay';
import PointsCounter from './components/game/PointsCounter';
import NpcDialogue from './components/game/NpcDialogue';
import AnglerPreview from './components/game/AnglerPreview';
import PetPreview from './components/game/PetPreview';
import BiomeMap from './components/game/BiomeMap';
import { TRAVEL_MS } from './components/game/TravelTransition';
import { GEAR_ICONS, LURE_ICONS, TACKLE_BOX, HUD_ICONS, DOCK_ICONS, DERBY_FLAG, GOLDEN_PENNANT, FLY_ROD_ICON, GAME_LOGO_PIXEL, GAME_LOGO_SIZE, UI_GLYPHS, vehicleFor } from './utils/gameProps';
import shopBackdrop from './assets/scenes/shop.webp';
import outfitterBackdrop from './assets/scenes/outfitter.webp';
import trophyWallBackdrop from './assets/scenes/trophywall.webp';
import speciesIcon from './utils/speciesOptions';
import { shopkeeperLine, captainLine, outfitterLine } from './utils/gameDialogue';
import { SKIN_TONES, HAIR_COLORS, SLOTS, SLOT_LABELS, itemsFor, isOwned, normalizeLook } from './utils/anglerLook';
import DecorPreview from './components/game/DecorPreview';
import { useAuth } from './context/AuthContext';
import { rollSpecies, difficultyFor, speciesLabel, pointsFor, rollSize, sizeLabel, RARITY_INFO, rarityOf, NOCTURNAL, isNewRecord, SEASONS, inSeason, rollJunk, isJunk, JUNK_ROSTER, sizeGrade, gradeCounts, GRADE_LABELS } from './utils/gameSpecies';
import { UPGRADE_TRACKS, MAX_UPGRADE_LEVEL, MAX_REBUILDS, upgradeCost, rebuildCost, effectiveLevel, CHARTER_CLUB_COST, hookWindowBonusMs, tensionMaxFor, fishSpeedMultiplier, drainMultiplier, zonePullFor } from './utils/gameUpgrades';
import { BIOMES, BIOME_LIST, biomeUnlocked, charterFare, isRegular } from './utils/gameBiomes';
import { LURES, FLY_ROD, lureOwned, luresFor, isFly, hasFlyRod, hatchMatch, lureAllowedOn, QUALITY_BAIT_LEVELS, qualityPointsMultiplier } from './utils/gameLures';
import { INITIAL_REEL_STATE, stepReel } from './utils/reelPhysics';
import {
  INITIAL_JERK_STATE, INITIAL_CRANK_STATE, JERK_TIME_LIMIT_MS, CRANK_TICK_MS,
  jerkMarker, twitchJerk, decayJerk, jerkQuality, stepCrank, crankQuality,
  DRIFT_TICK_MS, castAccuracy, startDrift, stepDrift, mendLine, driftSpooked, driftDone, driftQuality,
} from './utils/lurePhysics';
import { periodFor, seasonFor, SEASON_LABELS, msUntilNextPeriod, PERIOD_LABELS } from './utils/gameClock';
import { unlockAudio, sfx, setAmbience, isMuted, toggleMuted, stopAllAudio } from './utils/gameAudio';
import { derbyFor, isChampion, dateOfWeekKey, PENNANT_PRIZE } from './utils/gameDerby';
import { weeklyFor, weeklyGoalLabel, bountyStatus, claimableWeekly, recordFraction } from './utils/gameWeekly';
import { questsFor, questProgressLabel, questGoalLabel, questRewardLabel, questState, claimableQuests, advanceQuests, QUEST_BY_KEY } from './utils/gameQuests';

const CAST_SWEET_SPOT = [40, 60];
const REEL_TICK_MS = 80;
const JERK_TICK_MS = 50;
const REEL_SOUND_MS = 110;
// How long the landed fish ignores the stage after it goes up, so the release of the hold that
// landed it doesn't dismiss it.
const RESULT_ARM_MS = 700;
// How long the logo stays on the stage after the dock is up.
const SPLASH_MS = 1800;
const DEFAULT_GAME_PROFILE = { tackle_points: 0, rod_level: 1, line_level: 1, reel_level: 1, bait_level: 1, owned_lures: [], records: {}, quests: {}, bounties_claimed: [], derby_wins: [], look: {}, wardrobe: [], rebuilds: {}, charter_member: false, tags: [], junk_found: [], weekly: {}, bounty_stamps: 0 };
// One landed fish in twenty-five carries another member's tag (AuthContext.logGameCatch).
const TAG_CHANCE = 0.04;
// How far each room's painting is dimmed under its overlay (GameOverlay's scrim, top to bottom):
// Sal's shop is a bright room; Marina's and the trophy wall (behind the almanac too) are dark ones
// and would vanish under the same scrim.
const DARK_ROOM_SCRIM = [0.15, 0.45];

// A fish in the chrome — the almanac, the trophy case and its shelves, the club records, the
// derby board — is the in-game pixel variant, drawn one file pixel to one CSS pixel (its native
// size, set here so the box has its shape before the art arrives), never scaled below that.
function PixelFish({ species, className = '' }) {
  const size = pixelFishSize(species);
  return <FishIllustration species={species} variant="pixel" className={`chrome-fish ${className}`} style={size ? { width: `${size.w}px`, height: `${size.h}px` } : undefined} />;
}

// A board's state as a class: done and settled (turned in, or a quest that pays in a new ground
// rather than points) is `is-done`, the mint ring; done and waiting to be turned in is
// `is-claimable`, the gold ring — they used to wear the same mint ring, so a bounty you had already
// cashed looked like one still owed.
function questClass(quest, state) {
  if (!state?.done) return '';
  return state.claimed || !quest?.reward?.points ? 'is-done' : 'is-claimable';
}

// The whole game lives in one frame: the scene is the viewport, the HUD sits on it as signage,
// and the dock below it holds whatever the current phase needs. The map, the tackle shop, the
// almanac and the trophy case open as overlays inside the frame rather than as cards further
// down the page, so the loop is dock -> cast -> bite -> reel -> result -> dock without ever
// leaving the screen. `clock` is injectable so the harness and tests can pick the hour.
export default function FishingGame({ clock = () => new Date() }) {
  const {
    profile, personalBests = [], getGameProfile, listMyTrophies, logGameCatch, logJunk, purchaseUpgrade, rebuildTrack, joinCharterClub, claimWeeklyBounty, listClubRecords, charterBoat, purchaseLure, purchaseFlyRod,
    claimQuestReward, listDerbyLeaders, listFishYearBounties, claimFishYearBounties, joinDock, claimDerbyWin, purchaseApparel, saveLook,
  } = useAuth();
  const [shopEvent, setShopEvent] = useState(null);
  const [gameProfile, setGameProfile] = useState(DEFAULT_GAME_PROFILE);
  // One card per species on the trophy wall: the biggest landed, per game_profiles.records.
  const [trophies, setTrophies] = useState([]);
  const [clubRecords, setClubRecords] = useState(null);
  const [loading, setLoading] = useState(true);
  // The logo holds on the stage for a beat after the dock loads (the load itself is often too
  // quick to read), then slides off; it never takes a tap.
  const [splash, setSplash] = useState(true);
  useEffect(() => {
    if (loading) return undefined;
    const timer = setTimeout(() => setSplash(false), SPLASH_MS);
    return () => clearTimeout(timer);
  }, [loading]);
  // The pixel fish load as a chunk of their own; fetch it now so a landed fish and the almanac
  // draw on their first frame.
  useEffect(() => { preloadPixelFish(); }, []);
  const [phase, setPhase] = useState('ready');
  const [overlay, setOverlay] = useState(null);
  const [biome, setBiome] = useState('river');
  const [travel, setTravel] = useState(null);
  const [chartered, setChartered] = useState(false);
  const [castBusy, setCastBusy] = useState(false);
  const [charterError, setCharterError] = useState('');
  const [lure, setLure] = useState('livebait');
  const [lureBusy, setLureBusy] = useState(false);
  const [lureError, setLureError] = useState('');
  const [lureDisplay, setLureDisplay] = useState(null);
  const [lureFeedback, setLureFeedback] = useState('');
  const [presentationQuality, setPresentationQuality] = useState(0);
  const [perfectCast, setPerfectCast] = useState(false);
  // The fly rod's accuracy cast: where the trout is rising (meter position) and how close the
  // fly landed to it (0-1), which seeds the drift's attraction.
  const [rise, setRise] = useState(50);
  const [castAccuracyScore, setCastAccuracyScore] = useState(0);
  const [flyRodBusy, setFlyRodBusy] = useState(false);
  const [outfitBusy, setOutfitBusy] = useState(false);
  const [outfitEvent, setOutfitEvent] = useState(null);
  const [pendingCatch, setPendingCatch] = useState(null);
  const [result, setResult] = useState(null);
  const [reelDisplay, setReelDisplay] = useState({ fishPos: 50, zonePos: 50, progress: 0, tension: 0 });
  const [upgradeError, setUpgradeError] = useState('');
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [period, setPeriod] = useState(() => periodFor(clock()));
  // The season is read once per visit: nobody stays on the dock across a solstice.
  const [season] = useState(() => seasonFor(clock()));
  const [muted, setMuted] = useState(() => isMuted());
  const [audioReady, setAudioReady] = useState(false);
  const [bounties, setBounties] = useState([]);
  const [bountyBusy, setBountyBusy] = useState(false);
  const [questBusy, setQuestBusy] = useState(false);
  const [derbyLeaders, setDerbyLeaders] = useState(null);
  const [crew, setCrew] = useState([]);
  const [lastCatch, setLastCatch] = useState(null);
  const [derbyWin, setDerbyWin] = useState(null);
  const clockRef = useRef(clock);
  clockRef.current = clock;
  const [derby] = useState(() => derbyFor(clock()));

  useEffect(() => {
    let active = true;
    const profilePromise = getGameProfile();
    const trophiesPromise = profilePromise.then((profileData) => listMyTrophies(profileData?.records || {}));
    Promise.all([profilePromise, trophiesPromise, listFishYearBounties ? listFishYearBounties() : []]).then(([profileData, trophyData, bountyData]) => {
      if (!active) return;
      setGameProfile({ ...DEFAULT_GAME_PROFILE, ...(profileData || {}) });
      setTrophies(trophyData || []);
      setBounties(bountyData || []);
      setLoading(false);
      // Last week's board is final now — if you topped it, the pennant is yours this week.
      if (claimDerbyWin) claimDerbyWin(clockRef.current()).then((outcome) => {
        if (!active || !outcome?.won) return;
        if (outcome.gameProfile) setGameProfile((current) => ({ ...current, ...outcome.gameProfile }));
        setDerbyWin({ species: outcome.derby.species, week: outcome.derby.key, sizeIn: outcome.sizeIn });
        sfx.record();
      });
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Presence: join the shared dock once loaded, then keep everyone told where you are and
  // what you're doing. The others come back through setCrew and stand on the stage when
  // they're on the same ground; the dock strip lists all of them. ----
  const dockRef = useRef(null);
  const presenceRef = useRef(null);
  const joinDockRef = useRef(joinDock);
  joinDockRef.current = joinDock;
  const champion = isChampion(gameProfile.derby_wins, clock());
  const wardrobe = gameProfile.wardrobe || [];
  const look = normalizeLook(gameProfile.look, wardrobe);
  const presence = { name: profile?.display_name || 'Angler', avatarUrl: profile?.avatar_url || '', biome, phase, species: pendingCatch?.species || result?.species || null, lastCatch, champion, look };
  presenceRef.current = presence;
  // Join once per visit. joinDock is a fresh function on every provider render (a token
  // refresh, a tab coming back into focus), and leaving + rejoining on each of those is what
  // used to knock presence out — so the join keys on `loading` only and reads joinDock via a ref.
  useEffect(() => {
    if (loading || !joinDockRef.current) return undefined;
    dockRef.current = joinDockRef.current(presenceRef.current, setCrew);
    return () => { dockRef.current?.leave(); dockRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);
  useEffect(() => {
    if (!loading && dockRef.current) dockRef.current.update(presenceRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [biome, phase, presence.species, lastCatch, loading, champion, gameProfile.look]);

  // ---- Time of day follows the real clock; re-tint exactly at the next boundary. ----
  useEffect(() => {
    const timer = setTimeout(() => setPeriod(periodFor(clockRef.current())), msUntilNextPeriod(clockRef.current()));
    return () => clearTimeout(timer);
  }, [period]);

  // ---- Sound: the ambient bed follows the ground and the hour once the player has tapped
  // something (browsers won't start audio before that); effects fire on phase changes. ----
  useEffect(() => { if (audioReady) setAmbience(biome, period); }, [audioReady, biome, period]);
  useEffect(() => () => stopAllAudio(), []);
  function wakeAudio() { unlockAudio(); setAudioReady(true); }
  function handleSoundToggle() { wakeAudio(); setMuted(toggleMuted()); sfx.tap(); }

  const previousPointsRef = useRef(null);
  useEffect(() => {
    if (loading) return;
    const previous = previousPointsRef.current;
    previousPointsRef.current = gameProfile.tackle_points;
    if (previous !== null && previous !== gameProfile.tackle_points) sfx.coin(gameProfile.tackle_points > previous);
  }, [gameProfile.tackle_points, loading]);

  useEffect(() => {
    if (phase === 'casting') sfx.cast();
    else if (phase === 'waiting') sfx.splash();
    else if (phase === 'hookset') sfx.bite();
  }, [phase]);

  // ---- Casting: a power meter you have to time a stop on. Landing it in the sweet spot
  // earns a small points bonus on whatever gets landed this round. ----
  const castFillRef = useRef(null);
  const castValueRef = useRef(0);
  const [castPower, setCastPower] = useState(60);
  const castRafRef = useRef(null);
  const castStartRef = useRef(0);

  useEffect(() => {
    if (phase !== 'casting') return undefined;
    castStartRef.current = performance.now();
    function tick(now) {
      const elapsed = now - castStartRef.current;
      const value = 50 + 50 * Math.sin(elapsed / 380);
      castValueRef.current = value;
      if (castFillRef.current) castFillRef.current.style.height = `${value}%`;
      castRafRef.current = requestAnimationFrame(tick);
    }
    if (typeof requestAnimationFrame === 'function') castRafRef.current = requestAnimationFrame(tick);
    return () => { if (castRafRef.current) cancelAnimationFrame(castRafRef.current); };
  }, [phase]);

  // Switching biomes ends any chartered trip in progress — heading back to a paid biome later
  // means chartering again, which is the point: most biomes are free, the charters cost a trip.
  // The trip itself plays out on the stage (TravelTransition) while the new ground is already
  // set underneath, so nothing waits on the animation.
  const travelTimerRef = useRef(null);
  function selectBiome(nextBiome) {
    setOverlay(null);
    if (nextBiome === biome || !biomeUnlocked(nextBiome, gameProfile.quests)) return;
    if (BIOMES[biome].charterCost > 0) setChartered(false);
    // The fly rod stays in the truck off trout water.
    if (!lureAllowedOn(lure, nextBiome)) setLure('livebait');
    setBiome(nextBiome);
    setCharterError('');
    clearTimeout(travelTimerRef.current);
    const vehicle = vehicleFor(biome, nextBiome);
    setTravel({ to: nextBiome, vehicle });
    sfx.travel(vehicle);
    travelTimerRef.current = setTimeout(() => setTravel(null), TRAVEL_MS);
  }
  useEffect(() => () => clearTimeout(travelTimerRef.current), []);

  async function startCast() {
    wakeAudio();
    setCharterError('');
    setOverlay(null);
    clearTimeout(travelTimerRef.current);
    setTravel(null);
    const biomeConfig = BIOMES[biome];
    if (biomeConfig.charterCost > 0 && !chartered) {
      setCastBusy(true);
      const response = await charterBoat(biome);
      setCastBusy(false);
      if (response?.error) { setCharterError(response.error.message); return; }
      if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
      setChartered(true);
    }
    // A fly is cast to a rising fish: the meter's sweet spot moves to wherever it's rising.
    if (isFly(lure)) setRise(Math.round(20 + Math.random() * 60));
    setPhase('casting');
  }

  // Back to the dock: lets the angler see their tackle points and switch grounds before the
  // next trip, rather than snapping straight back into casting wherever they left off.
  function returnToReady() {
    setResult(null);
    setPendingCatch(null);
    setPerfectCast(false);
    setPresentationQuality(0);
    setLureFeedback('');
    setPhase('ready');
  }

  async function handleLurePurchase(lureKey) {
    setLureBusy(true); setLureError('');
    const response = await purchaseLure(lureKey);
    setLureBusy(false);
    if (response?.error) { setLureError(response.error.message); setShopEvent({ type: 'error', message: response.error.message }); return; }
    if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
    setShopEvent({ type: 'lure', label: LURES[lureKey].label });
    setLure(lureKey);
  }

  function stopCast() {
    const power = castValueRef.current;
    if (isFly(lure)) {
      const accuracy = castAccuracy(power, rise);
      setCastAccuracyScore(accuracy);
      setPerfectCast(accuracy >= 0.8);
    } else {
      setCastAccuracyScore(0);
      setPerfectCast(power >= CAST_SWEET_SPOT[0] && power <= CAST_SWEET_SPOT[1]);
    }
    setCastPower(power);
    setPhase('waiting');
  }

  // Marina's: free changes save straight to the look; a rack item is bought, then worn.
  async function handleLook(patch) {
    const response = await saveLook({ ...look, ...patch });
    if (response?.error) { setOutfitEvent({ type: 'error', message: response.error.message }); return false; }
    if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
    setOutfitEvent({ type: 'look' });
    sfx.tap();
    return true;
  }

  async function handleApparelPurchase(itemKey, slot, label) {
    setOutfitBusy(true);
    const response = await purchaseApparel(itemKey);
    if (response?.error) { setOutfitBusy(false); setOutfitEvent({ type: 'error', message: response.error.message }); return; }
    if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
    const worn = await saveLook({ ...look, [slot]: itemKey });
    if (worn?.gameProfile) setGameProfile((current) => ({ ...current, ...worn.gameProfile }));
    setOutfitBusy(false);
    setOutfitEvent({ type: 'buy', label, slot });
  }

  async function handleFlyRodPurchase() {
    setFlyRodBusy(true);
    const response = await purchaseFlyRod();
    setFlyRodBusy(false);
    if (response?.error) { setShopEvent({ type: 'error', message: response.error.message }); return; }
    if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
    setShopEvent({ type: 'flyrod' });
  }

  // ---- Waiting for a bite. How this plays depends on the lure: live bait is a random delay
  // (striking early is its own failure mode, same button as the real hookset); jerk bait and
  // crank bait turn the wait into a skill check whose quality shifts the roll toward rarer
  // fish and pays a points bonus (see utils/gameLures.js and utils/lurePhysics.js). ----
  const biteTimeoutRef = useRef(null);
  const lureIntervalRef = useRef(null);
  const jerkStateRef = useRef(INITIAL_JERK_STATE);
  const jerkElapsedRef = useRef(0);
  const jerkMarkerRef = useRef(0);
  const crankStateRef = useRef(INITIAL_CRANK_STATE);
  const crankHoldingRef = useRef(false);
  const driftStateRef = useRef(startDrift(0));
  // Bites in a row this visit that were not a legendary: the roll's pity nudge (gameSpecies).
  const dryBitesRef = useRef(0);

  function triggerBite(quality, favor = []) {
    clearInterval(lureIntervalRef.current);
    setPresentationQuality(quality);
    // The size is rolled at the bite, so the shadow on the line is the size of what's on it.
    const bite = rollJunk() || rollSpecies(effectiveLevel(gameProfile, 'bait') + quality * QUALITY_BAIT_LEVELS, BIOMES[biome].species, { period, season, favor, pity: dryBitesRef.current });
    dryBitesRef.current = bite.rarity === 'legendary' ? 0 : dryBitesRef.current + 1;
    setPendingCatch({ ...bite, sizeIn: rollSize(bite.species) });
    setPhase('hookset');
  }

  useEffect(() => {
    if (phase !== 'waiting') return undefined;
    const interaction = LURES[lure].interaction;
    setLureFeedback('');

    if (interaction === 'wait') {
      const delay = 1200 + Math.random() * 2600;
      biteTimeoutRef.current = setTimeout(() => triggerBite(0), delay);
      return () => clearTimeout(biteTimeoutRef.current);
    }

    if (interaction === 'twitch') {
      jerkStateRef.current = INITIAL_JERK_STATE;
      jerkElapsedRef.current = 0;
      jerkMarkerRef.current = 0;
      setLureDisplay({ marker: 0, attraction: 0 });
      lureIntervalRef.current = setInterval(() => {
        jerkElapsedRef.current += JERK_TICK_MS;
        jerkStateRef.current = decayJerk(jerkStateRef.current, JERK_TICK_MS);
        jerkMarkerRef.current = jerkMarker(jerkElapsedRef.current);
        setLureDisplay({ marker: jerkMarkerRef.current, attraction: jerkStateRef.current.attraction, lineOut: 100 - (jerkElapsedRef.current / JERK_TIME_LIMIT_MS) * 100 });
        if (jerkElapsedRef.current >= JERK_TIME_LIMIT_MS) {
          clearInterval(lureIntervalRef.current);
          finishRound({ success: false, message: 'Worked it all the way back — no takers.' });
        }
      }, JERK_TICK_MS);
      return () => clearInterval(lureIntervalRef.current);
    }

    if (interaction === 'drift') {
      const hatch = hatchMatch(lure, period);
      driftStateRef.current = startDrift(castAccuracyScore);
      setLureDisplay({ ...driftStateRef.current, hatch });
      lureIntervalRef.current = setInterval(() => {
        const nextState = stepDrift(driftStateRef.current, { hatch });
        driftStateRef.current = nextState;
        setLureDisplay({ ...nextState, hatch });
        if (nextState.attraction >= 100) { triggerBite(driftQuality(nextState, { hatch }), LURES[lure].favors || []); return; }
        if (driftSpooked(nextState)) {
          clearInterval(lureIntervalRef.current);
          finishRound({ success: false, message: 'Drag set in — the fly skated across the surface and the fish spooked.' });
          return;
        }
        if (driftDone(nextState)) {
          clearInterval(lureIntervalRef.current);
          finishRound({ success: false, message: 'Drifted the whole run — nothing rose to it.' });
        }
      }, DRIFT_TICK_MS);
      return () => clearInterval(lureIntervalRef.current);
    }

    crankStateRef.current = INITIAL_CRANK_STATE;
    crankHoldingRef.current = false;
    setLureDisplay({ ...INITIAL_CRANK_STATE });
    lureIntervalRef.current = setInterval(() => {
      const nextState = stepCrank(crankStateRef.current, { holding: crankHoldingRef.current });
      crankStateRef.current = nextState;
      setLureDisplay(nextState);
      if (nextState.attraction >= 100) triggerBite(crankQuality(nextState));
      else if (nextState.distance >= 100) {
        clearInterval(lureIntervalRef.current);
        finishRound({ success: false, message: 'Cranked it back to the boat — nothing followed.' });
      }
    }, CRANK_TICK_MS);
    return () => clearInterval(lureIntervalRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  function strikeEarly() {
    clearTimeout(biteTimeoutRef.current);
    finishRound({ success: false, message: 'Too early — there was no bite yet.' });
  }

  function twitch() {
    const nextState = twitchJerk(jerkStateRef.current, jerkMarkerRef.current);
    jerkStateRef.current = nextState;
    setLureFeedback(nextState.lastTwitchOnBeat ? 'Nice twitch.' : 'Spooked it — off the beat.');
    setLureDisplay((previous) => ({ ...previous, marker: jerkMarkerRef.current, attraction: nextState.attraction }));
    sfx.tap();
    if (nextState.attraction >= 100) triggerBite(jerkQuality(nextState));
  }

  // A long press on a phone would otherwise open the text-selection callout mid-fight.
  function swallowLongPress(event) { event.preventDefault(); }

  function startCrank() { crankHoldingRef.current = true; }
  function stopCrank() { crankHoldingRef.current = false; }

  // A mend throws a loop of line upstream so the fly drifts drag-free again — timed to the
  // drag band, like the twitch is timed to the beat.
  function mend() {
    const nextState = mendLine(driftStateRef.current);
    driftStateRef.current = nextState;
    setLureFeedback(nextState.lastMendClean ? 'Clean mend.' : nextState.lastMendLate ? 'Late — it was already dragging.' : 'Too early — nothing to mend yet.');
    setLureDisplay((previous) => ({ ...previous, ...nextState }));
    sfx.tap();
  }

  // ---- Hookset: a short, rarity-scaled window (widened by the rod level) to react in. ----
  const hooksetTimeoutRef = useRef(null);
  const hooksetWindowMs = pendingCatch ? difficultyFor(pendingCatch.rarity).hookWindowMs + hookWindowBonusMs(effectiveLevel(gameProfile, 'rod')) : 0;

  useEffect(() => {
    if (phase !== 'hookset' || !pendingCatch) return undefined;
    hooksetTimeoutRef.current = setTimeout(() => {
      finishRound({ success: false, message: 'The fish stole the bait — you missed the hookset.' });
    }, hooksetWindowMs);
    return () => clearTimeout(hooksetTimeoutRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, pendingCatch]);

  function setHook() {
    clearTimeout(hooksetTimeoutRef.current);
    setPhase('reeling');
  }

  // ---- Reel-in: the real skill test. Hold to reel the catch zone up toward the fish; the
  // fish drifts erratically (harder/faster for rarer fish, smoothed by the reel level), and
  // line tension climbs whenever it's outside the zone (capped higher by the line level). ----
  const holdingRef = useRef(false);
  const reelStateRef = useRef(INITIAL_REEL_STATE);
  const reelIntervalRef = useRef(null);
  const reelElapsedRef = useRef(0);
  const zoneWidthRef = useRef(0);
  const tensionMaxRef = useRef(100);

  useEffect(() => {
    if (phase !== 'reeling' || !pendingCatch) return undefined;
    const difficulty = difficultyFor(pendingCatch.rarity);
    // The fish's temperament is its rarity's. The reel takes some of the sting out of a run
    // and moves the zone faster; the line takes strain slower and holds more of it; and a
    // bigger fish gets longer to work the hook loose (utils/gameUpgrades.js).
    const fishSpeed = difficulty.fishSpeed * fishSpeedMultiplier(effectiveLevel(gameProfile, 'reel'));
    const runChance = difficulty.runChance;
    const runPower = difficulty.runPower * fishSpeedMultiplier(effectiveLevel(gameProfile, 'reel'));
    const zonePull = zonePullFor(effectiveLevel(gameProfile, 'reel'));
    const drainRate = difficulty.drainRate * drainMultiplier(effectiveLevel(gameProfile, 'line'));
    const fightMs = difficulty.fightMs;
    zoneWidthRef.current = difficulty.zoneWidth;
    tensionMaxRef.current = tensionMaxFor(effectiveLevel(gameProfile, 'line'));

    reelStateRef.current = INITIAL_REEL_STATE;
    holdingRef.current = false;
    reelElapsedRef.current = 0;
    setReelDisplay(INITIAL_REEL_STATE);

    reelIntervalRef.current = setInterval(() => {
      reelElapsedRef.current += REEL_TICK_MS;
      const nextState = stepReel(reelStateRef.current, { holding: holdingRef.current, fishSpeed, runChance, runPower, drainRate, zonePull, zoneWidth: zoneWidthRef.current });
      reelStateRef.current = nextState;
      setReelDisplay(nextState);

      if (nextState.progress >= 100) {
        clearInterval(reelIntervalRef.current);
        landFish();
      } else if (nextState.tension >= tensionMaxRef.current) {
        clearInterval(reelIntervalRef.current);
        finishRound({ success: false, message: 'The line snapped!' });
      } else if (reelElapsedRef.current >= fightMs) {
        clearInterval(reelIntervalRef.current);
        finishRound({ success: false, message: 'It worked the hook loose and swam off.' });
      }
    }, REEL_TICK_MS);

    return () => clearInterval(reelIntervalRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, pendingCatch]);

  const [reelHolding, setReelHolding] = useState(false);
  function startReel() { holdingRef.current = true; setReelHolding(true); }
  function stopReel() { holdingRef.current = false; setReelHolding(false); }

  useEffect(() => {
    if (!reelHolding) return undefined;
    const ticker = setInterval(() => sfx.reelTick(), REEL_SOUND_MS);
    return () => clearInterval(ticker);
  }, [reelHolding]);

  // The fish is landed the instant the reel fills: the result goes up right away, worked out
  // from the same pure rules the provider applies (a record is a record, a quest completes),
  // and the log's round trip catches up underneath. It used to wait on that round trip —
  // three requests — before showing anything, which on a phone read as the game freezing.
  function landFish() {
    let pointsEarned = Math.round(pointsFor(pendingCatch.rarity) * qualityPointsMultiplier(presentationQuality));
    if (perfectCast) pointsEarned = Math.round(pointsEarned * 1.2);
    const { species, rarity } = pendingCatch;
    const sizeIn = pendingCatch.sizeIn ?? rollSize(species);
    const label = sizeLabel(sizeIn);
    // A stick is not a catch: nothing for it, nothing written down, and no fish to tell the crew about.
    if (isJunk(rarity)) {
      sfx.lost();
      const isNewJunk = !(gameProfile.junk_found || []).includes(species);
      setResult({ success: true, species, rarity, sizeLabel: label, sizeIn, pointsEarned: 0, isRecord: false, completedQuests: [], derbyFish: false, isNewJunk });
      setPhase('result');
      Promise.resolve(logJunk(species)).then((response) => {
        if (response?.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
      });
      return;
    }
    const tagged = Math.random() < TAG_CHANCE;
    const isRecord = isNewRecord(gameProfile.records || {}, species, sizeIn);
    const { completed } = advanceQuests(gameProfile.quests || {}, { species, sizeIn, biome });
    sfx.land(rarity);
    if (isRecord) sfx.record();
    setLastCatch({ species: speciesLabel(species), at: Date.now() });
    setResult({ success: true, species, rarity, sizeLabel: label, sizeIn, pointsEarned, isRecord, completedQuests: completed, derbyFish: species === derby.species });
    setPhase('result');
    Promise.resolve(logGameCatch({ species, rarity, sizeLabel: label, pointsEarned, sizeIn, biome, tagged, period })).then((response) => {
      if (!response || response.error) return;
      if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
      if (response.completedWeekly?.length) setResult((current) => (current ? { ...current, completedWeekly: response.completedWeekly } : current));
      if (response.tag) setResult((current) => (current ? { ...current, tag: response.tag } : current));
      // Only a record changes the wall: it takes that species' hook. Anything smaller is
      // logged for the derby and the points, but the trophy stays the bigger one.
      if (response.catchEntry && response.isRecord) {
        setTrophies((previous) => [response.catchEntry, ...previous.filter((row) => row.species !== response.catchEntry.species)]);
      }
    });
  }

  // The catch stays up until the next tap — but not the release of the hold that landed it,
  // which lands on the same surface a beat later, so the stage only listens after a moment.
  const [resultArmed, setResultArmed] = useState(false);
  useEffect(() => {
    if (phase !== 'result') { setResultArmed(false); return undefined; }
    const timer = setTimeout(() => setResultArmed(true), RESULT_ARM_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  // iOS Safari's pinch-to-zoom fires its own gesture events, outside touch-action; while the
  // game is up, the frame is the game and nothing on it should zoom.
  useEffect(() => {
    const block = (event) => event.preventDefault();
    document.addEventListener('gesturestart', block, { passive: false });
    return () => document.removeEventListener('gesturestart', block);
  }, []);

  function finishRound({ success, message }) {
    if (!success) { if (/snapped/i.test(message)) sfx.snap(); else sfx.lost(); }
    setResult({ success, message, species: pendingCatch?.species, rarity: pendingCatch?.rarity });
    setPhase('result');
  }

  async function handleUpgrade(trackKey) {
    setUpgradeBusy(true); setUpgradeError('');
    const response = await purchaseUpgrade(trackKey);
    setUpgradeBusy(false);
    if (response?.error) { setUpgradeError(response.error.message); setShopEvent({ type: 'error', message: response.error.message }); return; }
    if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
    setShopEvent({ type: 'upgrade', label: UPGRADE_TRACKS.find((track) => track.key === trackKey)?.label || 'gear' });
  }

  async function handleRebuild(trackKey) {
    setUpgradeBusy(true); setUpgradeError('');
    const response = await rebuildTrack(trackKey);
    setUpgradeBusy(false);
    if (response?.error) { setUpgradeError(response.error.message); setShopEvent({ type: 'error', message: response.error.message }); return; }
    if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
    sfx.coin(false);
    setShopEvent({ type: 'rebuild', label: UPGRADE_TRACKS.find((track) => track.key === trackKey)?.label || 'gear' });
  }

  async function handleCharterClub() {
    setUpgradeBusy(true); setUpgradeError('');
    const response = await joinCharterClub();
    setUpgradeBusy(false);
    if (response?.error) { setUpgradeError(response.error.message); setShopEvent({ type: 'error', message: response.error.message }); return; }
    if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
    setShopEvent({ type: 'club' });
  }

  async function handleQuestTurnIn(questKey) {
    if (!claimQuestReward) return;
    setQuestBusy(true);
    const response = await claimQuestReward(questKey);
    setQuestBusy(false);
    if (response?.error) { setShopEvent({ type: 'error', message: response.error.message }); return; }
    if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
    setShopEvent({ type: 'quest', points: response.points });
  }

  async function handleWeeklyClaim(slot) {
    if (!claimWeeklyBounty) return;
    setQuestBusy(true);
    const response = await claimWeeklyBounty(slot);
    setQuestBusy(false);
    if (response?.error) { setShopEvent({ type: 'error', message: response.error.message }); return; }
    if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
    sfx.coin(true);
    setShopEvent({ type: 'weekly', points: response.points });
  }

  async function handleBountyClaim() {
    if (!claimFishYearBounties) return;
    setBountyBusy(true);
    const response = await claimFishYearBounties();
    setBountyBusy(false);
    if (response?.error) { setShopEvent({ type: 'error', message: response.error.message }); return; }
    if (response.gameProfile) setGameProfile((current) => ({ ...current, ...response.gameProfile }));
    setBounties([]);
    setShopEvent({ type: 'bounty', count: response.claimed, points: response.points });
  }

  // The derby board loads when the trophy case opens, so the dock never waits on it.
  useEffect(() => {
    if (overlay !== 'trophies') return undefined;
    let active = true;
    setDerbyLeaders(null);
    Promise.resolve(listDerbyLeaders ? listDerbyLeaders({ species: derby.species, since: derby.since }) : []).then((rows) => { if (active) setDerbyLeaders(rows || []); });
    setClubRecords(null);
    Promise.resolve(listClubRecords ? listClubRecords() : []).then((rows) => { if (active) setClubRecords(rows || []); });
    return () => { active = false; };
  }, [overlay, listDerbyLeaders, listClubRecords, derby]);

  // Real-life personal bests sit in the trophy case next to game catches, tagged so the two
  // never get confused — the point is that the angler in the game is the actual person.
  const realTrophies = personalBests.map((best) => ({
    id: `pb-${best.id}`, species: best.species, icon: speciesIcon(best.species), sizeLabel: best.size_label, photoUrl: best.photo_url,
  }));

  // Picking a lure from the tray ties it on and closes the tray; an unlock keeps it open so the
  // purchase is seen landing.
  const tieOn = (key) => { setLure(key); setOverlay(null); };
  const toggleOverlay = (name) => { wakeAudio(); sfx.tap(); setOverlay((current) => (current === name ? null : name)); };
  const biomeConfig = BIOMES[biome];
  const quests = gameProfile.quests || {};
  const records = gameProfile.records || {};
  const charterMember = Boolean(gameProfile.charter_member);
  const groundCost = biomeConfig.charterCost > 0 ? (chartered ? 'chartered' : charterMember ? 'charter · club member' : `charter · ${charterFare(biome, records)} pts${isRegular(biome, records) ? ' (regular)' : ''}`) : 'free';
  const captainQuests = questsFor('captain', quests);
  const weekly = weeklyFor(clock());
  const weeklyClaimable = claimableWeekly(gameProfile.weekly, clock());
  const shopQuests = questsFor('shopkeeper', quests);
  const captainClaimable = claimableQuests(quests).filter((quest) => quest.giver === 'captain');
  const almanacTotal = new Set(BIOME_LIST.flatMap((entry) => entry.species)).size;

  // What tapping (or holding) the stage does right now, and the one line that says so. The
  // dock repeats the same action as a labelled button so it also works by keyboard.
  const lureInteraction = LURES[lure].interaction;
  const stageInteraction = (() => {
    if (overlay || travel) return null;
    if (phase === 'ready') return castBusy ? null : { label: 'Cast a line', onTap: startCast };
    if (phase === 'casting') return { label: 'Stop the cast', onTap: stopCast };
    if (phase === 'waiting' && lureInteraction === 'wait') return { label: 'Strike early', onTap: strikeEarly };
    if (phase === 'waiting' && lureInteraction === 'twitch') return { label: 'Twitch the lure', onTap: twitch };
    if (phase === 'waiting' && lureInteraction === 'crank') return { label: 'Hold to crank the lure', onHoldStart: startCrank, onHoldEnd: stopCrank };
    if (phase === 'waiting' && lureInteraction === 'drift') return { label: 'Mend the line', onTap: mend };
    if (phase === 'hookset') return { label: 'Set the hook now', onTap: setHook };
    if (phase === 'reeling') return { label: 'Hold to reel in', onHoldStart: startReel, onHoldEnd: stopReel };
    if (phase === 'result' && resultArmed) return { label: 'Tap to continue', onTap: returnToReady };
    return null;
  })();
  const flyOn = isFly(lure);
  const perfectNote = perfectCast ? (flyOn ? 'Right on the rise! ' : 'Perfect cast! ') : '';
  const waitingCallout = {
    wait: `${perfectNote}Waiting for a bite... tap to set the hook.`,
    twitch: `${perfectNote}Twitch on the beat — tap when the marker hits the zone.`,
    crank: `${perfectNote}Hold to crank — keep the speed in the band.`,
    drift: `${perfectNote}Mend when the drag climbs into the band — keep the fly drifting clean.`,
  }[lureInteraction];
  const stageCallout = {
    casting: flyOn ? 'Tap to stop the cast on the rise.' : 'Tap to stop the cast in the sweet spot.',
    waiting: waitingCallout,
    hookset: 'FISH ON! Tap to set the hook!',
    reeling: 'Hold to reel — keep the fish inside the frame.',
  }[phase] || '';
  const tensionPct = phase === 'reeling' ? (reelDisplay.tension / tensionMaxRef.current) * 100 : 0;
  const almanacCaught = Object.keys(records).filter((species) => rarityOf(species) !== 'junk').length;
  const grades = gradeCounts(records);

  // The loading screen is already the game: the same log frame and deck, the logo on its own art
  // pixel, and a plank sign for the wait.
  if (loading) return <main className="content-shell game-page">
    <div className="game-frame is-loading" data-period={period}>
      <div className="game-loading">
        <img className="game-logo" src={GAME_LOGO_PIXEL} alt="Cast & Catch" width={GAME_LOGO_SIZE.w} height={GAME_LOGO_SIZE.h} />
        <p className="game-loading-sign"><img className="game-loading-box" src={TACKLE_BOX} alt="" />Loading your tackle box...</p>
      </div>
    </div>
  </main>;

  return <main className="content-shell game-page">
    <div className={`game-frame is-${phase} ${overlay ? 'has-overlay' : ''}`} data-period={period}>
      <div className="game-body">
      <div className="game-stage">
      {splash && <div className="game-splash" aria-hidden="true"><img src={GAME_LOGO_PIXEL} alt="" width={GAME_LOGO_SIZE.w} height={GAME_LOGO_SIZE.h} /></div>}
      <GameScene
        biome={biome}
        phase={phase}
        displayName={profile?.display_name}
        species={pendingCatch?.species}
        reel={reelDisplay}
        zoneWidth={zoneWidthRef.current}
        result={result}
        holding={reelHolding}
        catchSize={pendingCatch?.sizeIn ?? null}
        travel={travel}
        period={period}
        season={season}
        interaction={stageInteraction}
        castFillRef={castFillRef}
        castDistance={castPower}
        lure={lure}
        lureDisplay={lureDisplay}
        lureFeedback={lureFeedback}
        look={look}
        castBand={flyOn ? [Math.max(0, rise - 8), Math.min(100, rise + 8)] : CAST_SWEET_SPOT}
        rise={flyOn && (phase === 'casting' || phase === 'waiting') ? rise : null}
        hooksetWindowMs={hooksetWindowMs}
        tension={tensionPct}
        callout={stageCallout}
        others={crew.filter((other) => other.biome === biome)}
        champion={champion}
      />
      {/* The HUD lives on the stage itself, as signage in the world: a plank plate for the
          balance, plank tags for the current setup, and signpost buttons for the map, the shop,
          the almanac and the trophy case. It sits above the overlays so those buttons always work. */}
      <header className="game-hud">
        <div className="hud-plate">
          <span className="hud-brand">CAST &amp; CATCH</span>
          <PointsCounter value={gameProfile.tackle_points} />
        </div>
        <div className="hud-chips" aria-label="Current setup">
          <span className="hud-chip">{biomeConfig.label}</span>
          <span className="hud-chip has-icon"><img src={LURE_ICONS[lure]} alt="" />{LURES[lure].label}</span>
          <span className={`hud-chip is-${period}`}>{PERIOD_LABELS[period]}</span>
          {champion && <span className="hud-chip is-champion has-icon"><span className="hud-pennant" style={{ backgroundImage: `url(${GOLDEN_PENNANT.src})`, backgroundSize: `${GOLDEN_PENNANT.frames * 100}% 100%` }} />Champion</span>}
          <span className="hud-chip">Bait LV {gameProfile.bait_level}</span>
        </div>
        <nav className="hud-nav" aria-label="Game menu">
          <button type="button" className={`hud-button ${overlay === 'map' ? 'is-open' : ''}`} disabled={phase !== 'ready'} aria-pressed={overlay === 'map'} aria-label="Travel" onClick={() => toggleOverlay('map')}><img src={HUD_ICONS.map} alt="" /><span aria-hidden="true">Travel</span></button>
          <button type="button" className={`hud-button ${overlay === 'shop' ? 'is-open' : ''}`} aria-pressed={overlay === 'shop'} aria-label="Shop" onClick={() => toggleOverlay('shop')}><img src={HUD_ICONS.shop} alt="" /><span aria-hidden="true">Shop</span></button>
          <button type="button" className={`hud-button ${overlay === 'outfitter' ? 'is-open' : ''}`} aria-pressed={overlay === 'outfitter'} aria-label="Outfit" onClick={() => toggleOverlay('outfitter')}><img src={HUD_ICONS.outfit} alt="" /><span aria-hidden="true">Outfit</span></button>
          <button type="button" className={`hud-button ${overlay === 'almanac' ? 'is-open' : ''}`} aria-pressed={overlay === 'almanac'} aria-label="Almanac" onClick={() => toggleOverlay('almanac')}><img src={HUD_ICONS.almanac} alt="" /><span aria-hidden="true">Almanac</span></button>
          <button type="button" className={`hud-button ${overlay === 'trophies' ? 'is-open' : ''}`} aria-pressed={overlay === 'trophies'} aria-label="Trophies" onClick={() => toggleOverlay('trophies')}><img src={HUD_ICONS.trophies} alt="" /><span aria-hidden="true">Trophies</span></button>
          <button type="button" className={`hud-button hud-button-sound ${muted ? 'is-muted' : ''}`} aria-label={muted ? 'Sound off' : 'Sound on'} aria-pressed={!muted} onClick={handleSoundToggle}><img src={HUD_ICONS.sound} alt="" /><span aria-hidden="true">{muted ? 'Muted' : 'Sound'}</span></button>
        </nav>
      </header>
      </div>

      <div className="game-dock">
        {phase === 'ready' && <div className="game-panel is-ready">
          {/* The deck is kept clear: the ground sign, three signposts (the tackle tray, who's on the
              water, the notice board) that open in-frame, the captain, and the Cast sign. */}
          <div className="dock-row">
            <button type="button" className="dock-ground" onClick={() => toggleOverlay('map')} aria-label={`Change fishing ground · currently ${biomeConfig.label}`}>
              <span>Fishing</span><strong>{biomeConfig.label}</strong><small>{groundCost} · {PERIOD_LABELS[period].toLowerCase()}</small>
            </button>
            <nav className="dock-icons" aria-label="Dock">
              <button type="button" className={`dock-icon ${overlay === 'lures' ? 'is-open' : ''}`} aria-pressed={overlay === 'lures'} aria-label={`Lures · ${LURES[lure].label} tied on`} onClick={() => toggleOverlay('lures')}>
                <img src={LURE_ICONS[lure]} alt="" /><span aria-hidden="true">Lures</span>
              </button>
              <button type="button" className={`dock-icon ${overlay === 'crew' ? 'is-open' : ''}`} aria-pressed={overlay === 'crew'} aria-label={`On the water · ${crew.length === 0 ? 'just you' : `${crew.length} other${crew.length === 1 ? '' : 's'} out`}`} onClick={() => toggleOverlay('crew')}>
                <img src={DOCK_ICONS.crew} alt="" />{crew.length > 0 && <small className="dock-icon-badge" aria-hidden="true">{crew.length}</small>}<span aria-hidden="true">Crew</span>
              </button>
              <button type="button" className={`dock-icon ${overlay === 'quests' ? 'is-open' : ''} ${derby.grounds.includes(biome) ? 'is-derby' : ''}`} aria-pressed={overlay === 'quests'} aria-label={`Quests · ${captainClaimable.length + weeklyClaimable.length > 0 ? `${captainClaimable.length + weeklyClaimable.length} to turn in` : `${captainQuests.length + weekly.bounties.length} on the board`}`} onClick={() => toggleOverlay('quests')}>
                <img src={DOCK_ICONS.quests} alt="" />{captainClaimable.length + weeklyClaimable.length > 0 && <small className="dock-icon-badge is-claim" aria-hidden="true">{captainClaimable.length + weeklyClaimable.length}</small>}<span aria-hidden="true">Quests</span>
              </button>
            </nav>
          </div>
          {lureError && <p className="form-error">{lureError}</p>}
          {charterError && <p className="form-error">{charterError}</p>}
          {derbyWin && <div className="derby-win" role="status">
            <span className="derby-win-flag" style={{ backgroundImage: `url(${GOLDEN_PENNANT.src})`, backgroundSize: `${GOLDEN_PENNANT.frames * 100}% 100%` }} />
            <div><strong>You won last week's derby!</strong><span>Biggest {speciesLabel(derbyWin.species).toLowerCase()} in the club{derbyWin.sizeIn ? ` at ${sizeLabel(derbyWin.sizeIn)}` : ''}. The Golden Pennant flies from your rod all week.</span></div>
          </div>}
          <NpcDialogue npc="captain" line={captainLine({ biome, chartered, season, charterError, phase, period, quests, champion, justWon: derbyWin, flyRod: hasFlyRod(gameProfile), lure })} compact />
          <button className="button button-primary dock-cast" type="button" aria-label="Cast" disabled={castBusy} onClick={startCast}>{castBusy ? 'Chartering...' : 'Cast'}<img className="sign-glyph" src={UI_GLYPHS.arrow} alt="" /></button>
        </div>}

        {phase === 'casting' && <div className="game-panel is-play">
          <p>Stop it in the sweet spot for a bonus.</p>
          <button className="button button-primary" type="button" onClick={stopCast}>Cast!</button>
        </div>}

        {phase === 'waiting' && lureInteraction === 'wait' && <div className="game-panel is-play">
          <p>Give it a minute. Striking before the bite loses the cast.</p>
          <button className="button button-quiet" type="button" onClick={strikeEarly}>Set the hook</button>
        </div>}

        {phase === 'waiting' && lureInteraction === 'twitch' && lureDisplay && <div className="game-panel is-play">
          <p>Attraction {Math.round(lureDisplay.attraction)}% · line out {Math.round(lureDisplay.lineOut ?? 100)}%</p>
          <button className="button button-primary game-hookset-button" type="button" onClick={twitch}>Twitch</button>
        </div>}

        {phase === 'waiting' && lureInteraction === 'drift' && lureDisplay && <div className="game-panel is-play">
          <p>Drag {Math.round(lureDisplay.drag)}% · attraction {Math.round(lureDisplay.attraction)}%{lureDisplay.hatch ? ' · hatch on' : ''}</p>
          <button className="button button-primary game-hookset-button" type="button" onClick={mend}>Mend</button>
        </div>}

        {phase === 'waiting' && lureInteraction === 'crank' && lureDisplay && <div className="game-panel is-play">
          <p>Attraction {Math.round(lureDisplay.attraction)}% · {Math.round(100 - lureDisplay.distance)}% still out</p>
          <button
            className="button button-primary game-reel-button"
            type="button"
            onContextMenu={swallowLongPress}
            onPointerDown={startCrank}
            onPointerUp={stopCrank}
            onPointerLeave={stopCrank}
            onTouchStart={startCrank}
            onTouchEnd={stopCrank}
          >Hold to crank</button>
        </div>}

        {phase === 'hookset' && pendingCatch && <div className="game-panel is-play">
          <p className="game-alert">Now!</p>
          <button className="button button-primary game-hookset-button" type="button" onClick={setHook}>Set the hook!</button>
        </div>}

        {phase === 'reeling' && pendingCatch && <div className="game-panel is-play">
          <p className="reel-readout"><span>Reel <strong>{Math.round(reelDisplay.progress)}%</strong></span><span className={tensionPct >= 75 ? 'is-strained' : ''}>Line <strong>{Math.round(tensionPct)}%</strong></span></p>
          <button
            className="button button-primary game-reel-button"
            type="button"
            onContextMenu={swallowLongPress}
            onPointerDown={startReel}
            onPointerUp={stopReel}
            onPointerLeave={stopReel}
            onTouchStart={startReel}
            onTouchEnd={stopReel}
          >Hold to reel</button>
        </div>}

        {phase === 'result' && result && <div className="game-panel game-result">
          {result.success ? <>
            {/* The fish itself, its size, rarity and points are on the stage's plaque; the deck
                keeps what the plaque doesn't say. */}
            <h3>{result.rarity === 'junk' ? `${speciesLabel(result.species)}. Not a fish.` : `${speciesLabel(result.species)} landed!`}</h3>
            {result.rarity === 'junk' && result.isNewJunk && <p className="result-note">New on the flotsam shelf.</p>}
            {result.tag && <p className="result-note is-tag"><strong>Tagged fish!</strong> {result.tag.from} caught this one on {new Date(result.tag.at).toLocaleDateString()}. The tag's yours.</p>}
            {result.completedQuests?.map((key) => <p key={key} className="quest-complete">Quest complete: <strong>{QUEST_BY_KEY[key]?.title}</strong>{QUEST_BY_KEY[key]?.reward.unlocks ? ' — a new ground is on the map.' : ' — turn it in.'}</p>)}
            {result.completedWeekly?.map((slot) => <p key={slot} className="quest-complete">Bounty done: <strong>{weekly.bounties.find((bounty) => bounty.slot === slot)?.title}</strong> — turn it in at Ray's board.</p>)}
          </> : <h3>{result.message}</h3>}
          {(biomeConfig.charterCost > 0 || result.isRecord || result.rarity === 'junk') && <NpcDialogue npc="captain" line={captainLine({ biome, chartered, season, phase, result, period, quests, isRecord: result.isRecord })} compact />}
          <button className="button button-primary" type="button" aria-label="Back to the dock" onClick={returnToReady}>Back to the dock<img className="sign-glyph" src={UI_GLYPHS.arrow} alt="" /></button>
        </div>}
      </div>

      {overlay === 'map' && <GameOverlay eyebrow="Travel" title="Fishing grounds" onClose={() => setOverlay(null)}>
        <BiomeMap biome={biome} chartered={chartered} onSelect={selectBiome} onShop={() => setOverlay('shop')} quests={quests} derby={derby} records={records} member={charterMember} />
        <p className="dock-hint">{biomeConfig.blurb}</p>
      </GameOverlay>}

      {overlay === 'lures' && <GameOverlay eyebrow="Tackle tray" title="Lures" onClose={() => setOverlay(null)}>
        <div className="lure-chips" role="group" aria-label="Lure">
          {luresFor(biome, gameProfile).map((lureOption) => {
            const owned = lureOwned(gameProfile, lureOption.key);
            return <button
              key={lureOption.key}
              type="button"
              className={`lure-chip ${lure === lureOption.key ? 'is-active' : ''} ${owned ? '' : 'is-locked'}`}
              disabled={lureBusy}
              aria-pressed={lure === lureOption.key}
              onClick={() => (owned ? tieOn(lureOption.key) : handleLurePurchase(lureOption.key))}
            >
              <img className="lure-icon" src={LURE_ICONS[lureOption.key]} alt="" />
              <span className="lure-chip-text">
                <strong>{lureOption.label}</strong>
                <span>{owned ? (lureOption.cost > 0 ? 'Owned' : 'Free') : `Unlock · ${lureOption.cost} pts`}</span>
              </span>
            </button>;
          })}
          {BIOMES[biome].flyWater && !hasFlyRod(gameProfile) && <button type="button" className="lure-chip is-locked lure-chip-flyrod" onClick={() => setOverlay('shop')}>
            <img className="fly-rod-icon" src={FLY_ROD_ICON} alt="" />
            <span className="lure-chip-text"><strong>Fly rod</strong><span>At Sal's · {FLY_ROD.cost} pts</span></span>
          </button>}
        </div>
        <p className="dock-hint">{biomeConfig.blurb} {LURES[lure].blurb}{flyOn && (hatchMatch(lure, period) ? ' The hatch is on for this fly.' : ' Off-hatch for this fly right now — it still works, just slower.')}</p>
      </GameOverlay>}

      {overlay === 'crew' && <GameOverlay eyebrow="Who's out" title="On the water" onClose={() => setOverlay(null)}>
        <div className="dock-crew" role="group" aria-label="On the water now">
          <span className="dock-crew-chip is-here is-you" aria-label={`You · ${biomeConfig.label}${crew.length === 0 ? ' · nobody else out right now' : ''}`}>
            <span className="mini-avatar">{profile?.avatar_url ? <Photo src={profile.avatar_url} alt="" fallback={String(profile?.display_name || 'A').slice(0, 1).toUpperCase()} /> : String(profile?.display_name || 'A').slice(0, 1).toUpperCase()}</span>
            <span className="dock-crew-text"><strong>You</strong><small>{crew.length === 0 ? 'nobody else out right now' : biomeConfig.label}</small></span>
          </span>
          {crew.map((other) => {
            const here = other.biome === biome;
            const ground = BIOMES[other.biome]?.label || 'somewhere';
            const doing = { casting: 'casting', waiting: 'waiting on a bite', hookset: 'fish on!', reeling: 'fighting one', result: other.species ? `landed a ${String(other.species).toLowerCase()}` : 'between casts' }[other.phase] || 'on the dock';
            const canGo = !here && biomeUnlocked(other.biome, quests) && phase === 'ready';
            return <button
              key={other.userId}
              type="button"
              className={`dock-crew-chip ${here ? 'is-here' : ''}`}
              disabled={!canGo}
              aria-label={`${other.name} · ${doing} · ${ground}${canGo ? ' · travel there' : ''}`}
              onClick={() => selectBiome(other.biome)}
            >
              <span className="mini-avatar">{other.avatarUrl ? <Photo src={other.avatarUrl} alt="" fallback={String(other.name || 'A').slice(0, 1).toUpperCase()} /> : String(other.name || 'A').slice(0, 1).toUpperCase()}</span>
              <span className="dock-crew-text"><strong>{other.name}</strong><small>{doing} · {ground}</small></span>
            </button>;
          })}
        </div>
        <p className="dock-hint">Anglers on your ground stand on the dock with you. Tap a friend on another ground to head over.</p>
      </GameOverlay>}

      {overlay === 'quests' && <GameOverlay eyebrow="Cap'n Ray's board" title="Quests" onClose={() => setOverlay(null)}>
        {derby.grounds.includes(biome) && <p className="dock-derby"><img src={DERBY_FLAG} alt="" /> Derby water: the club is after <strong>{speciesLabel(derby.species).toLowerCase()}</strong> this week.</p>}
        <section className="weekly-board" aria-label="This week's bounties">
          <span className="eyebrow">THIS WEEK'S BOUNTIES · {weekly.key} · new board Monday</span>
          <ul className="quest-list">
            {weekly.bounties.map((bounty) => {
              const status = bountyStatus(bounty, gameProfile.weekly, clock());
              return <li key={bounty.slot} className={`quest-row is-weekly ${questClass({ reward: { points: bounty.points } }, status)}`} data-bounty={bounty.slot}>
                <span className="quest-title">{bounty.title}</span>
                <span className="quest-progress">{status.claimed ? 'Turned in' : status.done ? 'Done — turn it in' : `${status.progress} / ${bounty.goal.count}`}</span>
                <p className="quest-goal"><strong>To do:</strong> {weeklyGoalLabel(bounty)} <strong>Reward:</strong> {bounty.points} tackle points and a stamp.</p>
                {status.claimable && <button type="button" className="button button-quiet quest-turn-in" disabled={questBusy} onClick={() => handleWeeklyClaim(bounty.slot)}>Turn in · {bounty.points} pts</button>}
              </li>;
            })}
          </ul>
          {(gameProfile.bounty_stamps || 0) > 0 && <p className="dock-hint">{gameProfile.bounty_stamps} bounty stamp{gameProfile.bounty_stamps === 1 ? '' : 's'} in the case.</p>}
        </section>
        {captainQuests.length > 0 && <ul className="quest-list" aria-label="Cap'n Ray's quests">
          {captainQuests.map((quest) => <li key={quest.key} className={`quest-row ${questClass(quest, questState(quests, quest.key))}`}>
            <span className="quest-title">{quest.title}</span>
            <span className="quest-progress">{questProgressLabel(quest, quests)}</span>
            <p className="quest-brief">{quest.brief} <em>{quest.hint}</em></p>
            <p className="quest-goal"><strong>To do:</strong> {questGoalLabel(quest, quests)} <strong>Reward:</strong> {questRewardLabel(quest)}.</p>
            {captainClaimable.some((candidate) => candidate.key === quest.key) && <button type="button" className="button button-quiet quest-turn-in" disabled={questBusy} onClick={() => handleQuestTurnIn(quest.key)}>Turn in · {quest.reward.points} pts</button>}
          </li>)}
        </ul>}
        {captainQuests.length === 0 && <p className="dock-hint">Nothing on the board right now. Sal has his own asks at the shop.</p>}
      </GameOverlay>}

      {overlay === 'shop' && <GameOverlay eyebrow="Sal's Tackle" title="Tackle shop" backdrop={shopBackdrop} onClose={() => setOverlay(null)}>
        <NpcDialogue npc="shopkeeper" line={shopkeeperLine({ gameProfile, event: shopEvent, personalBests, bounties })} />
        {upgradeError && <p className="form-error">{upgradeError}</p>}
        <div className="upgrade-grid">
          {UPGRADE_TRACKS.map((track) => {
            const level = gameProfile[track.column] || 1;
            const maxed = level >= MAX_UPGRADE_LEVEL;
            const cost = upgradeCost(level);
            const rebuilt = gameProfile.rebuilds?.[track.key] || 0;
            return <div className="upgrade-card" key={track.key}>
              <img className="upgrade-icon" src={GEAR_ICONS[track.key]} alt="" />
              <strong>{track.label}</strong>
              <span className="upgrade-level">LV {level}{maxed ? ' · MAX' : ''}</span>
              <p>{track.blurb}</p>
              {rebuilt > 0 && <span className="upgrade-rebuilt" title={`Rebuilt ${rebuilt} time${rebuilt === 1 ? '' : 's'}: plays ${rebuilt * 0.5} levels above its number`}>{Array.from({ length: rebuilt }, (_, index) => <img key={index} className="chrome-glyph" src={UI_GLYPHS.star} alt="★" />)}</span>}
              {maxed && rebuilt < MAX_REBUILDS
                ? <button className="button button-quiet is-rebuild" type="button" disabled={upgradeBusy} onClick={() => handleRebuild(track.key)}>{`Rebuild · ${rebuildCost(rebuilt)} pts`}</button>
                : <button className="button button-quiet" type="button" disabled={maxed || upgradeBusy} onClick={() => handleUpgrade(track.key)}>{maxed ? 'Rebuilt out' : `Upgrade · ${cost} pts`}</button>}
            </div>;
          })}
        </div>
        <section className="shop-club" aria-label="Charter club">
          <span className="eyebrow">CHARTER CLUB</span>
          <p>{charterMember ? "You're a member: every charter is free." : `A one-off ${CHARTER_CLUB_COST} points and every charter on the map is free, for good.`}</p>
          {!charterMember && <button className="button button-quiet" type="button" disabled={upgradeBusy} onClick={handleCharterClub}>{`Join · ${CHARTER_CLUB_COST} pts`}</button>}
        </section>
        <div className="shop-boards">
          <section className="shop-board" aria-label="Sal's quests">
            <span className="eyebrow">SAL'S WALL</span>
            {shopQuests.map((quest) => {
              const state = questState(quests, quest.key);
              return <div className={`quest-card ${questClass(quest, state)}`} key={quest.key}>
                <strong>{quest.title}</strong>
                <p>{quest.brief} <em>{quest.hint}</em></p>
                <p className="quest-goal"><strong>To do:</strong> {questGoalLabel(quest, quests)} <strong>Reward:</strong> {questRewardLabel(quest)}.</p>
                <span className="quest-progress">{questProgressLabel(quest, quests)}</span>
                {state.done && !state.claimed && <button type="button" className="button button-quiet" disabled={questBusy} onClick={() => handleQuestTurnIn(quest.key)}>Turn in · {quest.reward.points} pts</button>}
              </div>;
            })}
          </section>
          <section className="shop-board" aria-label="Fly shop">
            <span className="eyebrow">FLY SHOP</span>
            <div className={`quest-card fly-rod-card ${gameProfile.fly_rod ? 'is-done' : ''}`}>
              <img className="fly-rod-icon" src={FLY_ROD_ICON} alt="" />
              <strong>{FLY_ROD.label}</strong>
              <p>{FLY_ROD.blurb}</p>
              {gameProfile.fly_rod
                ? <p className="fly-rod-owned"><strong>Owned</strong> The flies are on the dock at the river, the lake and the flats.</p>
                : <button type="button" className="button button-quiet" disabled={flyRodBusy} onClick={handleFlyRodPurchase}>Buy · {FLY_ROD.cost} pts</button>}
            </div>
          </section>
          {/* (Not a "bounty": that word is Cap'n Ray's weekly asks, on the Quests board.) */}
          <section className="shop-board" aria-label="Real catches">
            <span className="eyebrow">REAL CATCHES</span>
            <div className="quest-card">
              <strong>Your logbook pays here</strong>
              <p>Every fish you log for Fish Year is worth {bounties[0]?.points || 15} tackle points at the counter, once.</p>
              <span className="quest-progress">{bounties.length === 0 ? 'Nothing new to claim' : `${bounties.length} to claim · ${bounties.length * (bounties[0]?.points || 15)} pts`}</span>
              <button type="button" className="button button-quiet" disabled={bounties.length === 0 || bountyBusy} onClick={handleBountyClaim}>Cash them in</button>
            </div>
          </section>
        </div>
        <p className="dock-hint">Lures are on the dock — pick one there, or unlock it from its chip.</p>
      </GameOverlay>}

      {overlay === 'outfitter' && <GameOverlay eyebrow="Marina's Outfitters" title="Apparel" backdrop={outfitterBackdrop} scrim={DARK_ROOM_SCRIM} onClose={() => setOverlay(null)}>
        <NpcDialogue npc="outfitter" line={outfitterLine({ gameProfile, event: outfitEvent })} />
        <div className="outfit-fitting">
          <div className="outfit-preview"><AnglerPreview look={look} /><span className="eyebrow">YOU</span></div>
          <div className="outfit-you">
            <section className="outfit-group" aria-label="Skin tone">
              <span className="eyebrow">SKIN</span>
              <div className="swatches">
                {Object.entries(SKIN_TONES).map(([key, tone]) => <button key={key} type="button" className={`swatch ${look.skin === key ? 'is-on' : ''}`} style={{ background: `rgb(${tone.rgb.join(',')})` }} aria-label={`${tone.label} skin`} aria-pressed={look.skin === key} disabled={outfitBusy} onClick={() => handleLook({ skin: key })} />)}
              </div>
            </section>
            {/* One head of hair and one beard are drawn on him, so what there is to choose is
                their colour — it dyes both together. */}
            <section className="outfit-group" aria-label="Hair and beard">
              <span className="eyebrow">HAIR &amp; BEARD</span>
              <div className="swatches">
                {Object.entries(HAIR_COLORS).map(([key, color]) => <button key={key} type="button" className={`swatch ${look.hair === key ? 'is-on' : ''}`} style={{ background: `rgb(${color.rgb.join(',')})` }} aria-label={`${color.label} hair`} aria-pressed={look.hair === key} disabled={outfitBusy} onClick={() => handleLook({ hair: key })} />)}
              </div>
            </section>
          </div>
        </div>
        {SLOTS.map((slot) => <section key={slot} className="outfit-rack" aria-label={SLOT_LABELS[slot]}>
          <span className="eyebrow">{SLOT_LABELS[slot].toUpperCase()}</span>
          <div className="rack-items">
            {itemsFor(slot).map((item) => {
              const owned = isOwned(item.key, wardrobe);
              const worn = look[slot] === item.key;
              const status = worn ? 'Wearing' : owned ? 'Owned' : `${item.cost} pts`;
              return <button
                key={item.key}
                type="button"
                className={`rack-item ${worn ? 'is-worn' : ''} ${owned ? '' : 'is-locked'}`}
                disabled={outfitBusy || worn}
                aria-pressed={worn}
                aria-label={`${item.label} · ${status}`}
                onClick={() => (owned ? handleLook({ [slot]: item.key }) : handleApparelPurchase(item.key, slot, item.label))}
              >
                <span className="rack-swatch">{slot === 'pet' ? <PetPreview petKey={item.key} /> : slot === 'decor' ? <DecorPreview decorKey={item.key} /> : <AnglerPreview look={{ ...look, [slot]: item.key }} small label="" />}</span>
                <strong>{item.label}</strong>
                <span>{status}</span>
              </button>;
            })}
          </div>
        </section>)}
      </GameOverlay>}

      {overlay === 'almanac' && <GameOverlay eyebrow="Field guide" title="Almanac" backdrop={trophyWallBackdrop} scrim={DARK_ROOM_SCRIM} onClose={() => setOverlay(null)}>
        <p className="almanac-progress"><strong>{almanacCaught}</strong> of <strong>{almanacTotal}</strong> species landed — {grades.gold} gold, {grades.silver} silver, {grades.bronze} bronze. A record past the middle of a species' size range is silver, near the top gold. {period === 'night' ? 'Night feeders are marked.' : 'Some only feed after dark.'} It's {SEASON_LABELS[season].toLowerCase()}: fish that are only in for part of the year say when.</p>
        {BIOME_LIST.map((ground) => {
          const unlocked = biomeUnlocked(ground.key, quests);
          return <section key={ground.key} className={`almanac-biome ${unlocked ? '' : 'is-locked'}`} aria-label={unlocked ? ground.label : 'Locked ground'}>
            <h3>{unlocked ? ground.label : '???'} <small>{ground.species.filter((species) => records[species]).length} / {ground.species.length}</small></h3>
            <div className="almanac-grid">
              {ground.species.map((species) => {
                const record = records[species];
                const rarity = rarityOf(species);
                const seasons = SEASONS[species];
                const here = inSeason(species, season);
                return <div key={species} className={`almanac-card ${record ? 'is-known' : 'is-unknown'} ${here ? '' : 'is-away'}`} data-species={species} data-in-season={here ? 'yes' : 'no'}>
                  <PixelFish species={species} />
                  <strong>{record && unlocked ? speciesLabel(species) : '???'}</strong>
                  <span className="almanac-meta">
                    <i className="rarity-dot" style={{ background: RARITY_INFO[rarity].color }} title={RARITY_INFO[rarity].label} />
                    {/* How big is the trophy case's to say (one card a species); here a landed fish wears its grade. */}
                    {RARITY_INFO[rarity].label}
                    {record && <i className={`grade-pip is-${sizeGrade(species, record.size_in)}`} title={`${GRADE_LABELS[sizeGrade(species, record.size_in)]} record`} data-grade={sizeGrade(species, record.size_in)} />}
                    {NOCTURNAL.includes(species) && <img className="chrome-glyph almanac-night" src={UI_GLYPHS.moon} alt="Feeds after dark" title="Feeds after dark" />}
                    {species === derby.species && <img className="almanac-flag" src={DERBY_FLAG} alt="Derby target" />}
                  </span>
                  {seasons && <span className={`almanac-season ${here ? 'is-in' : 'is-away'}`}>{here ? `In now · ${seasons.map((name) => SEASON_LABELS[name].toLowerCase()).join(', ')}` : `Back in ${SEASON_LABELS[seasons[0]].toLowerCase()}`}</span>}
                </div>;
              })}
            </div>
          </section>;
        })}
      </GameOverlay>}

      {overlay === 'trophies' && <GameOverlay eyebrow="Trophy case" title="Real bests and game bests" backdrop={trophyWallBackdrop} scrim={DARK_ROOM_SCRIM} onClose={() => setOverlay(null)}>
        <section className="derby-board" aria-label="Club derby">
          <div className="derby-head">
            <img src={DERBY_FLAG} alt="" />
            <div>
              <span className="eyebrow">CLUB DERBY · {derby.key}</span>
              <h3>Biggest {speciesLabel(derby.species).toLowerCase()} this week</h3>
              <small>Found in {derby.grounds.map((ground) => BIOMES[ground].label).join(', ')}. Resets Monday.</small>
              <p className="derby-prize"><span className="derby-prize-flag" style={{ backgroundImage: `url(${GOLDEN_PENNANT.src})`, backgroundSize: `${GOLDEN_PENNANT.frames * 100}% 100%` }} /><strong>Prize: {PENNANT_PRIZE.name}.</strong> {PENNANT_PRIZE.blurb}{champion ? ' You are the defending champion.' : ''}</p>
            </div>
            <PixelFish species={derby.species} className="derby-fish" />
          </div>
          {derbyLeaders === null && <p className="month-empty">Checking the board...</p>}
          {derbyLeaders?.length === 0 && <p className="month-empty">Nobody has landed one yet this week. First on the board wins bragging rights.</p>}
          {derbyLeaders?.length > 0 && <ol className="derby-list">
            {derbyLeaders.slice(0, 10).map((row, index) => <li key={row.userId} className={row.userId === profile?.id ? 'is-me' : ''}>
              <span className="derby-rank">{index + 1}</span>
              <span className="mini-avatar">{row.avatarUrl ? <Photo src={row.avatarUrl} alt="" fallback={row.anglerName.slice(0, 1).toUpperCase()} /> : row.anglerName.slice(0, 1).toUpperCase()}</span>
              <span className="derby-name">{row.anglerName}</span>
              <strong>{sizeLabel(row.sizeIn)}</strong>
            </li>)}
          </ol>}
        </section>
        <section className="club-records" aria-label="Club records">
          <span className="eyebrow">CLUB RECORDS{clubRecords ? ` · you hold ${clubRecords.filter((row) => row.userId === profile?.id).length}` : ''}</span>
          {clubRecords === null && <p className="month-empty">Checking the board...</p>}
          {clubRecords?.length === 0 && <p className="month-empty">No club records yet. The first of each species to be landed takes it.</p>}
          {clubRecords?.length > 0 && <ul>
            {clubRecords.map((row) => <li key={row.species} className={`club-record ${row.userId === profile?.id ? 'is-me' : ''}`} data-species={row.species}>
              <PixelFish species={row.species} />
              <div>
                <strong>{speciesLabel(row.species)}</strong>
                <span>{sizeLabel(row.sizeIn)} · {row.userId === profile?.id ? 'yours' : row.anglerName}</span>
                <i className="club-record-bar"><b style={{ width: `${Math.round(recordFraction(row.species, row.sizeIn) * 100)}%` }} /></i>
              </div>
            </li>)}
          </ul>}
        </section>
        {(gameProfile.tags || []).length > 0 && <section className="tag-shelf" aria-label="Fish tags">
          <span className="eyebrow">FISH TAGS · {gameProfile.tags.length}</span>
          <p className="tag-shelf-note">Fish another member caught before you did. One in twenty-five carries a tag.</p>
          <ul>
            {[...gameProfile.tags].reverse().map((tag, index) => <li key={`${tag.catch_id || index}`} className="fish-tag"><PixelFish species={tag.species} /><strong>{speciesLabel(tag.species)}</strong><span>{tag.from}'s, {new Date(tag.at).toLocaleDateString()}</span></li>)}
          </ul>
        </section>}
        <section className="junk-shelf" aria-label="Flotsam shelf">
          <span className="eyebrow">FLOTSAM SHELF · {(gameProfile.junk_found || []).length} / {[...new Set(JUNK_ROSTER)].length}</span>
          <ul>
            {[...new Set(JUNK_ROSTER)].map((piece) => {
              const found = (gameProfile.junk_found || []).includes(piece);
              return <li key={piece} className={`junk-card ${found ? 'is-found' : 'is-unknown'}`} data-junk={piece}><PixelFish species={piece} /><strong>{found ? speciesLabel(piece) : '???'}</strong></li>;
            })}
          </ul>
        </section>
        {(gameProfile.derby_wins || []).length > 0 && <section className="derby-ribbons" aria-label="Derby wins">
          <span className="eyebrow">DERBY WINS</span>
          <ul>
            {[...gameProfile.derby_wins].reverse().map((week) => {
              const monday = dateOfWeekKey(week);
              const won = monday ? derbyFor(monday) : null;
              return <li key={week} className="derby-ribbon"><span className="derby-ribbon-flag" style={{ backgroundImage: `url(${GOLDEN_PENNANT.src})`, backgroundSize: `${GOLDEN_PENNANT.frames * 100}% 100%` }} /><strong>{week}</strong><span>{won ? `Biggest ${speciesLabel(won.species).toLowerCase()}` : 'Club derby'}</span></li>;
            })}
          </ul>
        </section>}
        {trophies.length === 0 && realTrophies.length === 0 ? <p className="month-empty">Nothing on the wall yet — cast a line, or log a real personal best on your profile.</p> : <div className="trophy-grid">
          {realTrophies.map((entry) => <div className="trophy-card is-real" key={entry.id}>
            {entry.photoUrl ? <Photo className="trophy-photo" src={entry.photoUrl} alt={entry.species} fallback={<PixelFish species={entry.icon} />} /> : <PixelFish species={entry.icon} />}
            <span className="rarity-tag is-real">Real PB</span>
            <strong className="trophy-name">{entry.species}</strong>
            <span className="trophy-size">{entry.sizeLabel || 'Logged for real'}</span>
          </div>)}
          {trophies.map((entry) => <div className="trophy-card" key={entry.id}>
            <PixelFish species={entry.species} />
            <span className="rarity-tag" style={{ background: RARITY_INFO[entry.rarity]?.color, color: RARITY_INFO[entry.rarity]?.text }}>{RARITY_INFO[entry.rarity]?.label || entry.rarity}</span>
            <strong className="trophy-name">{speciesLabel(entry.species)}</strong>
            <span className="trophy-size">{entry.size_label}{entry.points_earned == null ? '' : ` · +${entry.points_earned} pts`}</span>
            {sizeGrade(entry.species, entry.size_in) && <span className={`grade-tag is-${sizeGrade(entry.species, entry.size_in)}`}>{GRADE_LABELS[sizeGrade(entry.species, entry.size_in)]}</span>}
          </div>)}
        </div>}
      </GameOverlay>}
      </div>
    </div>
  </main>;
}
