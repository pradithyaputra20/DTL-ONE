'use client';

import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { IconCategoryTabs } from '@/components/categories/IconCategoryTabs';
import { IconGrid } from '@/components/categories/IconGrid';
import { IconSearch } from '@/components/categories/IconSearch';
import { SelectedIconPreview } from '@/components/categories/SelectedIconPreview';
import { WhatsAppEmojiPicker } from '@/components/categories/WhatsAppEmojiPicker';
import { filterIconCatalog, type IconCategory } from '@/lib/categories/iconCatalog';

export function IconPickerModal({
  open,
  selectedIcon,
  color = '#1B1E17',
  title = 'Choose an emoji or icon',
  onConfirm,
  onClose,
}: {
  open: boolean;
  selectedIcon: string;
  color?: string;
  title?: string;
  onConfirm: (icon: string) => void;
  onClose: () => void;
}) {
  const [stagedIcon, setStagedIcon] = useState(selectedIcon);
  const [mode, setMode] = useState<'emoji' | 'icons'>('emoji');
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<IconCategory>('All');

  useEffect(() => {
    if (!open) return;
    setStagedIcon(selectedIcon);
    setMode('emoji');
    setSearch('');
    setActiveCategory('All');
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
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundColor: 'var(--dtl-scrim)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="dtl-modal-enter dtl-glass w-full max-w-xl max-h-[90dvh] text-on-surface border border-outline rounded-2xl flex flex-col overflow-hidden"
        style={{ boxShadow: 'var(--dtl-shadow-overlay)' }}
      >
        <div className="px-5 py-3.5 border-b border-outline flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-[16px] sm:text-[17px] font-semibold text-on-surface">{title}</h2>
            <p className="text-[12px] text-on-surface-variant">
              Search full Unicode emojis or switch to vector icons.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close emoji picker"
            className="w-8 h-8 rounded-full bg-surface-container border border-outline text-on-surface flex items-center justify-center hover:bg-surface-container-high transition-colors shrink-0"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 pt-3 pb-2.5 border-b border-outline shrink-0 flex items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-full bg-surface-container-high border border-outline" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'emoji'}
              onClick={() => setMode('emoji')}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-colors ${
                mode === 'emoji'
                  ? 'bg-secondary text-on-secondary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Emoji Picker
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'icons'}
              onClick={() => setMode('icons')}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold transition-colors ${
                mode === 'icons'
                  ? 'bg-secondary text-on-secondary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Vector Icons
            </button>
          </div>
          <span className="text-[11px] text-on-surface-variant hidden sm:inline">
            Click an item, then press Confirm
          </span>
        </div>

        {mode === 'emoji' ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
            <WhatsAppEmojiPicker
              onSelectEmoji={(emoji) => setStagedIcon(emoji)}
              height={370}
            />
          </div>
        ) : (
          <>
            <div className="px-5 pt-3 pb-3 border-b border-outline space-y-3 shrink-0">
              <IconSearch value={search} onChange={setSearch} />
              <IconCategoryTabs
                activeCategory={activeCategory}
                onSelect={setActiveCategory}
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 max-h-[340px]">
              <IconGrid
                items={filteredItems}
                selectedId={stagedIcon}
                onSelect={(id) => setStagedIcon(id)}
                onResetSearch={() => {
                  setSearch('');
                  setActiveCategory('All');
                }}
              />
            </div>
          </>
        )}

        <div className="px-5 py-3 border-t border-outline bg-surface-container flex flex-wrap items-center justify-between gap-3 shrink-0">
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
