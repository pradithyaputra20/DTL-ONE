'use client';

import { useState } from 'react';
import { IconPickerModal } from '@/components/categories/IconPickerModal';
import { SelectedIconPreview } from '@/components/categories/SelectedIconPreview';

export function IconPicker({
  value,
  color = '#1B1E17',
  label = 'Category Icon',
  modalTitle = 'Choose an emoji or icon',
  onChange,
}: {
  value: string;
  color?: string;
  label?: string;
  modalTitle?: string;
  onChange: (nextIcon: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      {label ? (
        <span className="block text-[12px] font-semibold text-on-surface mb-1.5">
          {label}
        </span>
      ) : null}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full p-2.5 rounded-[12px] border border-outline-strong bg-surface-container hover:bg-surface-container-high transition-colors flex items-center justify-between gap-3 text-left"
      >
        <SelectedIconPreview icon={value} color={color} />
        <span className="px-3 py-1.5 rounded-[8px] bg-surface border border-outline text-[12px] font-semibold text-on-surface shrink-0">
          Choose emoji
        </span>
      </button>

      <IconPickerModal
        open={open}
        selectedIcon={value}
        color={color}
        title={modalTitle}
        onConfirm={onChange}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}
