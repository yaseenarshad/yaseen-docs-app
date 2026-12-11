import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useMenuToggle } from '../app/menuToggle'
import { useAnswerTimer } from '@client/review/answerTimer'
import { AGAIN_LABEL, AGAIN_TITLE, AnswerLine, answerWords, cardStateText, showsAgain, type AnswerWords } from '@client/review/cardInboxChip'
import { START, markOf, nextStep, reveal, shownParts, type Reveal } from '@client/review/cardSteps'
import { newCardsFrom } from '@client/review/inboxMenu'
import { addedLine, resetLine } from '@client/review/cardWords'
import { reviewDuration, todayDuration, todayStudied } from '@client/review/reviewTime'
import type { AddKind } from '@shared/cardSchedule'
import { useCardReview, type CardReviewApi, type CardReviewSession } from '@client/review/useCardReview'
import type { UnitText } from '@client/vault/unitWordText'
import { cardFileShape } from '@shared/cardFileFormat'
import { reviewTitleOf, type CardRating } from '@shared/cardLine'
import { reviewTitleAt, titleShows, titleStepOf } from '@shared/cardTitleShows'
import { answerLabel, answerRatings } from '@shared/cardSchedule'
import { cardPieces, cardSides, hiddenCount } from '@shared/cardText'
import { splitFrontmatter } from '@shared/frontmatter'
import type { ReviewHost } from '@client/review/reviewHost'
import type { ReviewSettings } from '@shared/reviews'
import { openPhoneDays, phoneReviewHost } from '../answers/reviewHost'
import type { AnswersState } from '../answers/answers'
import type { ReviewLink } from './link'
import { storedMedia, type VaultMedia } from '../media/ui/vaultMedia'
import { lostRows } from '../status/dot'
import { PhoneCard, type CardLinkOpen } from './PhoneCard'
import { readCardLook } from '../media/ui/cardDraw'
import { createReviewSource, type ReviewSource } from './source'
import { setReviewInProgress } from './inProgress'
import { SEEN_MS, useTapGuard } from './tapGuard'
import { useWakeLock } from './wakeLock'
import { NEEDS_FIX, UNDO_SHOWN_MS, hintText, lostTitle } from './words'
import { FilterIcon, filterLabel } from '@client/review/cardFilters'
import { DiscardAnswer } from '../screens/DiscardAnswer'
import { useReviewTop } from '../screens/reviewTop'
import { glideCard, moreBelow, resetCardScroll, tapMove, type TapTarget } from './cardScroll'
import { readNewFrom, readOrders, saveNewFrom, saveOrder, type PhoneOrders } from './newFromPick'
import { ReviewSheet } from './ReviewSheet'
import { DoneScreen, type DoneLook } from '@client/review/DoneScreen'
import { SessionBar, SessionCount } from '@client/review/SessionCount'
import { LearnedToast } from '@client/review/LearnedToast'
import { foldStyle, usePlaceFold } from '@client/review/placeFold'
import { PlaceBubble } from '@client/review/PlaceBubble'
import { CardActions } from '../cardMenu/lazy'
import { ZoomRow, useReviewZoom, zoomStyle } from './ReviewZoom'
import { useReviewCardWidth } from './useCardWidthDrag'
import { overlayCount } from '../app/browserHistory'
import { FRIENDS_ENABLED } from '@shared/features'
import { sanitizeSharedCard } from '@shared/friendsShare'
import type { FriendsService } from '../friends/ui/service'
import { reviewKey } from './keys'
import './review.css'

/**
 * THE REVIEW TAB (4B, YAZ-5078; decision 11): the Mac's Inbox with taps in place of keys, also with no signal. The
 * review RULES are the Mac's own hook (`useCardReview`, decision 3) with the phone's host (3C: it writes actions to the
 * answer list, never files); the card is the Mac's own drawing (`PhoneCard`). The mockup (version 9) is the spec.
 *
 *  - The top row: the filter "All cards" (left, YAZ-5698) (round 10, addition 1: All cards, Up next, Due today, New cards, with
 *    counts; its sheet ends with today's work, "Today: 21 cards · ⏱", YAZ-5690) and Mochi's count, "✕ 2 · tray 4 / 6" (YAZ-5674,
 *    the Mac's `SessionCount`).
 *  - Above the card: its state ("Due today", "New card"); then the head, "Title · ID", with "in <page>"
 *    for a card in a page (round 15, item 4). The title is the card line's (decision D): never a
 *    line of the card's text, so the text is drawn whole. A card with no title: the ID alone, as the Mac's Inbox head.
 *    Title in review › Never (`notitle`): the ID alone at every step and after the answer (YAZ-5695). A shown
 *    title comes as the Mac's (YAZ-5696, `titleShows`): Never, Always, After the first click or Before Side 2 (YAZ-5709: the title then has its own tap), by the card's own
 *    choice or review.json's `titleAt`; a title that holds a hidden-word mark waits until the card is fully shown. A card
 *    file that is not valid says so (round 15, item 3).
 *  - A TAP ON THE CARD shows the next hidden word, else the next side: what Space does on the Mac. No swipes.
 *  - At the bottom, in reach of the thumb: ✕ Forgot and ✓ Remembered (or four by the setting), then ⋯: Archive card,
 *    Move to Up next, Title in review ›, Open page (a card file: Open card); no Fix later, as the Mac's Inbox (YAZ-5625,
 *    YAZ-5430). The answer buttons work at any step, as on the Mac.
 *  - "Answered · Undo" under the buttons: Undo takes back the last answer (or the last "Add more").
 *  - Done: the Mac's own finish screens (`DoneScreen`, YAZ-5665): "Inbox complete." with its 🎉, ✓ and confetti, the
 *    end of Due today (its ring, "Review missed cards 5", "Learn new cards 11" and its "from All folders ›", the sheet's
 *    folder page), "Add more for today" when cards wait, and last "Today: 21 cards · 12 min" (the sheet's words), the time always.
 *  - The amber line (round 12, item 9): an answer whose card is gone, with Discard.
 *  - The screen stays on while a card shows (round 10, addition 4). The answer timer stops in the background
 *    (addition 5: the Mac's `useAnswerTimer` pauses on `visibilitychange`).
 */
export interface ReviewViewProps {
  link: ReviewLink
  /** The open vault's id (`vaultId`). */
  vault: string
  /** Its name, as the top bar says it. */
  vaultName: string
  /** The vault's word for "page" (round 15, item 5). */
  unit: UnitText
  /** "Open page" and "Open card", and a tap on a pill: 4C's read-only views. */
  open: (to: CardLinkOpen) => void
  /** The crumb bubble's Show in Search (YAZ-5714): the Search tab, open at the card's page, its row glowing. */
  showInSearch?: (path: string) => void
  /** The app's media (`useVaultMedia`). Absent: `link.media`, else the store alone. */
  media?: VaultMedia
  /**
   * The tab is on the screen (the shell keeps it mounted behind a page, a card, another tab). Off the screen
   * the session stays; the answer timer and the Wake Lock rest. Default true.
   */
  shown?: boolean
  /**
   * Title room (YAZ-5880, D4 on YAZ-5858; `mobile.json`'s `titleRoom`): true (Always) keeps a waiting title's room in the
   * head line, unseen and unread, and fades it in when it shows; false (the default, Only when it shows) gives a waiting
   * title no room, as before.
   */
  titleRoom?: boolean
  /** Lazy Friends service for "Share with friend or group…" in the ⋯ menu (YAZ-6218). */
  getFriendsService?: () => Promise<FriendsService | null>
}

interface Setup {
  host: ReviewHost
  source: ReviewSource
  media: VaultMedia
  /** This phone's pick of the folders new cards come from (`newFromPick.ts`); null: the Mac's. */
  pick: string[] | null
  /** This phone's Order rows (YAZ-5707, `newFromPick.ts`); each null: the Mac's. */
  order: PhoneOrders
}

/** ONE source and ONE host for the life of the vault (the hook follows their identity). */
export function ReviewView(props: ReviewViewProps) {
  const { link, vault, vaultName } = props
  const given = props.media ?? link.media
  const [setup, setSetup] = useState<Setup | null>(null)
  // The ⋯'s card actions are a chunk of their own: loaded now, the first ⋯ shows every row at once (Mac order).
  useEffect(() => void CardActions.preload().catch(() => {}), [])
  useEffect(() => {
    let live = true
    const source = createReviewSource(link, vault, vaultName)
    const own = given === undefined ? storedMedia(link.store, vault) : null
    const media = given ?? own!
    void Promise.all([openPhoneDays(link.store, vault), readNewFrom(link.store, vault), readOrders(link.store, vault)]).then(([days, pick, order]) => {
      if (live) setSetup({ source, media, pick, order, host: phoneReviewHost({ answers: link.answers, days, vaultName: () => vaultName }) })
    })
    return () => {
      live = false
      source.stop()
      own?.release()
      setSetup(null)
    }
  }, [link, vault, vaultName, given])
  if (setup === null) return <Waiting />
  return <ReviewSession {...props} source={setup.source} host={setup.host} media={setup.media} pick={setup.pick} order={setup.order} />
}

function Waiting() {
  return (
    <div className="review review--waiting" aria-busy="true">
      <p className="muted">Reading your cards…</p>
    </div>
  )
}

/** The source's state, read again on each change. */
function useSourceState(source: ReviewSource) {
  const version = useRef(0)
  const subscribe = useCallback((wake: () => void) => source.subscribe(() => (version.current++, wake())), [source])
  useSyncExternalStore(subscribe, () => version.current)
  return { ready: source.ready, settings: source.settings }
}

function useAnswersState(link: ReviewLink): AnswersState {
  const [state, setState] = useState(() => link.answers.state())
  useEffect(() => {
    setState(link.answers.state())
    return link.answers.subscribe((e) => void (e.type === 'state' && setState(e.state)))
  }, [link])
  return state
}

/** The step a card is at: how many sides show, which hidden words, and the marked one (the Mac's `cardSteps.ts`). */
type Step = Reveal & { key: string | null }

/** The line under the buttons: the last answer, the last ⋯ mark (with its own Undo: YAZ-5078), or Archive card. */
/** `words` and `rating`: the hint line's "✓ Remembered · Capital of Spain · back in 9 days · Undo", right after the answer (the Mac's, YAZ-5693). */
type Line = { kind: 'answer'; count: number; path: string; id: string; words: AnswerWords; rating: CardRating } | { kind: 'mark'; text: string; key: string | null; undo?: () => Promise<unknown> } | { kind: 'archive' }

function ReviewSession({ link, vault, vaultName, unit, open, showInSearch, source, host, media, pick: firstPick, order: firstOrder, shown = true, titleRoom = false, getFriendsService }: ReviewViewProps & Setup) {
  const { ready, settings: vaultSettings } = useSourceState(source)
  // Where new cards come from — the Mac's rule (`setNewFrom` → `saveSettings` → `newFrom`), this phone's pick.
  const [pick, setPick] = useState(firstPick)
  // YAZ-5707: the two Order rows, the same way: each this phone's pick, else the Mac's.
  const [order, setOrder] = useState(firstOrder)
  const settings = useMemo(() => {
    const picked = pick === null ? vaultSettings : { ...vaultSettings, newFrom: pick }
    return { ...picked, allCardsOrder: order.all ?? picked.allCardsOrder, dueTodayOrder: order.due ?? picked.dueTodayOrder }
  }, [vaultSettings, pick, order])
  const now = useRef(settings)
  now.current = settings
  const saveSettings = useCallback(
    (next: ReviewSettings) => {
      if (next.newFrom.join('\n') !== now.current.newFrom.join('\n')) {
        setPick(next.newFrom)
        void saveNewFrom(link.store, vault, next.newFrom)
      }
      if (next.allCardsOrder !== now.current.allCardsOrder) {
        setOrder((o) => ({ ...o, all: next.allCardsOrder }))
        void saveOrder(link.store, vault, 'all', next.allCardsOrder)
      }
      if (next.dueTodayOrder !== now.current.dueTodayOrder) {
        setOrder((o) => ({ ...o, due: next.dueTodayOrder }))
        void saveOrder(link.store, vault, 'due', next.dueTodayOrder)
      }
    },
    [link, vault],
  )
  const [notice, setNotice] = useState<string | null>(null)
  // No inner error text reaches the screen: the hook's words before the reason, e.g. "Can't undo the answer.".
  const onNotice = useCallback((text: string) => setNotice(`${text.split(':')[0].trim()}.`), [])
  const review = useCardReview(vault, source, settings, onNotice, vaultName, host, saveSettings)
  const { session } = review

  // A session starts once the first index is in (an empty list is not "Inbox complete"), and again after review was off.
  const { start } = review
  useEffect(() => {
    if (ready && settings.enabled && session === null) start()
  }, [ready, settings.enabled, session, start])

  // The one fact the update logic reads: a card on show, or an Undo still to give, on any tab.
  const inProgress = session !== null && (session.card !== null || session.canUndo)
  useEffect(() => setReviewInProgress(inProgress), [inProgress])
  useEffect(() => () => setReviewInProgress(false), [])

  // The vault's card look (card-look.json, the Mac's card variables) on the card; read again with each index
  // the source takes in (a sync that brought a new file). No file: none, the look before.
  const [cardLook, setCardLook] = useState<Record<string, string>>({})
  const records = source.records
  useEffect(() => {
    let live = true
    void readCardLook(link.store, vault).then((next) => live && setCardLook((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next)))
    return () => {
      live = false
    }
  }, [link, vault, records])

  const answers = useAnswersState(link)
  // A pass that ends well asks again for each picture that waited for a signal.
  const { engine } = link
  const retry = useCallback((fn: () => void) => engine.subscribe((e) => void (e.type === 'state' && e.state.status === 'synced' && fn())), [engine])
  // ONE owner of the Wake Lock: this session, while its card is on the screen.
  useWakeLock(shown && session?.card != null)

  if (!ready) return <Waiting />
  if (!settings.enabled)
    return (
      <div className="review review--off">
        <p className="muted">Review is off in this vault. Turn it on in Settings › Cards on the Mac.</p>
      </div>
    )
  if (session === null) return <Waiting />
  return <SessionScreen {...{ link, unit, open, showInSearch, source, host, media, retry, review, session, answers, notice, setNotice, shown, cardLook, titleRoom, getFriendsService }} />
}

function SessionScreen({
  link,
  unit,
  open,
  showInSearch,
  source,
  host,
  media,
  retry,
  review,
  session,
  answers,
  notice,
  setNotice,
  shown,
  cardLook,
  titleRoom,
  getFriendsService,
}: {
  link: ReviewLink
  unit: UnitText
  open: (to: CardLinkOpen) => void
  showInSearch?: (path: string) => void
  source: ReviewSource
  host: ReviewHost
  media: VaultMedia
  retry: (fn: () => void) => () => void
  review: CardReviewApi
  session: CardReviewSession
  answers: AnswersState
  notice: string | null
  setNotice: (text: string | null) => void
  shown: boolean
  /** The vault's card look: the Mac's card variables, on the card. */
  cardLook: Record<string, string>
  /** Title room (YAZ-5880): true keeps a waiting title's room. */
  titleRoom: boolean
  getFriendsService?: () => Promise<FriendsService | null>
}) {
  // The end of Due today has its own screen (`DueTodayEnd`, in `DoneScreen`); the YAZ-5465 shim that went on at once is gone.
  const card = session.card
  const page = card?.page ?? null
  const pageText = page?.text ?? null
  // The head's title, off the card line (the Mac's `useCardFront`): never part of the text, so the front is
  // the whole text. "Title hidden in review" (`notitle`): no title at all, at any step (YAZ-5695, `reviewTitleOf`,
  // the Mac's one rule). WHEN a shown title comes is the Mac's rule too (YAZ-5696, `titleShows`): the card's own
  // choice, else review.json's `titleAt`; a title that holds a hidden-word mark waits until the card is fully shown.
  const text = pageText
  const cardName = page === null ? '' : reviewTitleOf(page, review.settings.titleAt)
  const titleText = pageText === null ? '' : cardName
  // O(1) lookup by path instead of scanning all vault records on every tap/render (YAZ-6028).
  const recordByPath = useMemo(() => new Map(source.records.map((r) => [r.path, r])), [source.records])
  const record = card === null ? undefined : recordByPath.get(card.path)
  const cardFile = record?.kind === 'card'
  // A card that comes back (YAZ-5594: same place, "3 / 3") is a new turn: the answers so far tell the two apart.
  const cardKey = card === null ? null : `${session.answered.length}\n${card.path}\n${card.id}`
  // YAZ-5880: the card turn whose title waited in its room (Title room Always), so its coming fades in.
  const titleWaited = useRef<string | null>(null)

  // The step (D18; YAZ-5415 follows the Mac's `cardSteps.ts`): a tap shows the MARKED part (the next
  // hidden one), else the next side; a tap ON a hidden part shows THAT part, and the mark goes on after it.
  const counts = useMemo(() => (text === null ? [] : cardSides(text).map(hiddenCount)), [text])
  const [stepState, setStep] = useState<Step>({ ...START, key: cardKey })
  const step: Step = stepState.key === cardKey ? stepState : { ...START, key: cardKey }
  const upTo = (sides: number) => counts.slice(0, sides).reduce((a, b) => a + b, 0)
  // The title's own tap (YAZ-5709: After the first click, Before Side 2), the Mac's `nextStep`.
  const titleAt = reviewTitleAt(page?.titleAt, review.settings.titleAt)
  const titleStep = titleStepOf(titleText, titleAt)
  const after = text === null ? null : nextStep(step, counts, titleStep)
  const done = text !== null && after === null
  const titleNow = after !== null && after.titled && !step.titled
  const mark = titleNow ? null : markOf(step, upTo(step.sides))
  // What the hint line counts: the hidden parts not shown yet, each side still to come, and the title's own tap.
  const left = text === null ? 0 : upTo(counts.length) - step.open.length + Math.max(0, counts.length - step.sides) + (titleStep !== null && !step.titled ? 1 : 0)
  // After an answer, taps wait until the next card is on the screen AND a short time has passed, so the
  // second tap of a double tap never lands on a card the person has not seen. The answer buttons still work at any
  // step of a card once it is seen (decision 11, as the Mac: "the buttons should always be there").
  const guard = useTapGuard()
  const guarded = !guard.taps
  const liveKey = useRef(cardKey)
  liveKey.current = cardKey
  // The guard's 400 ms start when the NEXT card is drawn on the screen (a new key, with its text).
  const { shown: cardShown } = guard
  // A DRAWING is one read of a card (its page object): the hook keeps the old card's object on the screen while the
  // next one reads, and a card that comes back is read again (a new object).
  // Only a card that is LIVE counts (its answers are fixed: the hook gives none to the card before, which it
  // keeps on show while the next one reads). So a sync pass that redraws the answered card starts no 400 ms.
  const drawing = page === null || session.answers === null ? null : drawingOf(page)
  useEffect(() => {
    if (drawing !== null) cardShown(drawing)
  }, [drawing, cardShown])
  // Sweep2 nit 3: a card drawn where the screen after the last card was ("Review missed cards", "Learn new
  // cards") takes no tap for 400 ms: the second tap of a double tap on the button showed its side 2.
  const { arrive } = guard
  const onDone = useRef(card === null)
  useEffect(() => {
    const was = onDone.current
    onDone.current = card === null
    if (was && card !== null) arrive()
  }, [card, arrive])
  // Hidden and shown again: the guard starts from `ready`.
  const { reset: resetGuard } = guard
  useEffect(() => resetGuard(), [shown, resetGuard])

  // YAZ-5716: the page that scrolls the card (the stage), with the hint line at its foot: the reading scroll's room.
  const cardBox = useRef<HTMLDivElement>(null)
  // The end of the card (the Mac's end cue): one more tap when every part shows makes ✕
  // and ✓ bounce once with a soft ring. Two names, so each new tap plays it again.
  const [nudge, setNudge] = useState<{ key: string | null; n: number }>({ key: null, n: 0 })
  // The part a step just showed: VoiceOver hears it (no flash; it simply shows).
  const lastShown = useRef<number | null>(null)
  const advance = () => {
    if (page === null || guarded) return
    firstAction()
    // The title's own tap (YAZ-5709) shows in the head, at the top: nothing to bring into view.
    const target: TapTarget = mark !== null ? mark : step.sides < counts.length ? 'side' : 'end'
    // The Mac's reading scroll: a part out of view first comes into view; that tap shows nothing.
    const view = cardBox.current
    const move = view === null || titleNow ? 0 : tapMove(view, after === null ? 'end' : target, review.settings.spaceBehavior)
    if (move !== 0 && view !== null) return glideCard(view, move)
    if (after === null) return setNudge({ key: cardKey, n: nudge.key === cardKey ? nudge.n + 1 : 1 })
    lastShown.current = !titleNow && typeof target === 'number' ? target : null
    setStep({ ...after, key: step.key })
  }
  /** A tap on a hidden part (the Mac's click on a blank): THAT part shows. */
  const showPart = (word: number) => {
    if (page === null || guarded || step.open.includes(word) || word >= upTo(step.sides)) return
    firstAction()
    lastShown.current = word
    setStep({ ...reveal(step, word, upTo(step.sides)), key: step.key })
  }

  // VoiceOver hears ONLY what a step newly shows: a new side (its text), else the new word.
  const [revealed, setRevealed] = useState('')
  const lastStep = useRef<Step>(step)
  useEffect(() => {
    const before = lastStep.current
    lastStep.current = step
    if (before.key !== step.key || (step.open.length === 0 && step.sides === 1)) return setRevealed('')
    const body = cardBox.current?.querySelector('.phone-card__body')
    const word = step.open.length > before.open.length ? lastShown.current : null
    const id = setTimeout(() => {
      if (body == null) return
      if (step.sides > before.sides) {
        const side = body.querySelector(`.card__side[data-side="${step.sides - 1}"]`)
        // What VoiceOver reads of the side: a hidden word is "Hidden word", never its text.
        setRevealed(side === null ? '' : spokenText(side))
      } else if (word !== null) setRevealed((body.querySelector(`[data-hidden="${word}"]`)?.textContent ?? '').trim())
    }, 0)
    return () => clearTimeout(id)
  }, [step.key, step.sides, step.open]) // eslint-disable-line react-hooks/exhaustive-deps

  // No scroll bar (round 4): a soft fade and "↓ more" while more of the card lies below; both go at its end.
  const [more, setMore] = useState(false)
  useLayoutEffect(() => {
    const view = cardBox.current
    if (view === null) return setMore(false)
    const check = () => setMore(moreBelow(view))
    check()
    view.addEventListener('scroll', check, { passive: true })
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(check) : null
    const body = view.querySelector('.phone-card__body')
    watch?.observe(view)
    if (body !== null) watch?.observe(body)
    return () => {
      view.removeEventListener('scroll', check)
      watch?.disconnect()
    }
  }, [cardKey, text, step.sides, step.open])
  // A new card starts at its top.
  useLayoutEffect(() => {
    if (cardBox.current !== null) {
      resetCardScroll(cardBox.current)
      cardBox.current.scrollTop = 0
    }
  }, [cardKey])

  // The buttons' reviews are fixed when the card shows (D13): the answer writes what was fixed.
  const { showAnswers } = review
  useEffect(() => {
    if (page !== null && session.answers === null) showAnswers()
  }, [page, session.answers, showAnswers])

  // Addition 5: the seconds of this card, from the moment its text shows; they stop while the app is in the background.
  const seconds = useAnswerTimer(page === null ? null : cardKey, shown, review.settings.pauseAfter)

  // A card file that is not valid (round 15, item 3): its first card shows, with one line.
  const [needsFix, setNeedsFix] = useState<string | null>(null)
  useEffect(() => {
    if (card === null || page === null) return
    let live = true
    void link.answers.text(card.path).then((content) => {
      if (!live || content === null) return
      setNeedsFix(cardFile && cardFileShape(splitFrontmatter(content).body).problem !== 'ok' ? card.path : null)
    })
    return () => {
      live = false
    }
  }, [card, page, cardFile, link])

  // 'from': the sheet open at its folder page (the "from All folders ›" of "Learn new cards").
  const [menu, setMenu] = useState<'filter' | 'from' | 'more' | 'place' | 'share' | null>(null)
  // YAZ-5706: the card's zoom (the ⋯ menu's Zoom row), kept on this phone.
  const [zoom, setZoom] = useReviewZoom()
  // YAZ-6848 (Decision 3B): desktop-parity left/right card edge-drag resize on wide screens (>= 720px), session-remembered.
  const cardEl = useRef<HTMLDivElement>(null)
  const cardDrag = useReviewCardWidth(cardEl, cardBox)
  const [line, setLine] = useState<Line | null>(null)
  // The answer's "✓ Remembered · … · Undo" stays until the first thing done on the next card (a tap that
  // shows a part, ← or →, the deck drawer); then the hint line is the plain hint again. No timer. Undo stays in ⋯.
  // On a finish screen (no next card) it stays, the deck drawer opened or not (YAZ-5710).
  const [putAway, setPutAway] = useState<Line | null>(null)
  const firstAction = () => void (line?.kind === 'answer' && putAway !== line && setPutAway(line))
  const ratings = answerRatings(review.settings)

  // An open menu closes on a tap outside it, and that tap does nothing else (as the mockup); a tap on its button again
  // closes it (YAZ-5539); Escape and Back close it. The app's one rule for menus (YAZ-5552).
  useMenuToggle(menu !== null, () => setMenu(null), MENU_OWN_TAPS)

  const answerWith = (rating: CardRating) => {
    if (page === null || card === null || guarded) return
    setMenu(null)
    setNotice(null)
    const fromDrawing = drawingOf(page)
    const earlier = line
    const answeredBefore = session.answered.length
    // The title's words as they read (a hidden-word mark gives its words: the card is answered), else the ID; a title
    // hidden in review is no title here (YAZ-5695).
    const name = cardPieces(cardName).map((p) => p.text).join('').trim()
    // YAZ-5693: the Mac's words, from the answer the hook fixed for this button ("back in 9 days"), as the Mac's Inbox.
    const fixed = (session.answers ?? review.showAnswers())?.find((a) => a.review.rating === rating)
    const words = answerWords(rating, card.id, fixed?.interval ?? 0, fixed?.comesBack ?? false, review.settings, name)
    const answeredLine: Line = { kind: 'answer', count: answeredBefore + 1, path: card.path, id: card.id, words, rating }
    setLine(answeredLine)
    // The guard's one way through an answer; a failed save keeps this card on the screen, and taps act again.
    // Whether the answer counted is the hook's own word (`answer` gives it), never read off the screen: on
    // the phone React may draw the next card AFTER a 0 ms timer, and the screen then still showed the old count, so a
    // saved answer looked failed and its line (with the 4-second Undo) was put back to the one before.
    let counted = false
    let late = false
    void guard.answer(
      async () => {
        counted = await review.answer(rating, seconds())
        // Let the next card draw before the guard reads the screen.
        await new Promise((r) => setTimeout(r, 0))
        // A save that failed counts no answer; the line goes back to what it said (the earlier Undo stays).
        if (!counted) setLine(earlier)
        // YAZ-5596 (2): a save that ended after its time limit and counted: the answer's line (and its Undo) after all.
        else if (late) {
          setNotice(null)
          setLine(answeredLine)
        }
      },
      // `sameCard`: the save failed (no answer counted; the card stays). The next card's drawing starts the 400 ms.
      () => ({ sameCard: !counted, cardOnScreen: liveKey.current !== null }),
      fromDrawing,
      // YAZ-5596 (2): no answer from the storage in 10 s: the card stays and takes taps again; the save goes on.
      () => {
        late = true
        setLine(earlier)
        setNotice('That did not save yet. It will try again.')
      },
    )
  }
  // An answer whose card was gone at the send is in the amber line. Its Undo takes it away cleanly (as
  // Discard), and never asks the host for a card that is not there.
  const lostRow = line?.kind === 'answer' ? lostRows(answers.lost).find((r) => r.id === line.id && answers.lost.some((l) => r.seqs.includes(l.seq) && l.op.kind === 'review')) : undefined
  const undo = () => {
    setMenu(null)
    setNotice(null)
    // sweep2 M-A: from the screen after the last card, the card that comes back takes no tap for 400 ms (its ✓ sits
    // under the finger that tapped Undo).
    guard.undo(card === null)
    // Undo of Up next or Title on the front: the inverse, through the host (an unsent mark leaves the list).
    if (line?.kind === 'mark' && line.undo !== undefined) {
      const run = line.undo
      setLine(null)
      return void run().catch(() => setNotice('That did not save. Try again.'))
    }
    if (lostRow === undefined) return void review.undo()
    setLine({ kind: 'mark', text: 'Answer removed', key: cardKey })
    void Promise.all(lostRow.seqs.map((seq) => link.answers.discard(seq)))
  }
  const act = (text: string, run: () => Promise<unknown>, undoIt?: () => Promise<unknown>) => {
    setMenu(null)
    setNotice(null)
    const saved = run().then(
      () => true,
      () => {
        setNotice('That did not save. Try again.')
        return false
      },
    )
    // The Undo waits for the mark's own save, so it never reads the line before the mark is in it (a tap
    // during the save was lost). Then the host's rule decides: an unsent mark leaves the list; a tried one gets its
    // inverse as an action. A mark that did not save has nothing to take back.
    const undoAfter = undoIt === undefined ? undefined : () => saved.then((ok) => (ok ? undoIt() : undefined))
    setLine({ kind: 'mark', text, key: cardKey, undo: undoAfter })
  }
  // Archive card is on the hook's Undo stack; the line says "Archived · Undo".
  const archive = () => {
    setMenu(null)
    setNotice(null)
    setLine({ kind: 'archive' })
    void review.turnOff()
  }

  // The line (an answer, an add or Reset, a mark, Archive card) shows while what it names is still the last thing done.
  const answeredNow = session.answered.length
  const shownLine =
    session.lastAdd !== null
      ? { kind: 'add', text: session.lastAdd.reset ? resetLine(session.lastAdd.kind) : addedLine(session.lastAdd.kind, session.lastAdd.count), undo: session.canUndo }
      : line?.kind === 'answer' && line.count === answeredNow && answeredNow > 0
        ? { kind: 'answer', text: 'Answered', undo: session.canUndo || lostRow !== undefined }
        : line?.kind === 'archive' && session.lastArchive !== null
          ? { kind: 'archive', text: 'Archived', undo: session.canUndo }
          : line?.kind === 'mark' && line.key === cardKey
            ? { kind: 'mark', text: line.text, undo: line.undo !== undefined }
            : line?.kind === 'mark' && line.text === 'Answer removed'
              ? { kind: 'mark', text: line.text, undo: false }
              : null
  // An add, a mark or Archive card sits IN the hint line for about 4 seconds, then goes; Undo stays
  // in ⋯. An answer has no timer: its line with its Undo (below) goes at the first action on the next card.
  const [fresh, setFresh] = useState<object | null>(null)
  const lineId = session.lastAdd ?? line
  useEffect(() => {
    if (lineId === null) return
    setFresh(lineId)
    const id = setTimeout(() => setFresh((f) => (f === lineId ? null : f)), UNDO_SHOWN_MS)
    return () => clearTimeout(id)
  }, [lineId])
  const quietLine = shownLine !== null && shownLine.kind !== 'answer' && fresh === lineId ? shownLine : null
  // Right after an answer, the hint line says it, with its Undo: "✕ Forgot · Capital of Spain · back later today · Undo".
  const lastAnswer = shownLine?.kind === 'answer' && line?.kind === 'answer' && putAway !== line ? { ...line, undo: shownLine.undo } : null
  // YAZ-5594: a Forgot brings the card back (YAZ-5702, the Mac's rule), and with no other card before the new
  // cards (the last missed card, the last new card) it is the NEXT card: the same card, at once. It must not look stuck:
  // the line says why it is back, and the card comes in again (a fresh front, the "Again" chip).
  const back = lastAnswer !== null && lastAnswer.rating === 'again' && card !== null && card.path === lastAnswer.path && card.id === lastAnswer.id && lastAnswer.count === answeredNow
  const lastLine = <LastLine last={lastAnswer} back={back} quiet={quietLine} undo={undo} />
  // YAZ-5679: the Mac's toast, "Added card to reviews · Undo". YAZ-5692 (the Mac's YAZ-5680 fix 4): it hangs off the hint
  // line's top edge, on a card and on a finish screen, so it never covers the line or its Undo, whatever the controls' height.
  const toast = <LearnedToast learned={session.learned} onUndo={undo} />
  // ⋯'s "Undo last answer": whatever the line's Undo would take back, also after the line went.
  const canUndo = shownLine?.undo === true || session.canUndo

  const headTitle = titleShows({ title: titleText, at: titleAt, counts, sides: step.sides, open: step.open, titled: step.titled }) ? titleText : ''
  // YAZ-5880 Title room + YAZ-6009 Layout C1: a title that is its own reveal step (`titleStep !== null`) always keeps
  // its shaded band while waiting so the title-sized waiting/next blank shows; `titleRoom` (`Always`) also keeps the
  // band on `Never` / untitled / `{{…}}` cards. When a waiting title shows, it fades in (`review__title--in`).
  const titleWaits = titleText !== '' && headTitle === ''
  const titleBlankWaits = titleWaits && titleStep !== null
  const titleWaitsInBand = titleBlankWaits || (titleRoom && titleWaits)
  const titleKept = titleWaited.current === cardKey && headTitle !== ''
  if (titleWaitsInBand) titleWaited.current = cardKey
  const showTitleBand = headTitle !== '' || titleBlankWaits || titleRoom
  const addKinds = (['new', 'next'] as const).filter((k) => session.adds[k] > 0 && (session.filter === 'all' || session.filter === k))
  // The crumb (YAZ-5132's place, from the first folder, YAZ-5682): "LEARNING / Memory", inside the card, on the chip's line;
  // too long, it folds from the start (YAZ-5713, `ReviewCrumb`).
  const crumb = session.place.map((p) => p.label)

  // TAP ANYWHERE: a tap on the screen shows the next part — the card, the empty space, the hint line. Not: the
  // crumb (YAZ-5713: it keeps its tap, as a link does), a button or a link (✕ ✓ ← → ⋯, Undo, the menus' rows), an open menu, and the card's own taps (a link,
  // a pill, a picture, a sound's Play: YAZ-5298). The CAPTURE phase: a sound player stops each click inside it (the
  // Mac's `cardMedia`), so a tap on its name or its empty part reaches here first.
  const onTap = (e: React.MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null
    if (target === null || card === null) return
    // A tap on the button that opened the menu is left to that button (its second tap closes it). On a real
    // tap the browser lets React draw between this capture handler and the button's own click: had this closed the
    // menu, the button's click would read "closed" and open it again.
    if (menu !== null) return void (target.closest(MENU_OWN_TAPS) === null && setMenu(null))
    if (target.closest(SCREEN_OWN_TAPS) !== null || target.closest(CARD_OWN_TAPS) !== null) return
    // The bar's own listener (the Mac's seek) never runs on the phone: the tap is a step.
    if (target.closest('.card__audio-bar') !== null) e.stopPropagation()
    const blank = target.closest<HTMLElement>('.card__blank[data-hidden]')
    if (blank !== null && cardBox.current?.contains(blank) === true) return showPart(Number(blank.dataset.hidden))
    advance()
  }

  // YAZ-5644: the keyboard (`keys.ts`): only while this card is on the screen with nothing over it (no menu, sheet or
  // ask), through the same `advance` and `answerWith` as a tap (the guard holds).
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {})
  onKey.current = (e) => {
    if (!shown || menu !== null || card === null || overlayCount() > 0) return
    if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]') !== null) return
    const key = reviewKey(e, ratings.length)
    if (key === null) return
    e.preventDefault()
    if (key.kind === 'next') advance()
    else answerWith(ratings[key.index])
  }
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e)
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])

  const filter = session.filter
  // YAZ-5680 check 2: on every finish screen too, as Mochi ("Finished learning cards." with 4 / 4).
  const counted = session.progress.total > 0
  // YAZ-5698 (Mochi's iPhone): two parts. LEFT the filter, its own button (its icon and its name; a tap opens the cards
  // sheet). CENTRE the count (`SessionCount`), no button: it shows, it does nothing. The bar's box centres it on the
  // screen (`styles.css`, `.topbar__review`); on a narrow phone the name drops under the icon's line (hidden), so the
  // filter is the icon alone and nothing overlaps.
  const top = (
    <>
      <button
        type="button"
        className="review__filter"
        aria-haspopup="dialog"
        aria-expanded={menu === 'filter'}
        aria-label={`${filterLabel(filter)}. Choose what to review`}
        onClick={() => {
          // A first action on a CARD puts the answer's line away. A finish screen has no card and no ⋯: the line, and
          // its Undo, stay under the sheet (YAZ-5710, as the Mac's ⌘Z).
          if (menu !== 'filter' && card !== null) firstAction()
          setMenu(menu === 'filter' ? null : 'filter')
        }}
      >
        <span className="review__filter-ic" aria-hidden="true">
          <FilterIcon filter={filter} />
        </span>
        <span className="review__filter-label" aria-hidden="true">
          {filterLabel(filter)}
        </span>
      </button>
      {/* YAZ-5674: Mochi's count, the Mac's piece; the list's glyph in front of "done / total". YAZ-5691: the Mac's icon. */}
      <span className="review__place">{counted && <SessionCount session={session} icon={<FilterIcon filter={filter} />} />}</span>
    </>
  )
  // The top bar's box exists while Review is the tab on the screen, a panel over it or not (`reviewTop.ts`). YAZ-5711:
  // the line goes there whenever the box is there, NOT only while `shown` (a panel over Review rests it, `shown` false):
  // drawn in the screen instead, the line pushed the card 44 px down under the panel, and back up on its close.
  const topBox = useReviewTop()
  // During the review only (the sheet's line): the time as Settings › Review › Time so far says. The finish screens show it always.
  const today = <TodayLine session={session} mode={review.settings.timeSoFar} />
  const fromButton = (
    <button type="button" className="due-end__from" aria-haspopup="dialog" aria-expanded={menu === 'from'} aria-label={`New cards from ${newCardsFrom(session)}. Choose folders`} onClick={() => setMenu(menu === 'from' ? null : 'from')}>
      from {newCardsFrom(session)} ›
    </button>
  )
  // YAZ-6041: DoneScreen's 2-step trigger button is the intentional first tap, so tapping Add inside the expanded
  // panel adds immediately (still 2 taps total from the completion screen).
  const adds =
    addKinds.length === 0 ? null : (
      <div className="review__done-adds">
        {addKinds.map((k) => (
          <span key={k} className="review__done-add">
            <button type="button" className="btn review__add" onClick={() => review.addCards(k)}>
              {k === 'new' ? (
                <>
                  Add {session.adds.new}
                  {session.more.new > 0 && <span className="review__add-total">{` / ${session.more.new}`}</span>}
                  {` new card${session.adds.new === 1 ? '' : 's'}`}
                </>
              ) : (
                <>
                  Add {session.adds.next}
                  {session.more.next > 0 && <span className="review__add-total">{` / ${session.more.next}`}</span>}
                  {' Up next'}
                </>
              )}
            </button>
            {k === 'new' && fromButton}
          </span>
        ))}
      </div>
    )

  const reviewStyle: CSSProperties | undefined =
    cardDrag.width !== null || cardLook['--card-text-width'] !== undefined
      ? ({
          ...(cardLook['--card-text-width'] !== undefined ? { '--card-text-width': cardLook['--card-text-width'] } : {}),
          ...(cardDrag.width !== null ? { '--review-drag-w': `${cardDrag.width}px` } : {}),
        } as CSSProperties)
      : undefined

  return (
    <div className="review review--mochi" style={reviewStyle} onClickCapture={onTap} onTouchStart={NO_OP}>
      {topBox !== null ? createPortal(top, topBox) : <div className="review__top">{top}</div>}
      <SessionBar session={session} className="review__progress" />
      {answers.lost.length > 0 && <LostAnswers answers={answers} link={link} />}
      {notice !== null && (
        <p className="review__notice" role="alert">
          {notice}
        </p>
      )}
      {(menu === 'filter' || menu === 'from') && <ReviewSheet key={menu} session={session} review={review} today={<p className="review__sheet-today">{today}</p>} onClose={() => setMenu(null)} folders={menu === 'from'} />}

      {card !== null ? (
        <>
          {/* YAZ-5716: the stage is the page that scrolls (the reading scroll's room): the card, as tall as its content,
              then the hint line right under it; the controls stay below, outside it. */}
          <div ref={cardBox} className="review__stage">
            {/* The card is TEXT for VoiceOver (its question is read; a hidden word stays "Hidden word" until it
                shows), not one button with a label. The tap is the sighted way; VoiceOver has its own button below. */}
            <div ref={cardEl} className="review__card card card-screen" style={{ ...cardLook, ...zoomStyle(zoom) }} data-zoom={zoom > 100 ? 'in' : undefined} data-back={back ? (answeredNow % 2 === 0 ? 'a' : 'b') : undefined}>
              <div className="card-resize-edge card-resize-edge--left" aria-hidden="true" onPointerDown={cardDrag.startDrag(-1)} onClick={(e) => e.stopPropagation()} />
              <div className="card-resize-edge card-resize-edge--right" aria-hidden="true" onPointerDown={cardDrag.startDrag(1)} onClick={(e) => e.stopPropagation()} />
              <div className="review__cardtop">
                <span className="review__chip" data-new={card.isNew || undefined} title={cardStateText(card, Date.now())}>
                  <i aria-hidden="true" />
                  {card.isNew ? 'New' : 'Due'}
                </span>
                {showsAgain(card) && (
                  <span className="review__again" title={AGAIN_TITLE}>
                    {AGAIN_LABEL}
                  </span>
                )}
                <span className="review__id">{card.id}</span>
                {crumb.length > 0 && <ReviewCrumb parts={crumb} open={menu === 'place'} onTap={() => setMenu(menu === 'place' ? null : 'place')} />}
                {counts.length > 1 && <span className="review__sides">{`Side ${Math.min(step.sides, counts.length)} of ${counts.length}`}</span>}
                {menu === 'place' && crumb.length > 0 && (
                  <PlaceBubble
                    parts={crumb}
                    action="Show in Search"
                    onAction={() => {
                      setMenu(null)
                      showInSearch?.(card.path)
                    }}
                  />
                )}
              </div>
              {showTitleBand && (
                <div className="review__head" aria-hidden={headTitle === '' ? 'true' : undefined}>
                  {headTitle !== '' ? (
                    /* A title that waited in its band fades in once when it shows. */
                    <span className={`review__title${titleKept ? ' review__title--in' : ''}`}>
                      {headTitle}
                    </span>
                  ) : (
                    titleWaitsInBand && (
                      <span className="review__title-room" aria-hidden="true">
                        {titleStep !== null ? (
                          <span className="review__title card-band__blank" data-next={titleNow ? '' : undefined}>
                            <span className="card__word">{titleText}</span>
                          </span>
                        ) : (
                          <span className="review__title">{titleText}</span>
                        )}
                      </span>
                    )
                  )}
                </div>
              )}
              {needsFix === card.path && <p className="review__fix">{NEEDS_FIX}</p>}
              {text !== null && page !== null ? (
                <PhoneCard text={text} holder={card.path} show={{ sides: step.sides, ...shownParts(step.open), next: mark }} links={source.links} files={source.files} media={media} retry={retry} onOpen={open} />
              ) : (
                <div className="review__card-wait" aria-busy="true" />
              )}
            </div>
            <div className="review__foot">
              <div className="review__fade" data-on={more || undefined} aria-hidden="true" />
              <div className="review__more-cue" data-on={more || undefined} aria-hidden="true">
                ↓ more
              </div>
              <div className="review__hint">
                {lastAnswer === null && quietLine === null && <span className="review__hint-text">{hintText(left)}</span>}
                {lastLine}
                {toast}
              </div>
            </div>
          </div>
          <button type="button" className="sr-only" onClick={advance} disabled={done}>
            {done ? 'The card is fully shown' : 'Show the next part'}
          </button>
          <p className="sr-only" aria-live="polite">
            {revealed}
          </p>
        </>
      ) : (
        <DoneStage>
          {/* YAZ-5665: the Mac's own finish screens (`DoneScreen`), the phone's look. */}
          <div className="review__done" role="status">
            <DoneScreen review={review} session={session} shown={shown} look={DONE_LOOK} addKinds={addKinds} adds={adds} from={fromButton} unit={unit} />
          </div>
          {(lastAnswer !== null || quietLine !== null || session.learned !== null) && (
            <div className="review__hint">
              {lastLine}
              {toast}
            </div>
          )}
        </DoneStage>
      )}

      {card !== null && (
        <div className="review__dock">
          <div className="review__ctrl">
            <div className="review__arrows">
              <button
                type="button"
                className="review__arrow"
                aria-label="Previous card"
                disabled={!session.canBack}
                onClick={() => {
                  firstAction()
                  review.move(-1)
                }}
              >
                ←
              </button>
              <button
                type="button"
                className="review__arrow"
                aria-label="Next card"
                disabled={!session.canNext}
                onClick={() => {
                  firstAction()
                  review.move(1)
                }}
              >
                →
              </button>
            </div>
            <div className="review__answers" data-count={ratings.length} data-guard={guarded ? '' : undefined} data-nudge={nudge.key === cardKey && nudge.key !== null ? (nudge.n % 2 === 1 ? 'a' : 'b') : undefined}>
              {ratings.map((rating) => (
                <button key={rating} type="button" className="review__answer" data-rating={rating} aria-label={answerLabel(rating, review.settings)} disabled={page === null} onClick={() => answerWith(rating)}>
                  {ANSWER_GLYPH[rating]}
                </button>
              ))}
            </div>
            <div className="review__right">
              <button type="button" className="review__arrow review__more" aria-label="More card actions" aria-haspopup="menu" aria-expanded={menu === 'more'} onClick={() => setMenu(menu === 'more' ? null : 'more')}>
                ⋯
              </button>
            </div>
          </div>
          {menu === 'more' && (
            <div className="review__menu review__menu--more" role="menu" aria-label="Card actions">
              <button type="button" role="menuitem" className="review__menu-row" disabled={!canUndo} onClick={undo}>
                Undo last answer
              </button>
              {/* YAZ-5503/5505, YAZ-5697 round 2: the one card menu's rows (Up next, Archive card, Title in review ›). No Fix
                  later (YAZ-5625, Yaseen: "remove it, make the mac match so they are the same"): the Mac's Inbox has none. */}
              <CardActions
                marks={page === null ? null : { off: false, next: page.next === true, fix: false, notitle: page.notitle === true, ...(page.titleAt !== undefined && { titleAt: page.notitle === true ? 'never' : page.titleAt }) }}
                upNext
                fix={false}
                titleGlobal={review.settings.titleAt}
                rowClassName="review__menu-row"
                onAction={(a) => {
                  if (a.kind === 'off') return archive()
                  if (a.kind === 'next') return act(a.done, () => review.setNext(card.path, card.id, a.on), () => review.setNext(card.path, card.id, !a.on))
                  act(a.done, () => host.changeCardLine(card.path, card.id, a.change), () => host.changeCardLine(card.path, card.id, a.undo))
                }}
              />
              {FRIENDS_ENABLED && (
                <button
                  type="button"
                  role="menuitem"
                  className="review__menu-row"
                  disabled={page === null}
                  onClick={() => setMenu('share')}
                >
                  Share with friend or group…
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="review__menu-row"
                onClick={() => {
                  setMenu(null)
                  open(cardFile ? { kind: 'card', path: card.path, id: card.id } : { kind: 'page', path: card.path, at: card.id })
                }}
              >
                {cardFile ? 'Open card' : unit('Open page')}
              </button>
              <ZoomRow zoom={zoom} onZoom={setZoom} />
            </div>
          )}
          {menu === 'share' && FRIENDS_ENABLED && text !== null && (
            <ShareCardPicker
              title={cardName || card.id}
              markdown={text}
              getFriendsService={getFriendsService}
              onClose={() => setMenu(null)}
              onShared={(msg) => {
                setMenu(null)
                setLine({ kind: 'mark', text: msg, key: cardKey })
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}

const NO_OP = () => undefined

/** YAZ-5594: the hint line when a Forgot brings its card straight back (the last missed card, the last new card). */
export const BACK_LINE = 'Forgot: back until you remember it'

/**
 * The status part of the hint line. After an answer, the Mac's line from the Mac's piece (YAZ-5693, `AnswerLine`): "✓
 * Remembered · Capital of Spain · back in 9 days · Undo" — only the mark has the answer's colour; one line, the name gives
 * way with "…". Its words are not a tap (a tap on them never steps the card); its Undo (touch-sized) takes the answer
 * back. Else an add, a mark or Archive card, "Archived · Undo" as the Mac's, for its few seconds.
 */
function LastLine({ last, back, quiet, undo }: { last: { words: AnswerWords; rating: CardRating; undo: boolean } | null; back: boolean; quiet: { text: string; undo: boolean } | null; undo: () => void }) {
  const undoButton = (
    <button type="button" className="review__undo" aria-label="Undo" onClick={undo}>
      Undo
    </button>
  )
  return (
    <span className="review__last" role="status" aria-live="polite" data-rating={last !== null && !back ? last.rating : undefined}>
      {last !== null && back ? (
        <>
          <span className="review__last-text">
            {BACK_LINE}
            {last.undo && ' · '}
          </span>
          {last.undo && undoButton}
        </>
      ) : last !== null ? (
        <AnswerLine words={last.words} base="review__last" undo={last.undo ? undoButton : null} />
      ) : (
        quiet !== null && (
          <>
            <span className="review__last-text">
              {quiet.text}
              {quiet.undo && ' · '}
            </span>
            {quiet.undo && undoButton}
          </>
        )
      )}
    </span>
  )
}

/**
 * The card's crumb (YAZ-5415, YAZ-5682): its folders, then the page in bold. Too long, it folds from the START, the Mac's
 * rule (YAZ-5713, `usePlaceFold`): "… / HISTORY / History cards", the page always shown, cut with "…" only alone too
 * long. A tap opens the bubble with the full path and Show in Search (YAZ-5713, YAZ-5714: `PlaceBubble`); it never answers.
 */
function ReviewCrumb({ parts, open, onTap }: { parts: string[]; open: boolean; onTap: () => void }) {
  const box = useRef<HTMLButtonElement>(null)
  const path = parts.join(' / ')
  const folded = usePlaceFold(box, path)
  return (
    <button ref={box} type="button" className="review__crumb" title={path} aria-label={`${path}. Show the card's place`} aria-haspopup="dialog" aria-expanded={open} onClick={onTap}>
      <span className="review__crumb-folder" data-fold-more="" style={folded === 0 ? { display: 'none' } : undefined}>
        … /{' '}
      </span>
      {parts.slice(0, -1).map((c, i) => (
        <span key={`${i}:${c}`} className="review__crumb-folder" data-fold="" style={foldStyle(i, folded)}>
          {c} /{' '}
        </span>
      ))}
      <b data-fold="">{parts.at(-1)}</b>
    </button>
  )
}

/** The finish screens' look on the phone (`DoneScreen`, YAZ-5665): its classes, and a lighter burst over the Review screen. */
export const DONE_LOOK: DoneLook = { title: 'review__done-title', line: 'review__done-line', more: 'link-btn review__done-more', today: 'review__done-today', go: 'btn due-end__go', area: '.review', burst: { maxDpr: 2, pieces: 80 } }

/** The answer buttons' glyphs (as Mochi): ✕ Forgot, ✓ Remembered; with four buttons, Hard and Easy too. */
const ANSWER_GLYPH: Record<CardRating, string> = { again: '✕', hard: '~', good: '✓', easy: '⇈' }

/** What an open menu keeps for itself: the menus, and the buttons that open them (a second tap there closes it: YAZ-5539). */
const MENU_OWN_TAPS = '.review__sheet, .review__menu, .review__filter, .review__more, .due-end__from, .review__crumb, .place-bubble'

/** What a tap on the screen keeps for itself: every control (its own rule), the open menus, and the count (YAZ-5698: it does nothing). */
const SCREEN_OWN_TAPS = '.review__place, .review__crumb, button, a[href], input, label, select, textarea, [role="menu"], [role="dialog"], .review__sheet, .review__menu, .review__last-mark, .review__last-text'

const drawings = new WeakMap<object, string>()
let drawingCount = 0
/** One name for each read of a card: the guard counts its 400 ms from a NEW drawing. */
function drawingOf(page: object): string {
  let name = drawings.get(page)
  if (name === undefined) drawings.set(page, (name = `d${++drawingCount}`))
  return name
}

/**
 * The accessible text of `el`: a part marked `aria-hidden` says nothing, a part with a role and a label (a
 * hidden word: `role="img"`, "Hidden word") says its label, any other text as it is. Built from what SHOWS only.
 */
export function spokenText(el: Element): string {
  const parts: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) return void parts.push(node.textContent ?? '')
    if (!(node instanceof Element) || node.getAttribute('aria-hidden') === 'true') return
    const label = node.getAttribute('aria-label')
    if (label !== null && node.hasAttribute('role')) return void parts.push(` ${label} `)
    for (const child of node.childNodes) walk(child)
    if (/^(P|DIV|LI|TR|H[1-6])$/.test(node.tagName)) parts.push(' ')
  }
  walk(el)
  return parts.join('').replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim()
}

/**
 * What a tap keeps for itself (never a step): a link, a pill, a picture, a board, and a sound's Play. The
 * sound's progress bar is NOT a control on the phone: a 4 px line is no tap target, and a
 * 44 pt box around it covered the middle of a short card. A tap on it steps, as anywhere on the card.
 */
const CARD_OWN_TAPS = 'a[href], [data-card-link], [data-card-board], img, .card__audio-play, .page-media'

/**
 * The sheet's foot: "Today: 21 cards" (YAZ-5690, the Mac's words: every different card answered today), then the time
 * as Settings › Review › Time so far says (hidden behind a ⏱ tap by default). The phone keeps its time here: it has no
 * View panel (the Mac's top row, YAZ-5689).
 */
function TodayLine({ session, mode: setting }: { session: CardReviewSession; mode: CardReviewApi['settings']['timeSoFar'] }) {
  const [open, setOpen] = useState(false)
  const cards = todayStudied(session.today)
  if (cards === '') return <span className="review__today" />
  const mode = session.today.seconds === 0 ? 'off' : setting
  return (
    <span className="review__today">
      {cards}
      {mode === 'shown' && ` · ${todayDuration(session.today.seconds)}`}
      {mode === 'hidden' && (
        <>
          {' · '}
          <button type="button" className="review__time" aria-label={open ? 'Hide time so far' : 'Show time so far'} aria-pressed={open} title={reviewDuration(session.today.seconds)} onClick={() => setOpen(!open)}>
            {open ? todayDuration(session.today.seconds) : '⏱'}
          </button>
        </>
      )}
    </span>
  )
}

/**
 * S5 (sweep1): the screen after the last card, which takes no tap for `SEEN_MS` after it appears, as a new card (the tap
 * guard). Its "Undo" sits where ✓ was: the second tap of a quick double tap on ✓ hit it and took the
 * answer back, with no word. A tap under 400 ms is that second tap: it is dropped, before any button sees it.
 */
function DoneStage({ children }: { children: React.ReactNode }) {
  const [settling, setSettling] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setSettling(false), SEEN_MS)
    return () => clearTimeout(timer)
  }, [])
  const drop = (e: React.MouseEvent) => {
    if (!settling) return
    e.preventDefault()
    e.stopPropagation()
  }
  // `data-settling` while it takes no tap (a test's person waits for it to go, as for the answer buttons' `data-guard`).
  return (
    <div className="review__stage review__stage--done" data-settling={settling ? '' : undefined} onClickCapture={drop}>
      {children}
    </div>
  )
}

/**
 * Round 12, item 9: the answers whose card was gone at the send. Amber; one row for each card, with every lost action
 * of that card, and Discard (with its ask) takes them all. The rows, the count and the words are 4D's own (`lostRows`
 * in `status/dot.ts`), so the dot and this line always agree.
 */
function LostAnswers({ answers, link }: { answers: AnswersState; link: ReviewLink }) {
  const rows = lostRows(answers.lost)
  return (
    <div className="review__lost" role="alert">
      <p className="review__lost-title">{lostTitle(rows.length)}</p>
      {rows.map((row) => {
        const title = row.title === '' ? row.id : row.title
        const what = `${row.answer} · ${title}${row.note === undefined ? '' : ` · ${row.note}`}`
        return (
          <div key={row.id} className="review__lost-row">
            <span className="review__lost-what">{what}</span>
            <DiscardAnswer title={title} answer={row.answer} label={`Discard: ${what}`} onDiscard={() => Promise.all(row.seqs.map((seq) => link.answers.discard(seq)))} />
          </div>
        )
      })}
    </div>
  )
}

/** The Review tab's lost rows ARE the dot's (one function). */
export { lostRows }

/** Compact friend/group picker opened from the Review ⋯ menu (YAZ-6218). */
function ShareCardPicker({
  title,
  markdown,
  getFriendsService,
  onClose,
  onShared,
}: {
  title: string
  markdown: string
  getFriendsService?: () => Promise<FriendsService | null>
  onClose: () => void
  onShared: (message: string) => void
}) {
  const [loading, setLoading] = useState(true)
  const [friends, setFriends] = useState<{ id: number; name: string }[]>([])
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([])
  const [service, setService] = useState<FriendsService | null>(null)
  const [selectedFriends, setSelectedFriends] = useState<number[]>([])
  const [selectedGroup, setSelectedGroup] = useState<string>('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const svc = (await getFriendsService?.()) ?? null
        if (!live) return
        setService(svc)
        if (!svc) {
          setLoading(false)
          return
        }
        const board = await svc.board()
        if (!live) return
        if (board.kind === 'ok') {
          setFriends(
            board.friends
              .filter((f) => f.userId !== undefined)
              .map((f) => ({ id: f.userId!, name: f.name.replace(/[\u2068\u2069]/g, '') })),
          )
          setGroups(
            (board.d1Groups ?? [])
              .filter((g) => g.myStatus === 'active')
              .map((g) => ({ id: g.id, name: g.name })),
          )
        }
      } catch {
        if (live) setError('Could not load friends.')
      } finally {
        if (live) setLoading(false)
      }
    })()
    return () => {
      live = false
    }
  }, [getFriendsService])

  const toggleFriend = (id: number) => {
    setSelectedGroup('')
    setSelectedFriends((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const send = async () => {
    if (!service?.shareCards || busy) return
    if (!selectedGroup && selectedFriends.length === 0) return
    setBusy(true)
    setError(null)
    try {
      const clean = sanitizeSharedCard(title, markdown, note)
      const res = await service.shareCards({
        ...(selectedGroup ? { groupId: selectedGroup } : { toUserIds: selectedFriends }),
        cards: [clean],
      })
      if (!res.ok) return setError(res.error)
      onShared(selectedGroup ? 'Shared card with group' : `Shared card with ${selectedFriends.length} ${selectedFriends.length === 1 ? 'friend' : 'friends'}`)
    } finally {
      setBusy(false)
    }
  }

  const canSend = !busy && (selectedGroup !== '' || selectedFriends.length > 0)

  return (
    <div className="review__menu review__menu--more" role="dialog" aria-label="Share with friend or group">
      <div style={{ padding: '8px 12px' }}>
        <p style={{ margin: '0 0 8px', fontWeight: 600 }}>Share card</p>
        {loading ? (
          <p className="muted" style={{ margin: '4px 0' }}>Loading friends…</p>
        ) : friends.length === 0 && groups.length === 0 ? (
          <p className="muted" style={{ margin: '4px 0' }}>Add a friend or group in the Friends tab first.</p>
        ) : (
          <>
            {friends.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                {friends.map((f) => (
                  <label key={f.id} className="row" style={{ minHeight: 36 }}>
                    <input
                      type="checkbox"
                      className="check"
                      checked={selectedFriends.includes(f.id)}
                      onChange={() => toggleFriend(f.id)}
                      disabled={busy}
                    />
                    <span className="row__main">{f.name}</span>
                  </label>
                ))}
              </div>
            )}
            {groups.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                {groups.map((g) => (
                  <label key={g.id} className="row" style={{ minHeight: 36 }}>
                    <input
                      type="radio"
                      className="check"
                      name="share-group"
                      checked={selectedGroup === g.id}
                      onChange={() => {
                        setSelectedFriends([])
                        setSelectedGroup(g.id)
                      }}
                      disabled={busy}
                    />
                    <span className="row__main">Group: {g.name}</span>
                  </label>
                ))}
              </div>
            )}
            <label className="field" style={{ marginBottom: 8 }}>
              <span className="field__label">Note (optional)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Why you're sharing this" disabled={busy} />
            </label>
            <button type="button" className="btn btn--primary btn--wide" disabled={!canSend} aria-busy={busy} onClick={() => void send()}>
              {busy ? 'Sharing…' : 'Share'}
            </button>
          </>
        )}
        {error !== null && (
          <p className="muted" role="alert" style={{ marginTop: 6 }}>
            {error}
          </p>
        )}
        <button type="button" className="link-btn" onClick={onClose} disabled={busy} style={{ marginTop: 6 }}>
          Cancel
        </button>
      </div>
    </div>
  )
}
