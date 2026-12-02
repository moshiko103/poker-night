/**
 * Tests for minimum money transfers and the imbalance adjustment.
 */
import { describe, expect, it } from 'vitest'
import { createGame, derive, endGame, exitPlayer, type EngineClock } from './engine'
import { Qty } from './money'
import { planMoneyTransfers, type MoneyTransfer, type TransferPlan, type TransferPlayerInput } from './transfers'

/**
 * Creates deterministic ids and timestamps for the engine fixture.
 */
function clock(): EngineClock {
  let n = 0
  return {
    id: () => `id-${++n}`,
    now: () => new Date(Date.UTC(2026, 0, 1, 20, 0, n)).toISOString(),
  }
}

/**
 * Builds one settlement input without sharing the quantity instance with other rows.
 */
function player(playerId: string, name: string, profitLoss: string): TransferPlayerInput {
  return { playerId, name, profitLoss: Qty.fromStored(profitLoss) }
}

/**
 * Reads a ready plan or fails the test.
 */
function ready(plan: TransferPlan) {
  if (plan.status !== 'ready') throw new Error(`expected a transfer list, got ${plan.reason}`)
  return plan
}

/**
 * Describes a payment as payer, receiver, and canonical amount.
 */
function transferKey(transfer: MoneyTransfer): string {
  return `${transfer.fromName}->${transfer.toName}:${transfer.amount.toCanonical()}`
}

/**
 * Checks that payments clear every adjusted balance and that the inputs were not written.
 */
function expectSettled(plan: TransferPlan, inputs: readonly TransferPlayerInput[]) {
  const result = ready(plan)
  const adjustedSum = result.balances.reduce((total, row) => total.add(row.adjusted), Qty.zero())
  expect(adjustedSum.isZero()).toBe(true)
  const net = new Map(result.balances.map((row) => [row.playerId, Qty.zero()]))
  for (const transfer of result.transfers) {
    expect(transfer.amount.isPositive()).toBe(true)
    net.set(transfer.fromPlayerId, net.get(transfer.fromPlayerId)!.sub(transfer.amount))
    net.set(transfer.toPlayerId, net.get(transfer.toPlayerId)!.add(transfer.amount))
  }
  for (const row of result.balances) {
    expect(net.get(row.playerId)!.eq(row.adjusted)).toBe(true)
    expect(row.original.eq(inputs.find((input) => input.playerId === row.playerId)!.profitLoss)).toBe(true)
  }
  const owed = result.balances.reduce(
    (total, row) => (row.adjusted.isPositive() ? total.add(row.adjusted) : total),
    Qty.zero(),
  )
  expect(result.totalAmount.eq(owed)).toBe(true)
  if (result.adjustment) {
    const shareSum = result.adjustment.shares.reduce((total, share) => total.add(share), Qty.zero())
    expect(shareSum.eq(result.adjustment.difference)).toBe(true)
  }
}

/**
 * Greedy largest-to-largest matching. Used only to show it can be worse than the optimal count.
 */
function greedyTransferCount(amounts: readonly number[]): number {
  const creditors = amounts.filter((amount) => amount > 0).sort((left, right) => right - left)
  const debtors = amounts.filter((amount) => amount < 0).map((amount) => -amount).sort((left, right) => right - left)
  let creditor = 0
  let debtor = 0
  let count = 0
  while (creditor < creditors.length && debtor < debtors.length) {
    const pay = Math.min(creditors[creditor], debtors[debtor])
    creditors[creditor] -= pay
    debtors[debtor] -= pay
    count += 1
    if (creditors[creditor] === 0) creditor += 1
    if (debtors[debtor] === 0) debtor += 1
  }
  return count
}

/**
 * Independent exact counter: each step clears the first open balance against an opposite balance.
 * Memoized on the sorted tuple, so it counts minimum payments without using the subset DP.
 */
function oracleTransferCount(amounts: readonly number[]): number {
  const memo = new Map<string, number>()
  const search = (values: readonly number[]): number => {
    const open = values.filter((value) => value !== 0).sort((left, right) => left - right)
    const key = open.join(',')
    const cached = memo.get(key)
    if (cached !== undefined) return cached
    if (open.length === 0) return 0
    let best = Number.POSITIVE_INFINITY
    for (let index = 1; index < open.length; index += 1) {
      if (open[0] * open[index] >= 0) continue
      const next = open.slice()
      next[index] += open[0]
      next[0] = 0
      best = Math.min(best, 1 + search(next))
    }
    memo.set(key, best)
    return best
  }
  return search(amounts)
}

describe('planMoneyTransfers', () => {
  it('settles a balanced game with several debtors and creditors in three payments', () => {
    const inputs = [
      player('alice', 'Alice', '300'),
      player('bob', 'Bob', '200'),
      player('charlie', 'Charlie', '-250'),
      player('david', 'David', '-250'),
    ]
    const plan = ready(planMoneyTransfers(inputs, Qty.zero()))
    expectSettled(plan, inputs)
    expect(plan.adjustment).toBeNull()
    expect(plan.transfers.map(transferKey)).toEqual([
      'Charlie->Alice:250',
      'David->Alice:50',
      'David->Bob:200',
    ])
    expect(oracleTransferCount([300, 200, -250, -250])).toBe(plan.transfers.length)
  })

  it('deducts an even imbalance from the profitable players', () => {
    const inputs = [
      player('a', 'A', '100'),
      player('b', 'B', '100'),
      player('c', 'C', '100'),
      player('d', 'D', '-240'),
    ]
    const before = inputs.map((input) => input.profitLoss.toCanonical())
    const plan = ready(planMoneyTransfers(inputs, Qty.fromStored('-60')))
    expectSettled(plan, inputs)
    expect(inputs.map((input) => input.profitLoss.toCanonical())).toEqual(before)
    expect(plan.adjustment?.even).toBe(true)
    expect(plan.adjustment?.profitableCount).toBe(3)
    expect(plan.adjustment?.shares.map((share) => share.toCanonical())).toEqual(['-20', '-20', '-20'])
    expect(plan.balances.slice(0, 3).map((row) => row.adjusted.toCanonical())).toEqual(['80', '80', '80'])
    expect(plan.balances[3].adjusted.toCanonical()).toBe('-240')
    expect(plan.transfers).toHaveLength(3)
  })

  it('spreads a positive even difference across the profitable players', () => {
    const inputs = [
      player('a', 'A', '100'),
      player('b', 'B', '100'),
      player('c', 'C', '100'),
      player('d', 'D', '-360'),
    ]
    const plan = ready(planMoneyTransfers(inputs, Qty.fromStored('60')))
    expectSettled(plan, inputs)
    expect(plan.adjustment?.even).toBe(true)
    expect(plan.adjustment?.shares.map((share) => share.toCanonical())).toEqual(['20', '20', '20'])
    expect(plan.balances[3].original.toCanonical()).toBe('-360')
  })

  it('gives leftover agorot to the earliest profitable players', () => {
    const inputs = [
      player('a', 'A', '10'),
      player('b', 'B', '10'),
      player('c', 'C', '10'),
      player('d', 'D', '-29'),
    ]
    const plan = ready(planMoneyTransfers(inputs, Qty.fromStored('-1')))
    expectSettled(plan, inputs)
    expect(plan.adjustment?.even).toBe(false)
    expect(plan.adjustment?.shares.map((share) => share.toCanonical())).toEqual(['-17/50', '-33/100', '-33/100'])
    expect(plan.balances.map((row) => row.adjusted.toCanonical())).toEqual(['483/50', '967/100', '967/100', '-29'])
  })

  it('drops a profitable player whose adjusted profit becomes zero', () => {
    const inputs = [
      player('a', 'A', '10'),
      player('b', 'B', '30'),
      player('c', 'C', '-20'),
    ]
    const plan = ready(planMoneyTransfers(inputs, Qty.fromStored('-20')))
    expectSettled(plan, inputs)
    expect(plan.balances[0].adjusted.isZero()).toBe(true)
    expect(plan.transfers.map(transferKey)).toEqual(['C->B:20'])
  })

  it('stops when the difference is greater than the total positive profit', () => {
    const inputs = [
      player('a', 'A', '10'),
      player('b', 'B', '-70'),
    ]
    const plan = planMoneyTransfers(inputs, Qty.fromStored('60'))
    expect(plan.status).toBe('blocked')
    if (plan.status === 'blocked') expect(plan.reason).toBe('insufficient-profits')
    expect(inputs[0].profitLoss.toCanonical()).toBe('10')
    expect(inputs[1].profitLoss.toCanonical()).toBe('-70')
  })

  it('stops when an even split would make one profit negative', () => {
    const inputs = [
      player('a', 'A', '1'),
      player('b', 'B', '100'),
      player('c', 'C', '-51'),
    ]
    const plan = planMoneyTransfers(inputs, Qty.fromStored('-50'))
    expect(plan.status).toBe('blocked')
    if (plan.status === 'blocked') expect(plan.reason).toBe('insufficient-profits')
  })

  it('stops when an unbalanced game has no profitable player', () => {
    const inputs = [
      player('a', 'A', '-10'),
      player('b', 'B', '-5'),
    ]
    const plan = planMoneyTransfers(inputs, Qty.fromStored('15'))
    expect(plan.status).toBe('blocked')
    if (plan.status === 'blocked') expect(plan.reason).toBe('no-profitable-players')
  })

  it('needs no payments when every profit is zero', () => {
    const inputs = [
      player('a', 'A', '0'),
      player('b', 'B', '0'),
    ]
    const plan = ready(planMoneyTransfers(inputs, Qty.zero()))
    expectSettled(plan, inputs)
    expect(plan.transfers).toEqual([])
    expect(plan.totalAmount.isZero()).toBe(true)
    expect(plan.adjustment).toBeNull()
  })

  it('lets one debtor pay several creditors', () => {
    const inputs = [
      player('alice', 'Alice', '300'),
      player('bob', 'Bob', '200'),
      player('charlie', 'Charlie', '-500'),
    ]
    const plan = ready(planMoneyTransfers(inputs, Qty.zero()))
    expectSettled(plan, inputs)
    expect(plan.transfers.map(transferKey)).toEqual(['Charlie->Alice:300', 'Charlie->Bob:200'])
    expect(oracleTransferCount([300, 200, -500])).toBe(2)
  })

  it('lets several debtors pay one creditor', () => {
    const inputs = [
      player('alice', 'Alice', '500'),
      player('bob', 'Bob', '-200'),
      player('charlie', 'Charlie', '-300'),
    ]
    const plan = ready(planMoneyTransfers(inputs, Qty.zero()))
    expectSettled(plan, inputs)
    expect(plan.transfers.map(transferKey)).toEqual(['Bob->Alice:200', 'Charlie->Alice:300'])
    expect(oracleTransferCount([500, -200, -300])).toBe(2)
  })

  it('uses fewer payments than largest-to-largest greedy matching', () => {
    const inputs = [
      player('a', 'A', '6'),
      player('b', 'B', '5'),
      player('c', 'C', '-4'),
      player('d', 'D', '-3'),
      player('e', 'E', '-3'),
      player('f', 'F', '-1'),
    ]
    const amounts = [6, 5, -4, -3, -3, -1]
    const plan = ready(planMoneyTransfers(inputs, Qty.zero()))
    expectSettled(plan, inputs)
    expect(greedyTransferCount(amounts)).toBe(5)
    expect(plan.transfers).toHaveLength(4)
    expect(oracleTransferCount(amounts)).toBe(4)
  })

  it('returns the same payments for the same input', () => {
    const inputs = [
      player('a', 'A', '6'),
      player('b', 'B', '5'),
      player('c', 'C', '-4'),
      player('d', 'D', '-3'),
      player('e', 'E', '-3'),
      player('f', 'F', '-1'),
    ]
    const first = ready(planMoneyTransfers(inputs, Qty.zero()))
    const second = ready(planMoneyTransfers(inputs, Qty.zero()))
    expect(first.transfers.map(transferKey)).toEqual(second.transfers.map(transferKey))
  })

  it('does not change a real game summary while planning its payments', () => {
    const created = createGame(
      {
        buyInPrice: '50',
        chipsPerBuyIn: '10000',
        players: [
          { name: 'דני', amount: '100' },
          { name: 'מיכל', amount: '100' },
        ],
      },
      clock(),
    )
    const [danny, michal] = created.players
    const ended = endGame(
      exitPlayer(created, danny.id, '30000', clock()),
      [{ playerId: michal.id, chips: '8000' }],
      clock(),
    )
    const summary = derive(ended).summary
    if (!summary) throw new Error('missing summary')
    const before = summary.players.map((row) => row.profitLoss.toCanonical())
    const difference = summary.difference.toCanonical()
    const plan = ready(planMoneyTransfers(summary.players, summary.difference))
    expect(summary.players.map((row) => row.profitLoss.toCanonical())).toEqual(before)
    expect(summary.difference.toCanonical()).toBe(difference)
    expect(summary.balanced).toBe(false)
    expectSettled(plan, summary.players)
    expect(plan.adjustment?.even).toBe(true)
    expect(plan.balances.find((row) => row.playerId === danny.id)?.adjusted.toCanonical()).toBe('60')
    expect(plan.balances.find((row) => row.playerId === michal.id)?.original.toCanonical()).toBe('-60')
  })
})
