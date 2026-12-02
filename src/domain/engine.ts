/**
 * Domain engine: validates game actions, appends immutable events, and derives table/history/summary views.
 */
import { DomainError } from './errors'
import {
  buyInsFor,
  cashOutFor,
  chipsFor,
  parseChips,
  parseChipsPerBuyIn,
  parseMoney,
  profitLoss,
  Qty,
} from './money'
import type { BuyInKind, FinalStack, GameDocument, GameEvent, GameStatus, PlayerRecord } from './types'

/**
 * Injectable source of unique IDs and timestamps; tests use a deterministic clock.
 */
export interface EngineClock {
  id: () => string
  now: () => string
}

/** Production clock based on browser UUID generation and the current ISO timestamp. */
const defaultClock: EngineClock = {
  id: () => crypto.randomUUID(),
  now: () => new Date().toISOString(),
}

/**
 * Raw setup values supplied by the create-game form before domain validation.
 */
export interface CreateGameInput {
  buyInPrice: string
  chipsPerBuyIn: string
  players: { name: string; amount: string }[]
}

/**
 * Normalized history row consumed by the history UI; optional figures are null when not relevant.
 */
export interface HistoryEntry {
  id: string
  at: string
  kind: GameEvent['type']
  playerId: string | null
  playerName: string
  title: string
  note: string | null
  amount: Qty | null
  buyIns: Qty | null
  chips: Qty | null
  previousAmount: Qty | null
  previousBuyIns: Qty | null
  previousChips: Qty | null
  invested: Qty | null
  profitLoss: Qty | null
  buyInEventId: string | null
  canEdit: boolean
  canCancel: boolean
  voided: boolean
}

/**
 * Current interpreted state of one buy-in event after later corrections or cancellation events.
 */
export interface EffectiveBuyIn {
  id: string
  playerId: string
  kind: BuyInKind
  amount: Qty
  buyIns: Qty
  chips: Qty
  cancelled: boolean
}

/**
 * Calculated player data for the live table, including investment, chips, and exit values.
 */
export interface PlayerView {
  id: string
  name: string
  seat: number
  status: PlayerRecord['status']
  addedAt: string
  totalInvested: Qty
  totalBuyIns: Qty
  chipsReceived: Qty
  exitChips: Qty | null
  cashOut: Qty | null
  profitLoss: Qty | null
}

/**
 * Final per-player figures shown in the completed-game summary.
 */
export interface PlayerResult {
  playerId: string
  name: string
  addedAt: string
  totalInvested: Qty
  totalBuyIns: Qty
  chipsReceived: Qty
  finalChips: Qty
  finalCash: Qty
  profitLoss: Qty
  leftMidGame: boolean
}

/**
 * Whole-game totals and balance check calculated from investments, exits, and final stacks.
 */
export interface GameSummary {
  players: PlayerResult[]
  totalInvested: Qty
  totalCashOuts: Qty
  totalFinalCashValue: Qty
  difference: Qty
  balanced: boolean
}

/**
 * Complete read model used by screens; derived from the persisted game and never stored separately.
 */
export interface DerivedView {
  buyInPrice: Qty
  chipsPerBuyIn: Qty
  status: GameStatus
  players: PlayerView[]
  seats: { seat: number; player: PlayerView | null }[]
  activeCount: number
  tableMoney: Qty
  tableChips: Qty
  history: HistoryEntry[]
  buyIns: EffectiveBuyIn[]
  summary: GameSummary | null
}

/**
 * Internal folded state of a buy-in, retaining its original and currently effective amounts.
 */
interface BuyInState {
  id: string
  playerId: string
  kind: BuyInKind
  at: string
  originalAmount: Qty
  amount: Qty
  cancelled: boolean
}

/**
 * Parsed game conversion rates shared by the engine calculations.
 */
/** Parsed buy-in price and chip conversion rate used by calculation helpers. */
interface Rates {
  price: Qty
  chipsPer: Qty
}

/**
 * Trims and validates a player name before it enters the game model.
 */
function parseName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new DomainError('יש להזין שם שחקן.')
  if (trimmed.length > 30) throw new DomainError('שם השחקן יכול להכיל עד 30 תווים.')
  return trimmed
}

/**
 * Rejects mutations when the game has already been completed.
 */
function assertActive(game: GameDocument): void {
  if (game.status !== 'active') throw new DomainError('לא ניתן לשנות משחק שהסתיים.')
}

/**
 * Converts the stored game rate strings into exact Qty values.
 */
function ratesOf(game: GameDocument): Rates {
  return { price: Qty.fromStored(game.buyInPrice), chipsPer: Qty.fromStored(game.chipsPerBuyIn) }
}

/**
 * Calculates the buy-in fraction and chips corresponding to a money amount.
 */
function quote(amount: Qty, rates: Rates): { buyIns: Qty; chips: Qty } {
  return {
    buyIns: buyInsFor(amount, rates.price),
    chips: chipsFor(amount, rates.price, rates.chipsPer),
  }
}

/**
 * Replays buy-in, correction, and cancellation events into each buy-in’s effective state.
 */
function foldBuyIns(events: GameEvent[]): Map<string, BuyInState> {
  const buyIns = new Map<string, BuyInState>()
  for (const event of events) {
    if (event.type === 'buy_in') {
      const amount = Qty.fromStored(event.amount)
      buyIns.set(event.id, {
        id: event.id,
        playerId: event.playerId,
        kind: event.kind,
        at: event.at,
        originalAmount: amount,
        amount,
        cancelled: false,
      })
    } else if (event.type === 'buy_in_corrected') {
      const current = buyIns.get(event.buyInEventId)
      if (!current || current.cancelled) continue
      buyIns.set(event.buyInEventId, { ...current, amount: Qty.fromStored(event.newAmount) })
    } else if (event.type === 'buy_in_cancelled') {
      const current = buyIns.get(event.buyInEventId)
      if (!current) continue
      buyIns.set(event.buyInEventId, { ...current, cancelled: true })
    }
  }
  return buyIns
}

/**
 * Totals a player’s non-cancelled investments, buy-in fractions, and received chips.
 */
function playerTotals(buyIns: Iterable<BuyInState>, playerId: string, rates: Rates) {
  let invested = Qty.zero()
  let buyInCount = Qty.zero()
  let chips = Qty.zero()
  for (const buyIn of buyIns) {
    if (buyIn.playerId !== playerId || buyIn.cancelled) continue
    const quoted = quote(buyIn.amount, rates)
    invested = invested.add(buyIn.amount)
    buyInCount = buyInCount.add(quoted.buyIns)
    chips = chips.add(quoted.chips)
  }
  return { invested, buyIns: buyInCount, chips }
}

/**
 * Finds the first available seat from 1 to 9 or throws when the table is full.
 */
function nextSeat(players: PlayerRecord[]): number {
  const used = new Set(players.filter((player) => player.status === 'active').map((player) => player.seat))
  for (let seat = 1; seat <= 9; seat += 1) {
    if (!used.has(seat)) return seat
  }
  throw new DomainError('כל 9 המקומות תפוסים. לא ניתן להוסיף שחקן נוסף.')
}

/**
 * Returns a player only if they exist and are currently seated in the active game.
 */
function requireActivePlayer(game: GameDocument, playerId: string): PlayerRecord {
  const player = game.players.find((item) => item.id === playerId)
  if (!player || player.status !== 'active') throw new DomainError('השחקן לא נמצא בשולחן.')
  return player
}

/**
 * Creates a history entry with safe defaults before event-specific details are applied.
 */
function blankEntry(
  partial: Pick<HistoryEntry, 'id' | 'at' | 'kind' | 'playerId' | 'playerName' | 'title'> & Partial<HistoryEntry>,
): HistoryEntry {
  return {
    note: null,
    amount: null,
    buyIns: null,
    chips: null,
    previousAmount: null,
    previousBuyIns: null,
    previousChips: null,
    invested: null,
    profitLoss: null,
    buyInEventId: null,
    canEdit: false,
    canCancel: false,
    voided: false,
    ...partial,
  }
}

/**
 * Converts the event log into chronological, UI-ready history entries.
 */
function buildHistory(game: GameDocument, finalBuyIns: Map<string, BuyInState>, rates: Rates): HistoryEntry[] {
  const running = new Map<string, BuyInState>()
  const names = new Map(game.players.map((player) => [player.id, player.name]))
  const entries: HistoryEntry[] = []

  for (const event of game.events) {
    if (event.type === 'buy_in') {
      const amount = Qty.fromStored(event.amount)
      running.set(event.id, {
        id: event.id,
        playerId: event.playerId,
        kind: event.kind,
        at: event.at,
        originalAmount: amount,
        amount,
        cancelled: false,
      })
      const quoted = quote(amount, rates)
      const finalState = finalBuyIns.get(event.id)
      const open = game.status === 'active' && !!finalState && !finalState.cancelled
      entries.push(
        blankEntry({
          id: event.id,
          at: event.at,
          kind: event.type,
          playerId: event.playerId,
          playerName: names.get(event.playerId) ?? 'שחקן',
          title: event.kind === 'initial' ? 'קנייה ראשונית' : 'קנייה נוספת',
          amount,
          buyIns: quoted.buyIns,
          chips: quoted.chips,
          buyInEventId: event.id,
          canEdit: open,
          canCancel: open,
          voided: !!finalState?.cancelled,
        }),
      )
    } else if (event.type === 'buy_in_corrected') {
      const current = running.get(event.buyInEventId)
      if (current && !current.cancelled) {
        running.set(event.buyInEventId, { ...current, amount: Qty.fromStored(event.newAmount) })
      }
      const previous = Qty.fromStored(event.previousAmount)
      const next = Qty.fromStored(event.newAmount)
      const previousQuote = quote(previous, rates)
      const nextQuote = quote(next, rates)
      entries.push(
        blankEntry({
          id: event.id,
          at: event.at,
          kind: event.type,
          playerId: event.playerId,
          playerName: names.get(event.playerId) ?? 'שחקן',
          title: 'תיקון קנייה',
          amount: next,
          buyIns: nextQuote.buyIns,
          chips: nextQuote.chips,
          previousAmount: previous,
          previousBuyIns: previousQuote.buyIns,
          previousChips: previousQuote.chips,
          buyInEventId: event.buyInEventId,
        }),
      )
    } else if (event.type === 'buy_in_cancelled') {
      const current = running.get(event.buyInEventId)
      if (current) running.set(event.buyInEventId, { ...current, cancelled: true })
      const amount = Qty.fromStored(event.amount)
      const quoted = quote(amount, rates)
      entries.push(
        blankEntry({
          id: event.id,
          at: event.at,
          kind: event.type,
          playerId: event.playerId,
          playerName: names.get(event.playerId) ?? 'שחקן',
          title: 'ביטול קנייה',
          amount,
          buyIns: quoted.buyIns,
          chips: quoted.chips,
          buyInEventId: event.buyInEventId,
        }),
      )
    } else if (event.type === 'player_exited') {
      const totals = playerTotals(finalBuyIns.values(), event.playerId, rates)
      const remaining = Qty.fromStored(event.remainingChips)
      const cashOut = cashOutFor(remaining, rates.price, rates.chipsPer)
      entries.push(
        blankEntry({
          id: event.id,
          at: event.at,
          kind: event.type,
          playerId: event.playerId,
          playerName: event.name,
          title: 'יציאה מהמשחק',
          amount: cashOut,
          buyIns: totals.buyIns,
          chips: remaining,
          invested: totals.invested,
          profitLoss: profitLoss(cashOut, totals.invested),
        }),
      )
    } else if (event.type === 'game_ended') {
      entries.push(
        blankEntry({
          id: event.id,
          at: event.at,
          kind: event.type,
          playerId: null,
          playerName: '',
          title: 'סיום משחק',
          note: 'הוזנו הצ\'יפים הסופיים של השחקנים שנשארו',
        }),
      )
    }
  }

  return entries
}

/**
 * Calculates each player’s final cash value and the overall balance difference.
 */
function buildSummary(game: GameDocument, finals: Map<string, Qty>, rates: Rates, buyIns: Map<string, BuyInState>): GameSummary {
  const players: PlayerResult[] = []
  let totalInvested = Qty.zero()
  let totalCashOuts = Qty.zero()
  let totalFinalCashValue = Qty.zero()

  for (const player of game.players) {
    const totals = playerTotals(buyIns.values(), player.id, rates)
    totalInvested = totalInvested.add(totals.invested)
    if (player.status === 'exited') {
      if (player.exitChips == null) throw new DomainError('חסרים נתוני יציאה של שחקן.')
      const finalChips = Qty.fromStored(player.exitChips)
      const finalCash = cashOutFor(finalChips, rates.price, rates.chipsPer)
      totalCashOuts = totalCashOuts.add(finalCash)
      players.push({
        playerId: player.id,
        name: player.name,
        addedAt: player.addedAt,
        totalInvested: totals.invested,
        totalBuyIns: totals.buyIns,
        chipsReceived: totals.chips,
        finalChips,
        finalCash,
        profitLoss: profitLoss(finalCash, totals.invested),
        leftMidGame: true,
      })
    } else {
      const finalChips = finals.get(player.id)
      if (!finalChips) throw new DomainError('חסרה כמות צ\'יפים סופית של שחקן שנשאר עד הסיום.')
      const finalCash = cashOutFor(finalChips, rates.price, rates.chipsPer)
      totalFinalCashValue = totalFinalCashValue.add(finalCash)
      players.push({
        playerId: player.id,
        name: player.name,
        addedAt: player.addedAt,
        totalInvested: totals.invested,
        totalBuyIns: totals.buyIns,
        chipsReceived: totals.chips,
        finalChips,
        finalCash,
        profitLoss: profitLoss(finalCash, totals.invested),
        leftMidGame: false,
      })
    }
  }

  const difference = totalInvested.sub(totalCashOuts).sub(totalFinalCashValue)
  return {
    players,
    totalInvested,
    totalCashOuts,
    totalFinalCashValue,
    difference,
    balanced: difference.isZero(),
  }
}

/**
 * Validates final chip counts and returns them as exact quantities keyed by player ID.
 */
function validateStacks(game: GameDocument, stacks: { playerId: string; chips: string }[]): Map<string, Qty> {
  assertActive(game)
  const active = game.players.filter((player) => player.status === 'active')
  if (stacks.length !== active.length) {
    throw new DomainError('יש להזין צ\'יפים לכל השחקנים שנמצאים בשולחן, ורק להם.')
  }
  const activeIds = new Set(active.map((player) => player.id))
  const parsed = new Map<string, Qty>()
  for (const stack of stacks) {
    if (!activeIds.has(stack.playerId)) throw new DomainError('אחד השחקנים אינו פעיל בשולחן.')
    if (parsed.has(stack.playerId)) throw new DomainError('הצ\'יפים של שחקן הוזנו יותר מפעם אחת.')
    const player = active.find((item) => item.id === stack.playerId)
    parsed.set(stack.playerId, parseChips(stack.chips, `כמות הצ'יפים של ${player?.name ?? 'השחקן'}`))
  }
  return parsed
}

/**
 * Validates setup values and creates the initial game, player records, and join/buy-in events.
 */
export function createGame(input: CreateGameInput, clock: EngineClock = defaultClock): GameDocument {
  const buyInPrice = parseMoney(input.buyInPrice, 'מחיר הכניסה')
  const chipsPerBuyIn = parseChipsPerBuyIn(input.chipsPerBuyIn)
  if (input.players.length < 1) throw new DomainError('יש להוסיף לפחות שחקן אחד.')
  if (input.players.length > 9) throw new DomainError('ניתן להוסיף עד 9 שחקנים.')

  const players: PlayerRecord[] = []
  const events: GameEvent[] = []
  input.players.forEach((player, index) => {
    const name = parseName(player.name)
    const amount = parseMoney(player.amount, `סכום הקנייה של ${name}`)
    const playerId = clock.id()
    const buyInEventId = clock.id()
    const at = clock.now()
    const seat = index + 1
    players.push({ id: playerId, name, seat, status: 'active', addedAt: at, exitChips: null })
    events.push({ type: 'player_joined', id: clock.id(), at, playerId, name, seat, buyInEventId })
    events.push({ type: 'buy_in', id: buyInEventId, at, playerId, kind: 'initial', amount: amount.toCanonical() })
  })

  return {
    id: clock.id(),
    createdAt: clock.now(),
    status: 'active',
    buyInPrice: buyInPrice.toCanonical(),
    chipsPerBuyIn: chipsPerBuyIn.toCanonical(),
    players,
    events,
    endedAt: null,
  }
}

/**
 * Adds a new active player in the next free seat and records their initial buy-in.
 */
export function addPlayer(game: GameDocument, nameRaw: string, amountRaw: string, clock: EngineClock = defaultClock): GameDocument {
  assertActive(game)
  const name = parseName(nameRaw)
  const amount = parseMoney(amountRaw, 'סכום הקנייה')
  const seat = nextSeat(game.players)
  const playerId = clock.id()
  const buyInEventId = clock.id()
  const at = clock.now()
  const player: PlayerRecord = { id: playerId, name, seat, status: 'active', addedAt: at, exitChips: null }
  const events: GameEvent[] = [
    { type: 'player_joined', id: clock.id(), at, playerId, name, seat, buyInEventId },
    { type: 'buy_in', id: buyInEventId, at, playerId, kind: 'initial', amount: amount.toCanonical() },
  ]
  return { ...game, players: [...game.players, player], events: [...game.events, ...events] }
}

/**
 * Appends an additional buy-in event for an active player.
 */
export function addBuyIn(game: GameDocument, playerId: string, amountRaw: string, clock: EngineClock = defaultClock): GameDocument {
  assertActive(game)
  const player = requireActivePlayer(game, playerId)
  const amount = parseMoney(amountRaw, 'סכום הקנייה')
  const event: GameEvent = {
    type: 'buy_in',
    id: clock.id(),
    at: clock.now(),
    playerId: player.id,
    kind: 'additional',
    amount: amount.toCanonical(),
  }
  return { ...game, events: [...game.events, event] }
}

/**
 * Records a correction event linked to an existing, non-cancelled buy-in.
 */
export function correctBuyIn(
  game: GameDocument,
  buyInEventId: string,
  amountRaw: string,
  clock: EngineClock = defaultClock,
): GameDocument {
  assertActive(game)
  const buyIns = foldBuyIns(game.events)
  const current = buyIns.get(buyInEventId)
  if (!current) throw new DomainError('הקנייה לא נמצאה.')
  if (current.cancelled) throw new DomainError('לא ניתן לתקן קנייה שבוטלה.')
  if (!game.players.some((player) => player.id === current.playerId)) throw new DomainError('השחקן לא נמצא.')
  const next = parseMoney(amountRaw, 'הסכום המתוקן')
  if (next.eq(current.amount)) throw new DomainError('הסכום זהה לסכום הנוכחי.')
  const event: GameEvent = {
    type: 'buy_in_corrected',
    id: clock.id(),
    at: clock.now(),
    playerId: current.playerId,
    buyInEventId,
    previousAmount: current.amount.toCanonical(),
    newAmount: next.toCanonical(),
  }
  return { ...game, events: [...game.events, event] }
}

/**
 * Records cancellation of an existing buy-in without deleting its original history event.
 */
export function cancelBuyIn(game: GameDocument, buyInEventId: string, clock: EngineClock = defaultClock): GameDocument {
  assertActive(game)
  const buyIns = foldBuyIns(game.events)
  const current = buyIns.get(buyInEventId)
  if (!current) throw new DomainError('הקנייה לא נמצאה.')
  if (current.cancelled) throw new DomainError('הקנייה כבר בוטלה.')
  if (!game.players.some((player) => player.id === current.playerId)) throw new DomainError('השחקן לא נמצא.')
  const event: GameEvent = {
    type: 'buy_in_cancelled',
    id: clock.id(),
    at: clock.now(),
    playerId: current.playerId,
    buyInEventId,
    amount: current.amount.toCanonical(),
  }
  return { ...game, events: [...game.events, event] }
}

/**
 * Marks a player as exited and records the chips they keep at departure.
 */
export function exitPlayer(
  game: GameDocument,
  playerId: string,
  chipsRaw: string,
  clock: EngineClock = defaultClock,
): GameDocument {
  assertActive(game)
  const player = requireActivePlayer(game, playerId)
  const remaining = parseChips(chipsRaw, `כמות הצ'יפים של ${player.name}`)
  const at = clock.now()
  const players = game.players.map((item) =>
    item.id === player.id ? { ...item, status: 'exited' as const, exitChips: remaining.toCanonical() } : item,
  )
  const event: GameEvent = {
    type: 'player_exited',
    id: clock.id(),
    at,
    playerId: player.id,
    name: player.name,
    remainingChips: remaining.toCanonical(),
  }
  return { ...game, players, events: [...game.events, event] }
}

/**
 * Calculates the player’s exit value and profit/loss without changing the game.
 */
export function previewExit(game: GameDocument, playerId: string, chipsRaw: string) {
  assertActive(game)
  const player = requireActivePlayer(game, playerId)
  const rates = ratesOf(game)
  const remaining = parseChips(chipsRaw, `כמות הצ'יפים של ${player.name}`)
  const totals = playerTotals(foldBuyIns(game.events).values(), player.id, rates)
  const cashOut = cashOutFor(remaining, rates.price, rates.chipsPer)
  return {
    name: player.name,
    invested: totals.invested,
    buyIns: totals.buyIns,
    chipsReceived: totals.chips,
    remainingChips: remaining,
    cashOut,
    profitLoss: profitLoss(cashOut, totals.invested),
  }
}

/**
 * Calculates a prospective final summary without marking the game completed.
 */
export function previewSummary(game: GameDocument, stacks: { playerId: string; chips: string }[]): GameSummary {
  const parsed = validateStacks(game, stacks)
  const rates = ratesOf(game)
  return buildSummary(game, parsed, rates, foldBuyIns(game.events))
}

/**
 * Validates final stacks and appends the event that completes the game.
 */
export function endGame(
  game: GameDocument,
  stacks: { playerId: string; chips: string }[],
  clock: EngineClock = defaultClock,
): GameDocument {
  const parsed = validateStacks(game, stacks)
  const stored: FinalStack[] = [...parsed.entries()].map(([playerId, chips]) => ({
    playerId,
    chips: chips.toCanonical(),
  }))
  const at = clock.now()
  return {
    ...game,
    status: 'completed',
    endedAt: at,
    events: [...game.events, { type: 'game_ended', id: clock.id(), at, stacks: stored }],
  }
}

/**
 * Returns one player’s history, including their final stack when the game has ended.
 */
export function personalHistory(view: DerivedView, game: GameDocument, playerId: string): HistoryEntry[] {
  const rows = view.history.filter((entry) => entry.playerId === playerId)
  const ended = game.events.find((event) => event.type === 'game_ended')
  if (!ended || ended.type !== 'game_ended') return rows
  const stack = ended.stacks.find((item) => item.playerId === playerId)
  if (!stack) return rows
  const player = view.players.find((item) => item.id === playerId)
  const chips = Qty.fromStored(stack.chips)
  return [
    ...rows,
    blankEntry({
      id: `${ended.id}:${playerId}`,
      at: ended.at,
      kind: 'game_ended',
      playerId,
      playerName: player?.name ?? '',
      title: 'צ\'יפים בסיום המשחק',
      chips,
      amount: cashOutFor(chips, view.buyInPrice, view.chipsPerBuyIn),
    }),
  ]
}

/**
 * Builds the full live/finished read model and checks table-seat consistency.
 */
export function derive(game: GameDocument): DerivedView {
  const rates = ratesOf(game)
  const buyInMap = foldBuyIns(game.events)
  const players: PlayerView[] = game.players.map((player) => {
    const totals = playerTotals(buyInMap.values(), player.id, rates)
    const exitChips = player.exitChips == null ? null : Qty.fromStored(player.exitChips)
    const cashOut = exitChips == null ? null : cashOutFor(exitChips, rates.price, rates.chipsPer)
    return {
      id: player.id,
      name: player.name,
      seat: player.seat,
      status: player.status,
      addedAt: player.addedAt,
      totalInvested: totals.invested,
      totalBuyIns: totals.buyIns,
      chipsReceived: totals.chips,
      exitChips,
      cashOut,
      profitLoss: cashOut == null ? null : profitLoss(cashOut, totals.invested),
    }
  })

  const active = players.filter((player) => player.status === 'active')
  if (active.length > 9) throw new DomainError('יש יותר מדי שחקנים פעילים.')
  if (active.some((player) => player.seat < 1 || player.seat > 9)) {
    throw new DomainError('נתוני המקומות אינם עקביים.')
  }
  if (new Set(active.map((player) => player.seat)).size !== active.length) {
    throw new DomainError('נתוני המקומות אינם עקביים.')
  }

  let issuedMoney = Qty.zero()
  let issuedChips = Qty.zero()
  const buyIns: EffectiveBuyIn[] = []
  for (const buyIn of buyInMap.values()) {
    const quoted = quote(buyIn.amount, rates)
    buyIns.push({
      id: buyIn.id,
      playerId: buyIn.playerId,
      kind: buyIn.kind,
      amount: buyIn.amount,
      buyIns: quoted.buyIns,
      chips: quoted.chips,
      cancelled: buyIn.cancelled,
    })
    if (buyIn.cancelled) continue
    issuedMoney = issuedMoney.add(buyIn.amount)
    issuedChips = issuedChips.add(quoted.chips)
  }

  let takenMoney = Qty.zero()
  let takenChips = Qty.zero()
  for (const player of players) {
    if (player.status !== 'exited' || player.exitChips == null || player.cashOut == null) continue
    takenMoney = takenMoney.add(player.cashOut)
    takenChips = takenChips.add(player.exitChips)
  }

  let summary: GameSummary | null = null
  if (game.status === 'completed') {
    const ended = [...game.events].reverse().find((event) => event.type === 'game_ended')
    if (!ended || ended.type !== 'game_ended') throw new DomainError('נתוני הסיום חסרים.')
    summary = buildSummary(
      game,
      new Map(ended.stacks.map((stack) => [stack.playerId, Qty.fromStored(stack.chips)])),
      rates,
      buyInMap,
    )
  }

  return {
    buyInPrice: rates.price,
    chipsPerBuyIn: rates.chipsPer,
    status: game.status,
    players,
    seats: Array.from({ length: 9 }, (_, index) => {
      const seat = index + 1
      return { seat, player: active.find((player) => player.seat === seat) ?? null }
    }),
    activeCount: active.length,
    tableMoney: issuedMoney.sub(takenMoney),
    tableChips: issuedChips.sub(takenChips),
    history: buildHistory(game, buyInMap, rates),
    buyIns,
    summary,
  }
}

/**
 * Runs derive while converting domain failures into a null result for optional callers.
 */
export function safeDerive(game: GameDocument): DerivedView | null {
  try {
    return derive(game)
  } catch {
    return null
  }
}
