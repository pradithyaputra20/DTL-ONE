export function formatMoney(
  minor: number,
  currencyCode = 'IDR',
  options?: { hidden?: boolean; signed?: boolean; compact?: boolean }
): string {
  if (options?.hidden) return '••••••••';
  const code = currencyCode.toUpperCase();
  const value = minor / 100;
  const absVal = Math.abs(value);
  const decimals = code === 'IDR' || code === 'KRW' || code === 'JPY' ? 0 : 2;
  const prefixes: Record<string, string> = {
    IDR: 'IDR ',
    USD: '$',
    SGD: 'SGD ',
    EUR: '€',
    KRW: '₩',
    JPY: '¥',
  };
  const prefix = prefixes[code] ?? `${code} `;
  const sign = value < 0 ? '-' : options?.signed && value > 0 ? '+' : '';

  if (options?.compact && absVal >= 1_000_000) {
    const millions = absVal / 1_000_000;
    const formatted = millions >= 100 ? millions.toFixed(0) : millions.toFixed(1).replace(/\.0$/, '');
    return `${sign}${prefix}${formatted}M`;
  }

  return `${sign}${prefix}${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(absVal)}`;
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00+07:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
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
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 15)));
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatRateDisplay(pair: string, value: number): string {
  if (pair.startsWith('KRW/')) return value.toFixed(2);
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
}

function normalizeCalcToken(token: string): string {
  const lastComma = token.lastIndexOf(',');
  const lastDot = token.lastIndexOf('.');
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // Indonesian style: "5.000.000,59" or "10.000,00"
      return `${token.slice(0, lastComma).replace(/\./g, '')}.${token.slice(lastComma + 1)}`;
    }
    // US style: "5,000,000.59"
    return `${token.slice(0, lastDot).replace(/,/g, '')}.${token.slice(lastDot + 1)}`;
  }
  if (lastComma !== -1) {
    const commaCount = (token.match(/,/g) || []).length;
    if (commaCount > 1) return token.replace(/,/g, '');
    return token.replace(',', '.');
  }
  if (lastDot !== -1) {
    const dotCount = (token.match(/\./g) || []).length;
    const afterDot = token.slice(lastDot + 1);
    // In Indonesian format, single/multiple dots like "1.000", "10.000", "1.000.000" are thousands separators.
    if (dotCount > 1 || afterDot.length === 3) {
      return token.replace(/\./g, '');
    }
  }
  return token;
}

export function evaluateClientCalc(raw: string): number | null {
  const preCleaned = raw
    .replaceAll('×', '*')
    .replaceAll('÷', '/')
    .replaceAll('−', '-')
    .replace(/\s+/g, '');
  if (!preCleaned || !/^[0-9.,+\-*/()]+$/.test(preCleaned)) return null;

  const cleaned = preCleaned.replace(/[0-9][0-9.,]*/g, (match) => normalizeCalcToken(match));
  if (!cleaned || !/^[0-9+\-*/().]+$/.test(cleaned)) return null;

  let pos = 0;
  const peek = () => cleaned[pos];

  const parseNum = (): number | null => {
    const start = pos;
    let dot = false;
    while (pos < cleaned.length) {
      const c = cleaned[pos];
      if (c >= '0' && c <= '9') pos++;
      else if (c === '.' && !dot) {
        dot = true;
        pos++;
      } else break;
    }
    if (pos === start) return null;
    const n = Number(cleaned.slice(start, pos));
    return Number.isFinite(n) ? n : null;
  };

  const parseFactor = (): number | null => {
    if (peek() === '+') {
      pos++;
      return parseFactor();
    }
    if (peek() === '-') {
      pos++;
      const v = parseFactor();
      return v === null ? null : -v;
    }
    if (peek() === '(') {
      pos++;
      const v = parseExpr();
      if (v === null || peek() !== ')') return null;
      pos++;
      return v;
    }
    return parseNum();
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    while (peek() === '*' || peek() === '/') {
      const op = cleaned[pos++];
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left /= right;
      } else left *= right;
    }
    return left;
  };

  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (peek() === '+' || peek() === '-') {
      const op = cleaned[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const res = parseExpr();
  if (res === null || pos !== cleaned.length || !Number.isFinite(res)) return null;
  return Math.round(res * 100) / 100;
}
