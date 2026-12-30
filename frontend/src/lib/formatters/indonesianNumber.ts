export interface IndonesianFormatOptions {
  allowDecimal?: boolean;
  allowNegative?: boolean;
  maxDecimals?: number;
  padDecimals?: number;
}

export interface IndonesianChangeResult {
  formatted: string;
  canonicalValue: string;
  numericValue: number | null;
  nextCursor: number;
}

const SIGNIFICANT_CHAR_RE = /[0-9,-]/;

export function countSignificantChars(value: string, upToIndex?: number): number {
  const slice = typeof upToIndex === 'number' ? value.slice(0, upToIndex) : value;
  let count = 0;
  for (let i = 0; i < slice.length; i++) {
    if (SIGNIFICANT_CHAR_RE.test(slice[i])) count++;
  }
  return count;
}

export function findCursorForSignificantCount(formatted: string, targetCount: number): number {
  if (targetCount <= 0) return 0;
  let count = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (SIGNIFICANT_CHAR_RE.test(formatted[i])) {
      count++;
      if (count === targetCount) return i + 1;
    }
  }
  return formatted.length;
}

function addThousandsDots(intDigits: string): string {
  const cleaned = intDigits.replace(/^0+(?=\d)/, '');
  if (!cleaned) return '';
  return cleaned.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function formattedToCanonicalString(formatted: string): string {
  if (!formatted || formatted === '-') return formatted;
  const isNeg = formatted.startsWith('-');
  const unsigned = isNeg ? formatted.slice(1) : formatted;
  const commaIdx = unsigned.indexOf(',');
  if (commaIdx !== -1) {
    const intPart = unsigned.slice(0, commaIdx).replace(/\./g, '').replace(/^0+(?=\d)/, '') || '0';
    const decPart = unsigned.slice(commaIdx + 1).replace(/\D/g, '');
    return `${isNeg ? '-' : ''}${intPart}.${decPart}`;
  }
  const intPart = unsigned.replace(/\./g, '').replace(/^0+(?=\d)/, '');
  if (!intPart) return isNeg ? '-' : '';
  return `${isNeg ? '-' : ''}${intPart}`;
}

/**
 * STRICT LIVE-TYPING FORMATTER:
 * During active typing, dot (.) is ALWAYS treated as a thousands grouping separator
 * and NEVER as a decimal separator. ONLY comma (,) starts a decimal fraction.
 * This prevents bugs like typing "10000" ("1.0000" after 4 digits) turning into "1,00".
 */
export function formatLiveIndonesianInput(
  rawValue: string,
  cursorPos: number,
  opts: IndonesianFormatOptions = {}
): IndonesianChangeResult {
  const { allowDecimal = true, allowNegative = false, maxDecimals = 2 } = opts;
  const clampedCursor = Math.max(0, Math.min(cursorPos, rawValue.length));

  if (!rawValue.trim()) {
    return { formatted: '', canonicalValue: '', numericValue: null, nextCursor: 0 };
  }

  const sigBefore = countSignificantChars(rawValue, clampedCursor);
  const trimmedStart = rawValue.replace(/^\s+/, '');
  const isNeg = allowNegative && trimmedStart.startsWith('-');
  const unsigned = trimmedStart.replace(/^[+-]+/, '');

  // Ignore ALL dots during live typing — dots are strictly thousands separators!
  let intDigits = '';
  let decDigits = '';
  let hasComma = false;

  if (allowDecimal) {
    const commaIdx = unsigned.indexOf(',');
    if (commaIdx !== -1) {
      hasComma = true;
      intDigits = unsigned.slice(0, commaIdx).replace(/\D/g, '');
      decDigits = unsigned.slice(commaIdx + 1).replace(/\D/g, '').slice(0, maxDecimals);
    } else {
      intDigits = unsigned.replace(/\D/g, '');
    }
  } else {
    intDigits = unsigned.replace(/\D/g, '');
  }

  if (!intDigits && !hasComma) {
    const formatted = isNeg ? '-' : '';
    return { formatted, canonicalValue: formatted, numericValue: null, nextCursor: formatted.length };
  }

  const intFormatted = intDigits ? addThousandsDots(intDigits) : hasComma ? '0' : '';
  const formatted = `${isNeg ? '-' : ''}${intFormatted}${hasComma ? `,${decDigits}` : ''}`;

  const canonicalValue = formattedToCanonicalString(formatted);
  const parsed =
    canonicalValue && canonicalValue !== '-' && !canonicalValue.endsWith('.')
      ? Number(canonicalValue)
      : canonicalValue.endsWith('.') && canonicalValue.length > 1
        ? Number(canonicalValue.slice(0, -1))
        : null;
  const numericValue = parsed !== null && Number.isFinite(parsed) ? parsed : null;

  const nextCursor = findCursorForSignificantCount(formatted, sigBefore);
  return { formatted, canonicalValue, numericValue, nextCursor };
}

/**
 * Formats a CANONICAL JS number or canonical numeric string ('.' = decimal point,
 * no thousands dots) into Indonesian display ('.' thousands, ',' decimal).
 * Supports optional fixed decimal padding (e.g. padDecimals: 2 -> "10.000,00").
 */
export function formatCanonicalToIndonesian(
  value: number | string | null | undefined,
  opts: IndonesianFormatOptions = {}
): string {
  const { allowDecimal = true, allowNegative = false, maxDecimals = 4, padDecimals = 0 } = opts;
  if (value === null || value === undefined || value === '') return '';

  let isNeg = false;
  let rawInt = '';
  let rawDec = '';
  let hasTrailingDecimal = false;

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    isNeg = allowNegative && value < 0;
    const abs = Math.abs(value);
    const fixedStr =
      padDecimals > 0
        ? abs.toFixed(Math.min(Math.max(padDecimals, 0), Math.max(maxDecimals, padDecimals)))
        : abs.toString();
    const normalized =
      fixedStr.includes('e') || fixedStr.includes('E')
        ? abs.toFixed(allowDecimal ? Math.min(maxDecimals, 8) : 0).replace(/\.?0+$/, '')
        : fixedStr;
    const parts = normalized.split('.');
    rawInt = parts[0] || '0';
    rawDec = parts[1] || '';
  } else {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (allowNegative && trimmed === '-') return '-';
    isNeg = allowNegative && trimmed.startsWith('-');
    const unsigned = trimmed.replace(/^[+-]+/, '');
    // Canonical strings use '.' as the decimal separator (or ',' if someone passed formatted).
    if (unsigned.includes(',') && !unsigned.includes('.')) {
      const [i, d = ''] = unsigned.split(',');
      rawInt = i.replace(/\D/g, '');
      rawDec = d.replace(/\D/g, '');
      hasTrailingDecimal = unsigned.endsWith(',');
    } else if (unsigned.includes(',') && unsigned.includes('.')) {
      const lastComma = unsigned.lastIndexOf(',');
      const lastDot = unsigned.lastIndexOf('.');
      if (lastComma > lastDot) {
        rawInt = unsigned.slice(0, lastComma).replace(/\D/g, '');
        rawDec = unsigned.slice(lastComma + 1).replace(/\D/g, '');
      } else {
        rawInt = unsigned.slice(0, lastDot).replace(/\D/g, '');
        rawDec = unsigned.slice(lastDot + 1).replace(/\D/g, '');
      }
    } else {
      const dotIdx = unsigned.indexOf('.');
      if (dotIdx !== -1) {
        rawInt = unsigned.slice(0, dotIdx).replace(/\D/g, '');
        rawDec = unsigned.slice(dotIdx + 1).replace(/\D/g, '');
        hasTrailingDecimal = unsigned.endsWith('.');
      } else {
        rawInt = unsigned.replace(/\D/g, '');
      }
    }
  }

  if (!rawInt && !rawDec && !hasTrailingDecimal) return isNeg ? '-' : '';
  const intFormatted = addThousandsDots(rawInt || '0') || '0';
  if (!allowDecimal) {
    return `${isNeg ? '-' : ''}${intFormatted}`;
  }

  let decPart = rawDec.slice(0, Math.max(maxDecimals, padDecimals));
  if (padDecimals > 0) {
    decPart = decPart.padEnd(padDecimals, '0').slice(0, Math.max(maxDecimals, padDecimals));
    return `${isNeg ? '-' : ''}${intFormatted},${decPart}`;
  }

  if (decPart) {
    return `${isNeg ? '-' : ''}${intFormatted},${decPart}`;
  }
  if (hasTrailingDecimal) {
    return `${isNeg ? '-' : ''}${intFormatted},`;
  }
  return `${isNeg ? '-' : ''}${intFormatted}`;
}

/**
 * Strips redundant trailing decimal zeros when focusing a Livin'-style padded currency field.
 * Examples:
 * - "10.000,00" -> "10.000"
 * - "5.000.000,50" -> "5.000.000,5"
 * - "5.000.000,59" -> "5.000.000,59"
 */
export function stripRedundantTrailingZeros(formatted: string): string {
  if (!formatted || !formatted.includes(',')) return formatted;
  const [intPart, decPart = ''] = formatted.split(',');
  const trimmedDec = decPart.replace(/0+$/, '');
  return trimmedDec ? `${intPart},${trimmedDec}` : intPart;
}

/**
 * Formats an active input value on blur to Livin' by Mandiri currency display (e.g. 10.000,00).
 */
export function formatIndonesianBlur(
  value: string,
  opts: IndonesianFormatOptions = {}
): { formatted: string; canonicalValue: string; numericValue: number | null } {
  const { allowDecimal = true, allowNegative = false, maxDecimals = 2, padDecimals = 2 } = opts;
  const num = parseIndonesianNumber(value);
  if (num === null) {
    return { formatted: '', canonicalValue: '', numericValue: null };
  }
  const safeNum = !allowNegative && num < 0 ? Math.abs(num) : num;
  const rounded = allowDecimal ? Math.round(safeNum * Math.pow(10, maxDecimals)) / Math.pow(10, maxDecimals) : Math.round(safeNum);
  const formatted = formatCanonicalToIndonesian(rounded, {
    allowDecimal,
    allowNegative,
    maxDecimals,
    padDecimals: allowDecimal ? padDecimals : 0,
  });
  const canonicalValue = allowDecimal && padDecimals > 0 ? rounded.toFixed(padDecimals) : String(rounded);
  return { formatted, canonicalValue, numericValue: rounded };
}

/**
 * Parses pasted text in Indonesian ("Rp 5.000.000,59", "10.000"), US ("5,000,000.59"),
 * or plain canonical ("5000000.59") format.
 */
export function parsePastedIndonesianNumber(
  raw: string,
  opts: IndonesianFormatOptions = {}
): { formatted: string; canonicalValue: string; numericValue: number | null } {
  const { allowDecimal = true, allowNegative = false, maxDecimals = 4 } = opts;
  const cleaned = raw.replace(/[^0-9.,-]/g, '').trim();
  const num = parseIndonesianNumber(cleaned);
  if (num === null) {
    return { formatted: '', canonicalValue: '', numericValue: null };
  }
  const safeNum = !allowNegative && num < 0 ? Math.abs(num) : num;
  const finalNum = allowDecimal ? safeNum : Math.trunc(safeNum);
  const formatted = formatCanonicalToIndonesian(finalNum, {
    allowDecimal,
    allowNegative,
    maxDecimals,
    padDecimals: 0,
  });
  return {
    formatted,
    canonicalValue: String(finalNum),
    numericValue: finalNum,
  };
}

/**
 * Backward-compatible alias for canonical display formatting.
 */
export function formatIndonesianNumber(
  value: number | string | null | undefined,
  opts: IndonesianFormatOptions = {}
): string {
  if (typeof value === 'string') {
    // Handle already-formatted Indonesian strings safely ("5.000.000,59", "10.000")
    const trimmed = value.trim();
    if (!trimmed) return '';
    const dotCount = (trimmed.match(/\./g) || []).length;
    const hasComma = trimmed.includes(',');
    if (hasComma && dotCount >= 1) {
      const parsed = parseIndonesianNumber(trimmed);
      return parsed !== null ? formatCanonicalToIndonesian(parsed, opts) : '';
    }
    if (!hasComma && dotCount >= 1) {
      const lastDot = trimmed.lastIndexOf('.');
      const afterDot = trimmed.slice(lastDot + 1);
      if (dotCount > 1 || afterDot.length === 3) {
        const parsed = parseIndonesianNumber(trimmed);
        return parsed !== null ? formatCanonicalToIndonesian(parsed, opts) : '';
      }
    }
  }
  return formatCanonicalToIndonesian(value, opts);
}

/**
 * Parses Indonesian ("5.000.000,59"), plain ("5000000.59"), or US pasted ("5,000,000.59")
 * numeric text into a real JS number. Returns null when empty or invalid.
 */
export function parseIndonesianNumber(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim().replace(/\s+/g, '');
  if (!trimmed || trimmed === '-' || trimmed === ',' || trimmed === '.') return null;

  const isNeg = trimmed.startsWith('-');
  const unsigned = trimmed.replace(/^[+-]/, '');
  if (!/^[0-9.,]+$/.test(unsigned)) return null;

  const lastComma = unsigned.lastIndexOf(',');
  const lastDot = unsigned.lastIndexOf('.');
  let canonical = '';

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      canonical = `${unsigned.slice(0, lastComma).replace(/\./g, '')}.${unsigned.slice(lastComma + 1).replace(/[^0-9]/g, '')}`;
    } else {
      canonical = `${unsigned.slice(0, lastDot).replace(/,/g, '')}.${unsigned.slice(lastDot + 1).replace(/[^0-9]/g, '')}`;
    }
  } else if (lastComma !== -1) {
    const commaCount = (unsigned.match(/,/g) || []).length;
    if (commaCount > 1) {
      canonical = unsigned.replace(/,/g, '');
    } else {
      const [iPart, dPart = ''] = unsigned.split(',');
      canonical = dPart ? `${iPart}.${dPart}` : iPart;
    }
  } else if (lastDot !== -1) {
    const dotCount = (unsigned.match(/\./g) || []).length;
    const afterDot = unsigned.slice(lastDot + 1);
    if (dotCount === 1 && afterDot.length !== 3) {
      canonical = unsigned;
    } else {
      canonical = unsigned.replace(/\./g, '');
    }
  } else {
    canonical = unsigned;
  }

  if (!canonical || canonical === '.') return null;
  const num = Number(isNeg ? `-${canonical}` : canonical);
  return Number.isFinite(num) ? num : null;
}

/**
 * Backward-compatible alias that strictly delegates to formatLiveIndonesianInput.
 */
export function formatIndonesianInputChange(
  rawValue: string,
  cursorPos: number,
  opts: IndonesianFormatOptions = {}
): IndonesianChangeResult {
  return formatLiveIndonesianInput(rawValue, cursorPos, opts);
}

/**
 * Displays numeric quantities in Indonesian format (e.g. 1.500 or 12,5).
 */
export function formatQuantityDisplay(value: number | null | undefined, maxDecimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '0';
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  }).format(value);
}

/**
 * Formats a JS number to a clean plain canonical string for state/API payloads.
 */
export function toCanonicalNumericString(num: number | null, maxDecimals = 4): string {
  if (num === null || !Number.isFinite(num)) return '';
  if (Number.isInteger(num)) return String(num);
  return num.toFixed(maxDecimals).replace(/\.?0+$/, '');
}
