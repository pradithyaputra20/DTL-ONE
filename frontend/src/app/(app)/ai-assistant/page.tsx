import type { Metadata } from 'next';
import { AiAssistantView } from '@/features/ai-assistant/AiAssistantView';

export const metadata: Metadata = {
  title: 'AI Assistant',
};

export default function AiAssistantPage() {
  return <AiAssistantView />;
}
