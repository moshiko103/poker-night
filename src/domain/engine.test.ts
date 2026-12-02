/**
 * Automated domain tests covering exact money math and game-event behavior.
 */
import { describe, expect, it } from 'vitest'
import {
  addBuyIn,
  addPlayer,
  cancelBuyIn,
  correctBuyIn,
  createGame,
  derive,
  endGame,
  exitPlayer,
  type EngineClock,
} from './engine'
import { DomainError } from './errors'
import { buyInsFor, cashOutFor, chipsFor, parseChipsPerBuyIn, parseMoney, Qty } from './money'

/**
 * Creates deterministic IDs and timestamps so domain tests are repeatable.
 */
function clock(): EngineClock {
  let n = 0
  return {
    id: () => `id-${++n}`,
    now: () => new Date(Date.UTC(2026, 0, 1, 20, 0, n)).toISOString(),
  }
}

/**
 * Asserts exact rational equality using the canonical stored representation.
 */
function expectQty(actual: Qty, expected: string) {
  expect(actual.toCanonical()).toBe(Qty.fromStored(expected).toCanonical())
}

/**
 * Builds a small valid game fixture for domain tests.
 */
function gameWith(players: { name: string; amount: string }[], price = '50', chips = '10000') {
  return createGame({ buyInPrice: price, chipsPerBuyIn: chips, players }, clock())
}

describe('buy-in math', () => {
  const price = parseMoney('50')
  const per = parseChipsPerBuyIn('10000')

  it('converts a full buy-in', () => {
    expectQty(buyInsFor(parseMoney('50'), price), '1')
    expectQty(chipsFor(parseMoney('50'), price, per), '10000')
  })

  it('converts partial buy-ins exactly', () => {
    expectQty(buyInsFor(parseMoney('75'), price), '1.5')
    expectQty(chipsFor(parseMoney('75'), price, per), '15000')
    expectQty(buyInsFor(parseMoney('125'), price), '2.5')
    expectQty(chipsFor(parseMoney('125'), price, per), '25000')
  })

  it('round-trips a repeating chip ratio back to the paid amount', () => {
    const oddPrice = parseMoney('30')
    const chips = chipsFor(parseMoney('10'), oddPrice, per)
    expectQty(chips, '10000/3')
    expectQty(cashOutFor(chips, oddPrice, per), '10')
  })

  it('rejects empty, negative, and overly precise amounts', () => {
    expect(() => parseMoney('')).toThrow(DomainError)
    expect(() => parseMoney('-5')).toThrow(DomainError)
    expect(() => parseMoney('50.555')).toThrow(DomainError)
    expect(() => parseChipsPerBuyIn('0')).toThrow(DomainError)
  })
})

describe('game engine', () => {
  it('tracks several buy-ins for the same player and the live table', () => {
    const created = gameWith([{ name: 'דני', amount: '50' }])
    const playerId = created.players[0].id
    const game = addBuyIn(created, playerId, '25', clock())
    const view = derive(game)
    expectQty(view.players[0].totalInvested, '75')
    expectQty(view.players[0].totalBuyIns, '1.5')
    expectQty(view.players[0].chipsReceived, '15000')
    expectQty(view.tableMoney, '75')
    expectQty(view.tableChips, '15000')
    expect(view.history.map((entry) => entry.kind)).toEqual(['player_joined', 'buy_in', 'buy_in'])
  })

  it('corrects a buy-in by appending a linked event', () => {
    const created = gameWith([{ name: 'דני', amount: '50' }])
    const buyInId = created.events.find((event) => event.type === 'buy_in')?.id
    if (!buyInId) throw new Error('missing buy-in')
    const game = correctBuyIn(created, buyInId, '100', clock())
    const view = derive(game)
    expectQty(view.players[0].totalInvested, '100')
    expectQty(view.players[0].chipsReceived, '20000')
    expectQty(view.tableMoney, '100')
    const original = game.events.find((event) => event.type === 'buy_in')
    const correction = game.events.find((event) => event.type === 'buy_in_corrected')
    expect(original && original.type === 'buy_in' ? original.amount : '').toBe('50')
    expect(correction && correction.type === 'buy_in_corrected' ? correction.buyInEventId : '').toBe(buyInId)
    expect(() => correctBuyIn(game, buyInId, '100', clock())).toThrow(DomainError)
  })

  it('cancels a buy-in without deleting the original event', () => {
    const created = gameWith([{ name: 'דני', amount: '50' }])
    const buyInId = created.events.find((event) => event.type === 'buy_in')?.id
    if (!buyInId) throw new Error('missing buy-in')
    const game = cancelBuyIn(created, buyInId, clock())
    const view = derive(game)
    expectQty(view.tableMoney, '0')
    expectQty(view.tableChips, '0')
    expectQty(view.players[0].totalInvested, '0')
    expect(view.players[0].status).toBe('active')
    expect(game.events.some((event) => event.type === 'buy_in' && event.id === buyInId)).toBe(true)
    expect(game.events.some((event) => event.type === 'buy_in_cancelled' && event.buyInEventId === buyInId)).toBe(true)
    expect(view.history.find((entry) => entry.id === buyInId)?.voided).toBe(true)
    expect(() => cancelBuyIn(game, buyInId, clock())).toThrow(DomainError)
    expect(() => correctBuyIn(game, buyInId, '80', clock())).toThrow(DomainError)
  })

  it('removes an exiting player from the live table using the chips they keep', () => {
    const created = gameWith([
      { name: 'דני', amount: '100' },
      { name: 'מיכל', amount: '100' },
    ])
    const danny = created.players[0]
    const game = exitPlayer(created, danny.id, '30000', clock())
    const view = derive(game)
    const exited = view.players.find((player) => player.id === danny.id)
    expect(exited?.status).toBe('exited')
    expectQty(exited?.cashOut ?? Qty.zero(), '150')
    expectQty(exited?.profitLoss ?? Qty.zero(), '50')
    expectQty(view.tableMoney, '50')
    expectQty(view.tableChips, '10000')
    expect(view.seats.filter((seat) => seat.player).map((seat) => seat.player?.name)).toEqual(['מיכל'])
    expect(view.activeCount).toBe(1)
  })

  it('rebalances after a correction to a player who already left', () => {
    const created = gameWith([
      { name: 'דני', amount: '100' },
      { name: 'מיכל', amount: '100' },
    ])
    const danny = created.players[0]
    const buyInId = created.events.find((event) => event.type === 'buy_in' && event.playerId === danny.id)?.id
    if (!buyInId) throw new Error('missing buy-in')
    const exited = exitPlayer(created, danny.id, '10000', clock())
    const corrected = correctBuyIn(exited, buyInId, '50', clock())
    const view = derive(corrected)
    const player = view.players.find((item) => item.id === danny.id)
    expectQty(view.tableMoney, '100')
    expectQty(player?.profitLoss ?? Qty.zero(), '0')
    expect(corrected.events.filter((event) => event.type === 'buy_in').length).toBe(2)
  })

  it('cashes out the whole table, including players who already left', () => {
    const created = gameWith([
      { name: 'דני', amount: '100' },
      { name: 'מיכל', amount: '100' },
    ])
    const [danny, michal] = created.players
    const exited = exitPlayer(created, danny.id, '30000', clock())
    const ended = endGame(exited, [{ playerId: michal.id, chips: '10000' }], clock())
    const summary = derive(ended).summary
    if (!summary) throw new Error('missing summary')
    expect(summary.balanced).toBe(true)
    expectQty(summary.difference, '0')
    expectQty(summary.totalInvested, '200')
    expectQty(summary.totalCashOuts, '150')
    expectQty(summary.totalFinalCashValue, '50')
    const dannyResult = summary.players.find((player) => player.playerId === danny.id)
    const michalResult = summary.players.find((player) => player.playerId === michal.id)
    expect(dannyResult?.leftMidGame).toBe(true)
    expect(michalResult?.leftMidGame).toBe(false)
    expectQty(dannyResult?.profitLoss ?? Qty.zero(), '50')
    expectQty(michalResult?.profitLoss ?? Qty.zero(), '-50')
    expect(() => endGame(exited, [
      { playerId: danny.id, chips: '0' },
      { playerId: michal.id, chips: '10000' },
    ], clock())).toThrow(DomainError)
    expect(() => addBuyIn(ended, michal.id, '50', clock())).toThrow(DomainError)
  })

  it('reports an unbalanced game when the final chips do not match the money', () => {
    const created = gameWith([
      { name: 'דני', amount: '100' },
      { name: 'מיכל', amount: '100' },
    ])
    const [danny, michal] = created.players
    const exited = exitPlayer(created, danny.id, '30000', clock())
    const summary = derive(endGame(exited, [{ playerId: michal.id, chips: '8000' }], clock())).summary
    if (!summary) throw new Error('missing summary')
    expect(summary.balanced).toBe(false)
    expectQty(summary.difference, '10')
  })

  it('ignores a cancelled buy-in in the final balance', () => {
    const created = gameWith([
      { name: 'דני', amount: '50' },
      { name: 'מיכל', amount: '50' },
    ])
    const extra = addBuyIn(created, created.players[0].id, '50', clock())
    const extraId = [...extra.events].reverse().find((event) => event.type === 'buy_in')?.id
    if (!extraId) throw new Error('missing buy-in')
    const cancelled = cancelBuyIn(extra, extraId, clock())
    const ended = endGame(cancelled, [
      { playerId: created.players[0].id, chips: '10000' },
      { playerId: created.players[1].id, chips: '10000' },
    ], clock())
    const summary = derive(ended).summary
    expect(summary?.balanced).toBe(true)
    expectQty(summary?.totalInvested ?? Qty.zero(), '100')
  })

  it('adds a returning player as a new record in a freed seat', () => {
    const created = gameWith([
      { name: 'דני', amount: '50' },
      { name: 'מיכל', amount: '50' },
    ])
    const exited = exitPlayer(created, created.players[0].id, '10000', clock())
    const returned = addPlayer(exited, 'דני', '50', clock())
    expect(returned.players.filter((player) => player.name === 'דני')).toHaveLength(2)
    expect(returned.players[2].id).not.toBe(created.players[0].id)
    expect(returned.players[2].status).toBe('active')
    expect(returned.players[2].seat).toBe(1)
    expect(derive(returned).activeCount).toBe(2)
  })

  it('stops at nine active players and rejects invalid setup', () => {
    const players = Array.from({ length: 9 }, (_, index) => ({ name: `שחקן ${index + 1}`, amount: '50' }))
    const full = gameWith(players)
    expect(derive(full).activeCount).toBe(9)
    expect(() => addPlayer(full, 'עשירי', '50', clock())).toThrow(/9/)
    expect(() => gameWith([])).toThrow(DomainError)
    expect(() => gameWith([{ name: '   ', amount: '50' }])).toThrow(DomainError)
    expect(() => exitPlayer(full, full.players[0].id, '-5', clock())).toThrow(DomainError)
  })

  it('cashes a busted player out at zero', () => {
    const created = gameWith([{ name: 'דני', amount: '50' }])
    const exited = exitPlayer(created, created.players[0].id, '0', clock())
    const view = derive(exited)
    expectQty(view.players[0].cashOut ?? Qty.zero(), '0')
    expectQty(view.players[0].profitLoss ?? Qty.zero(), '-50')
    expectQty(view.tableMoney, '50')
    expectQty(view.tableChips, '10000')
  })
})
