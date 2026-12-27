'use client';

import { Search, X } from 'lucide-react';

export function IconSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="relative flex items-center">
      <Search
        size={16}
        aria-hidden="true"
        className="absolute left-3 text-on-surface-variant pointer-events-none"
      />
      <input
        id="icon-search-input"
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search icons, e.g. coffee or car"
        aria-label="Search icons"
        className="w-full h-10 pl-9 pr-9 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface placeholder:text-on-surface-variant"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear icon search"
          className="absolute right-2 w-7 h-7 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
