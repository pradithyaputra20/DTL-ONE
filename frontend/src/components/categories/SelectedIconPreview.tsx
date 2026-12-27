'use client';

import { CategoryIcon, isEmojiIcon, isMaterialSymbolName } from '@/components/ui/CategoryIcon';
import { getLucideIconById } from '@/lib/categories/iconCatalog';

export function SelectedIconPreview({
  icon,
  color = '#1B1E17',
}: {
  icon: string;
  color?: string;
}) {
  const catalogItem = getLucideIconById(icon);
  const label = catalogItem
    ? catalogItem.label
    : isEmojiIcon(icon)
      ? 'Custom emoticon'
      : isMaterialSymbolName(icon)
        ? icon.replaceAll('_', ' ')
        : 'No icon selected';

  const subtitle = catalogItem
    ? `${catalogItem.category} (${catalogItem.id})`
    : icon || 'Pick from grid or emoji keyboard';

  return (
    <div className="flex items-center gap-3 min-w-0">
      <div
        className="w-10 h-10 rounded-[10px] flex items-center justify-center text-white border border-outline shrink-0"
        style={{ backgroundColor: color || '#1B1E17' }}
      >
        <CategoryIcon icon={icon} sizeClass="text-[20px]" />
      </div>
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-on-surface truncate">{label}</p>
        <p className="text-[11px] text-on-surface-variant truncate">{subtitle}</p>
      </div>
    </div>
  );
}
