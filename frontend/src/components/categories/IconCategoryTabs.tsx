'use client';

import { ICON_CATEGORIES, type IconCategory } from '@/lib/categories/iconCatalog';

export function IconCategoryTabs({
  activeCategory,
  onSelect,
}: {
  activeCategory: IconCategory;
  onSelect: (category: IconCategory) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Icon categories"
      className="flex flex-wrap gap-1.5"
    >
      {ICON_CATEGORIES.map((category) => {
        const active = activeCategory === category;
        return (
          <button
            key={category}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(category)}
            className={`px-2.5 py-1.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors duration-150 ${
              active
                ? 'bg-secondary text-on-secondary'
                : 'bg-surface-container border border-outline text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
            }`}
          >
            {category}
          </button>
        );
      })}
    </div>
  );
}
