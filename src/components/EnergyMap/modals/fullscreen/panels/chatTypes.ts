import type {
  AiFoodEntry,
  FoodParserPayload,
} from '../../../../../types/ai.ts';

export interface ChatAttachment {
  id: string;
  file: File;
  /** An object URL; revoke it when the attachment goes away. */
  previewUrl: string;
  name: string;
}

export interface ChatAttachmentError {
  id: string;
  name: string;
  message: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachments: ChatAttachment[];
  status: 'sending' | 'sent' | 'queued' | 'error';
  error: string | null;
  foodParser: FoodParserPayload | null;
  /** Replies only. */
  replyToUserMessageId?: string | null;
  createdAt: number;
}

export type ChatRequestStage =
  'extraction' | 'retrieval' | 'verification' | 'presentation' | 'processing';

export interface ActiveChatRequest {
  userMessageId: string | null;
  /** Set when a reply is being regenerated. */
  assistantPlaceholderId: string | null;
  requestId: string;
  startedAtMs: number;
  currentStage: ChatRequestStage;
}

/** Entry keys (`buildLookupContextEntryKey`) that are open, logged, … */
export type EntryKeyFlags = Record<string, boolean>;

/** What an entry card can do; the chat panel passes these straight through. */
export interface AiEntryActions {
  toggleAiEntryExpansion: (entry: AiFoodEntry, entryKey: string) => void;
  handleLogAiEntry: (
    entry: AiFoodEntry,
    entryKey: string,
    options?: { closeModal?: boolean; index?: number }
  ) => void;
  handleSaveAiFavourite: (
    entry: AiFoodEntry,
    entryKey: string,
    index?: number
  ) => void;
  getFoodSearchSourceLabel: (source: string) => string;
}
