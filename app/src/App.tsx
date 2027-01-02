import { useCurrentWeather } from './components/useCurrentWeather'
import './components/FaceMaterials.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { Shuffle, Clock, CloudRain, CloudSun, Sun, Cloud, Moon, Snowflake, LayoutGrid, Star, ArrowUpRight, LocateFixed, Info, RotateCw, RotateCcw, X, Heart, Navigation, CalendarClock, User, ArrowRight } from 'lucide-react'

// subtle haptic on commit/save (Android/Chrome; iOS Safari ignores navigator.vibrate)
const haptic = (ms = 10) => { try { navigator.vibrate?.(ms) } catch { /* unsupported */ } }
import type { Mode, Pick, SwipeDir } from './types'
import { MODES, MODE_META, classify, applyMode, rankPicks, diversify, orderServed, moreLikeOrder, weekendFrom, modeSpecOf, tempForPick, type DayWx, type WeekendWx, type ModeSpec } from './weather/modes'
import { CITIES, DEFAULT_CITY, cityByKey, cityByName, nearestCity, type City } from './data/cities'
import { AmbientField } from './weather/AmbientField'
import { GlassField } from './weather/GlassField'
import { GlassForecast } from './weather/GlassForecast'
import { GLASS_LABELS, GLASS_SCENES, type GlassScene } from './weather/glass'
import { PHASES, daylightAt, type Phase } from './weather/daylight'
import { nowStop, windOf } from './weather/hourly'
import { airFor } from './weather/air'
import { deckForHour } from './weather/scrubDeck'
import { neverTwoGlass } from './weather/glassDeck'
import { FACE_DEFAULT_KEY, dealHouseMoves, forcedMove, resolveFace, type HouseMove } from './lib/house-face'
import { FaceContext } from './lib/face-context'
import { TimeScrub } from './weather/TimeScrub'
import { useHourly } from './components/useHourly'
import { useDaylight } from './components/useDaylight'
import type { Look } from './weather/ambientEngine'
import { APP_VERSION } from './version'
import { SwipeStack } from './components/SwipeStack'
import { ListView } from './components/ListView'
import { Feedback } from './components/Feedback'
import { Itinerary } from './components/Itinerary'
import { FanView } from './components/FanView'
import { CardDetail } from './components/CardDetail'
import { Intro } from './components/Intro'
import { InputsSheet } from './components/InputsSheet'
import { AccountSheet } from './components/AccountSheet'
import { LaterRows, AskWent } from './components/LaterShelf'
import type { SaveEntry } from './lib/account'
import { type Pile, arrivesLabel, isOver, libraryShelf, loadPlan, movePile, persistPlan } from './lib/plan'
import { useAccount } from './lib/useAccount'
import { accountOn } from './lib/account'
import { FilterSheet } from './components/FilterSheet'
import { ShareSheet } from './components/ShareSheet'
import { MatchGame } from './components/MatchGame'
import { Calibrate } from './components/Calibrate'
import { Onboarding } from './components/Onboarding'
import { KEY_ONBOARDED, KEY_PROFILE, shouldOnboard } from './onboarding'
import { Triage } from './components/Triage'
import { CURATE_DOOR } from './curateDoor'
import { DISTRICTS, resolveGeo, originAt, type District, type Origin } from './lib/geo'
import type { Freshness } from './types'

// a partner-shared weekend arrives as ?w=id,id,id&from=Name
const SHARED_IDS = (() => {
  const w = new URLSearchParams(window.location.search).get('w')
  return w ? new Set(w.split(',').filter(Boolean)) : null
})()
const SHARED_FROM = (() => {
  const f = new URLSearchParams(window.location.search).get('from')
  return f ? f.trim().slice(0, 24) : null
})()
// `&m=1` marks the RETURN leg of the boomerang: the partner swiped your picks and sent their
// matches BACK. Same ?w=codes shape, but we greet it as a confirmation ("you're matched") and
// skip relaunching the swipe game (you'd just be re-swiping your own picks). The breadcrumb.
const SHARED_CONFIRM = new URLSearchParams(window.location.search).get('m') === '1'
// `&r=` = the relay round id riding an invite: the recipient's matches POST back to the relay
// under this id (lib/relay), so the SENDER's app can pull the return leg without the manual
// link-back. Shape-checked here so a mangled param can never reach the worker.
const SHARED_ROUND = (() => {
  const r = new URLSearchParams(window.location.search).get('r')
  return r && /^[a-z0-9]{6,24}$/.test(r) ? r : null
})()
// FUNNEL — module scope so each fires exactly once per page load. 'return-leg' is the metric
// that matters (a completed boomerang); 'link-open' is its top-of-funnel.
initMetrics()
// THE FRIDAY BRIEF'S "Was this a good weekend?" (scripts/brief-aplus.ts): each answer is a link here
// with ?fb=up|down — counted, then taken off the URL so a reload or a share never counts twice. It is a
// tally for now; writing the answer into the reader's taste waits for the signed-in brief.
{
  const q = new URLSearchParams(location.search), fb = q.get('fb')
  if (fb === 'up' || fb === 'down') {
    track(fb === 'up' ? 'brief-spot-on' : 'brief-not-for-me')
    q.delete('fb'); q.delete('wk')
    history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash)
  }
}
if (SHARED_CONFIRM) track('return-leg')
else if (SHARED_IDS) track('link-open')
// MVP surface gate (V.5): the trimmed product is the default — one view (Stack), one
// ambient look, Amsterdam only. `?dev=1` reveals the full exploration surface (all views,
// the ambient-look switcher, the city picker) for working sessions. Full version frozen
// at /wkndr/versions/v4-10/.
const DEVUI = new URLSearchParams(window.location.search).has('dev')
// house-face study: `?move=ledger` sets every no-photo card in one move (lib/house-face.ts)
const FORCED_MOVE = forcedMove(new URLSearchParams(window.location.search).get('move'))
// Current ISO-ish week index. Drives the evergreen rotation so the deep library
// (~84 always-good picks) surfaces a DIFFERENT slice each week automatically — without
// it, the same dozen always led and the feed felt identical week over week.
const WEEK = Math.floor(Date.now() / 6.048e8)

// the header degrees take on the live weather's hue — a cool day reads cool, a hot day warm —
// so the number itself signals the mood (muted tints, readable on the cream pill)
const TEMP_TINT: Record<Mode, string> = {
  HOT: '#c2310e', WARM: '#b5791f', COOL: '#3f7d74', COLD_WET: '#4a6491', VOLATILE: '#7a5a7a',
}
// the card GRADE's weather-tint strength (--tint-x): multiplies the per-mode colour wash
// on every card face + the when stamp. Ships at Subtle (1 — the subtlest that still reads);
// 0 is exactly the pre-tint look. The ?dev=1 slider sweeps the range so Ness picks by eye.
const TINT_PRESETS = [
  { label: 'Off', x: 0 },
  { label: 'Subtle', x: 1 },
  { label: 'Medium', x: 1.6 },
  { label: 'Strong', x: 2.4 },
]
import { CATEGORY_LABEL, type Category } from './types'
import { rotsInPlace, fixWhen, whenDayGroup, whenSortKey, whenTime, whenIsPast, whenLooksBroken, upcomingWeekendEnd } from './lib/when'
import { effectiveFreshness } from './lib/freshness'
import { confirmLink, inShared } from './lib/share'
import { fetchRound, relayOn, resolveSentRound, roundReady, sentRounds } from './lib/relay'
import { sanePicks } from './lib/feed'
import { fetchOverrides, applyOverrides } from './lib/overrides'
import { mergeWings, fetchWings } from './lib/wings'
import { cardImageOf, cssUrl } from './lib/image'
import { dataBase, dataUrl } from './lib/data'
import { initMetrics, track } from './lib/metrics'
import { FEEDBACK_FORM } from './components/Feedback'
import {
  type Taste, applySwipe, revertSwipe, applyMoreLikeThis, hasTaste, loadSaved, loadTaste, persistSaved, persistTaste,
  loadSwiped, persistSwiped, KEY_SWIPED,
} from './taste'
import './App.css'
import './weather/GlassShell.css'

// `filter` is now just the top-level MODE (browse / saved / shared). The category + when axes are
// MULTI-SELECT sets layered on top — tick several and they combine (a union).
type Filter = 'all' | 'saved' | 'shared'
type CatKey = 'kids' | Category               // category sheet keys (kids = a cross-cut)
type FilterOpt = { key: CatKey | 'all'; label: string; count: number }
// the WHEN axis — time-sensitivity + two evergreen "tiers" (classic = well-known staples,
// bespoke = cooler/curated finds) so you can browse the library by flavour.
type When = Freshness | 'classic' | 'bespoke'   // selectable when-keys (no 'all' — empty set = any time)
type WhenKey = When | 'all'
// the WHERE axis (V.11) — districts, plus a "near me first" SORT that rides alongside them.
// Filtering and sorting are deliberately different gestures here: a district narrows the pool,
// near-me only reorders it. See lib/geo.ts for why (the pool is too thin to hard-gate twice).
type WhereKey = District | 'all'
type WhenOpt = { key: WhenKey; label: string; count: number }
type WhereOpt = { key: WhereKey; label: string; count: number }

// the city we boot into: ?city= override, else the default (Amsterdam). Live geolocation
// can switch it later (goLive) if it lands somewhere we have a feed for.
const INITIAL_CITY: City =
  cityByKey(new URLSearchParams(window.location.search).get('city')) ?? DEFAULT_CITY

type View = 'stack' | 'list' | 'fan'
// `temp` is the headline number; `label` is the window it describes ("This weekend" / a
// preview). The live forecast describes the COMING WEEKEND, not the current hour.
interface Wx { temp: number; hi: number; lo: number; city: string; label?: string; pop?: number }

// Pick the upcoming weekend (Sat+Sun) out of a daily forecast's date list. If today is the
// weekend, use today onward. Returns the indices into the daily arrays + a human label.
function weekendWindow(times: string[]): { idx: number[]; label: string } {
  const dow = times.map((t) => new Date(`${t}T12:00:00`).getDay())   // 0 Sun … 6 Sat
  const mon = (t: string) => new Date(`${t}T12:00:00`).toLocaleDateString('en', { month: 'short' })
  const dayNum = (t: string) => new Date(`${t}T12:00:00`).getDate()
  const shortDay = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  let idx: number[] = []
  if (dow[0] === 0) idx = [0]                                         // today is Sun → this weekend = today
  else if (dow[0] === 6) idx = dow[1] === 0 ? [0, 1] : [0]            // today is Sat
  else {
    const s = dow.indexOf(6)                                         // next Saturday
    if (s === -1) { const su = dow.indexOf(0); idx = su === -1 ? [0] : [su] }
    else idx = (s + 1 < dow.length && dow[s + 1] === 0) ? [s, s + 1] : [s]
  }
  const a = idx[0], b = idx[idx.length - 1]
  // Compact, un-truncatable date for the header pill. The app is ABOUT weekends, so a range
  // doesn't need the redundant "Sat–Sun ·" prefix — "13–14 Jun" already reads as that weekend
  // and fits beside the temp with room. A single day keeps its (short) weekday for clarity.
  const label = idx.length > 1
    ? `${dayNum(times[a])}–${dayNum(times[b])} ${mon(times[b])}`
    : `${shortDay[dow[a]]} ${dayNum(times[a])} ${mon(times[a])}`
  return { idx, label }
}

// representative figures for the "preview a different forecast" what-if pills
const DEMO: Record<Mode, Wx> = {
  HOT: { temp: 27, hi: 31, lo: 19, city: 'Amsterdam' },
  WARM: { temp: 19, hi: 22, lo: 12, city: 'Amsterdam' },
  COOL: { temp: 11, hi: 13, lo: 6, city: 'Amsterdam' },
  COLD_WET: { temp: 7, hi: 9, lo: 4, city: 'Amsterdam' },
  VOLATILE: { temp: 21, hi: 24, lo: 15, city: 'Amsterdam' },
}

// the ambient field looks the user can switch between (persisted to localStorage).
// V2: a fresh set of five — flip through them to judge.
const FIELD_OPTS: { key: Look; label: string }[] = [
  { key: 'glass', label: 'Glass' },
  { key: 'silk', label: 'Silk' },
  { key: 'auras', label: 'Auras' },
  { key: 'riso', label: 'Riso' },
  { key: 'forms', label: 'Forms' },
  { key: 'agradient', label: 'A Gradient' },
  { key: 'off', label: 'CSS' },
]
// the seeded looks expose a "Randomize" button (A Gradient is a continuous shader — no seed)
const SEEDED_FIELDS: Look[] = ['auras', 'riso', 'forms']

// LAST-KNOWN WEATHER (2026-08-30, Ness: "when I reload the app, I see a flash of the old
// background"): the boot default was DEMO.HOT, so every reload painted the amber heat field for
// the second or two the forecast took — on a rainy day, a flash of sunshine that called the whole
// weather-brain into question. goLive() now caches its result; the next boot opens ON the last
// real weather and the fetch only ever needs to correct it, which it almost never visibly does.
// 12h cap: weather a day old is a guess again — past it, fall back to a SEASON guess rather than
// HOT (the one default that is wrong most dramatically most often in Amsterdam).
const WX_CACHE_KEY = 'wkndr.lastwx.v1'
interface CachedWx { mode: Mode; wx: Wx; ts: number }
function seasonMode(): Mode {
  const m = new Date().getMonth()   // Amsterdam seasons, coarse: Jun–Aug warm, the rest cool
  return m >= 5 && m <= 7 ? 'WARM' : 'COOL'
}
function lastKnownWx(): { mode: Mode; wx: Wx } {
  try {
    const c = JSON.parse(localStorage.getItem(WX_CACHE_KEY) || '') as CachedWx
    if (c && c.mode in DEMO && c.wx && Date.now() - c.ts < 12 * 36e5) return { mode: c.mode, wx: c.wx }
  } catch { /* first visit / cleared storage */ }
  const m = seasonMode()
  return { mode: m, wx: DEMO[m] }
}
function rememberWx(mode: Mode, wx: Wx) {
  try { localStorage.setItem(WX_CACHE_KEY, JSON.stringify({ mode, wx, ts: Date.now() } satisfies CachedWx)) } catch { /* private mode */ }
}

/** V.12: the page comes to life on every open — the intro, then the deal (see the intro state); ?intro=0 skips it */
const GLASS_BUILD = true

/** The newest of several ISO times. The detail's "listing checked …" line took the curation board's last
 *  override time whenever one existed — even when the feed had been restamped since — so a card checked
 *  that morning read "checked 45 days ago" (2026-09-20). */
function latestIso(...isos: (string | null | undefined)[]): string | undefined {
  const ts = isos.map((x) => (x ? Date.parse(x) : NaN)).filter(Number.isFinite)
  return ts.length ? new Date(Math.max(...ts)).toISOString() : undefined
}

export default function App() {
  const [boot] = useState(lastKnownWx)   // read ONCE — a re-render must not re-read storage
  const [mode, setMode] = useState<Mode>(boot.mode)
  // one view in the MVP — the Stack. (Fan/List live behind ?dev=1.) A shared-link recipient
  // goes through the match overlay, then lands on the full Stack (never boxed into the set).
  // EXCEPTION: the boomerang RETURN leg (m=1) opens straight into the LIST — the confirmed plans
  // you both picked read as an agenda you'd act on, not a deck to swipe through again.
  const [view, setView] = useState<View>(SHARED_CONFIRM ? 'list' : 'stack')
  const [wx, setWx] = useState<Wx>(boot.wx)
  // the weekend split apart into its two days — null until a real forecast lands, and null is
  // the honest state: the demo/what-if pills carry one representative figure, not two real days,
  // so they keep the single-mode ranking rather than inventing a Saturday and a Sunday.
  const [weekend, setWeekend] = useState<WeekendWx | null>(null)
  const [live, setLive] = useState(false)        // true once the real forecast loads
  const [swiped, setSwiped] = useState<Set<string>>(() => (new URLSearchParams(location.search).get('fresh') === '1' ? new Set() : loadSwiped()))   // persisted — declines survive a refresh; ?fresh=1 starts over on load
  const [saved, setSaved] = useState<Set<string>>(() => loadSaved())   // persisted
  const [taste, setTaste] = useState<Taste>(() => loadTaste())         // persisted taste profile
  const [toast, setToast] = useState<{ text: string; save?: boolean } | null>(null)
  // the last stack swipe, kept briefly so it can be UNDONE (Norman: error recovery)
  const [undoable, setUndoable] = useState<{ pick: Pick; dir: SwipeDir; wasSaved: boolean } | null>(null)
  const [undoShown, setUndoShown] = useState(false)   // surfaces only after you PAUSE — never mid-flurry
  const undoTimer = useRef<number | null>(null)
  const [locating, setLocating] = useState(false)   // weather/location fetch in flight
  const [visits] = useState(() => {                  // for progressive-reduction of hints
    const v = Number(localStorage.getItem('wkndr.visits') || 0) + 1
    localStorage.setItem('wkndr.visits', String(v))
    return v
  })
  const flash = (text: string, save = false) => setToast({ text, save })
  const [seed, setSeed] = useState(0)            // 0 = forecast order; bumped by Refresh
  const [dealKey, setDealKey] = useState(0)      // bump → stack re-deals (refresh signal)
  const [matching, setMatching] = useState(false)   // match-mode overlay
  const [calibrating, setCalibrating] = useState(false)   // "Tune WKNDR" micro-deck (dev prototype)
  // ONBOARDING (phase 1, onboarding.ts): a minute to learn your taste, on the first open only —
  // after the intro, before the deck. ?onboard=1 forces it (judging on a phone that's been through),
  // ?onboard=0 suppresses it. Never over a shared round or the curation door.
  const [onboarding, setOnboarding] = useState(() => shouldOnboard({
    search: location.search, visits, hasTaste: hasTaste(loadTaste()),
    onboarded: !!localStorage.getItem(KEY_ONBOARDED), shared: !!SHARED_IDS, curate: !!CURATE_DOOR,
  }))
  // Airlock triage deck — the board's notebook (dev prototype). Reached from the ?dev=1 menu
  // only: since V.11.12 the curate door opens the letter (/curate/) on every screen width, so
  // this no longer auto-opens on a phone (curateDoor.ts).
  const [triaging, setTriaging] = useState(false)
  const matchLaunched = useRef(false)
  const matchingRef = useRef(false)                 // read by the relay poll (its effect mounts once)
  const [detail, setDetail] = useState<Pick | null>(null)  // open card detail
  // where the detail should expand FROM (the tapped card's on-screen rect) — App Store style.
  // null → fall back to a centred grow. Cleared on close.
  const [detailOrigin, setDetailOrigin] = useState<DOMRect | null>(null)
  const openDetail = (p: Pick, origin?: DOMRect) => { setDetailOrigin(origin ?? null); setDetail(p) }
  // "MORE LIKE THIS" (V.9.3): the deck is bent around this pick while set — see moreLikeThis()
  const [moreLike, setMoreLike] = useState<Pick | null>(null)
  const [inputsOpen, setInputsOpen] = useState(false)      // "what's feeding this" sheet
  const [filter, setFilter] = useState<Filter>(SHARED_IDS ? 'shared' : 'all')  // mode: browse / saved / shared
  const [cats, setCats] = useState<CatKey[]>([])           // What: multi-select categories (empty = all)
  // The app IS about the coming weekend, so it opens on it rather than on "any time" — the
  // promise made concrete on arrival. Costs breadth: only ~18 of 80 picks are weekend-dated,
  // and a non-empty When also switches `shown` off the endless live+canon rotation. The
  // evergreen escape below is what buys that back — one tap, counted, when the deck runs dry.
  const DEFAULT_WHENS: When[] = ['weekend']
  const [whens, setWhens] = useState<When[]>(DEFAULT_WHENS)   // When: multi-select time/tier (empty = any time)
  const [wheres, setWheres] = useState<District[]>([])     // Where: multi-select districts (empty = anywhere)
  const [nearMe, setNearMe] = useState(false)              // Where: the near-first SORT (not a filter)
  // Your position, for distances. Set by the SAME grant that fetches the weather (goLive) — one
  // permission, both jobs. Null until you've asked; near-me stays inert and honest until then.
  const [origin, setOrigin] = useState<Origin | null>(null)
  const [shareOpen, setShareOpen] = useState(false)        // "My Weekend" share sheet
  // The third-save checkpoint — the ONE mid-deck moment (an overlay, so the deck never
  // shifts). Replaces the persistent share-nudge banner: matching's journey entry now
  // rides the win ("three saves = a weekend") instead of nagging from save #1. Once per
  // weekend per device; the weekend key rolls with the feed.
  const [checkpoint, setCheckpoint] = useState(false)
  const checkpointKey = () => 'wkndr.checkpoint.' + upcomingWeekendEnd().toISOString().slice(0, 10)
  // THE INTENT PROMPT — the mom-test question, asked in-flow after 10 swipes, once ever per
  // device: "would you actually do any of these?" Sentiment lands in the same Formspree inbox
  // as the feedback widget (field `prompt: weekend-intent`) + a funnel event. 'done' persists.
  const swipeCount = useRef(0)
  const [intent, setIntent] = useState<'idle' | 'ask' | 'thanks' | 'done'>(
    () => (localStorage.getItem('wkndr.intent') ? 'done' : 'idle'),
  )
  const answerIntent = (a: 'yes' | 'no') => {
    localStorage.setItem('wkndr.intent', a)
    track(a === 'yes' ? 'intent-yes' : 'intent-no')
    fetch(FEEDBACK_FORM, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ prompt: 'weekend-intent', answer: a, version: APP_VERSION, city: city.key, ua: navigator.userAgent }),
    }).catch(() => { /* fire-and-forget */ })
    setIntent('thanks')
    window.setTimeout(() => setIntent('done'), 1600)
  }
  const dismissIntent = () => { localStorage.setItem('wkndr.intent', 'dismissed'); setIntent('done') }
  // toggle helpers for the multi-select sheets ('all'/'any' clears the set)
  const toggleCat = (k: CatKey | 'all') => setCats((p) => k === 'all' ? [] : p.includes(k) ? p.filter((x) => x !== k) : [...p, k])
  const toggleWhen = (k: WhenKey) => setWhens((p) => k === 'all' ? [] : p.includes(k) ? p.filter((x) => x !== k) : [...p, k])
  const toggleWhere = (k: WhereKey) => setWheres((p) => k === 'all' ? [] : p.includes(k as District) ? p.filter((x) => x !== k) : [...p, k as District])
  const [filterOpen, setFilterOpen] = useState(false)      // What sheet
  const [whenOpen, setWhenOpen] = useState(false)          // When sheet
  const [whereOpen, setWhereOpen] = useState(false)        // Where sheet (V.11)
  const [look, setLook] = useState<Look>(() => {       // ambient field (validated)
    // This branch explores Glass. Production's Auras remains available in the dev
    // switcher, so the same real deck can be compared without changing its ranking.
    if (!DEVUI) return 'glass'
    const s = localStorage.getItem('wkndr.field') as Look
    return FIELD_OPTS.some((o) => o.key === s) ? s : 'glass'
  })
  const { reading: currentReading } = useCurrentWeather()
  const [glassShell,setGlassShell] = useState(()=>new URLSearchParams(location.search).get('shell') === 'floating' ? 'floating' : 'open')
  // THE NO-PHOTO FACE. The house face (type on paper) is the default since V.12.12; `?face=glass-opal`
  // wears the glass study for this load, `?house=0` keeps this device on glass and `?house=1` forgets
  // that (lib/house-face.ts resolveFace).
  const [glassFace,setGlassFace] = useState(() => {
    const q = new URLSearchParams(location.search)
    const r = resolveFace({ face: q.get('face'), house: q.get('house'), stored: localStorage.getItem(FACE_DEFAULT_KEY) })
    if (r.remember) localStorage.setItem(FACE_DEFAULT_KEY, r.remember)
    else if (r.remember === null) localStorage.removeItem(FACE_DEFAULT_KEY)
    return r.face
  })
  const [glassFinish,setGlassFinish] = useState('auto')
  const [glassMenu,setGlassMenu] = useState(()=>new URLSearchParams(location.search).get('menu') ?? 'frosted')
  const [glassOnly,setGlassOnly] = useState(() => new URLSearchParams(location.search).get('cards') === 'glass')
  useEffect(()=> {
    document.documentElement.dataset.shell=glassShell
    document.documentElement.dataset.face=glassFace
    document.documentElement.dataset.menu=glassMenu
    if(glassFinish === 'auto') delete document.documentElement.dataset.glassOverride
    else document.documentElement.dataset.glassOverride=glassFinish
    return ()=> { delete document.documentElement.dataset.shell; delete document.documentElement.dataset.face; delete document.documentElement.dataset.menu; delete document.documentElement.dataset.glassOverride }
  },[glassShell,glassFace,glassFinish,glassMenu])
  const [glassPreview, setGlassPreview] = useState<GlassScene | null>(() => { const scene = new URLSearchParams(location.search).get('scene'); return GLASS_SCENES.find(s => s === scene) ?? null })
  // THE SKY MOVES BY DEFAULT on the glass build (Ness, 2026-09-18: "can we have that background
  // move?") — unless the OS asks for reduced motion, or ?motion=0. Prototype settings keeps the
  // opt-out. The pane runs 60 fps while it moves (30 as the fallback, and ?fps=30 to judge that)
  // and gets no frames when the tab is hidden. Parallax (tilt, pointer) rides the same switch.
  const [glassMoving, setGlassMoving] = useState(() => {
    const m = new URLSearchParams(location.search).get('motion')
    if (m === '0') return false
    if (m === '1') return true   // force it, to judge the effect on a machine with Reduce Motion on
    return !matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  const [glassForecastOpen, setGlassForecastOpen] = useState(false)
  const [glassSettingsOpen, setGlassSettingsOpen] = useState(false)
  const glassActive = look === 'glass'
  // the reading decides grey or open (lib/current-weather: observed first, the forecast last); a partly
  // cloudy sky is the open one with its scattered cumulus, not the overcast blanket
  const liveScene: GlassScene = currentReading ? ({ clear:'sunny',night:'sunny',cloud:'overcast',fog:'mist',rain:'rain',snow:'snow',storm:'storm' }[currentReading.sky] as GlassScene) : 'overcast'
  useEffect(() => {
    document.documentElement.dataset.field = glassActive ? 'glass' : 'original'
    return () => { delete document.documentElement.dataset.field }
  }, [glassActive])

  const [fieldReroll, setFieldReroll] = useState(0)   // bump → reroll the seeded field's composition
  const [tintX, setTintX] = useState(() => {          // card-grade weather-tint strength
    // like `look`: only honour a stored value inside ?dev=1 — a strength picked while
    // exploring must never leak into the live app. Non-dev always ships the default.
    if (!DEVUI) return 1
    const v = Number(localStorage.getItem('wkndr.tintx') ?? NaN)
    return Number.isFinite(v) ? Math.min(2.5, Math.max(0, v)) : 1
  })
  const [barOpen, setBarOpen] = useState(false)            // command bar expanded?
  const [savesOpen, setSavesOpen] = useState(false)        // the persistent saves dock peek
  const [dockPop, setDockPop] = useState(false)            // brief pulse when a save lands in the counter
  const prevSavedCount = useRef(saved.size)
  // Weather-aware intro — the full-screen brand moment. Field feedback (2026-07-21): playing it
  // on EVERY load (incl. every refresh) walls the listings off behind a splash each time. So it's
  // now a FIRST-RUN / arrival moment: the very first visit gets the full line, and any shared-link
  // arrival always gets its personal greeting ("<name> sent you some picks.") — but a returning
  // visitor (refresh, second session) lands straight on the deck. Still skipped for the curate
  // door (Triage z-340 would cover the intro z-60 anyway, leaving it animating blind behind the veil).
  // Tunable: widen `visits <= 1` (e.g. `<= 3`) to bring the splash back for the first few visits.
  const isArrival = SHARED_IDS || SHARED_FROM || SHARED_CONFIRM
  // THE PAGE COMES TO LIFE ON EVERY OPEN on the glass build (2026-09-19, Ness: "I'm not seeing the
  // deal-out animation or how the page animates to life"). Production gates the intro to the first
  // visit or an arrival from a share link — and the visit counter is localStorage on this same
  // origin, so a /v2 opened after months of the live app never once showed it. ?intro=0 skips it.
  const [intro, setIntro] = useState(!CURATE_DOOR && new URLSearchParams(location.search).get('intro') !== '0' && (visits <= 1 || !!isArrival || GLASS_BUILD))
  const [listStyle, setListStyle] = useState<'wheel' | 'flux'>(() => {  // list motion language
    const s = localStorage.getItem('wkndr.liststyle')
    return s === 'flux' ? 'flux' : 'wheel'
  })
  const [city, setCity] = useState<City>(INITIAL_CITY)   // which city's feed is active
  // THE SUN (2026-09-18, Ness: "the condition of the weather is relative to the time of day"): the
  // pane is graded by where the sun is over the active city, re-read every minute (daylight.ts).
  // A clear night is a clear sky at night — the moon plate comes from the hour, not the weather code.
  // ?sun=golden|dusk|night|dawn|day holds a phase for judging; ?at=19:40 holds a clock time, today.
  const [sunPreview, setSunPreview] = useState<Phase | null>(() => { const s = new URLSearchParams(location.search).get('sun'); return PHASES.find((p) => p === s) ?? null })
  const [clockAt] = useState(() => new URLSearchParams(location.search).get('at'))
  // THE HOUR SCRUBBER (2026-09-20, Ness: "a slider for time of the day, and see the weather change and
  // the cards associated with that weather come forward"). The sky follows the thumb live (scene + the
  // sun's grade for that timestamp); the deck re-deals for that hour's weather on RELEASE — re-ranking
  // on every tick would shuffle cards under a moving finger. A what-if deck never touches real declines.
  const { stops: hourStops, wind: windNow } = useHourly(city.lat, city.lon)
  const [scrubIdx, setScrubIdx] = useState<number | null>(null)   // follows the thumb: sky + header
  const [deckIdx, setDeckIdx] = useState<number | null>(null)     // committed on release: the deck
  const [scrubSwiped, setScrubSwiped] = useState<Set<string>>(() => new Set())
  const scrub = scrubIdx != null ? hourStops[scrubIdx] ?? null : null
  const deckStop = deckIdx != null ? hourStops[deckIdx] ?? null : null
  // THE WIND (2026-10-26, weather/air.ts): the pane's clouds pan and its rain leans with the wind of
  // the hour — the scrubbed hour's while scrubbing, this hour's otherwise. A still day is still.
  const air = useMemo(() => airFor(scrub ? windOf(scrub) : windNow), [scrub, windNow])
  function commitScrub(i: number | null) {
    if (i === deckIdx) return
    setDeckIdx(i); setScrubSwiped(new Set()); setDealKey((k) => k + 1)
  }
  // THE SCRUBBER, PUT AWAY (V.12.10, 23 Nov 2026 — Ness: "I felt for some time it's overexposed … when
  // I click it, it exposes itself, the cards readjust, and then it can collapse back in"). The control
  // is the fourth filter chip ("Now"); the slider row opens under the strip on a tap and closes itself
  // 1.6s after the hour is let go. Three studies were judged on proto/scrub-collapse; the chip won.
  const [scrubOpen, setScrubOpen] = useState(false)
  const scrubAvail = glassActive && filter === 'all' && !intro && !moreLike && view === 'stack'
  const scrubTimer = useRef<number | null>(null)
  const holdScrub = () => { if (scrubTimer.current) { window.clearTimeout(scrubTimer.current); scrubTimer.current = null } }
  const closeScrubSoon = () => { holdScrub(); scrubTimer.current = window.setTimeout(() => setScrubOpen(false), 1600) }
  const glassWeather: GlassScene = glassPreview ?? scrub?.scene ?? liveScene
  useEffect(() => { document.documentElement.dataset.glassScene = glassWeather; return () => { delete document.documentElement.dataset.glassScene } }, [glassWeather])
  const liveDaylight = useDaylight(city.lat, city.lon, sunPreview, clockAt)
  const daylight = useMemo(
    () => (scrub && !sunPreview ? daylightAt(new Date(scrub.time + 1_800_000), city.lat, city.lon) : liveDaylight),
    [scrub, sunPreview, liveDaylight, city.lat, city.lon],
  )
  useEffect(() => { document.documentElement.dataset.daylight = daylight.phase; return () => { delete document.documentElement.dataset.daylight } }, [daylight.phase])
  const moonOut = glassWeather === 'evening' || (glassWeather === 'sunny' && ['night', 'dusk', 'dawn'].includes(daylight.phase))
  const GlassWeatherIcon = moonOut ? Moon : glassWeather === 'sunny' ? Sun : glassWeather === 'snow' ? Snowflake : glassWeather === 'mixed' ? CloudSun : ['rain', 'storm'].includes(glassWeather) ? CloudRain : Cloud
  const sunLabel = scrub ? `${scrub.clock} · forecast` : { day: 'now', golden: 'golden hour', dusk: 'dusk', dawn: 'dawn', night: 'night' }[daylight.phase] + (sunPreview || clockAt ? ' · preview' : '')
  const [feeds, setFeeds] = useState<Record<string, { picks: Pick[]; generatedAt: string; checkedAt?: string; topMatches?: string[] }>>({})
  const fetchedFeeds = useRef<Set<string>>(new Set())

  // THE LIVE SEAM: prefer the generated feed (scripts/refresh.ts → public/data/picks.<city>.json)
  // when present, else the bundled snapshot. Lets refreshed content flow in with no rebuild.
  // Dates are normalized HERE (once) so every surface — cards, saves dock, fan, detail, share —
  // shows a weekday that actually matches the date (the feed's can be wrong/stale).
  const feedPicks = feeds[city.key]?.picks ?? city.picks
  // THE WINGS (V.11.10, lib/wings.ts): the bench + the merit part of the airlock, dealt in ONCE when
  // you've been through the weekend's set — instead of the deck quietly clearing your declines and
  // re-dealing the same cards. Fetched lazily, merged behind the feed, ranked like everything else.
  const [wings, setWings] = useState<Pick[] | null>(null)   // null = not fetched yet
  const [wingsDealt, setWingsDealt] = useState(false)
  const wingsFlight = useRef(false)
  const rawPicks = useMemo(() => (wingsDealt && wings?.length ? [...feedPicks, ...wings] : feedPicks), [feedPicks, wings, wingsDealt])
  // TOP escalations (Ness's board 👑, shipped as feed.topMatches): the pipeline stamps live picks,
  // but CANON picks never pass through it — stamp them here at ingestion. Word-ish match, lowercase.
  const topMatches = feeds[city.key]?.topMatches
  const cityPicks = useMemo(
    // correct the weekday from the date, THEN drop anything already past — the feed is rebuilt weekly for
    // the coming weekend, so this runtime guard keeps last weekend's events off the cards between refreshes.
    () => {
      const topRx = (topMatches ?? []).map((m) => new RegExp('(^|[^a-z0-9])' + m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])', 'i'))
      return rawPicks
        // NORMALIZE first — a malformed feed pick (missing weatherFit etc.) must degrade, never crash the
        // app: V.7.11 shipped five bench-promoted picks without weatherFit and white-screened the deck.
        .map((p) => ({ ...p, outdoor: p.outdoor ?? false, kid: p.kid ?? false, price: p.price ?? '', why: p.why ?? '', freshness: p.freshness ?? ('weekend' as const), weatherFit: Array.isArray(p.weatherFit) && p.weatherFit.length ? p.weatherFit : (['HOT', 'WARM', 'COOL', 'COLD_WET', 'VOLATILE'] as Mode[]) }))
        // EXPIRE THE `new` CLAIM AT READ TIME (lib/freshness.ts). The pipeline stamps the same rule
        // into the published feed, but doing it again here is the point, not a duplicate: the label
        // then decays on the calendar rather than on the cron. A refresh that silently stops no
        // longer freezes "New this week" — the bucket empties on its own and the pill disappears.
        .map((p) => ({ ...p, freshness: effectiveFreshness(p) }))
        .map((p) => (p.top || topRx.some((rx) => rx.test(p.title)) ? { ...p, top: true } : p))
        // a hand-written pick with a year-less date is never year-guessed (lib/when.ts rotsInPlace) —
        // checked BEFORE fixWhen, on the text as the feed carries it (Foam Talent, 22 Nov 2026)
        .filter((p) => !rotsInPlace(p) && !whenIsPast(p.when))
        .map((p) => (p.when ? { ...p, when: fixWhen(p.when) } : p))
        .filter((p) => !whenIsPast(p.when))
        // a range the date brain can't trust ("Sun 28 – Sun 12 Jul") is dropped, not displayed wrong
        .filter((p) => !whenLooksBroken(p.when))
    },
    [rawPicks, topMatches],
  )
  // THE ACCOUNT (V.12.2, lib/useAccount.ts). Projects saved / taste / swiped into a local mirror —
  // the Later shelf and "did you go?" read that mirror signed OUT too — and, signed in, keeps it in
  // step with worker/account (merge on load, debounced write-through). `apply` is the one door a
  // merged document re-enters the app through. Signed out, nothing below changes a thing.
  const account = useAccount({
    saved, taste, swiped, picks: cityPicks,
    apply: ({ saved: s, taste: t, swiped: w }) => { setSaved(s); setTaste(t); if (w) setSwiped(w) },
  })
  const [accountOpen, setAccountOpen] = useState(false)
  // THE TWO PILES (proto/two-piles, lib/plan.ts): the saves split into THIS WEEKEND (the plan —
  // what a share sends) and the LIBRARY (later dates, open runs, evergreens). Dates decide by
  // default (the Later-shelf rule); the pills move a save across for this weekend only.
  const [plan, setPlan] = useState(() => loadPlan())
  useEffect(() => { persistPlan(plan) }, [plan])
  const entryById = useMemo(() => new Map(account.saves.map((e) => [e.id, e])), [account.saves])
  // The Library is every save outside this weekend's plan — later dates, runs, evergreens, and (22 Nov)
  // the saves whose card is not in this week's pool: a finished day, a place the feed rotated out. Those
  // used to sit in neither tab while the star counted them.
  const liveIds = useMemo(() => new Set(cityPicks.map((p) => p.id)), [cityPicks])
  const library = useMemo(() => libraryShelf(account.saves, plan, new Date(), liveIds), [account.saves, plan, liveIds])
  const libraryIds = useMemo(() => new Set(library.map((e) => e.id)), [library])
  const libraryOver = useMemo(() => library.filter((e) => isOver(e)).length, [library])
  const moveToPile = (e: SaveEntry, to: Pile) => {
    setPlan((p) => movePile(p, e, to))
    flash(to === 'weekend' ? 'In this weekend’s plan' : 'Moved to the Library')
  }
  const [shelf, setShelf] = useState<Pile>('weekend')   // the saves panel's tab
  const pickById = useMemo(() => new Map(cityPicks.map((p) => [p.id, p])), [cityPicks])
  // resolve the share-link tokens (short codes, or legacy full ids) against the ACTIVE pool —
  // everything downstream (filter, save-all, match deck) works in real pick ids
  const sharedPickIds = useMemo(
    () => (SHARED_IDS ? new Set(cityPicks.filter((p) => inShared(p, SHARED_IDS)).map((p) => p.id)) : null),
    [cityPicks],
  )
  // a shared link (?w=codes&from=Name) IS a match invite — the sender's picks are the partner's yes-set
  const matchPartner = useMemo<{ name: string; ids: string[] } | null>(
    () => (SHARED_IDS ? { name: SHARED_FROM || 'A friend', ids: sharedPickIds ? [...sharedPickIds] : [] } : null),
    [sharedPickIds],
  )
  const feedAt = feeds[city.key]?.generatedAt ?? null
  const feedCheckedAt = feeds[city.key]?.checkedAt ?? feedAt

  // Everything that used to be derived from the single static PICKS set is now derived from
  // the ACTIVE city's pool — so switching city swaps the whole feed (filters, counts, deck).
  const present = useMemo<Category[]>(() => [...new Set(cityPicks.map((p) => p.category))], [cityPicks])
  const FILTERS = useMemo<FilterOpt[]>(() => [
    { key: 'all', label: 'Everything', count: cityPicks.length },
    ...(cityPicks.some((p) => p.kid) ? [{ key: 'kids' as CatKey, label: 'Kids', count: cityPicks.filter((p) => p.kid).length }] : []),
    ...present.map((c) => ({ key: c as CatKey, label: CATEGORY_LABEL[c], count: cityPicks.filter((p) => p.category === c).length })),
  ], [cityPicks, present])
  const WHEN_FILTERS = useMemo<WhenOpt[]>(() => ([
    { key: 'all', label: 'Any time', count: cityPicks.length },
    { key: 'weekend', label: 'This weekend', count: cityPicks.filter((p) => p.freshness === 'weekend').length },
    { key: 'new', label: 'New this week', count: cityPicks.filter((p) => p.freshness === 'new').length },
    { key: 'always', label: 'Evergreen · all', count: cityPicks.filter((p) => p.freshness === 'always').length },
    { key: 'classic', label: 'Evergreen · classics', count: cityPicks.filter((p) => p.freshness === 'always' && p.tier === 'classic').length },
    { key: 'bespoke', label: 'Evergreen · bespoke', count: cityPicks.filter((p) => p.freshness === 'always' && p.tier === 'bespoke').length },
    { key: 'ending', label: 'Ending soon', count: cityPicks.filter((p) => p.freshness === 'ending').length },
  ] as WhenOpt[]).filter((o) => o.count > 0), [cityPicks])
  // WHERE (V.11) — district options, each counted AGAINST THE OTHER ACTIVE AXES. This is the
  // honest-count rule and it matters more here than anywhere else in the app: the pool is
  // 58 evergreen / 18 dated, and the dated ones cluster in the centre, so "Noord" alone is 7
  // picks but "Noord × This weekend" is ONE. A static count would promise seven and deliver one.
  // Districts with nothing in them under the current filters are dropped rather than shown as 0.
  const WHERE_FILTERS = useMemo<WhereOpt[]>(() => {
    const matchesWhen = (p: Pick, w: When) =>
      w === 'classic' ? (p.freshness === 'always' && p.tier === 'classic')
        : w === 'bespoke' ? (p.freshness === 'always' && p.tier === 'bespoke')
        : p.freshness === w
    const pool = cityPicks.filter((p) => {
      const whatOk = cats.length === 0 || cats.some((c) => (c === 'kids' ? p.kid : p.category === c))
      const whenOk = whens.length === 0 || whens.some((w) => matchesWhen(p, w))
      return whatOk && whenOk
    })
    const counts = new Map<District, number>()
    for (const p of pool) {
      const d = resolveGeo(p).district
      if (d) counts.set(d as District, (counts.get(d as District) ?? 0) + 1)
    }
    return [
      { key: 'all' as WhereKey, label: 'Anywhere', count: pool.length },
      ...DISTRICTS.filter((d) => (counts.get(d) ?? 0) > 0)
        .map((d) => ({ key: d as WhereKey, label: d, count: counts.get(d)! })),
    ]
  }, [cityPicks, cats, whens])
  const activeSources = useMemo(() => new Set(cityPicks.map((p) => p.source)).size, [cityPicks])
  // multi-select summary labels for the two filter triggers ("Eat +2", "This weekend +1")
  const catLabel = (k: CatKey) => (k === 'kids' ? 'Kids' : CATEGORY_LABEL[k])
  const whenLabel = (w: When) => WHEN_FILTERS.find((x) => x.key === w)?.label ?? 'Any time'
  const catSummary = cats.length === 0 ? 'Everything' : cats.length === 1 ? catLabel(cats[0]) : `${catLabel(cats[0])} +${cats.length - 1}`
  const whenSummary = whens.length === 0 ? 'Any time' : whens.length === 1 ? whenLabel(whens[0]) : `${whenLabel(whens[0])} +${whens.length - 1}`
  // "Anywhere" → "Noord" → "Noord +1"; near-me alone (no district) reads as the sort it is.
  const whereSummary = wheres.length === 0 ? (nearMe ? 'Near me' : 'Anywhere')
    : wheres.length === 1 ? wheres[0] : `${wheres[0]} +${wheres.length - 1}`

  useEffect(() => { applyMode(mode) }, [mode])
  // pull the active city's live feed once (falls back silently to the bundled set), then layer the
  // curate OVERRIDES on top — the board's live pile/kills from the wkndr-curate worker (Track A
  // auto-compile). Fail-soft: a dead worker or a stale override (feed rolled past it) = the feed as-is.
  useEffect(() => {
    const key = city.key
    if (fetchedFeeds.current.has(key)) return
    fetchedFeeds.current.add(key)   // single-flight guard while the fetch is out…
    Promise.all([
      fetch(dataUrl(`picks.${key}.json`)).then((r) => (r.ok ? r.json() : null)),
      fetchOverrides(key),
    ])
      .then(([j, ov]) => {
        const raw = j && Array.isArray(j.picks) ? sanePicks(j.picks) : []
        // …but ONLY a successful ingest keeps the key marked: a transient error used to memoize
        // the ATTEMPT and pin the whole session to the stale bundled snapshot (bad on the flaky
        // mobile data a share-link recipient opens on). Failure → unmark, so a later pass retries.
        if (!raw.length) { fetchedFeeds.current.delete(key); return }
        const picks = applyOverrides(raw, ov, j.generatedAt)   // board's live order/kills, in seconds
        // checkedAt = the last time the pipeline actually LOOKED at these listings — a restamp
        // (board verdicts re-applied over live data) counts; it feeds the detail's freshness line
        setFeeds((prev) => ({ ...prev, [key]: { picks, generatedAt: j.generatedAt, checkedAt: latestIso(ov?.at ? new Date(ov.at).toISOString() : null, j.restampedAt, j.generatedAt), topMatches: Array.isArray(j.topMatches) ? j.topMatches : [] } }))
      })
      .catch(() => { fetchedFeeds.current.delete(key) /* keep bundled; retry on a later pass */ })
  }, [city.key])
  useEffect(() => { persistSaved(saved) }, [saved])   // your list survives reloads
  useEffect(() => { persistSwiped(swiped) }, [swiped])   // …and so does what you've already swiped past
  useEffect(() => { persistTaste(taste) }, [taste])   // your taste accumulates over time
  useEffect(() => { localStorage.setItem('wkndr.field', look) }, [look])   // your ambient-field choice sticks
  useEffect(() => {   // the grade-strength knob lands on <html> beside the mode palette vars
    document.documentElement.style.setProperty('--tint-x', String(tintX))
    if (DEVUI) localStorage.setItem('wkndr.tintx', String(tintX))
  }, [tintX])
  useEffect(() => { localStorage.setItem('wkndr.liststyle', listStyle) }, [listStyle])   // list style sticks

  // Warm the image cache for the active city (during the intro) so a card's photo is
  // already loaded before it's revealed — no pop-in / flash as cards come forward.
  useEffect(() => {
    cityPicks.forEach((p) => { if (p.image) { const im = new Image(); im.src = cardImageOf(p.image) } })   // the face's render, not the thumb's
  }, [cityPicks])

  // Load the active city's live forecast on boot — weather is a fact, not a toggle.
  const didInit = useRef(false)
  useEffect(() => {
    if (didInit.current) return
    didInit.current = true
    goLive(city.lat, city.lon)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // auto-clear the refresh toast
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 1900)
    return () => clearTimeout(id)
  }, [toast])

  // the Undo affordance only appears once you PAUSE (a fast swipe streak keeps resetting the
  // settle timer in handleStackSwipe, so it never pops up to fight you) — then lingers ~5s.
  useEffect(() => {
    if (!undoShown) return
    const id = setTimeout(() => { setUndoable(null); setUndoShown(false) }, 5000)
    return () => clearTimeout(id)
  }, [undoShown])
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current) }, [])
  // opening a shared link launches the match game once the intro lifts — you swipe their picks to
  // find what you both want. Closing it drops you onto the shared list (the 💌 banner can re-launch).
  useEffect(() => {
    // …unless this is the RETURN leg (m=1): the partner already matched, so don't make the sender
    // re-swipe their own picks — just show the confirmed plan.
    if (matchPartner && !intro && !matchLaunched.current && !SHARED_CONFIRM) { matchLaunched.current = true; setMatching(true) }
  }, [intro, matchPartner])
  useEffect(() => { matchingRef.current = matching }, [matching])

  // THE RELAY RETURN — the sender's half of the boomerang backend. While any sent round is
  // pending (lib/relay, localStorage `wkndr.rounds`), poll the relay on boot / every 45s / on
  // tab-return; when the partner's matches land, jump to the exact `?w=…&m=1` confirm URL the
  // manual link-back produces — ONE greeting path, relay or paste. A fresh page load is the
  // point (not a bug): the intro re-runs as "It's a match with <name>". Deliberately held
  // while a match round is open here (don't yank the deck mid-swipe); the next tick catches it.
  // On a confirm page it NEVER navigates (don't reload the plan someone is reading): a manual
  // return (V.9.6's gate) and the relay carry the same answer, so when this confirm's codes
  // cover a done round it's absorbed silently — otherwise (a different friend's round) it
  // simply waits for the next plain boot. No-op until lib/relay's RELAY_URL is set.
  useEffect(() => {
    if (!relayOn()) return
    let gone = false
    const check = async () => {
      for (const s of sentRounds()) {
        const res = await fetchRound(s.r)
        if (gone || matchingRef.current) return
        if (!res) continue
        if (roundReady(res, Date.now())) {
          if (SHARED_CONFIRM) {
            if (SHARED_IDS && res.codes.every((c) => SHARED_IDS.has(c))) resolveSentRound(s.r)
            continue
          }
          resolveSentRound(s.r)   // BEFORE navigating — the confirm page must not re-fire this
          track('relay-return')
          window.location.replace(confirmLink(res.codes, res.name))
          return
        }
        if (res.done) resolveSentRound(s.r)   // finished with zero matches — stop polling, no fanfare
      }
    }
    check()
    const id = window.setInterval(check, 45_000)
    const onVis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVis)
    return () => { gone = true; window.clearInterval(id); document.removeEventListener('visibilitychange', onVis) }
  }, [])

  // pulse the persistent saves counter whenever a new save lands in it (the toast's
  // sibling moment — the saved item visibly "arrives" in the dock)
  useEffect(() => {
    if (saved.size > prevSavedCount.current) {
      setDockPop(true)
      const id = setTimeout(() => setDockPop(false), 620)
      prevSavedCount.current = saved.size
      return () => clearTimeout(id)
    }
    prevSavedCount.current = saved.size
  }, [saved.size])

  // taste is read via a ref when ranking so that swiping (which updates taste every card)
  // does NOT re-sort the live deck — otherwise the "next up" card could change identity
  // mid-toss and its image would swap. Taste re-applies on Refresh / weather change.
  const tasteRef = useRef(taste)
  useEffect(() => { tasteRef.current = taste }, [taste])

  // Refresh reshuffles the whole pool (within weather tiers) so BOTH views reorder,
  // then re-ranks. List + stack both change; the stack re-deals with a toast.
  // ONE mode while scrubbed — the hour's. The served deck scores a both-days card by its BETTER day
  // (you would go on the dry one), which is right for planning a weekend and wrong for "what is good
  // at 15:00 on Saturday": an open-air festival kept the top slot through a 50% hour because Sunday
  // was dry. Which DAY a card is on is deckForHour's job (weather/scrubDeck.ts).
  const scrubSpec: ModeSpec | null = deckStop ? deckStop.mode : null
  const rankedAll = useMemo(
    // eslint-disable-next-line react-hooks/exhaustive-deps
    () => rankPicks(cityPicks, scrubSpec ?? modeSpecOf(weekend, mode), hasTaste(tasteRef.current) ? tasteRef.current : undefined, seed, nearMe ? origin : null),
    [cityPicks, mode, weekend, seed, nearMe, origin, scrubSpec],   // seed jitters the order ("show me more"); NOT [taste] — keeps the deck stable while swiping
  )
  // De-clustered full ranking for the MATCH game (it presents picks in order). rankPicks no longer
  // diversifies — the served deck de-clusters in `shown` — so do it here too or the match deck waves.
  // The pile order (👑 TOP → ▲ LEAD → middle → ▼ LATER) applies here too.
  const rankedDeck = useMemo(() => orderServed(diversify(rankedAll)), [rankedAll])
  const shown = useMemo(
    () => {
      const matchesWhen = (p: Pick, w: When) =>
        w === 'classic' ? (p.freshness === 'always' && p.tier === 'classic')
          : w === 'bespoke' ? (p.freshness === 'always' && p.tier === 'bespoke')
          : p.freshness === w
      const filtered = rankedAll.filter((p) => {
        if (filter === 'saved') return saved.has(p.id)
        if (filter === 'shared') return !!sharedPickIds?.has(p.id)
        // browse: multi-select category + when (empty set = no constraint; selections are a UNION)
        const whatOk = cats.length === 0 || cats.some((c) => (c === 'kids' ? p.kid : p.category === c))
        const whenOk = whens.length === 0 || whens.some((w) => matchesWhen(p, w))
        const whereOk = wheres.length === 0 || wheres.includes(resolveGeo(p).district as District)
        return whatOk && whenOk && whereOk
      })
      // "MORE LIKE THIS" (V.9.3): the whole pool — live and canon alike (canon especially:
      // "more like 't Lemmeke" sweeps the full library for its kin, not just the week's
      // rotation slice) — stable-reordered around the reference. Weather still dominant;
      // deliberately NOT diversified (the cluster IS the ask) and no canon RESERVE.
      // Reorders, never truncates: the endless deck stays endless.
      if (moreLike) return moreLikeOrder(filtered, moreLike, mode)
      // FILTERED DECK — de-cluster, then ALWAYS re-apply orderServed. Without it the hand pile,
      // 👑 TOP and ▲ LEAD are all discarded, because diversify only knows about categories.
      // This was silently true on EVERY load: DEFAULT_WHENS is ['weekend'], so `whens.length > 0`
      // is true before the user touches anything — the board's order never reached the deck once.
      // THE SCRUB DECK: the weather's own order for that hour (weather/scrubDeck.ts)
      if (deckStop && filter === 'all') { const { on, off } = deckForHour(filtered, deckStop.dow); return orderServed([...diversify(on), ...diversify(off)]) }
      if (filter !== 'all' || cats.length > 0 || whens.length > 0 || wheres.length > 0) {
        return orderServed(diversify(filtered))
      }
      // ENDLESS browse (per Ness — this functioned better than fixed sets): the weekend's LIVE picks
      // lead, then a ROTATING slice of the deep canon library. The slice advances every WEEK and on
      // each Shuffle (seed), cycling the whole library across reshuffles. The split is LIVE-vs-canon
      // (not freshness) so canon tagged "new" — e.g. De Pimpelmees — rotates too instead of sticking
      // every week.
      const isLiveP = (p: Pick) => p.id.startsWith('web-') || p.id.startsWith('llm-')
      const fresh = filtered.filter(isLiveP)
      const ever = filtered.filter((p) => !isLiveP(p))
      // ADAPTIVE backfill: when the live feed is thin, widen the canon slice so a quiet weekend still
      // fills the deck; when it's rich, narrow toward a floor of 5 so timely picks dominate (was 8 —
      // with a healthy 40+ live pool the extra canon read as "the eternal Amsterdam", not this
      // weekend). Bounded by how much canon there actually is.
      const RESERVE = Math.min(ever.length, Math.max(5, 22 - fresh.length))
      const start = ever.length ? ((WEEK + seed) * RESERVE) % ever.length : 0
      const sample = ever.length ? [...ever, ...ever].slice(start, start + RESERVE) : []
      // a TOP canon pick doesn't wait for the rotation to reach it — escalations are always dealt in
      ever.filter((p) => p.top && !sample.some((s) => s.id === p.id)).forEach((p) => sample.unshift(p))
      // DE-CLUSTER on the ACTUAL served order. The old diversify ran on rankedAll, which this
      // [...fresh, ...sample] re-segmentation then discarded → category "waves". De-cluster the live
      // and canon blocks SEPARATELY so neither runs in waves while LIVE still leads the deck.
      // Then the PILE ORDER: 👑 TOPs open the deck (a canon TOP jumps the live block), ▲ LEADs follow
      // (this weekend's slate), ▼ LATERs sink to the back. Stable partition — the diversified order
      // is preserved within each tier (no re-clustering).
      return orderServed([...diversify(fresh), ...diversify(sample)])
    },
    [rankedAll, filter, cats, whens, wheres, saved, seed, sharedPickIds, moreLike, mode, deckStop],
  )
  // "you have narrowed something" — measured against the DEFAULT, not against empty. With
  // When defaulting to This weekend, counting it as active would light the menu's dot on a
  // fresh load and make the resting state look like a filtered one.
  const whensAtDefault = whens.length === DEFAULT_WHENS.length && whens.every((w) => DEFAULT_WHENS.includes(w))
  const filterActive = filter !== 'all' || cats.length > 0 || !whensAtDefault || wheres.length > 0
  // A GLASS CARD ONLY EVER SITS ON A PHOTOGRAPH (weather/glassDeck.ts) — and THE ORDER IS LAID ONCE PER
  // DEAL, NOT PER SWIPE. neverTwoGlass reorders, and a reorder recomputed after every swipe re-flows
  // the visible stack: the photo card peeking behind a glass card was overtaken by the next glass card
  // the moment the top one left. So the order is laid over what is unswiped at the moment of the deal,
  // and swipes then only remove from it — what you saw next IS next. Re-laid on a new deal, a new
  // `shown`, a scrub commit, or an undo. (The glass-only study is imageless on purpose.)
  const activeSwiped = deckStop ? scrubSwiped : swiped
  const [relay, setRelay] = useState(0)
  const dealt = useMemo(() => {
    const d = shown.filter((p) => !activeSwiped.has(p.id))
    return glassActive && !glassOnly ? neverTwoGlass(d) : d
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, deckStop, glassActive, glassOnly, dealKey, relay])
  const deck = useMemo(() => dealt.filter((p) => !activeSwiped.has(p.id)), [dealt, activeSwiped])
  // the house face's moves are dealt over the LAID order, for the same reason the order is laid once:
  // a card's composition must not change because the card before it left
  const faceCtx = useMemo(() => ({ face: glassFace, moves: glassFace === 'house' ? dealHouseMoves(dealt, FORCED_MOVE) : new Map<string, HouseMove>() }), [glassFace, dealt])
  // saved picks in rank order — fuels the saves-dock peek
  // THE EVERGREEN ESCAPE (V.11) — the specific dead-end this release could otherwise create.
  // Where × a dated When empties nearly every district (Noord has 1 dated pick and 6 evergreen
  // ones), so when that combination serves nothing we count what IS there in that district and
  // offer it by name. Dropping the WHEN axis, not the Where — you asked to be in Noord; you only
  // implied you wanted a ticketed event. Only offered when it actually has something to give.
  const evergreenEscape = useMemo(() => {
    if (whens.length === 0) return undefined   // already at the widest — nothing to offer
    const n = cityPicks.filter((p) => {
      const whatOk = cats.length === 0 || cats.some((c) => (c === 'kids' ? p.kid : p.category === c))
      const whereOk = wheres.length === 0 || wheres.includes(resolveGeo(p).district as District)
      return whatOk && whereOk
    }).length
    if (n === 0) return undefined
    const place = wheres.length === 1 ? wheres[0] : wheres.length > 1 ? 'these areas' : null
    return {
      label: place ? `Show all ${n} in ${place}` : `Show all ${n}`,
      note: place
        ? `Nothing dated in ${place} under this filter — but ${n} ${n === 1 ? 'place is' : 'places are'} open anyway. Most of Amsterdam's best is simply always good.`
        : `That's this weekend's dated events — but ${n} places are open regardless. Most of Amsterdam's best isn't on a schedule.`,
      onTake: () => setWhens([]),
    }
  }, [cityPicks, cats, whens, wheres])
  const savedPicks = useMemo(() => rankedAll.filter((p) => saved.has(p.id)), [rankedAll, saved])
  // …grouped into a day-by-day itinerary for the saves dock: dated picks first (chronological,
  // sorted by time within a day), evergreen ("Anytime") last. This is the "breakdown by day +
  // time" view when you open your list.
  const savedGroups = useMemo(() => {
    const groups = new Map<string, { label: string; order: number; items: Pick[] }>()
    for (const p of savedPicks) {
      if (libraryIds.has(p.id)) continue   // in the Library, not in the weekend plan
      const g = whenDayGroup(p.when)
      const order = whenSortKey(p.when)
      const grp = groups.get(g.key) ?? { label: g.label, order, items: [] }
      grp.items.push(p)
      grp.order = Math.min(grp.order, order)
      groups.set(g.key, grp)
    }
    return [...groups.values()]
      .map((grp) => ({ ...grp, items: [...grp.items].sort((a, b) => whenSortKey(a.when) - whenSortKey(b.when)) }))
      .sort((a, b) => a.order - b.order)
  }, [savedPicks, libraryIds])
  const weekendCount = useMemo(() => savedGroups.reduce((n, g) => n + g.items.length, 0), [savedGroups])

  // DEAL THE WINGS — once. Returns whether anything new joined the pool. Single-flight; a second
  // call while the fetch is out is a no-op, and once dealt (even to nothing) it never re-fetches.
  async function dealWings(): Promise<boolean> {
    if (wingsDealt || wingsFlight.current) return false
    wingsFlight.current = true
    const { bench, pending } = await fetchWings(dataBase(), city.key)
    const more = mergeWings(feedPicks, bench, pending)
    setWings(more); setWingsDealt(true)
    if (more.length) { setSeed((s) => s + 1); setDealKey((k) => k + 1); flash(`From the wings — ${more.length} more`) }
    return more.length > 0
  }

  // THE END OF THE POOL (V.11.10). This used to be "bottomless": swipe past everything and the deck
  // cleared your declines and re-dealt the same cards under "More for you" — the reshuffle Ness
  // called out on 2026-09-06. Now the ONLY thing that happens automatically is the wings being
  // dealt in, once. After that the deck ends, the empty state says how many you saw, and starting
  // over is a button you press. (Filters keep their own empty state, unchanged.)
  useEffect(() => {
    if (view !== 'stack' || filterActive || deck.length > 0 || shown.length === 0 || wingsDealt) return
    const t = setTimeout(() => { void dealWings() }, 380)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, filterActive, deck.length, shown.length, wingsDealt])

  // "Show me more" / Shuffle: bump the seed so the ranking JITTERS — different picks lead, not
  // the same high-scorers. What you've swiped past stays hidden, always: Shuffle never clears
  // your declines. Near the end of the set it deals the wings in instead.
  function refresh() {
    setSeed((s) => s + 1)
    setDealKey((k) => k + 1)
    const nearlyDone = !filterActive && deck.length <= Math.max(3, Math.round(shown.length * 0.25))
    if (nearlyDone && !wingsDealt) { void dealWings().then((got) => { if (!got) flash('That’s nearly everything') }) }
    else flash('More for you')
  }
  // STARTING OVER is yours to choose — the empty state's button, never a side effect.
  function startOver() {
    setSwiped(new Set()); setSeed((s) => s + 1); setDealKey((k) => k + 1)
    flash('Starting over')
  }

  function handleStackSwipe(p: Pick, dir: SwipeDir) {
    const wasSaved = saved.has(p.id)
    ;(deckStop ? setScrubSwiped : setSwiped)((s) => new Set(s).add(p.id))   // a what-if deck never touches the real declines
    if (dir === 'like' || dir === 'save') {
      setSaved((s) => new Set(s).add(p.id))   // the header counter turns orange + bumps — that's the confirmation
      track('save')
      // The save that makes THREE = a weekend. Fire the checkpoint once per weekend —
      // deferred past the fling (700ms) so the card finishes leaving before the veil rises.
      // Not on a shared match-round visit (that flow has its own slam + payoff).
      if (!wasSaved && saved.size + 1 === 3 && !SHARED_IDS && !localStorage.getItem(checkpointKey())) {
        localStorage.setItem(checkpointKey(), '1')
        window.setTimeout(() => { setCheckpoint(true); track('checkpoint') }, 700)
      }
    }
    // funnel + the one in-flow question. First swipe = "they got it" (the activation event);
    // ten swipes = invested enough to be asked the mom-test question ONCE, at the moment of
    // maximum honesty — not on open, not via the passive feedback button.
    if (++swipeCount.current === 1) track('first-swipe')
    if (swipeCount.current === 10 && intent === 'idle') setIntent('ask')
    setTaste((t) => applySwipe(t, p, dir))   // every swipe teaches it
    setUndoable({ pick: p, dir, wasSaved })  // offer a brief take-back…
    // …but defer showing it: each swipe resets a settle timer, so the pill only appears once
    // you've genuinely STOPPED (1.1s — longer than any rapid-streak gap, so it never animates
    // in/out between fast swipes and never stutters the next fling).
    setUndoShown(false)
    if (undoTimer.current) clearTimeout(undoTimer.current)
    undoTimer.current = window.setTimeout(() => setUndoShown(true), 1100)
  }
  // bring the last-swiped card back to the top (un-swipe → it re-enters the ranked deck
  // at its old position, which was the front). Un-saves only if the swipe was what saved it.
  function undoSwipe() {
    if (!undoable) return
    const { pick, dir, wasSaved } = undoable
    ;(deckStop ? setScrubSwiped : setSwiped)((s) => { const n = new Set(s); n.delete(pick.id); return n })
    setRelay((k) => k + 1)   // the undone card was swiped before the order was laid — lay it again with the card back in
    if ((dir === 'like' || dir === 'save') && !wasSaved) {
      setSaved((s) => { const n = new Set(s); n.delete(pick.id); return n })
    }
    setTaste((t) => revertSwipe(t, pick, dir))  // un-teach too — a mis-swipe must not bias ranking forever
    setUndoable(null)
    setUndoShown(false)
    if (undoTimer.current) clearTimeout(undoTimer.current)
    haptic(8)
  }
  function handleListToggle(p: Pick, dir: SwipeDir) {
    setSaved((s) => {
      const next = new Set(s)
      if (dir === 'save') next.add(p.id); else next.delete(p.id)
      return next
    })
    if (dir === 'save') {
      haptic(14)
      setTaste((t) => applySwipe(t, p, 'save'))
    }
  }
  function toggleSave(p: Pick) {
    const wasSaved = saved.has(p.id)
    setSaved((s) => {
      const next = new Set(s)
      if (wasSaved) next.delete(p.id); else next.add(p.id)
      return next
    })
    if (!wasSaved) { haptic(14); setTaste((t) => applySwipe(t, p, 'save')) }
    else flash('Removed')
  }

  // "MORE LIKE THIS" (V.9.3) — the detail sheet's strongest signal: silently log a
  // super-weighted taste update (2× a save), close the sheet, and re-deal the deck bent
  // around this pick (moreLikeOrder in `shown`). Works on canon and live cards alike.
  // The persistent ✨ bar under the header is the way back to the normal deck.
  function moreLikeThis(p: Pick) {
    setDetail(null)
    setTaste((t) => applyMoreLikeThis(t, p))
    setMoreLike(p)
    setFilter('all'); setCats([]); setWhens([])   // the re-deal is over the full pool
    setView('stack')
    setDealKey((k) => k + 1)
    track('more-like-this')
    haptic(12)
  }
  function exitMoreLike() {
    setMoreLike(null)
    setDealKey((k) => k + 1)
    flash('Back to the full deck')
  }

  // hard reset — wipe saved list + learned taste (for testing the cold-start state)
  function resetData() {
    localStorage.removeItem('wkndr.saved.v1')
    localStorage.removeItem('wkndr.taste.v1')
    localStorage.removeItem(KEY_SWIPED)
    setSaved(new Set())
    setTaste(loadTaste())   // fresh/empty profile
    setSwiped(new Set())
    setSeed(0)
    setDealKey((k) => k + 1)
    setFilter('all'); setCats([]); setWhens([])
    setMoreLike(null)
    setBarOpen(false)
    flash('Reset · saved list + taste cleared')
  }

  // "preview a different forecast" — explicitly a what-if, not the real weather
  function previewMode(m: Mode) {
    // clear the real two-day split: a what-if pill is ONE hypothetical mode for the whole weekend,
    // so ranking falls back to the single-mode contract rather than pairing it with a stale Sunday.
    setMode(m); setWeekend(null); setWx({ ...DEMO[m], city: city.name }); setLive(false); setSwiped(new Set())
  }

  // Switch the active city's whole feed (and load its weather). Resets the run so you
  // start fresh in the new city. `autoSwitch` = true means geolocation found it, not a tap.
  function selectCity(c: City, autoSwitch = false) {
    if (c.key === city.key) return
    setCity(c)
    setFilter('all'); setCats([]); setWhens([]); setWheres([])   // districts are per-city — Noord means nothing in NOLA
    setMoreLike(null)   // the reference pick belongs to the old city's pool
    setSwiped(new Set()); setSeed(0); setDealKey((k) => k + 1)
    if (!autoSwitch) { setView('stack'); setBarOpen(false); goLive(c.lat, c.lon) }
  }

  function locate() {
    if (!navigator.geolocation) return
    setLocating(true)   // feedback starts the moment you ask — not once the fix lands
    navigator.geolocation.getCurrentPosition(
      (pos) => goLive(pos.coords.latitude, pos.coords.longitude),
      () => goLive(city.lat, city.lon),
      // maximumAge: accept a cached OS fix (≤10 min old) — the single biggest wait was the
      // device acquiring a FRESH fix; for city-level weather a recent one is just as good.
      { timeout: 8000, maximumAge: 600_000 },
    )
  }
  async function goLive(lat: number, lon: number) {
    setLocating(true)
    // ONE PERMISSION, BOTH JOBS (V.11): the fix that picks the forecast also anchors every
    // distance. Set before the awaits so "near me" is live the instant the grant lands.
    setOrigin(originAt(lat, lon))
    try {
      // the app is about the COMING WEEKEND — pull the week's daily forecast and read the
      // weekend out of it, not today's weather. Forecast + reverse-geocode run in PARALLEL
      // (they used to be sequential), and the geocode is capped at 2.5s so a slow lookup
      // can only ever delay the city NAME, never the weather.
      const wP = fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
        `&timezone=auto&forecast_days=10`,
      ).then((r) => r.json())
      const gP = fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}`,
        { signal: AbortSignal.timeout(2500) },
      ).then((r) => r.json()).catch(() => null)
      const [w, g] = await Promise.all([wP, gP])
      let placeName = city.name
      if (g) placeName = g.city || g.locality || g.principalSubdivision || placeName
      // if the live location is somewhere we actually have a feed for, swap to it
      const matched = cityByName(placeName) ?? nearestCity(lat, lon)
      if (matched && matched.key !== city.key) selectCity(matched, true)
      const dly = w.daily
      const { idx, label } = weekendWindow(dly.time as string[])
      const his = idx.map((i) => dly.temperature_2m_max[i])
      const los = idx.map((i) => dly.temperature_2m_min[i])
      const pps = idx.map((i) => dly.precipitation_probability_max[i] ?? 0)
      const hi = Math.round(Math.max(...his))
      const lo = Math.round(Math.min(...los))
      const pp = Math.max(...pps)
      const m = classify(hi, pp, hi - lo)   // the BLENDED weekend — the summary + the ambient field
      // …and each day on its OWN numbers. The blend is a fine summary but a bad ranking input: it
      // judged a Sunday-only picnic by Saturday's sunshine. `days` is what rankPicks scores against.
      const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      const days: DayWx[] = idx.map((i) => {
        const d = new Date(`${(dly.time as string[])[i]}T12:00:00`)
        return {
          key: (d.getDay() === 0 ? 'sun' : 'sat') as DayWx['key'],
          label: SHORT[d.getDay()],
          hi: Math.round(dly.temperature_2m_max[i]),
          lo: Math.round(dly.temperature_2m_min[i]),
          pop: Math.round(dly.precipitation_probability_max[i] ?? 0),
          mode: classify(Math.round(dly.temperature_2m_max[i]), dly.precipitation_probability_max[i] ?? 0,
                         dly.temperature_2m_max[i] - dly.temperature_2m_min[i]),
        }
      })
      setMode(m)
      setWeekend(weekendFrom(days, m))
      const nextWx = { temp: hi, hi, lo, city: placeName, label, pop: pp }
      setWx(nextWx)
      setLive(true)
      rememberWx(m, nextWx)   // the next reload boots on THIS sky — no more amber flash in the rain
    } catch { /* keep current */ }
    finally { setLocating(false) }
  }

  return (
    // reducedMotion="user": every framer transform/layout animation (detail expand, sheet
    // slides, ctx bars) collapses to a crossfade for prefers-reduced-motion users
    <MotionConfig reducedMotion="user">
      {glassActive
        ? <GlassField scene={glassWeather} daylight={daylight} moving={glassMoving} air={air} />
        : <AmbientField mode={mode} look={look} onLookChange={setLook} rerollNonce={fieldReroll} />}

      <AnimatePresence>
        {intro && <Intro
          lead={SHARED_CONFIRM ? `It’s a match with ${SHARED_FROM || 'your friend'}.` : SHARED_FROM ? `${SHARED_FROM} sent you some picks.` : undefined}
          sub={SHARED_CONFIRM ? 'The plans you both want — here’s your weekend.'
            : SHARED_FROM ? 'Match to find out what you should do →'
            /* the moat, said out loud: once the real forecast is in, the intro names it — the
               deck isn't a listing, it's ranked for THIS weekend's actual weather. Two lines,
               temp line BOLD on its own (Ness, 2026-07-10): the weather claim is the headline. */
            /* block + margin = a REAL return (a bare <br> read as mashed); 1pt smaller than the
               .intro-sub base per Ness */
            : live ? <span style={{ fontSize: 'calc(1em - 1pt)', display: 'block' }}>
                {/* On a SPLIT weekend the headline names the two days instead of one average —
                    "the sky rearranged your weekend" only lands if the app says which day is which. */}
                <b style={{ display: 'block', marginBottom: '0.65em' }}>{
                  weekend?.split && weekend.days.length > 1
                    ? `${weekend.days.map((d) => `${d.label} ${d.hi}°`).join(' · ')} — two different days, and the deck is ranked for each.`
                    : `${Math.round(wx.temp)}° this weekend — these picks are ranked for it.`
                }</b>
                Swipe, save, match with a friend.
              </span>
            : 'Swipe what’s on — match with friends to plan the weekend together.'}
          showHint={visits <= 3}
          onDone={() => setIntro(false)}
        />}
      </AnimatePresence>

      <motion.div
        className={`app${glassActive ? ' app--glass' : ''}`}
        initial={false}
        /* opacity only — NO transform: a transform here would make .app the containing block
           for position:fixed children (the fan stage, overlays), offsetting them by the
           safe-area padding on notched phones. Keep it transform-free so fixed = true viewport. */
        animate={intro ? { opacity: 0 } : { opacity: 1 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1], delay: intro ? 0 : 0.2 }}
      >
        <header className="topbar">
          <AnimatePresence>
            {(barOpen || savesOpen) && (
              <motion.div
                className="topbar-scrim"
                onClick={() => { setBarOpen(false); setSavesOpen(false) }}
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              />
            )}
          </AnimatePresence>

          <div className={`topbar-module${barOpen ? ' open' : ''}${savesOpen ? ' peeking' : ''}`}>
            <div
              className="topbar-row"
              role="button"
              tabIndex={0}
              aria-label={barOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={barOpen}
              onClick={() => { setBarOpen((v) => !v); setSavesOpen(false) }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setBarOpen((v) => !v); setSavesOpen(false) } }}
            >
              <div className="tb-brandblock">
                <div className="tb-brand"><span className={`tb-dot${locating ? ' pulsing' : ''}`} aria-hidden />WKNDR</div>
                {glassActive && <span className="glass-city">Amsterdam</span>}
                <span className="tb-divider" aria-hidden />
                <div className="tb-wx">
                  <span className="tb-when">
                    {locating ? 'Locating…' : live && wx.label ? wx.label : wx.city}
                  </span>
                  {/* a SPLIT weekend shows both days — one number would hide the whole point
                      ("26° this weekend" when Sunday is 17° and wet is a lie of omission) */}
                  {/* RAIN SAYS SO (2026-08-30, Ness on a 100%-pop drizzle Sunday: "the header
                      should have some indication"): a droplet beside any wet day. The temp's mode
                      COLOUR always encoded this, but a colour is a code you have to already know —
                      the icon says it in one glance. Mode-driven, not pop-driven, so the header
                      and the ambient field can never tell different stories about the same sky. */}
                  {weekend?.split && weekend.days.length > 1 ? (
                    <span className="tb-temp tb-temp-split">
                      {weekend.days.map((d, i) => (
                        <span key={d.key}>
                          {i > 0 && <span className="tb-temp-sep" aria-hidden> · </span>}
                          <span style={{ color: TEMP_TINT[d.mode] }}>{d.label} {d.hi}°{d.mode === 'COLD_WET' && <CloudRain className="tb-rain" size={11} strokeWidth={2.4} aria-label="rain" />}</span>
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="tb-temp" style={{ color: TEMP_TINT[mode] }}>{wx.temp}°{live && mode === 'COLD_WET' && <CloudRain className="tb-rain" size={12} strokeWidth={2.4} aria-label="rain" />}</span>
                  )}
                </div>
              </div>

              {glassActive && <button type="button" className="glass-header-weather"
                aria-label="View weekend forecast"
                title={glassPreview ? undefined : scrub ? `Amsterdam · forecast for ${scrub.clock}` : currentReading ? `Amsterdam · ${currentReading.note}` : undefined}
                onClick={(e) => { e.stopPropagation(); setGlassForecastOpen(true) }}
                onKeyDown={(e) => e.stopPropagation()}>
                <GlassWeatherIcon size={22} strokeWidth={1.3} aria-hidden />
                <span>{glassPreview ? GLASS_LABELS[glassPreview] : scrub ? `${Math.round(scrub.temp)}° · ${scrub.sky}` : currentReading ? `${Math.round(currentReading.temperature)}° · ${currentReading.label}` : 'Weather unavailable'}
                  <small>{glassPreview ? 'Appearance preview' : `${city.label} · ${sunLabel}`}</small>
                </span>
              </button>}

              <div className="tb-actions">
                <button
                  type="button"
                  className={`tb-saves${saved.size > 0 ? ' has' : ''}${savesOpen ? ' on' : ''}${dockPop ? ' pop' : ''}`}
                  aria-label={`${saved.size} saved — ${savesOpen ? 'hide' : 'show'} your list`}
                  aria-expanded={savesOpen}
                  onClick={(e) => { e.stopPropagation(); setSavesOpen((v) => !v); setBarOpen(false) }}
                >
                  <Star size={16} strokeWidth={2.3} fill={saved.size > 0 ? 'currentColor' : 'none'} />
                  {saved.size > 0 && <span className="tb-saves-n" key={saved.size}>{saved.size}</span>}
                </button>

                <span
                  className={`tb-icon tb-menu${barOpen ? ' on' : ''}${!barOpen && filterActive ? ' dot' : ''}`}
                  aria-hidden
                >
                  {/* both glyphs stay mounted; App.css crossfades + turns them (the swap used to be a hard cut) */}
                  <svg className="ico-lines" width="20" height="20" viewBox="0 0 20 20" fill="none">
                    <line x1="3" y1="7" x2="17" y2="7" /><line x1="3" y1="13" x2="17" y2="13" />
                  </svg>
                  <svg className="ico-x" width="20" height="20" viewBox="0 0 20 20" fill="none">
                    <line x1="5" y1="5" x2="15" y2="15" /><line x1="15" y1="5" x2="5" y2="15" />
                  </svg>
                </span>
              </div>
            </div>

            <div
              className={`tb-panel${barOpen ? ' open' : ''}`}
              aria-hidden={!barOpen}
              /* closed = fully out of the tab order + accessibility tree (the panel stays
                 mounted for its clip animation, so aria-hidden alone left focusable controls) */
              ref={(el) => { if (el) (el as HTMLElement & { inert: boolean }).inert = !barOpen }}
            >
              <div className="tb-panel-clip">
                <div className="tb-panel-inner">
                    {DEVUI && (
                    <div className="bar-group">
                      <span className="bar-label">View</span>
                      <div className="bar-row">
                        <div className="toggle" role="tablist">
                          <button className={view === 'stack' ? 'on' : ''} onClick={() => setView('stack')}>Stack</button>
                          <button className={view === 'fan' ? 'on' : ''} onClick={() => setView('fan')}>Fan</button>
                          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
                        </div>
                        <button className="bar-pill" onClick={refresh}><Shuffle size={15} strokeWidth={2.2} /> Shuffle</button>
                      </div>
                      {view === 'list' && filter !== 'saved' && (
                        <div className="mode-pills list-style-pills" style={{ marginTop: 8 }}>
                          <button className={listStyle === 'wheel' ? 'on' : ''} onClick={() => setListStyle('wheel')}>Cylinder</button>
                          <button className={listStyle === 'flux' ? 'on' : ''} onClick={() => setListStyle('flux')}>Flux</button>
                        </div>
                      )}
                    </div>
                    )}

                    <div className="bar-group">
                      <span className="bar-label">Your list</span>
                      <div className="bar-row">
                        <button
                          className={`bar-pill${filter === 'saved' ? ' on' : ''}`}
                          onClick={() => { if (DEVUI) { setFilter('saved'); setView('list') } else { setSavesOpen(true) } ; setBarOpen(false) }}
                        ><Star size={14} strokeWidth={2.2} fill="currentColor" /> Saved · {saved.size}</button>
                        {saved.size > 0 && <button className="bar-pill" onClick={() => { setShareOpen(true); setBarOpen(false) }}>Share <ArrowUpRight size={14} strokeWidth={2.2} /></button>}
                        {(saved.size > 0 || hasTaste(taste)) && (
                          <button className="bar-pill bar-pill--danger" onClick={resetData}>↺ Reset</button>
                        )}
                      </div>
                    </div>

                    {accountOn() && (
                    <div className="bar-group">
                      <span className="bar-label">Account</span>
                      <div className="bar-row">
                        <button className={`bar-pill bar-pill--acct${account.session ? ' on' : ''}`} onClick={() => { setAccountOpen(true); setBarOpen(false) }}>
                          <User size={14} strokeWidth={2.2} /> {account.session ? account.session.email : 'Sign in'}
                        </button>
                      </div>
                      <span className="bar-sublabel">
                        {account.session
                          ? (account.sync === 'syncing' ? 'syncing…' : account.sync === 'offline' ? 'offline · kept here until you’re back' : 'saves + taste follow you · synced')
                          : 'free · a mailed link, no password · saves + taste on every device'}
                      </span>
                    </div>
                    )}

                    {DEVUI && (
                    <div className="bar-group">
                      <span className="bar-label">Taste · dev</span>
                      <div className="bar-row">
                        <button className="bar-pill" onClick={() => { setCalibrating(true); setBarOpen(false) }}>
                          ✨ Tune WKNDR
                        </button>
                        <button className="bar-pill" onClick={() => { setOnboarding(true); setBarOpen(false) }}>
                          👋 Onboarding
                        </button>
                        {/* Same gesture as Tune, different sink: Tune writes YOUR profile,
                            this writes the board's verdict store. docs/curation-surfaces.md §2 */}
                        <button className="bar-pill" onClick={() => { setTriaging(true); setBarOpen(false) }}>
                          ⚖️ Triage airlock
                        </button>
                      </div>
                    </div>
                    )}

                    <div className="bar-group">
                      <span className="bar-label">Plan together</span>
                      <div className="bar-row">
                        <button className="bar-pill bar-pill--match" onClick={() => { setShareOpen(true); setBarOpen(false) }}>
                          <Heart size={14} strokeWidth={2.4} fill="currentColor" /> Match with someone
                        </button>
                      </div>
                    </div>

                    {/* The Filter group moved OUT of this menu and onto the face in V.11 (see
                        the .filterstrip under </header>). Nothing replaces it here — a control
                        in two places is a control you can't trust. */}

                    {DEVUI && (
                    <div className="bar-group">
                      <span className="bar-label">City</span>
                      <div className="mode-pills">
                        {CITIES.map((c) => (
                          <button key={c.key} className={c.key === city.key ? 'on' : ''} onClick={() => selectCity(c)}>
                            {c.label}{c.seed ? ' ·seed' : ''}
                          </button>
                        ))}
                      </div>
                    </div>
                    )}

                    <div className="bar-group">
                      <span className="bar-label">Weather</span>
                      <div className="bar-row">
                        <button className="bar-pill" onClick={() => { locate(); setBarOpen(false) }}><LocateFixed size={15} strokeWidth={2.2} /> Use my location</button>
                      </div>
                      <span className="bar-sublabel">Preview a forecast</span>
                      <div className="mode-pills">
                        {MODES.map((m) => (
                          <button key={m} className={!live && m === mode ? 'on' : ''} onClick={() => previewMode(m)}>
                            {MODE_META[m].label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {DEVUI && (
                    <div className="bar-group">
                      <span className="bar-label">Ambient field</span>
                      <div className="mode-pills field-pills">
                        {FIELD_OPTS.map((o) => (
                          <button key={o.key} className={o.key === look ? 'on' : ''} onClick={() => setLook(o.key)}>
                            {o.label}
                          </button>
                        ))}
                      </div>
                      {SEEDED_FIELDS.includes(look) && (
                        <button className="bar-pill" style={{ marginTop: 8 }} onClick={() => setFieldReroll((n) => n + 1)}>
                          <Shuffle size={14} strokeWidth={2.2} /> Randomize
                        </button>
                      )}
                    </div>
                    )}

                    {DEVUI && (
                    <div className="bar-group">
                      <span className="bar-label">Card grade · weather tint</span>
                      <div className="mode-pills">
                        {TINT_PRESETS.map((p) => (
                          <button key={p.label} className={Math.abs(tintX - p.x) < 0.025 ? 'on' : ''} onClick={() => setTintX(p.x)}>
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <input
                        className="bar-slider"
                        type="range" min={0} max={2.5} step={0.05} value={tintX}
                        onChange={(e) => setTintX(Number(e.target.value))}
                        aria-label="Card weather-tint strength"
                      />
                      <span className="bar-sublabel">{Math.round(tintX * 100)}% · washes photo + stamp toward the mode hue</span>
                    </div>
                    )}

                    {/* the count is DERIVED from the live feed (distinct credited sources), never hand-set */}
                    <button className="bar-foot" onClick={() => { setInputsOpen(true); setBarOpen(false) }}>
                      <Info size={13} strokeWidth={2.2} /> Built from {activeSources} sources · weather × freshness
                    </button>
                    <span className="bar-build">{APP_VERSION}</span>
                  </div>
                </div>
              </div>
              {/* saved-picks peek — drops straight from the module, so it's flush-aligned */}
              <AnimatePresence>
                {savesOpen && (
                  <motion.div
                    className="saves-panel"
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {saved.size === 0 ? (
                      <div className="sv-empty">
                        <Star size={22} strokeWidth={1.8} />
                        <b>Nothing saved yet</b>
                        <span>Swipe right, or tap ★ on a card, to start building your weekend.</span>
                      </div>
                    ) : (
                      <>
                        <div className="sv-head">
                          <div className="sv-head-txt">
                            <span className="sv-title">{shelf === 'library' ? 'Library' : 'Your weekend'}</span>
                            <span className="sv-sub">{shelf === 'library' ? `${library.length - libraryOver} for another week${libraryOver ? ` · ${libraryOver} been and gone` : ''}` : `${weekendCount} in the plan`}</span>
                          </div>
                          <button className="sv-share" onClick={() => { setShareOpen(true); setSavesOpen(false) }}>
                            Share <ArrowUpRight size={14} strokeWidth={2.2} />
                          </button>
                        </div>
                        {/* THE TWO PILES (proto/two-piles; was the Later shelf, V.12.2): a save for a date
                            after this weekend, or an open run, is a thing for another week, not a plan for
                            Saturday — it sits in the Library until a pill pulls it in. */}
                        {library.length > 0 && (
                          <div className="sv-tabs" role="tablist">
                            <button role="tab" aria-selected={shelf === 'weekend'} className={shelf === 'weekend' ? 'on' : ''} onClick={() => setShelf('weekend')}>This weekend · {weekendCount}</button>
                            <button role="tab" aria-selected={shelf === 'library'} className={shelf === 'library' ? 'on' : ''} onClick={() => setShelf('library')}><CalendarClock size={12} strokeWidth={2.4} /> Library · {library.length}</button>
                          </div>
                        )}
                        <div className="sv-list">
                          {shelf === 'library' && library.length > 0 ? (
                            <LaterRows
                              entries={library}
                              picks={pickById}
                              arrives={arrivesLabel}
                              over={(e) => isOver(e)}
                              onOpen={(p) => { openDetail(p); setSavesOpen(false) }}
                              onMove={(e) => moveToPile(e, 'weekend')}
                              onRemove={(id) => setSaved((s) => { const n = new Set(s); n.delete(id); return n })}
                            />
                          ) : savedGroups.length === 0 ? (
                            <div className="sv-empty"><span>Nothing for this weekend yet — {library.length} in the Library.</span></div>
                          ) : savedGroups.map((group) => (
                            <div className="sv-group" key={group.label}>
                              <div className="sv-group-label">{group.label}</div>
                              {group.items.map((p) => {
                                const t = whenTime(p.when)
                                return (
                                  <div className="sv-row" key={p.id}>
                                    <button className="sv-rowmain" onClick={() => { openDetail(p); setSavesOpen(false) }}>
                                      <span className="sv-thumb" style={p.image ? { backgroundImage: cssUrl(p.image) } : undefined}>
                                        {!p.image && <span className="sv-thumb-cat">{CATEGORY_LABEL[p.category]}</span>}
                                      </span>
                                      <span className="sv-meta">
                                        <span className="sv-name">{p.title}</span>
                                        <span className="sv-sub-line">
                                          <span className="sv-cat">{CATEGORY_LABEL[p.category]}</span>
                                          {t && <span className="sv-time">{t}</span>}
                                        </span>
                                      </span>
                                    </button>
                                    {entryById.has(p.id) && (
                                      <button className="sv-pill" aria-label={`Move ${p.title} to the Library`} onClick={() => moveToPile(entryById.get(p.id)!, 'library')}>
                                        <ArrowRight size={11} strokeWidth={2.6} /> Library
                                      </button>
                                    )}
                                    <button className="sv-remove" aria-label={`Remove ${p.title}`} onClick={() => toggleSave(p)}>
                                      <X size={15} strokeWidth={2.4} />
                                    </button>
                                  </div>
                                )
                              })}
                            </div>
                          ))}
                        </div>
                        <AskWent entries={account.askAbout} onAnswer={account.answerWent} />
                        {DEVUI && (
                          <button className="sv-open" onClick={() => { setFilter('saved'); setView('list'); setSavesOpen(false) }}>
                            Open as list <ArrowUpRight size={14} strokeWidth={2.2} />
                          </button>
                        )}
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
          </div>
        </header>

        {/* THE FILTER STRIP (V.11) — When × What × Where, on the face.
            These three lived inside the ≡ menu through V.10, and the field verdict was that a
            filter nobody finds is a filter that doesn't exist (a Noord user asked for location
            filtering the app already half-had). So the controls come out — but ONLY in browse:
            in saved/shared the deck is a fixed list and filtering it is noise. The strip owns
            the under-header slot now, which is why the undo pill moved to the bottom (App.css).
            Order matches the sentence the app already speaks: when → what → where. */}
        {filter === 'all' && !intro && !moreLike && (
          <div className="filterstrip" role="group" aria-label="Filter the deck">
            {/* No caret: the strip is flush to the nav's width (App.css .filterstrip) and three
                chips only fit inside it without one. `aria-haspopup` keeps the "this opens a
                chooser" fact for screen readers, which is all the caret was carrying. */}
            <button className={`filter-trigger${whens.length > 0 ? ' on' : ''}`} aria-haspopup="dialog" onClick={() => setWhenOpen(true)}>
              <Clock className="ft-icon" size={13} strokeWidth={2.2} /> {whenSummary}
            </button>
            <button className={`filter-trigger${cats.length > 0 ? ' on' : ''}`} aria-haspopup="dialog" onClick={() => setFilterOpen(true)}>
              <LayoutGrid className="ft-icon" size={13} strokeWidth={2.2} /> {catSummary}
            </button>
            <button className={`filter-trigger${wheres.length > 0 || nearMe ? ' on' : ''}`} aria-haspopup="dialog" onClick={() => setWhereOpen(true)}>
              <Navigation className="ft-icon" size={13} strokeWidth={2.2} /> {whereSummary}
            </button>
            {/* THE HOUR, AS THE FOURTH CHIP (V.12.10). The weekend's scrubber used to sit open in a row of
                its own under these; now it is "Now" until it is wanted — tap, the slider opens below and
                the deck moves down; let go, the deck re-deals for that hour and the slider closes itself.
                A held hour reads here in orange ("Sat 15:00"); tap again to change it or go back to Now. */}
            {scrubAvail && hourStops.length >= 12 && (
              <button className={`filter-trigger ft-hour${deckStop ? ' on' : ''}${scrubOpen ? ' open' : ''}`} aria-expanded={scrubOpen}
                aria-label={deckStop ? `Forecast hour: ${deckStop.clock}. Change it` : 'Scrub the weekend’s forecast'}
                onClick={(e) => { e.stopPropagation(); holdScrub(); setScrubOpen((o) => !o) }}>
                {deckStop ? deckStop.clock : 'Now'}
              </button>
            )}
          </div>
        )}
        <AnimatePresence initial={false}>
          {scrubAvail && scrubOpen && (
            <motion.div className="scrub-panel" key="scrub-panel"
              initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
              onPointerDown={holdScrub}>
              <TimeScrub stops={hourStops} idx={scrubIdx} nowIdx={nowStop(hourStops)}
                onIdx={(i) => { holdScrub(); setScrubIdx(i) }}
                onCommit={(i) => { commitScrub(i); closeScrubSoon() }} />
            </motion.div>
          )}
        </AnimatePresence>

        {filter === 'saved' && saved.size > 0 && (
          <div className="ctx-bar">
            <span>Your weekend · {saved.size} saved</span>
            <button onClick={() => setShareOpen(true)}>Share <ArrowUpRight size={14} strokeWidth={2.2} /></button>
          </div>
        )}
        {/* THE ARRIVAL (V.12.2) — a save you shelved for later whose week has come. Quiet: one pill,
            once a week, dismissable; it yields to the undo pill and the more-like bar. */}
        {account.arriving.length > 0 && filter === 'all' && !intro && !moreLike && !(undoable && undoShown) && !barOpen && (
          <div className="ctx-bar later">
            <span><CalendarClock size={13} strokeWidth={2.4} /> Saved for this weekend · <b>{account.arriving[0].title}</b>{account.arriving.length > 1 ? ` +${account.arriving.length - 1}` : ''}</span>
            <button onClick={() => { account.arriving.forEach(account.markSeen); setSavesOpen(true); setShelf('weekend') }}>Open</button>
            <button className="ctx-x" onClick={() => account.arriving.forEach(account.markSeen)} aria-label="Dismiss">
              <X size={15} strokeWidth={2.5} />
            </button>
          </div>
        )}
        {filter === 'shared' && SHARED_IDS && (
          <div className="ctx-bar shared">
            {SHARED_CONFIRM ? (
              <>
                <span>🎉 You &amp; {SHARED_FROM || 'your friend'} matched · {sharedPickIds?.size || SHARED_IDS.size} plans</span>
                <button onClick={() => setSaved((s) => new Set([...s, ...(sharedPickIds ?? [])]))}>Save all</button>
              </>
            ) : (
              <>
                <span>💌 {SHARED_FROM || 'A friend'} shared {sharedPickIds?.size || SHARED_IDS.size} picks</span>
                <button className="ctx-match" onClick={() => setMatching(true)}><Heart size={13} strokeWidth={2.6} fill="currentColor" /> Match</button>
                <button onClick={() => setSaved((s) => new Set([...s, ...(sharedPickIds ?? [])]))}>Save all</button>
              </>
            )}
          </div>
        )}
        {/* MORE-LIKE bar (V.9.3) — the mode indicator AND the way back: persistent while the
            deck is bent around a pick, ✕ returns to the normal deck. Yields to the undo pill
            (they share the under-header slot); the share nudge + intent prompt yield to IT. */}
        {moreLike && !intro && !(undoable && undoShown) && (
          <div className="ctx-bar morelike">
            <span>✨ More like <b>{moreLike.title}</b></span>
            <button className="ctx-x" onClick={exitMoreLike} aria-label="Back to the full deck">
              <X size={15} strokeWidth={2.5} />
            </button>
          </div>
        )}
        {/* The share-nudge banner that lived here (V.10.1: matching at the FIRST save) is
            gone — it displaced the deck on every appearance and stacked with the intent
            prompt into two competing interrupts. Matching's journey entry is now the
            third-save CHECKPOINT (an overlay — see below), which celebrates instead of nags. */}
        {/* The intent prompt — armed at swipe #10, but only SHOWN at the deck's natural end
            ("that's the weekend"): the pause is when the honest answer comes, and with no
            cards left the bar displaces nothing. One question, once ever. */}
        {(intent === 'ask' || intent === 'thanks') && !intro && !moreLike && deck.length === 0 && view === 'stack' && (
          <div className="ctx-bar nudge">
            {intent === 'thanks' ? (
              <span>🙏 Noted — enjoy the weekend.</span>
            ) : (
              <>
                <span>Would you actually do any of these?</span>
                <button className="ctx-match" onClick={() => answerIntent('yes')} aria-label="Yes">👍</button>
                <button className="ctx-match" onClick={() => answerIntent('no')} aria-label="No">👎</button>
                <button className="ctx-x" onClick={dismissIntent} aria-label="Dismiss"><X size={15} strokeWidth={2.5} /></button>
              </>
            )}
          </div>
        )}

        <main className={`main main-${view}`}>
          {view === 'stack' ? (
            <motion.div
              key="stack" className="view-pane"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            >
              <FaceContext.Provider value={faceCtx}>
              <SwipeStack
                /* remount when the intro lifts so the deck deals in while it's actually visible
                   (mounting behind the intro would burn the fly-in before the app is revealed) */
                key={`${dealKey}-${filter}-${cats.join(',')}-${whens.join(',')}-${intro ? 'intro' : 'live'}-${glassOnly}`}
                picks={glassActive && glassOnly ? deck.filter(p => !p.image) : deck}
                square={glassActive}
                temp={wx.temp}
                tempOf={(p) => tempForPick(p, weekend, wx.temp)}
                mode={mode}
                onSwipe={handleStackSwipe}
                nudge={!intro}
                onOpen={openDetail}
                onRefresh={refresh}
                onStartOver={startOver}
                total={shown.length}
                filterLabel={filterActive ? 'this filter' : null}
                /* clears to the WIDEST pool (Any time), not back to the weekend default —
                   this button exists to escape an empty deck, so it must genuinely widen */
                onClearFilter={() => { setFilter('all'); setCats([]); setWhens([]); setWheres([]) }}
                onSeeList={() => setView('list')}
                escape={evergreenEscape}
                /* the deck owns ←/→ only while nothing sits above it */
                keysActive={!intro && !detail && !shareOpen && !barOpen && !savesOpen && !matching && !inputsOpen && !filterOpen && !whenOpen && !whereOpen && !calibrating && !onboarding && !triaging && !checkpoint && !glassForecastOpen && !glassSettingsOpen}
              />
              </FaceContext.Provider>
            </motion.div>
          ) : view === 'fan' ? (
            <motion.div
              key="fan" className="view-pane"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            >
              <FanView picks={shown} onOpen={openDetail} mode={mode} />
            </motion.div>
          ) : (
            <motion.div
              key="list" className="view-pane view-pane--scroll"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            >
              {filter === 'saved' || SHARED_CONFIRM
                ? <Itinerary picks={shown} onOpen={openDetail} onSwipe={handleListToggle} />
                : <ListView picks={shown} savedIds={saved} onSwipe={handleListToggle} onOpen={openDetail} listStyle={listStyle} />}
            </motion.div>
          )}
        </main>
        {DEVUI && glassActive && !intro && <button className="glass-settings-link" onClick={() => setGlassSettingsOpen(true)}>Prototype settings</button>}
      </motion.div>
      {glassActive && <GlassForecast glassOnly={glassOnly} onGlassOnly={setGlassOnly} settings={DEVUI && glassSettingsOpen} open={glassForecastOpen || (DEVUI && glassSettingsOpen)} onClose={() => { setGlassForecastOpen(false); setGlassSettingsOpen(false) }}
        weekend={weekend} live={live} label={wx.label} preview={glassPreview} onPreview={setGlassPreview}
        moving={glassMoving} onMoving={setGlassMoving} sun={sunPreview} onSun={setSunPreview} shell={glassShell} onShell={setGlassShell} face={glassFace} onFace={setGlassFace} finish={glassFinish} onFinish={setGlassFinish} menu={glassMenu} onMenu={setGlassMenu} />}

      {toast && (
        <div className={`toast${toast.save ? ' toast--save' : ''}`}>
          {toast.save ? <Star size={14} strokeWidth={2.4} fill="currentColor" /> : <RotateCw size={14} strokeWidth={2.4} />}
          {toast.text}
        </div>
      )}

      {/* MATCH MODE — focused swipe-to-match over a partner's shared picks. A real ?w= link drives
          partnerName/partnerIds (the sender's yes-set); with no link it falls back to a demo.
          NOT inside AnimatePresence: the overlay got stuck mid-exit (opacity 0, pointer-events
          still on — an invisible wall that "froze" the whole app). MatchGame now runs its own
          fade-out and THEN asks to unmount, which can't strand it. */}
      {matching && (
        <MatchGame
          picks={rankedDeck}
          temp={wx.temp}
          mode={mode}
          partnerName={matchPartner?.name ?? 'Robin'}
          partnerIds={matchPartner?.ids}
          roundId={SHARED_ROUND ?? undefined}
          onOpen={openDetail}
          onClose={() => { setMatching(false); setFilter('all') }}   /* land on the full feed — recipients can keep discovering, never boxed into the shared set */
          onComplete={(m) => { setSaved((s) => new Set([...s, ...m.map((p) => p.id)])); flash(`${m.length} added to your list`, true) }}
        />
      )}

      {/* TUNE WKNDR — the calibration micro-deck (dev prototype, ?dev=1). Eight archetype
          posters swiped in the app's own language; commit re-ranks the live deck instantly.
          tasteRef is synced IMPERATIVELY before the seed bump: rankedAll reads the ref during
          the very render the bump triggers, before the post-render effect would update it. */}
      {triaging && (
        <Triage cityKey={city.key} onClose={() => setTriaging(false)} />
      )}

      {/* THE CHECKPOINT — three saves = a weekend. The one sanctioned mid-deck interruption:
          an overlay (the deck never shifts), at a win (not a card count), once per weekend.
          "Keep swiping" or tapping the veil returns to the deck exactly as it was. */}
      {checkpoint && (
        <div className="chk-veil" role="dialog" aria-modal="true" aria-label="Three saves" onClick={() => setCheckpoint(false)}>
          <div className="chk-card" onClick={(e) => e.stopPropagation()}>
            <span className="chk-eyebrow">★ ★ ★</span>
            <h2 className="chk-h">That’s a weekend.</h2>
            <p className="chk-sub">Three saves — enough for a plan. Keep going, or make it real.</p>
            <div className="chk-actions">
              <button className="chk-share" onClick={() => { setCheckpoint(false); setShareOpen(true) }}>
                <Heart size={14} strokeWidth={2.6} fill="currentColor" /> Share with a friend
              </button>
              <button className="chk-list" onClick={() => { setCheckpoint(false); setSavesOpen(true) }}>See my list</button>
              <button className="chk-skip" onClick={() => setCheckpoint(false)}>Keep swiping</button>
            </div>
          </div>
        </div>
      )}

      {onboarding && !intro && (
        <Onboarding
          deck={rankedDeck}
          taste={taste}
          temp={live ? wx.temp : undefined}
          skyWord={{ HOT: 'hot', WARM: 'warm', COOL: 'cool', COLD_WET: 'rain', VOLATILE: 'changeable' }[mode] ?? 'today'}
          account={{ on: accountOn(), session: account.session, status: account.status, signIn: account.signIn }}
          onDone={(r) => {
            // committed once, like Tune WKNDR: the taste, the round's saves and declines, then a
            // fresh deal ranked for it. The answers that aren't weights yet wait in the profile.
            tasteRef.current = r.taste
            setTaste(r.taste)
            if (r.saved.length) setSaved((s) => { const n = new Set(s); r.saved.forEach((id) => n.add(id)); return n })
            if (r.declined.length) setSwiped((s) => { const n = new Set(s); r.declined.forEach((id) => n.add(id)); return n })
            localStorage.setItem(KEY_ONBOARDED, r.profile.at)
            localStorage.setItem(KEY_PROFILE, JSON.stringify(r.profile))
            setOnboarding(false)
            setSeed((s) => s + 1)
            setDealKey((k) => k + 1)
            track('onboard')
          }}
        />
      )}

      {calibrating && (
        <Calibrate
          taste={taste}
          onClose={() => setCalibrating(false)}
          onDone={(next, likes) => {
            tasteRef.current = next
            setTaste(next)
            setCalibrating(false)
            setSwiped(new Set())
            setSeed((s) => s + 1)
            setDealKey((k) => k + 1)
            track('calibrate')
            flash(likes > 0 ? 'Tuned — re-dealt for you' : 'Noted — re-dealt', true)
          }}
        />
      )}

      {/* Undo — a brief take-back after a stack swipe (the card returns to the top). The
          full-width anchor flex-centres the pill so framer's animated transform can't
          knock it off-centre. */}
      <AnimatePresence>
        {undoable && undoShown && view === 'stack' && !intro && !barOpen && !savesOpen && (
          <motion.div
            key="undo"
            className="undo-anchor"
            /* rises from BELOW since V.11 — it lives above the action row now, not under the
               header (the filter strip took that slot). Motion follows the anchor. */
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] } }}
            exit={{ opacity: 0, y: 8, transition: { duration: 0.12, ease: 'easeIn' } }}
          >
            <button className="undo-bar" onClick={undoSwipe}>
              <span className="undo-what">
                {undoable.dir === 'save' || undoable.dir === 'like' ? 'Saved' : 'Skipped'}
                <span className="undo-title"> · {undoable.pick.title}</span>
              </span>
              <span className="undo-action"><RotateCcw size={14} strokeWidth={2.5} /> Undo</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <CardDetail
        pick={detail}
        saved={detail ? saved.has(detail.id) : false}
        origin={detailOrigin}
        checkedAt={feedCheckedAt}
        onClose={() => setDetail(null)}
        onToggleSave={toggleSave}
        onMoreLike={moreLikeThis}
      />
      <InputsSheet
        open={inputsOpen}
        onClose={() => setInputsOpen(false)}
        mode={mode}
        hi={wx.hi}
        lo={wx.lo}
        live={live}
        activeCount={activeSources}
        roster={city.sources}
        rosterCount={city.sourceCount}
        cityLabel={city.label}
        seed={city.seed}
        feedAt={feedAt}
      />
      <AccountSheet
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        session={account.session}
        status={account.status}
        sync={account.sync}
        syncedAt={account.syncedAt}
        onSignIn={account.signIn}
        onSignOut={() => { account.signOut(); flash('Signed out · your saves stay on this device') }}
        onReset={account.resetStatus}
      />
      <ShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        weekend={savedGroups.flatMap((g) => g.items)}
        library={library}
        entries={entryById}
        pickById={pickById}
        arrives={arrivesLabel}
        onMove={moveToPile}
        city={wx.city}
      />
      <FilterSheet
        open={whenOpen}
        onClose={() => setWhenOpen(false)}
        title="When"
        options={WHEN_FILTERS}
        selected={whens}
        onToggle={toggleWhen}
        clearKey={'all'}
      />
      <FilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="Show me"
        options={FILTERS}
        selected={cats}
        onToggle={toggleCat}
        clearKey={'all'}
      />
      {/* WHERE (V.11). Two different gestures in one sheet, kept visually apart on purpose:
          NEAR ME FIRST is a sort (it reorders, it can never empty the deck) and sits above the
          rule; the districts below are filters and carry live counts. Turning near-me on without
          a location grant asks for one — the same grant the weather uses. */}
      <FilterSheet
        open={whereOpen}
        onClose={() => setWhereOpen(false)}
        title="Where"
        hint="sort, then narrow"
        options={WHERE_FILTERS}
        selected={wheres}
        onToggle={toggleWhere}
        clearKey={'all'}
        lead={
          <button
            className={`nearme${nearMe ? ' on' : ''}`}
            aria-pressed={nearMe}
            onClick={() => {
              const next = !nearMe
              setNearMe(next)
              if (next && !origin) locate()   // one permission, both jobs — see goLive
            }}
          >
            <span className="nearme-txt">
              <Navigation size={14} strokeWidth={2.4} /> Near me first
              <em>{origin ? 'closest first — nothing is hidden' : locating ? 'finding you…' : 'uses your location'}</em>
            </span>
            <span className="nearme-sw" aria-hidden />
          </button>
        }
        note={
          wheres.length > 0
            ? 'Districts filter the deck. Evergreen places count too — most areas have a handful of dated events on any given weekend, and far more that are simply always good.'
            : undefined
        }
      />
      {/* tester feedback — captures version + which screen/card they're on so notes aren't vague */}
      {!intro && (
        <Feedback getContext={() => ({
          version: APP_VERSION,
          screen: matching ? 'match' : SHARED_CONFIRM ? 'confirm' : view,
          city: city.label,
          weather: mode,
          filter,
          card: (shown?.[0]?.title ?? '').slice(0, 60),
        })} />
      )}
    </MotionConfig>
  )
}
