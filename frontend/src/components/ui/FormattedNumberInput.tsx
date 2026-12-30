'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  formatCanonicalToIndonesian,
  formatIndonesianBlur,
  formatLiveIndonesianInput,
  parsePastedIndonesianNumber,
  stripRedundantTrailingZeros,
} from '@/lib/formatters/indonesianNumber';

export interface FormattedNumberInputProps {
  id?: string;
  name?: string;
  value: string | number;
  onValueChange: (canonicalValue: string, numericValue: number | null, formatted: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  readOnly?: boolean;
  allowDecimal?: boolean;
  allowNegative?: boolean;
  maxDecimals?: number;
  padDecimals?: number;
  ariaLabel?: string;
  ariaInvalid?: boolean;
  min?: number;
  max?: number;
  autoFocus?: boolean;
  onBlur?: () => void;
}

export function FormattedNumberInput({
  id,
  name,
  value,
  onValueChange,
  placeholder,
  className = '',
  disabled = false,
  required = false,
  readOnly = false,
  allowDecimal = true,
  allowNegative = false,
  maxDecimals = 4,
  padDecimals = 0,
  ariaLabel,
  ariaInvalid,
  autoFocus,
  onBlur,
}: FormattedNumberInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingCursorRef = useRef<number | null>(null);
  const isFocusedRef = useRef(false);

  const [displayText, setDisplayText] = useState<string>(() => {
    if (value === '' || value === null || value === undefined) return '';
    return formatCanonicalToIndonesian(value, {
      allowDecimal,
      allowNegative,
      maxDecimals,
      padDecimals: allowDecimal ? padDecimals : 0,
    });
  });

  // Sync external prop changes when unfocused (or when parent clears/resets value).
  useEffect(() => {
    if (value === '' || value === null || value === undefined) {
      if (displayText !== '') setDisplayText('');
      return;
    }
    if (!isFocusedRef.current) {
      const next = formatCanonicalToIndonesian(value, {
        allowDecimal,
        allowNegative,
        maxDecimals,
        padDecimals: allowDecimal ? padDecimals : 0,
      });
      if (next !== displayText) setDisplayText(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, allowDecimal, allowNegative, maxDecimals, padDecimals]);

  useLayoutEffect(() => {
    const pos = pendingCursorRef.current;
    if (pos !== null && inputRef.current && document.activeElement === inputRef.current) {
      try {
        inputRef.current.setSelectionRange(pos, pos);
      } catch {
        // ignore selection errors on unsupported inputs
      }
      pendingCursorRef.current = null;
    }
  });

  const handleFocus = () => {
    isFocusedRef.current = true;
    if (padDecimals > 0 && displayText.includes(',')) {
      const stripped = stripRedundantTrailingZeros(displayText);
      if (stripped !== displayText) {
        setDisplayText(stripped);
      }
    }
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    if (!displayText.trim()) {
      setDisplayText('');
      onBlur?.();
      return;
    }
    if (allowDecimal && padDecimals > 0) {
      const result = formatIndonesianBlur(displayText, {
        allowDecimal,
        allowNegative,
        maxDecimals,
        padDecimals,
      });
      setDisplayText(result.formatted);
      onValueChange(result.canonicalValue, result.numericValue, result.formatted);
    }
    onBlur?.();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (e.key === 'Backspace' && el.selectionStart !== null && el.selectionStart === el.selectionEnd) {
      const pos = el.selectionStart;
      // Backspace right after a thousands dot deletes the digit immediately before the dot.
      if (pos >= 2 && el.value[pos - 1] === '.') {
        e.preventDefault();
        const nextRaw = `${el.value.slice(0, pos - 2)}${el.value.slice(pos)}`;
        const result = formatLiveIndonesianInput(nextRaw, pos - 2, {
          allowDecimal,
          allowNegative,
          maxDecimals,
        });
        setDisplayText(result.formatted);
        pendingCursorRef.current = result.nextCursor;
        onValueChange(result.canonicalValue, result.numericValue, result.formatted);
      }
    } else if (e.key === 'Delete' && el.selectionStart !== null && el.selectionStart === el.selectionEnd) {
      const pos = el.selectionStart;
      // Delete right before a thousands dot deletes the digit immediately after the dot.
      if (pos < el.value.length - 1 && el.value[pos] === '.') {
        e.preventDefault();
        const nextRaw = `${el.value.slice(0, pos)}${el.value.slice(pos + 2)}`;
        const result = formatLiveIndonesianInput(nextRaw, pos, {
          allowDecimal,
          allowNegative,
          maxDecimals,
        });
        setDisplayText(result.formatted);
        pendingCursorRef.current = result.nextCursor;
        onValueChange(result.canonicalValue, result.numericValue, result.formatted);
      }
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const raw = el.value;
    const cursor = el.selectionStart ?? raw.length;

    if (!raw.trim()) {
      setDisplayText('');
      pendingCursorRef.current = 0;
      onValueChange('', null, '');
      return;
    }

    if (allowNegative && raw.trim() === '-') {
      setDisplayText('-');
      pendingCursorRef.current = 1;
      onValueChange('-', null, '-');
      return;
    }

    const result = formatLiveIndonesianInput(raw, cursor, {
      allowDecimal,
      allowNegative,
      maxDecimals,
    });
    setDisplayText(result.formatted);
    pendingCursorRef.current = result.nextCursor;
    onValueChange(result.canonicalValue, result.numericValue, result.formatted);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!pasted) return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;

    if (start === 0 && end === el.value.length) {
      const parsed = parsePastedIndonesianNumber(pasted, {
        allowDecimal,
        allowNegative,
        maxDecimals,
      });
      setDisplayText(parsed.formatted);
      pendingCursorRef.current = parsed.formatted.length;
      onValueChange(parsed.canonicalValue, parsed.numericValue, parsed.formatted);
      return;
    }

    const cleanedPaste = pasted.replace(/[^0-9,.-]/g, '');
    const combined = `${el.value.slice(0, start)}${cleanedPaste}${el.value.slice(end)}`;
    const result = formatLiveIndonesianInput(combined, start + cleanedPaste.length, {
      allowDecimal,
      allowNegative,
      maxDecimals,
    });
    setDisplayText(result.formatted);
    pendingCursorRef.current = result.nextCursor;
    onValueChange(result.canonicalValue, result.numericValue, result.formatted);
  };

  const resolvedPlaceholder = placeholder ?? (allowDecimal && padDecimals > 0 ? '0,00' : '0');

  return (
    <input
      ref={inputRef}
      id={id}
      name={name}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      value={displayText}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      placeholder={resolvedPlaceholder}
      disabled={disabled}
      required={required}
      readOnly={readOnly}
      autoFocus={autoFocus}
      aria-label={ariaLabel}
      aria-invalid={ariaInvalid}
      autoComplete="off"
      className={className}
    />
  );
}
