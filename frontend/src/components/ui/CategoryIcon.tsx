'use client';

import { getLucideIconById } from '@/lib/categories/iconCatalog';

const MATERIAL_SYMBOL_RE = /^[a-z0-9_]+$/;

export function isMaterialSymbolName(value: string | null | undefined): boolean {
  if (!value) return false;
  return MATERIAL_SYMBOL_RE.test(value.trim());
}

export function isEmojiIcon(value: string | null | undefined): boolean {
  if (!value || !value.trim()) return false;
  const v = value.trim();
  if (getLucideIconById(v)) return false;
  if (isMaterialSymbolName(v)) return false;
  return true;
}

export function extractLastGrapheme(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const segments = Array.from(segmenter.segment(trimmed), (part) => part.segment);
    return segments[segments.length - 1] ?? '';
  }
  const chars = Array.from(trimmed);
  return chars[chars.length - 1] ?? '';
}

function sizeClassToPx(sizeClass: string): number {
  const match = sizeClass.match(/text-\[(\d+)px\]/);
  if (match) return Number(match[1]);
  return 18;
}

export function CategoryIcon({
  icon,
  fallback = 'circle-dot',
  sizeClass = 'text-[18px]',
  className = '',
}: {
  icon: string | null | undefined;
  fallback?: string;
  sizeClass?: string;
  className?: string;
}) {
  const value = icon && icon.trim() ? icon.trim() : fallback;
  const lucideItem = getLucideIconById(value);

  if (lucideItem) {
    const IconComp = lucideItem.component;
    const px = sizeClassToPx(sizeClass);
    return (
      <IconComp
        size={px}
        strokeWidth={1.9}
        aria-hidden="true"
        className={`shrink-0 ${className}`.trim()}
      />
    );
  }

  if (isMaterialSymbolName(value)) {
    return (
      <span
        className={`material-symbols-outlined ${sizeClass} ${className}`.trim()}
        aria-hidden="true"
      >
        {value}
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center leading-none select-none ${sizeClass} ${className}`.trim()}
      style={{
        fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
      }}
    >
      {value}
    </span>
  );
}
