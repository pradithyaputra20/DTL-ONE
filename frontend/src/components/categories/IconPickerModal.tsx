'use client';

import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { IconCategoryTabs } from '@/components/categories/IconCategoryTabs';
import { IconGrid } from '@/components/categories/IconGrid';
import { IconSearch } from '@/components/categories/IconSearch';
import { SelectedIconPreview } from '@/components/categories/SelectedIconPreview';
import { extractLastGrapheme, isEmojiIcon } from '@/components/ui/CategoryIcon';
import { filterIconCatalog, type IconCategory } from '@/lib/categories/iconCatalog';

export function IconPickerModal({
  open,
  selectedIcon,
  color = '#1B1E17',
  onConfirm,
  onClose,
}: {
  open: boolean;
  selectedIcon: string;
  color?: string;
  onConfirm: (icon: string) => void;
  onClose: () => void;
}) {
  const [stagedIcon, setStagedIcon] = useState(selectedIcon);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<IconCategory>('All');
  const [emojiInput, setEmojiInput] = useState('');

  useEffect(() => {
    if (!open) return;
    setStagedIcon(selectedIcon);
    setSearch('');
    setActiveCategory('All');
    setEmojiInput(isEmojiIcon(selectedIcon) ? selectedIcon : '');
  }, [open, selectedIcon]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const filteredItems = useMemo(
    () => filterIconCatalog(search, activeCategory),
    [search, activeCategory]
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--dtl-scrim)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose an icon"
        className="dtl-modal-enter w-full max-w-xl max-h-[85vh] bg-surface text-on-surface border border-outline rounded-2xl flex flex-col overflow-hidden"
        style={{ boxShadow: 'var(--dtl-shadow-overlay)' }}
      >
        <div className="px-5 py-4 border-b border-outline flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-[17px] font-semibold text-on-surface">Choose an icon</h2>
            <p className="text-[12px] text-on-surface-variant">
              Pick a vector icon or type a device emoticon.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close icon picker"
            className="w-8 h-8 rounded-full bg-surface-container border border-outline text-on-surface flex items-center justify-center hover:bg-surface-container-high transition-colors shrink-0"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 pt-4 pb-3 border-b border-outline space-y-3 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-8">
              <IconSearch value={search} onChange={setSearch} />
            </div>
            <div className="sm:col-span-4">
              <input
                type="text"
                value={emojiInput}
                onChange={(e) => {
                  const g = extractLastGrapheme(e.target.value);
                  setEmojiInput(g);
                  if (g) setStagedIcon(g);
                }}
                placeholder="Or emoji (Win + .)"
                aria-label="Custom device emoticon"
                className="w-full h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface placeholder:text-on-surface-variant"
              />
            </div>
          </div>

          <IconCategoryTabs
            activeCategory={activeCategory}
            onSelect={setActiveCategory}
          />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          <IconGrid
            items={filteredItems}
            selectedId={stagedIcon}
            onSelect={(id) => {
              setStagedIcon(id);
              setEmojiInput('');
            }}
            onResetSearch={() => {
              setSearch('');
              setActiveCategory('All');
            }}
          />
        </div>

        <div className="px-5 py-3.5 border-t border-outline bg-surface-container flex flex-wrap items-center justify-between gap-3 shrink-0">
          <SelectedIconPreview icon={stagedIcon} color={color} />
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] font-semibold text-on-surface hover:bg-surface-container-high transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirm(stagedIcon || 'circle-dot');
                onClose();
              }}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 transition-all"
            >
              Confirm
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
