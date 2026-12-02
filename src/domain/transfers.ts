/**
 * Minimum-transfer settlement of final player profit/loss.
 *
 * The original summary is never modified. Adjusted balances exist only inside the returned plan.
 */
import { Qty } from './money'

/**
 * Largest number of non-zero balances settled by the exact subset DP.
 * At this size the DP is O(3^n) and stays practical; a normal table has at most 9 seats.
 */
const MAX_EXACT_PLAYERS = 16

/**
 * One agora, the smallest shekel unit used when an imbalance cannot be split evenly.
 */
const AGORA = Qty.of(1n, 100n)

/**
 * One player row passed into the settlement planner. `profitLoss` is read and never written.
 */
export interface TransferPlayerInput {
  playerId: string
  name: string
  profitLoss: Qty
}

/**
 * One directed payment from a debtor to a creditor.
 */
export interface MoneyTransfer {
  fromPlayerId: string
  fromName: string
  toPlayerId: string
  toName: string
  amount: Qty
}

/**
 * How an unbalanced difference was spread across the originally profitable players.
 * `shares` are signed amounts added to those players' profits, in input order.
 * A negative share is a deduction. The shares sum to `difference`.
 */
export interface ImbalanceAdjustment {
  difference: Qty
  profitableCount: number
  shares: Qty[]
  even: boolean
}

/**
 * Adjusted and original balances for every input player, including zeros.
 */
export interface AdjustedPlayerBalance {
  playerId: string
  name: string
  original: Qty
  adjusted: Qty
}

/**
 * Why a transfer list was not produced.
 * `no-profitable-players` — the difference is non-zero and nobody has a positive profit.
 * `insufficient-profits` — the difference is larger than the total positive profit, or an even split would make a profit negative.
 * `too-many-players` — more than {@link MAX_EXACT_PLAYERS} non-zero balances, so the exact search is not run.
 */
export type TransferBlockReason = 'no-profitable-players' | 'insufficient-profits' | 'too-many-players'

/**
 * A ready plan lists the minimum payments. A blocked plan explains why no list was produced.
 */
export type TransferPlan =
  | {
      status: 'ready'
      transfers: MoneyTransfer[]
      totalAmount: Qty
      balances: AdjustedPlayerBalance[]
      adjustment: ImbalanceAdjustment | null
    }
  | {
      status: 'blocked'
      reason: TransferBlockReason
      difference: Qty
    }

/**
 * Returns the greatest common divisor of two non-negative integers.
 */
function gcd(a: bigint, b: bigint): bigint {
  let x = a
  let y = b
  while (y !== 0n) {
    const next = x % y
    x = y
    y = next
  }
  return x
}

/**
 * Returns the least common multiple of two positive integers.
 */
function lcm(a: bigint, b: bigint): bigint {
  return (a / gcd(a, b)) * b
}

/**
 * Returns the exact sum of the supplied quantities.
 */
function sumQty(values: readonly Qty[]): Qty {
  return values.reduce((total, value) => total.add(value), Qty.zero())
}

/**
 * Splits `total` into `count` parts that sum back to `total`.
 *
 * Whole agorot are divided with integer division. The first `remainder` parts, in the
 * caller's order, receive one extra agora. Any fraction smaller than one agora is divided
 * exactly equally, so the parts still sum to `total` with no floating-point rounding.
 * A negative total is split by magnitude and then negated, so the extra agora stays on the
 * earliest parts.
 */
function splitEvenly(total: Qty, count: number): Qty[] {
  const negative = total.isNegative()
  const magnitude = negative ? total.abs() : total
  const agorot = magnitude.div(AGORA)
  const wholeAgorot = agorot.n / agorot.d
  const fractionalAgora = Qty.of(agorot.n % agorot.d, agorot.d)
  const base = wholeAgorot / BigInt(count)
  const remainder = Number(wholeAgorot % BigInt(count))
  const fractionalShekels = fractionalAgora.div(Qty.of(BigInt(count))).mul(AGORA)
  const shares: Qty[] = []
  for (let index = 0; index < count; index += 1) {
    const units = base + (index < remainder ? 1n : 0n)
    const share = Qty.of(units, 100n).add(fractionalShekels)
    shares.push(negative && !share.isZero() ? Qty.of(-share.n, share.d) : share)
  }
  return shares
}

/**
 * Index of the lowest set bit. `bit` must be a positive power of two.
 */
function lowestBitIndex(bit: number): number {
  return Math.clz32(bit) ^ 31
}

/**
 * Builds the minimum set of payments that clear `amounts`.
 *
 * Correctness: for non-zero balances that sum to zero, the minimum number of payments is
 * `n - m`, where `m` is the maximum number of subsets in a partition into subsets that each
 * sum to zero. A subset of size `k` needs exactly `k - 1` payments, and no payment can connect
 * two such subsets without making the total larger. Maximizing `m` is therefore optimal, unlike
 * matching the largest debtor to the largest creditor, which can leave a later balance that
 * needs an extra payment.
 *
 * The DP stores, for every subset mask, the maximum number of zero-sum parts it can be
 * partitioned into. Masks are processed in increasing order so each submask is already solved.
 * Time is O(3^n) subset-pair visits. Space is O(2^n) for the sums and the split choices.
 * `n` is at most {@link MAX_EXACT_PLAYERS}.
 *
 * Determinism: when several splits have the same number of parts, the smallest submask is kept.
 * Inside a part, debtors and creditors are matched in ascending input order.
 */
function minimumTransfers(
  people: readonly { playerId: string; name: string }[],
  amounts: readonly Qty[],
): MoneyTransfer[] {
  const count = people.length
  const sums = new Array<bigint>(1 << count)
  sums[0] = 0n
  let scale = 1n
  for (const amount of amounts) scale = lcm(scale, amount.d)
  const scaled = amounts.map((amount) => amount.n * (scale / amount.d))
  for (let mask = 1; mask < 1 << count; mask += 1) {
    const bit = mask & -mask
    sums[mask] = sums[mask ^ bit] + scaled[lowestBitIndex(bit)]
  }

  const parts = new Array<number>(1 << count).fill(0)
  const splitAt = new Array<number | null>(1 << count).fill(null)
  for (let mask = 1; mask < 1 << count; mask += 1) {
    if (sums[mask] !== 0n) continue
    let best = 1
    let bestSplit: number | null = null
    for (let sub = (mask - 1) & mask; sub > 0; sub = (sub - 1) & mask) {
      const rest = mask ^ sub
      if (sub > rest) continue
      if (sums[sub] !== 0n || sums[rest] !== 0n) continue
      const candidate = parts[sub] + parts[rest]
      if (candidate > best || (candidate === best && bestSplit !== null && sub < bestSplit)) {
        best = candidate
        bestSplit = sub
      }
    }
    parts[mask] = best
    splitAt[mask] = bestSplit
  }

  const groups: number[][] = []
  const collect = (mask: number) => {
    const sub = splitAt[mask]
    if (sub == null) {
      const group: number[] = []
      for (let index = 0; index < count; index += 1) {
        if ((mask & (1 << index)) !== 0) group.push(index)
      }
      groups.push(group)
      return
    }
    collect(sub)
    collect(mask ^ sub)
  }
  collect((1 << count) - 1)

  const transfers: MoneyTransfer[] = []
  for (const group of groups) settleGroup(group, scaled, people, scale, transfers)
  const order = new Map(people.map((player, index) => [player.playerId, index]))
  transfers.sort((left, right) => {
    const from = order.get(left.fromPlayerId)! - order.get(right.fromPlayerId)!
    if (from !== 0) return from
    return order.get(left.toPlayerId)! - order.get(right.toPlayerId)!
  })
  return transfers
}

/**
 * Settles one zero-sum group with one payment at a time, in ascending player order.
 * The group has no proper zero-sum subset, so each payment clears exactly one side and
 * the group finishes in `group.length - 1` payments.
 */
function settleGroup(
  group: readonly number[],
  scaled: readonly bigint[],
  people: readonly { playerId: string; name: string }[],
  scale: bigint,
  transfers: MoneyTransfer[],
) {
  const remaining = new Map<number, bigint>()
  const debtors: number[] = []
  const creditors: number[] = []
  for (const index of group) {
    remaining.set(index, scaled[index])
    if (scaled[index] < 0n) debtors.push(index)
    else creditors.push(index)
  }
  debtors.sort((left, right) => left - right)
  creditors.sort((left, right) => left - right)
  let debtor = 0
  let creditor = 0
  while (debtor < debtors.length && creditor < creditors.length) {
    const debtorIndex = debtors[debtor]
    const creditorIndex = creditors[creditor]
    const owed = -remaining.get(debtorIndex)!
    const due = remaining.get(creditorIndex)!
    const pay = owed < due ? owed : due
    transfers.push({
      fromPlayerId: people[debtorIndex].playerId,
      fromName: people[debtorIndex].name,
      toPlayerId: people[creditorIndex].playerId,
      toName: people[creditorIndex].name,
      amount: Qty.of(pay, scale),
    })
    remaining.set(debtorIndex, remaining.get(debtorIndex)! + pay)
    remaining.set(creditorIndex, remaining.get(creditorIndex)! - pay)
    if (remaining.get(debtorIndex) === 0n) debtor += 1
    if (remaining.get(creditorIndex) === 0n) creditor += 1
  }
  for (const value of remaining.values()) {
    if (value !== 0n) throw new Error('Settlement did not clear a zero-sum group.')
  }
}

/**
 * Plans the minimum payments that settle every player's adjusted profit/loss.
 *
 * When `difference` is zero, the original profits are used. Otherwise the whole difference
 * is added, in equal agora shares, to players whose original profit is positive:
 * a negative difference is deducted from those profits, and a positive difference is added
 * to them. That is the adjustment that changes only profitable players and makes the
 * adjusted balances sum to zero whenever the original profits already sum to `-difference`,
 * which is how the game summary's difference is defined.
 *
 * The magnitude of the difference must be no greater than the total positive profit.
 * An adjusted profit is also not allowed to become negative. Either case returns
 * `insufficient-profits` and does not invent payments. Players at zero after the
 * adjustment simply drop out of the payment list.
 */
export function planMoneyTransfers(
  players: readonly TransferPlayerInput[],
  difference: Qty,
): TransferPlan {
  const profitable = players.filter((player) => player.profitLoss.isPositive())
  if (!difference.isZero() && profitable.length === 0) {
    return { status: 'blocked', reason: 'no-profitable-players', difference }
  }

  const positiveTotal = sumQty(profitable.map((player) => player.profitLoss))
  if (!difference.isZero() && difference.abs().gt(positiveTotal)) {
    return { status: 'blocked', reason: 'insufficient-profits', difference }
  }

  const shares = difference.isZero() ? [] : splitEvenly(difference, profitable.length)
  let shareIndex = 0
  const balances: AdjustedPlayerBalance[] = players.map((player) => {
    const share = difference.isZero() || !player.profitLoss.isPositive() ? Qty.zero() : shares[shareIndex++]
    return {
      playerId: player.playerId,
      name: player.name,
      original: player.profitLoss,
      adjusted: player.profitLoss.add(share),
    }
  })

  if (balances.some((player) => player.adjusted.isNegative() && player.original.isPositive())) {
    return { status: 'blocked', reason: 'insufficient-profits', difference }
  }

  const adjustment: ImbalanceAdjustment | null = difference.isZero()
    ? null
    : {
        difference,
        profitableCount: profitable.length,
        shares,
        even: shares.every((share) => share.eq(shares[0])),
      }

  if (!sumQty(balances.map((player) => player.adjusted)).isZero()) {
    return { status: 'blocked', reason: 'insufficient-profits', difference }
  }

  const active = balances.filter((player) => !player.adjusted.isZero())
  if (active.length > MAX_EXACT_PLAYERS) {
    return { status: 'blocked', reason: 'too-many-players', difference }
  }

  const transfers = active.length === 0
    ? []
    : minimumTransfers(active, active.map((player) => player.adjusted))
  return {
    status: 'ready',
    transfers,
    totalAmount: sumQty(transfers.map((transfer) => transfer.amount)),
    balances,
    adjustment,
  }
}
