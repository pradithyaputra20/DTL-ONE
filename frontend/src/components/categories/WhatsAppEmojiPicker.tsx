'use client';

import dynamic from 'next/dynamic';
import { EmojiStyle, Theme, type EmojiClickData } from 'emoji-picker-react';
import { useAppContext } from '@/components/layout/AppContext';

const EmojiPicker = dynamic(() => import('emoji-picker-react'), {
  ssr: false,
  loading: () => (
    <div className="h-[360px] w-full flex flex-col gap-3 p-3" role="status" aria-label="Loading emoji picker">
      <div className="dtl-skeleton h-10 w-full rounded-[10px]" />
      <div className="dtl-skeleton h-8 w-full rounded-[8px]" />
      <div className="dtl-skeleton flex-1 w-full rounded-[12px]" />
    </div>
  ),
});

export function WhatsAppEmojiPicker({
  onSelectEmoji,
  height = 370,
}: {
  onSelectEmoji: (emoji: string) => void;
  height?: number;
}) {
  const { theme } = useAppContext();

  const handleEmojiClick = (data: EmojiClickData) => {
    if (data?.emoji) {
      onSelectEmoji(data.emoji);
    }
  };

  return (
    <div className="w-full overflow-hidden rounded-[12px] border border-outline bg-surface">
      <EmojiPicker
        onEmojiClick={handleEmojiClick}
        theme={theme === 'dark' ? Theme.DARK : Theme.LIGHT}
        emojiStyle={EmojiStyle.NATIVE}
        lazyLoadEmojis={true}
        searchPlaceHolder="Search emoji..."
        previewConfig={{ showPreview: false }}
        skinTonesDisabled={false}
        autoFocusSearch={false}
        width="100%"
        height={height}
      />
    </div>
  );
}
