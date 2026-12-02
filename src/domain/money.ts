/**
 * Exact arithmetic and parsing for money, buy-ins, chips, cash-outs, and profit/loss.
 */
import { DomainError } from './errors'

/**
 * Upper bound accepted for a money amount, expressed in the smallest whole unit used by this app.
 */
const MAX_MONEY = 1_000_000n
/**
 * Upper bound accepted for a chip quantity.
 */
const MAX_CHIPS = 100_000_000n

/**
 * Returns the greatest common divisor used to reduce rational quantities.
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

/** Exact rational quantity. Money, buy-ins, and chips all use this so ratios do not drift. */
export class Qty {
  /** Reduced numerator of the exact rational value. */
  readonly n: bigint
  /** Positive denominator of the exact rational value. */
  readonly d: bigint

  /** Normalizes sign and reduces the fraction; use the static factories publicly. */
  private constructor(n: bigint, d: bigint) {
    if (d === 0n) throw new DomainError('הערך אינו תקין.')
    if (d < 0n) {
      n = -n
      d = -d
    }
    const divisor = gcd(n < 0n ? -n : n, d)
    this.n = n / divisor
    this.d = d / divisor
  }

  /** Creates the exact value zero. */
  static zero(): Qty {
    return new Qty(0n, 1n)
  }

  /** Creates a quantity from an integer numerator and optional denominator. */
  static of(n: bigint, d = 1n): Qty {
    return new Qty(n, d)
  }

  /** Restores a quantity from its canonical persisted string representation. */
  static fromStored(value: string): Qty {
    if (/^-?\d+$/.test(value)) return new Qty(BigInt(value), 1n)
    if (/^-?\d+\/[1-9]\d*$/.test(value)) {
      const [numerator, denominator] = value.split('/')
      return new Qty(BigInt(numerator), BigInt(denominator))
    }
    if (/^-?\d+\.\d+$/.test(value)) return decimalToQty(value)
    throw new DomainError('הערך השמור אינו תקין.')
  }

  /** Returns the exact sum of this quantity and another quantity. */
  add(other: Qty): Qty {
    return new Qty(this.n * other.d + other.n * this.d, this.d * other.d)
  }

  /** Returns this quantity minus another quantity. */
  sub(other: Qty): Qty {
    return new Qty(this.n * other.d - other.n * this.d, this.d * other.d)
  }

  /** Returns the exact product of this quantity and another quantity. */
  mul(other: Qty): Qty {
    return new Qty(this.n * other.n, this.d * other.d)
  }

  /** Returns this quantity divided by another non-zero quantity. */
  div(other: Qty): Qty {
    if (other.n === 0n) throw new DomainError('לא ניתן לחלק באפס.')
    return new Qty(this.n * other.d, this.d * other.n)
  }

  /** Checks exact numeric equality. */
  eq(other: Qty): boolean {
    return this.n === other.n && this.d === other.d
  }

  /** Compares two quantities: -1 if lower, 0 if equal, 1 if greater. */
  cmp(other: Qty): number {
    const left = this.n * other.d
    const right = other.n * this.d
    if (left < right) return -1
    if (left > right) return 1
    return 0
  }

  /** Returns true when this quantity is greater than the supplied quantity. */
  gt(other: Qty): boolean {
    return this.cmp(other) > 0
  }

  /** Returns true when the numerator is zero. */
  isZero(): boolean {
    return this.n === 0n
  }

  /** Returns true when the quantity is negative. */
  isNegative(): boolean {
    return this.n < 0n
  }

  /** Returns true when the quantity is positive. */
  isPositive(): boolean {
    return this.n > 0n
  }

  /** Returns the non-negative absolute value. */
  abs(): Qty {
    return this.isNegative() ? new Qty(-this.n, this.d) : this
  }

  /** Serializes the exact value to a stable integer or fraction string. */
  toCanonical(): string {
    return this.d === 1n ? this.n.toString() : `${this.n}/${this.d}`
  }
}

/**
 * Converts a decimal string to an exact numerator/denominator pair.
 */
function decimalToQty(value: string): Qty {
  const negative = value.startsWith('-')
  const raw = negative ? value.slice(1) : value
  const [whole, fraction = ''] = raw.split('.')
  const numerator = BigInt(`${whole}${fraction}` || '0')
  const denominator = 10n ** BigInt(fraction.length)
  return Qty.of(negative ? -numerator : numerator, denominator)
}

/**
 * Normalizes user-entered separators, whitespace, and the shekel symbol before parsing.
 */
function cleanNumeric(raw: string): string {
  let value = raw.trim().replace(/₪/g, '').replace(/\s/g, '')
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(value)) value = value.replace(/,/g, '')
  else if (value.includes(',') && !value.includes('.')) value = value.replace(',', '.')
  return value
}

/**
 * Validates and parses a non-negative decimal quantity under the supplied limits.
 */
export function parseQty(
  raw: string,
  options: { label: string; allowZero: boolean; maxFraction: number; max: bigint },
): Qty {
  const cleaned = cleanNumeric(raw)
  if (!cleaned) throw new DomainError(`יש להזין ${options.label}.`)
  if (!/^\d+(\.\d+)?$/.test(cleaned)) throw new DomainError(`${options.label} אינו תקין.`)
  const fraction = cleaned.split('.')[1]
  if (fraction && fraction.length > options.maxFraction) {
    throw new DomainError(`${options.label} יכול להכיל עד ${options.maxFraction} ספרות אחרי הנקודה.`)
  }
  const value = decimalToQty(cleaned)
  if (value.isNegative()) throw new DomainError(`${options.label} לא יכול להיות שלילי.`)
  if (!options.allowZero && value.isZero()) throw new DomainError(`${options.label} חייב להיות גדול מאפס.`)
  if (value.gt(Qty.of(options.max))) throw new DomainError(`${options.label} גדול מדי.`)
  return value
}

/**
 * Parses a positive money amount with at most two decimal places.
 */
export function parseMoney(raw: string, label = 'סכום'): Qty {
  return parseQty(raw, { label, allowZero: false, maxFraction: 2, max: MAX_MONEY })
}

/**
 * Parses a chip count with configurable zero allowance and up to four decimal places.
 */
export function parseChips(raw: string, label = 'כמות הצ\'יפים', allowZero = true): Qty {
  return parseQty(raw, { label, allowZero, maxFraction: 4, max: MAX_CHIPS })
}

/**
 * Parses a chip count with configurable zero allowance and up to four decimal places.
 */
export function parseChipsPerBuyIn(raw: string): Qty {
  return parseChips(raw, 'כמות הצ\'יפים לכניסה', false)
}

/**
 * Converts a money amount into the equivalent number of buy-ins.
 */
export function buyInsFor(amount: Qty, buyInPrice: Qty): Qty {
  return amount.div(buyInPrice)
}

/**
 * Converts a money amount into the corresponding number of chips.
 */
export function chipsFor(amount: Qty, buyInPrice: Qty, chipsPerBuyIn: Qty): Qty {
  return amount.mul(chipsPerBuyIn).div(buyInPrice)
}

/**
 * Converts remaining chips back into their monetary value.
 */
export function cashOutFor(remainingChips: Qty, buyInPrice: Qty, chipsPerBuyIn: Qty): Qty {
  return remainingChips.mul(buyInPrice).div(chipsPerBuyIn)
}

/**
 * Calculates net profit or loss by subtracting investment from cash-out value.
 */
export function profitLoss(cashOut: Qty, totalInvested: Qty): Qty {
  return cashOut.sub(totalInvested)
}

/**
 * Returns a parsed amount and its buy-in/chip equivalents, or null when input is incomplete/invalid.
 */
export function tryQuote(
  amount: string,
  buyInPrice: string,
  chipsPerBuyIn: string,
): { amount: Qty; buyIns: Qty; chips: Qty } | null {
  try {
    const parsedAmount = parseMoney(amount)
    const price = parseMoney(buyInPrice, 'מחיר הכניסה')
    const chipsPer = parseChipsPerBuyIn(chipsPerBuyIn)
    return {
      amount: parsedAmount,
      buyIns: buyInsFor(parsedAmount, price),
      chips: chipsFor(parsedAmount, price, chipsPer),
    }
  } catch {
    return null
  }
}

/**
 * Formats an exact quantity for display, with optional digit limit and thousands grouping.
 */
export function formatQty(value: Qty, maxDigits = 8, grouped = true): string {
  if (value.isZero()) return '0'
  const negative = value.isNegative()
  let remainder = value.n < 0n ? -value.n : value.n
  const denominator = value.d
  const whole = remainder / denominator
  remainder %= denominator
  let fraction = ''
  while (remainder !== 0n && fraction.length < maxDigits) {
    remainder *= 10n
    fraction += (remainder / denominator).toString()
    remainder %= denominator
  }
  fraction = fraction.replace(/0+$/, '')
  const wholeText = grouped ? whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole.toString()
  const truncated = remainder !== 0n
  const body = fraction ? `${wholeText}.${fraction}${truncated ? '…' : ''}` : wholeText
  return negative ? `-${body}` : body
}
