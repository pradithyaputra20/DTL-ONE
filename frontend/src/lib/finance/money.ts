// Monetary utilities using integer minor units (1 IDR = 100 minor units)
// to prevent floating-point drift in ledger and reporting calculations.

export const MINOR_SCALE = 100;

export function toMinor(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new Error('Invalid monetary amount');
  }
  return Math.round(amount * MINOR_SCALE);
}

export function fromMinor(minor: number): number {
  return minor / MINOR_SCALE;
}

const CURRENCY_DECIMALS: Record<string, number> = {
  IDR: 0,
  KRW: 0,
  JPY: 0,
  USD: 2,
  SGD: 2,
  EUR: 2,
};

const CURRENCY_PREFIX: Record<string, string> = {
  IDR: 'IDR ',
  USD: '$',
  SGD: 'SGD ',
  EUR: '€',
  KRW: '₩',
  JPY: '¥',
};

export function formatMoney(
  minor: number,
  currencyCode = 'IDR',
  options?: { hidden?: boolean; signed?: boolean; compact?: boolean }
): string {
  if (options?.hidden) {
    return '••••••••';
  }
  const code = currencyCode.toUpperCase();
  const value = fromMinor(minor);
  const absVal = Math.abs(value);
  const decimals = CURRENCY_DECIMALS[code] ?? 2;
  const prefix = CURRENCY_PREFIX[code] ?? `${code} `;
  const sign = value < 0 ? '-' : options?.signed && value > 0 ? '+' : '';

  if (options?.compact && absVal >= 1_000_000) {
    const millions = absVal / 1_000_000;
    const formatted = millions >= 100 ? millions.toFixed(0) : millions.toFixed(1).replace(/\.0$/, '');
    return `${sign}${prefix}${formatted}M`;
  }

  const formattedNumber = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(absVal);

  return `${sign}${prefix}${formattedNumber}`;
}

export function formatDateDDMMYYYY(isoDate: string): string {
  const datePart = isoDate.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatShortDate(isoDate: string): string {
  const d = new Date(isoDate.length === 10 ? `${isoDate}T00:00:00+07:00` : isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(d);
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const d = new Date(Date.UTC(y, m - 1, 15));
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

export function todayJakartaISO(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '12';
  const d = parts.find((p) => p.type === 'day')?.value ?? '27';
  return `${y}-${m}-${d}`;
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}`;
}

// Safe recursive-descent arithmetic evaluator (no eval / Function).
// Supports numbers, commas, +, -, *, /, ×, ÷, and parentheses.
export function evaluateCalculatorExpression(raw: string): number | null {
  const cleaned = raw
    .replaceAll(',', '')
    .replaceAll('×', '*')
    .replaceAll('÷', '/')
    .replaceAll('−', '-')
    .replace(/\s+/g, '');

  if (!cleaned || !/^[0-9+\-*/().]+$/.test(cleaned)) {
    return null;
  }

  let pos = 0;

  function peek(): string | undefined {
    return cleaned[pos];
  }

  function parseNumber(): number | null {
    const start = pos;
    let seenDot = false;
    while (pos < cleaned.length) {
      const ch = cleaned[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !seenDot) {
        seenDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (pos === start) return null;
    const val = Number(cleaned.slice(start, pos));
    return Number.isFinite(val) ? val : null;
  }

  function parseFactor(): number | null {
    const ch = peek();
    if (ch === '+') {
      pos++;
      return parseFactor();
    }
    if (ch === '-') {
      pos++;
      const inner = parseFactor();
      return inner === null ? null : -inner;
    }
    if (ch === '(') {
      pos++;
      const expr = parseExpression();
      if (expr === null || peek() !== ')') return null;
      pos++;
      return expr;
    }
    return parseNumber();
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    while (peek() === '*' || peek() === '/') {
      const op = cleaned[pos++];
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseExpression(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (peek() === '+' || peek() === '-') {
      const op = cleaned[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  const result = parseExpression();
  if (result === null || pos !== cleaned.length || !Number.isFinite(result)) {
    return null;
  }
  return Math.round(result * 100) / 100;
}

export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  // Mitigate CSV formula injection for text values starting with formula prefixes.
  const safe =
    typeof value === 'string' && /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}
