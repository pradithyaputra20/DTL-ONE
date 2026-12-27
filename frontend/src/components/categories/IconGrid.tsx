'use client';

import { Check, SearchX } from 'lucide-react';
import type { IconCatalogItem } from '@/lib/categories/iconCatalog';

export function IconGrid({
  items,
  selectedId,
  onSelect,
  onResetSearch,
}: {
  items: IconCatalogItem[];
  selectedId: string;
  onSelect: (id: string) => void;
  onResetSearch: () => void;
}) {
  if (items.length === 0) {
    return (
      <div className="py-10 px-4 text-center flex flex-col items-center gap-2.5 rounded-[12px] bg-surface-container border border-outline">
        <SearchX size={24} className="text-on-surface-variant" aria-hidden="true" />
        <p className="text-[14px] font-semibold text-on-surface">No icons match your search</p>
        <p className="text-[12px] text-on-surface-variant">
          Try a broader keyword such as food, bank, home, or car.
        </p>
        <button
          type="button"
          onClick={onResetSearch}
          className="mt-1 px-3 py-1.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] font-semibold text-on-surface hover:bg-surface-container-high transition-colors"
        >
          Reset filter
        </button>
      </div>
    );
  }

  return (
    <div
      className="grid grid-cols-3 sm:grid-cols-5 gap-2.5"
      role="listbox"
      aria-label="Available category icons"
    >
      {items.map((item) => {
        const IconComp = item.component;
        const selected = selectedId === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={selected}
            title={`${item.label} (${item.category})`}
            onClick={() => onSelect(item.id)}
            className={`relative min-h-[72px] p-2.5 rounded-[12px] border flex flex-col items-center justify-center gap-1.5 transition-all duration-150 ${
              selected
                ? 'bg-primary text-on-primary border-secondary ring-2 ring-secondary/35'
                : 'bg-surface-container border-outline text-on-surface hover:bg-surface-container-high hover:border-outline-strong active:scale-[0.98]'
            }`}
          >
            {selected ? (
              <span
                className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-secondary text-on-secondary flex items-center justify-center"
                aria-hidden="true"
              >
                <Check size={10} strokeWidth={3} />
              </span>
            ) : null}
            <IconComp size={21} strokeWidth={1.9} aria-hidden="true" />
            <span className="text-[11px] font-medium leading-tight text-center line-clamp-1 max-w-full">
              {item.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
