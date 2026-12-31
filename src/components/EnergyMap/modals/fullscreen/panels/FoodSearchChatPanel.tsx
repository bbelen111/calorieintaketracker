import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CloudOff,
  Search,
  Camera,
  MessageSquareReply,
  Plus,
  Copy,
  Pencil,
  ImagePlus,
  RotateCcw,
  AlertCircle,
  Square,
  Paperclip,
  SendHorizontal,
  X,
} from 'lucide-react';
import { AiChatIcon } from '../../../../../constants/appearance/appIcons.ts';
import { useReducedMotionPreference } from '../../../../../hooks/useMotionMode.ts';
import { isCameraCaptureSupported } from '../../../../../services/cameraCapture.ts';
import { buildLookupContextEntryKey } from '../../../../../services/foodLookupContext.ts';
import { FoodSearchCameraViewfinder } from './FoodSearchCameraViewfinder.tsx';
import { FoodSearchEntryCard } from './FoodSearchEntryCard.tsx';
import { ModalShell } from '../../../common/ModalShell.tsx';
import {
  GLASS_ACCENT_STYLE,
  GLASS_SURFACE_CLASS,
} from '../../../common/glassStyles.ts';
import type { ClipboardEvent, KeyboardEvent, RefObject } from 'react';
import type { LucideIcon } from 'lucide-react';
import type {
  AiFoodEntry,
  FoodLookupContext,
} from '../../../../../types/ai.ts';
import type {
  ActiveChatRequest,
  AiEntryActions,
  ChatAttachment,
  ChatAttachmentError,
  ChatMessage,
  EntryKeyFlags,
} from './chatTypes.ts';

interface QuickStartItem {
  icon: LucideIcon;
  label: string;
  prompt?: string;
  opensCamera?: boolean;
}

interface FoodSearchChatPanelProps extends AiEntryActions {
  isOnline: boolean;
  chatMessages: ChatMessage[];
  chatAttachments: ChatAttachment[];
  chatError: string | null;
  chatAttachmentErrors: ChatAttachmentError[];
  removeAttachmentError?: (errorId: string) => void;
  isSendingChat: boolean;
  chatStatusNowMs: number;
  activeChatRequest: ActiveChatRequest | null;
  chatScrollRef: RefObject<HTMLDivElement>;
  fileInputRef: RefObject<HTMLInputElement>;
  cameraInputRef: RefObject<HTMLInputElement>;
  chatTextareaRef: RefObject<HTMLTextAreaElement>;
  chatPlaceholder: string;
  chatInput: string;
  setChatInput: (text: string) => void;
  answerClarification: (message: ChatMessage) => void;
  expandedAiEntryKeys: EntryKeyFlags;
  aiEntryLookupByKey: FoodLookupContext;
  loggedAiEntryKeys: EntryKeyFlags;
  favouritedAiEntryKeys: EntryKeyFlags;
  handleLogAllAiEntries: (
    messageId: string,
    entries: AiFoodEntry[],
    closeModal?: boolean
  ) => void;
  copyChatText: (text: string) => void;
  handleEditUserMessage: (message: ChatMessage) => void;
  handleReuseUserAttachments: (message: ChatMessage) => void;
  retryUserMessage: (
    message: ChatMessage,
    options?: { asDraft?: boolean }
  ) => void;
  regenerateAssistantReply: (message: ChatMessage) => void;
  removeAttachment: (attachmentId: string) => void;
  stopChatRequest: () => void;
  handleChatInputKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  handleChatInputPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  sendChat: () => void;
  handleAddAttachmentFiles: (files: FileList | File[] | null) => void;
  isCameraOpen: boolean;
  onCameraOpenChange: (isOpen: boolean) => void;
  maxImageCount: number;
}

const CHAT_STAGE_LABELS = {
  extraction: 'Analyzing meal input',
  retrieval: 'Searching nutrition sources',
  verification: 'Finalizing nutrition data',
  presentation: 'Finalizing response',
  processing: 'Preparing finalized entries',
};

const CHAT_STAGE_MESSAGES = {
  extraction: 'Chopping up your request into food entries...',
  retrieval: 'Scouring nutrition sources for the best matches...',
  verification: 'Cross-checking portions, calories, and macros...',
  presentation: 'Plating your final response...',
  processing: 'Synthesizing your response...',
};

const CHAT_STAGE_MESSAGE_VARIANTS = {
  extraction: [
    'Chopping up your request into food entries...',
    'Identifying ingredients and portions...',
  ],
  retrieval: [
    'Scouring nutrition sources for the best matches...',
    'Comparing database candidates...',
  ],
  verification: [
    'Cross-checking portions, calories, and macros...',
    'Locking each card to finalized source data...',
  ],
  presentation: [
    'Plating your final response...',
    'Formatting finalized food entries for review...',
  ],
  processing: [
    'Synthesizing your response...',
    'Holding cards until final data is ready...',
    'Finalizing the best result for each entry...',
  ],
};

const MESSAGE_CYCLE_MS = 2600;

// Shimmering skeleton primitives used while a reply is still being generated.
const SkeletonLine = ({
  width = '100%',
  className = '',
}: {
  width?: string;
  className?: string;
}) => (
  <div
    className={`h-3 rounded-full bg-surface-highlight animate-pulse ${className}`}
    style={{ width }}
  />
);

const SkeletonEntryCard = () => (
  <div className="rounded-2xl border border-border/60 bg-surface px-3.5 py-3.5 space-y-3">
    <div className="flex items-center justify-between">
      <SkeletonLine width="55%" />
      <SkeletonLine width="14%" className="h-4 rounded-full" />
    </div>
    <div className="h-10 rounded-xl bg-surface-highlight/70 animate-pulse" />
    <div className="flex gap-1.5">
      <SkeletonLine width="100%" className="h-8 rounded-xl flex-1" />
    </div>
  </div>
);

// Quick-start tiles for the empty state. Text tiles prefill sample prompts;
// the image tile opens the inline camera directly.
const QUICK_START_ITEMS: QuickStartItem[] = [
  {
    icon: Search,
    label: 'Parse a food text',
    prompt: '3 egg omelette',
  },
  {
    icon: Camera,
    label: 'Parse text + image',
    opensCamera: true,
  },
  {
    icon: MessageSquareReply,
    label: 'Ask with assumptions',
    prompt: '2 slices pepperoni pizza, large slice size',
  },
  {
    icon: Plus,
    label: 'Multi-item parse',
    prompt: 'Chicken sandwich and medium fries',
  },
];

export const FoodSearchChatPanel = ({
  isOnline,
  chatMessages,
  chatAttachments,
  chatError,
  chatAttachmentErrors,
  removeAttachmentError,
  isSendingChat,
  chatStatusNowMs,
  activeChatRequest,
  chatScrollRef,
  fileInputRef,
  cameraInputRef,
  chatTextareaRef,
  chatPlaceholder,
  chatInput,
  setChatInput,
  answerClarification,
  expandedAiEntryKeys,
  aiEntryLookupByKey,
  getFoodSearchSourceLabel,
  toggleAiEntryExpansion,
  loggedAiEntryKeys,
  favouritedAiEntryKeys,
  handleLogAiEntry,
  handleSaveAiFavourite,
  handleLogAllAiEntries,
  copyChatText,
  handleEditUserMessage,
  handleReuseUserAttachments,
  retryUserMessage,
  regenerateAssistantReply,
  removeAttachment,
  stopChatRequest,
  handleChatInputKeyDown,
  handleChatInputPaste,
  sendChat,
  handleAddAttachmentFiles,
  isCameraOpen,
  onCameraOpenChange,
  maxImageCount,
}: FoodSearchChatPanelProps) => {
  const [expandedTraceKeys, setExpandedTraceKeys] = useState<EntryKeyFlags>({});
  const [expandedTechnicalTraceKeys, setExpandedTechnicalTraceKeys] =
    useState<EntryKeyFlags>({});
  const [previewAttachment, setPreviewAttachment] =
    useState<ChatAttachment | null>(null);

  const reduceMotion = useReducedMotionPreference();
  const cameraButtonRef = useRef<HTMLButtonElement>(null);
  // Each opening mounts a fresh viewfinder, even while the last one is still
  // collapsing.
  const [cameraSession, setCameraSession] = useState(0);
  const hasDraftAttachments = chatAttachments.length > 0;
  // The composer stays squared off until the viewfinder and attachment tray
  // have finished collapsing (a tall `rounded-full` box would balloon into a
  // capsule on the way out).
  const [isViewfinderMounted, setIsViewfinderMounted] = useState(false);
  const [isAttachmentTrayMounted, setIsAttachmentTrayMounted] = useState(false);
  if (isCameraOpen && !isViewfinderMounted) {
    setIsViewfinderMounted(true);
  }
  if (hasDraftAttachments && !isAttachmentTrayMounted) {
    setIsAttachmentTrayMounted(true);
  }
  const isComposerExpanded =
    isCameraOpen ||
    hasDraftAttachments ||
    (!reduceMotion && (isViewfinderMounted || isAttachmentTrayMounted));

  const closeCamera = useCallback(
    () => onCameraOpenChange(false),
    [onCameraOpenChange]
  );

  const openAttachmentPreview = useCallback(
    (attachment: ChatAttachment | null | undefined) => {
      if (!attachment?.previewUrl) return;
      closeCamera();
      setPreviewAttachment(attachment);
    },
    [closeCamera]
  );

  const dismissCamera = useCallback(() => {
    closeCamera();
    cameraButtonRef.current?.focus({ preventScroll: true });
  }, [closeCamera]);

  const openSystemCamera = () => {
    closeCamera();
    cameraInputRef.current?.click();
  };

  const isCameraDisabled =
    isSendingChat || chatAttachments.length >= maxImageCount;

  const openCamera = () => {
    if (isCameraDisabled || isCameraOpen) return;
    if (!isCameraCaptureSupported()) {
      openSystemCamera();
      return;
    }
    // The keyboard and the viewfinder never share the screen.
    chatTextareaRef.current?.blur();
    setCameraSession((session) => session + 1);
    onCameraOpenChange(true);
  };

  const toggleCamera = () => {
    if (isCameraOpen) {
      closeCamera();
      return;
    }
    openCamera();
  };

  const handleCameraCapture = (photo: File) => {
    handleAddAttachmentFiles([photo]);
    dismissCamera();
  };

  const currentStage = activeChatRequest?.currentStage || 'processing';
  const activeStatusLabel =
    CHAT_STAGE_LABELS[currentStage] || CHAT_STAGE_LABELS.processing;
  const statusVariants =
    CHAT_STAGE_MESSAGE_VARIANTS[currentStage] ||
    CHAT_STAGE_MESSAGE_VARIANTS.processing;
  const fallbackStatusMessage =
    CHAT_STAGE_MESSAGES[currentStage] || CHAT_STAGE_MESSAGES.processing;
  const startedAtMs = Number(activeChatRequest?.startedAtMs) || chatStatusNowMs;
  const elapsedMs = Math.max(0, chatStatusNowMs - startedAtMs);
  const statusVariantIndex =
    statusVariants.length > 1
      ? Math.floor(elapsedMs / MESSAGE_CYCLE_MS) % statusVariants.length
      : 0;
  const activeStatusMessage =
    statusVariants[statusVariantIndex] || fallbackStatusMessage;
  const activeStatusMessageKey = `${currentStage}-${statusVariantIndex}`;

  const toggleTraceExpansion = (entryKey: string) => {
    setExpandedTraceKeys((previous) => ({
      ...previous,
      [entryKey]: !previous[entryKey],
    }));
  };

  const toggleTechnicalTraceExpansion = (entryKey: string) => {
    setExpandedTechnicalTraceKeys((previous) => ({
      ...previous,
      [entryKey]: !previous[entryKey],
    }));
  };

  // The composer floats over the message list (so the glass has something to
  // blur), so the list pads itself by the footer's live height and the inline
  // camera viewfinder bounds itself to the remaining chat area. Written
  // straight to the element to avoid a re-render per resize.
  const messageAreaRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const composerRowRef = useRef<HTMLDivElement>(null);
  const attachmentsTrayRef = useRef<HTMLDivElement>(null);
  const footerBannersRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const area = messageAreaRef.current;
    const footer = footerRef.current;
    const composerRow = composerRowRef.current;
    const attachmentsTray = attachmentsTrayRef.current;
    const banners = footerBannersRef.current;
    if (!area || !footer) return undefined;

    const publishLayoutMetrics = () => {
      if (footer.offsetHeight > 0) {
        area.style.setProperty(
          '--chat-footer-height',
          `${footer.offsetHeight}px`
        );
      }
      if (area.clientHeight > 0) {
        area.style.setProperty('--chat-area-height', `${area.clientHeight}px`);
      }
      if (composerRow && composerRow.offsetHeight > 0) {
        area.style.setProperty(
          '--chat-composer-row-height',
          `${composerRow.offsetHeight}px`
        );
      }
      if (attachmentsTray) {
        area.style.setProperty(
          '--chat-attachments-height',
          `${attachmentsTray.offsetHeight}px`
        );
      }
      if (banners) {
        area.style.setProperty(
          '--chat-banners-height',
          `${banners.offsetHeight}px`
        );
      }
    };

    publishLayoutMetrics();
    if (typeof ResizeObserver === 'undefined') return undefined;

    const observer = new ResizeObserver(publishLayoutMetrics);
    observer.observe(footer);
    observer.observe(area);
    if (composerRow) observer.observe(composerRow);
    if (attachmentsTray) observer.observe(attachmentsTray);
    if (banners) observer.observe(banners);
    return () => observer.disconnect();
  }, []);

  const isSendDisabled =
    !isSendingChat && !chatInput.trim() && chatAttachments.length === 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col mt-2">
      {!isOnline && (
        <div className="mx-4 mt-3 flex items-center gap-2 px-3 py-2 bg-accent-amber/10 border border-accent-amber/30 rounded-xl shrink-0">
          <CloudOff size={14} className="text-accent-amber shrink-0" />
          <p className="text-accent-amber text-xs">
            You&apos;re offline. AI chat requires an internet connection.
          </p>
        </div>
      )}

      <div
        ref={messageAreaRef}
        className="relative flex-1 min-h-0 flex flex-col"
      >
        <div
          ref={chatScrollRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden touch-action-pan-y px-4 pt-3 space-y-5"
          style={{
            paddingBottom:
              'calc(var(--chat-footer-height, 78px) + var(--spacing) * 2)',
          }}
        >
          {chatMessages.length === 0 ? (
            <div className="min-h-full flex flex-col items-center justify-center gap-6 px-2 py-6">
              <div className="flex flex-col items-center gap-3 text-center">
                <div className="w-14 h-14 rounded-[20px] bg-linear-to-br from-accent-blue to-accent-blue/70 shadow-[0_4px_14px_-2px_rgba(59,130,246,0.45)] flex items-center justify-center">
                  <AiChatIcon
                    size={24}
                    className="text-white"
                    strokeWidth={2}
                  />
                </div>
                <div>
                  <p className="text-foreground font-semibold text-[17px] tracking-[-0.01em]">
                    Food Log Parser
                  </p>
                  <p className="text-muted text-[13px] max-w-[260px] leading-relaxed mt-1">
                    Describe what you ate, attach meal images if helpful, and
                    review the finalized entries before logging them.
                  </p>
                </div>
              </div>

              <div className="w-full grid grid-cols-2 gap-2.5">
                {QUICK_START_ITEMS.map(
                  ({ icon: Icon, label, prompt, opensCamera }) => (
                    <button
                      key={label}
                      type="button"
                      disabled={opensCamera && isCameraDisabled}
                      onClick={() => {
                        if (opensCamera) {
                          openCamera();
                          return;
                        }
                        closeCamera();
                        setChatInput(prompt ?? '');
                      }}
                      className="flex flex-col items-start gap-2.5 px-3.5 py-3.5 bg-surface-highlight border border-border/70 rounded-2xl text-left transition-all pressable-inline focus-ring md:hover:border-accent-blue/40 md:hover:bg-accent-blue/5 md:hover:-translate-y-0.5 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <div className="w-8 h-8 rounded-full bg-accent-blue/12 flex items-center justify-center shrink-0">
                        <Icon size={15} className="text-accent-blue" />
                      </div>
                      <span className="text-[12.5px] font-medium text-foreground leading-tight">
                        {label}
                      </span>
                    </button>
                  )
                )}
              </div>

              <p className="text-muted text-[11px] text-center max-w-[260px] leading-relaxed">
                AI estimates are only as good as the detail you provide. Attach
                meal photos, mention portions, and check finalized fallback
                chips before logging.
              </p>
            </div>
          ) : (
            <>
              {chatMessages.map((message) => {
                const isUser = message.role === 'user';
                const hasAttachments =
                  Array.isArray(message.attachments) &&
                  message.attachments.length > 0;

                return (
                  <motion.div
                    key={message.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className={`flex flex-col gap-1.5 ${isUser ? 'items-end' : 'items-stretch'}`}
                  >
                    {isUser ? (
                      // User message: refined bubble, right-aligned.
                      // Sending state dims media and text together instead of
                      // showing a spinner. Queued/error states sit below.
                      <div className="w-full flex flex-col items-end gap-1.5">
                        {hasAttachments && (
                          <div
                            className={`transition-opacity ${
                              message.status === 'sending'
                                ? 'opacity-70'
                                : 'opacity-100'
                            } ${
                              message.attachments.length === 1
                                ? 'w-[min(248px,75%)]'
                                : message.attachments.length === 3
                                  ? 'w-[min(304px,85%)]'
                                  : 'w-[min(292px,85%)]'
                            }`}
                          >
                            {message.attachments.length === 1 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  openAttachmentPreview(message.attachments[0])
                                }
                                className={`block w-full overflow-hidden border border-border/70 bg-surface shadow-xs focus-ring pressable-card ${
                                  message.text
                                    ? 'rounded-[20px]'
                                    : 'rounded-[20px] rounded-br-lg'
                                }`}
                                aria-label={`View ${message.attachments[0].name || 'attached meal photo'}`}
                              >
                                <img
                                  src={message.attachments[0].previewUrl}
                                  alt={
                                    message.attachments[0].name ||
                                    'Attached meal'
                                  }
                                  className="block w-full min-h-[156px] max-h-[310px] object-cover"
                                />
                              </button>
                            ) : message.attachments.length === 3 ? (
                              <div
                                className={`grid grid-cols-5 grid-rows-2 gap-1 h-[228px] overflow-hidden border border-border/70 bg-border/30 shadow-xs ${
                                  message.text
                                    ? 'rounded-[20px]'
                                    : 'rounded-[20px] rounded-br-lg'
                                }`}
                              >
                                {message.attachments.map(
                                  (attachment, index) => (
                                    <button
                                      key={attachment.id}
                                      type="button"
                                      onClick={() =>
                                        openAttachmentPreview(attachment)
                                      }
                                      className={`relative block w-full h-full overflow-hidden bg-surface focus-ring ${
                                        index === 0
                                          ? 'col-span-3 row-span-2'
                                          : 'col-span-2'
                                      }`}
                                      aria-label={`View ${attachment.name || `attached meal photo ${index + 1}`}`}
                                    >
                                      <img
                                        src={attachment.previewUrl}
                                        alt={attachment.name || 'Attached meal'}
                                        className="block w-full h-full object-cover"
                                      />
                                    </button>
                                  )
                                )}
                              </div>
                            ) : (
                              <div
                                className={`grid grid-cols-2 gap-1 overflow-hidden border border-border/70 bg-border/30 shadow-xs ${
                                  message.text
                                    ? 'rounded-[20px]'
                                    : 'rounded-[20px] rounded-br-lg'
                                }`}
                              >
                                {message.attachments.map(
                                  (attachment, index) => (
                                    <button
                                      key={attachment.id}
                                      type="button"
                                      onClick={() =>
                                        openAttachmentPreview(attachment)
                                      }
                                      className={`relative block w-full overflow-hidden bg-surface focus-ring ${
                                        message.attachments.length === 2
                                          ? 'aspect-[4/5]'
                                          : 'aspect-square'
                                      }`}
                                      aria-label={`View ${attachment.name || `attached meal photo ${index + 1}`}`}
                                    >
                                      <img
                                        src={attachment.previewUrl}
                                        alt={attachment.name || 'Attached meal'}
                                        className="block w-full h-full object-cover"
                                      />
                                    </button>
                                  )
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {message.text && (
                          <div
                            className={`max-w-[85%] px-4 py-2.5 rounded-[20px] rounded-br-lg bg-linear-to-br from-accent-blue to-accent-blue/90 text-primary-foreground text-[14.5px] leading-relaxed whitespace-pre-wrap wrap-break-word shadow-[0_2px_8px_-2px_rgba(59,130,246,0.4)] transition-opacity ${
                              message.status === 'sending'
                                ? 'opacity-70'
                                : 'opacity-100'
                            }`}
                          >
                            <p>{message.text}</p>
                          </div>
                        )}

                        {message.status === 'queued' && (
                          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-accent-amber/10 border border-accent-amber/25 text-[11px] text-accent-amber">
                            <CloudOff size={11} />
                            <span>
                              Queued offline — will send on reconnect.
                            </span>
                          </div>
                        )}

                        {message.status === 'error' && (
                          <div className="max-w-[85%] rounded-xl border border-accent-red/30 bg-accent-red/10 px-2.5 py-2 text-[11px] text-accent-red">
                            {message.error || 'Something went wrong.'}
                          </div>
                        )}
                      </div>
                    ) : (
                      // Assistant message: full-width card, not a bubble
                      <div className="w-full rounded-[22px] bg-surface border border-border/70 shadow-[0_1px_4px_rgba(0,0,0,0.05)] overflow-hidden">
                        <div className="flex items-center gap-2 px-4 pt-3.5">
                          <div className="shrink-0 w-6 h-6 rounded-full bg-linear-to-br from-accent-blue to-accent-blue/70 flex items-center justify-center">
                            <AiChatIcon size={11} className="text-white" />
                          </div>
                          <span className="text-[11px] font-semibold text-muted uppercase tracking-wide">
                            Food Log Parser
                          </span>
                        </div>

                        <div className="px-4 pt-2 pb-3.5 text-[14.5px] leading-relaxed text-foreground whitespace-pre-wrap">
                          {message.text && <p>{message.text}</p>}

                          {message.status === 'sending' && !message.text && (
                            <div className="space-y-2 py-0.5">
                              <SkeletonLine width="92%" />
                              <SkeletonLine width="68%" />
                            </div>
                          )}

                          {message.status === 'error' && (
                            <div className="mt-2 rounded-xl border border-accent-red/30 bg-accent-red/10 px-2.5 py-2 text-[11px] text-accent-red">
                              {message.error || 'Something went wrong.'}
                            </div>
                          )}

                          {message.foodParser?.messageType ===
                            'clarification' && (
                            <div className="mt-3 rounded-xl border border-accent-amber/30 bg-accent-amber/10 px-3 py-2.5">
                              <p className="text-[11px] font-semibold text-accent-amber">
                                Clarification needed
                              </p>
                              {message.foodParser.followUpQuestion && (
                                <p className="mt-1 text-[13px] text-foreground leading-relaxed">
                                  {message.foodParser.followUpQuestion}
                                </p>
                              )}
                              <button
                                type="button"
                                onClick={() => answerClarification(message)}
                                className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-accent-amber text-primary-foreground px-3 py-1.5 text-[11px] font-semibold md:hover:brightness-110 press-feedback focus-ring"
                              >
                                <MessageSquareReply size={12} />
                                Answer in composer
                              </button>
                            </div>
                          )}

                          {message.foodParser?.messageType === 'food_entries' &&
                            Array.isArray(message.foodParser.entries) &&
                            message.foodParser.entries.length > 0 && (
                              <div className="mt-3 space-y-2.5">
                                {message.foodParser.entries.map(
                                  (entry, index) => (
                                    <FoodSearchEntryCard
                                      key={buildLookupContextEntryKey(
                                        message.id,
                                        index,
                                        entry?.name
                                      )}
                                      entryKey={buildLookupContextEntryKey(
                                        message.id,
                                        index,
                                        entry?.name
                                      )}
                                      entry={entry}
                                      index={index}
                                      aiEntryLookupByKey={aiEntryLookupByKey}
                                      expandedAiEntryKeys={expandedAiEntryKeys}
                                      expandedTraceKeys={expandedTraceKeys}
                                      expandedTechnicalTraceKeys={
                                        expandedTechnicalTraceKeys
                                      }
                                      loggedAiEntryKeys={loggedAiEntryKeys}
                                      favouritedAiEntryKeys={
                                        favouritedAiEntryKeys
                                      }
                                      toggleAiEntryExpansion={
                                        toggleAiEntryExpansion
                                      }
                                      toggleTraceExpansion={
                                        toggleTraceExpansion
                                      }
                                      toggleTechnicalTraceExpansion={
                                        toggleTechnicalTraceExpansion
                                      }
                                      handleLogAiEntry={handleLogAiEntry}
                                      handleSaveAiFavourite={
                                        handleSaveAiFavourite
                                      }
                                      getFoodSearchSourceLabel={
                                        getFoodSearchSourceLabel
                                      }
                                    />
                                  )
                                )}

                                {message.foodParser.entries.length > 1 && (
                                  <div className="rounded-xl bg-surface-highlight/60 border border-border/60 px-3 py-2.5">
                                    {(() => {
                                      const { entries } = message.foodParser;
                                      const remainingLoggableCount =
                                        entries.reduce(
                                          (count, _entry, entryIndex) => {
                                            const key =
                                              buildLookupContextEntryKey(
                                                message.id,
                                                entryIndex,
                                                _entry?.name
                                              );
                                            return loggedAiEntryKeys[key]
                                              ? count
                                              : count + 1;
                                          },
                                          0
                                        );

                                      const allLogged =
                                        remainingLoggableCount === 0;

                                      return (
                                        <>
                                          <p className="text-[11px] text-muted mb-2">
                                            Batch actions{' '}
                                            <span className="text-muted/80">
                                              ({remainingLoggableCount}{' '}
                                              remaining)
                                            </span>
                                          </p>
                                          <div className="grid grid-cols-2 gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleLogAllAiEntries(
                                                  message.id,
                                                  entries,
                                                  false
                                                )
                                              }
                                              disabled={allLogged}
                                              className={`px-2.5 py-2 rounded-xl text-[12px] font-semibold transition-all press-feedback focus-ring ${
                                                allLogged
                                                  ? 'bg-surface border border-border text-muted cursor-not-allowed'
                                                  : 'bg-primary text-primary-foreground shadow-xs md:hover:brightness-110'
                                              }`}
                                            >
                                              {allLogged
                                                ? 'All logged'
                                                : 'Log all'}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleLogAllAiEntries(
                                                  message.id,
                                                  entries,
                                                  true
                                                )
                                              }
                                              disabled={allLogged}
                                              className={`px-2.5 py-2 rounded-xl text-[12px] font-semibold transition-all press-feedback focus-ring ${
                                                allLogged
                                                  ? 'bg-surface border border-border text-muted cursor-not-allowed'
                                                  : 'bg-accent-blue text-primary-foreground shadow-xs md:hover:brightness-110'
                                              }`}
                                            >
                                              {allLogged
                                                ? 'All logged'
                                                : 'Log all & exit'}
                                            </button>
                                          </div>
                                        </>
                                      );
                                    })()}
                                  </div>
                                )}
                              </div>
                            )}
                        </div>
                      </div>
                    )}

                    <motion.div
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.14, ease: 'easeOut' }}
                      className={`flex flex-wrap gap-3 text-[11px] text-muted px-1 ${
                        isUser
                          ? 'max-w-[88%] justify-end self-end'
                          : 'justify-start pl-1'
                      }`}
                    >
                      {isUser && (
                        <>
                          {message.text && (
                            <button
                              type="button"
                              onClick={() => copyChatText(message.text)}
                              className="inline-flex items-center gap-1 transition-colors md:hover:text-foreground pressable-inline focus-ring"
                            >
                              <Copy size={12} />
                              Copy text
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleEditUserMessage(message)}
                            className="inline-flex items-center gap-1 transition-colors md:hover:text-foreground pressable-inline focus-ring"
                          >
                            <Pencil size={12} />
                            Edit & resend
                          </button>
                          {hasAttachments && (
                            <button
                              type="button"
                              onClick={() =>
                                handleReuseUserAttachments(message)
                              }
                              className="inline-flex items-center gap-1 transition-colors md:hover:text-foreground pressable-inline focus-ring"
                            >
                              <ImagePlus size={12} />
                              Reuse attachments
                            </button>
                          )}
                          {message.status === 'error' && (
                            <>
                              <button
                                type="button"
                                onClick={() => retryUserMessage(message)}
                                className="inline-flex items-center gap-1 transition-colors md:hover:text-foreground pressable-inline focus-ring"
                              >
                                <RotateCcw size={12} />
                                Retry
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  retryUserMessage(message, {
                                    asDraft: true,
                                  })
                                }
                                className="inline-flex items-center gap-1 transition-colors md:hover:text-foreground pressable-inline focus-ring"
                              >
                                <Pencil size={12} />
                                Retry as draft
                              </button>
                            </>
                          )}
                        </>
                      )}

                      {!isUser && message.status !== 'sending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => copyChatText(message.text)}
                            className="inline-flex items-center gap-1 transition-colors md:hover:text-foreground pressable-inline focus-ring"
                          >
                            <Copy size={12} />
                            Copy reply
                          </button>
                          <button
                            type="button"
                            onClick={() => regenerateAssistantReply(message)}
                            className="inline-flex items-center gap-1 transition-colors md:hover:text-foreground pressable-inline focus-ring"
                          >
                            <RotateCcw size={12} />
                            {message.status === 'error'
                              ? 'Retry'
                              : 'Regenerate'}
                          </button>
                        </>
                      )}
                    </motion.div>
                  </motion.div>
                );
              })}

              {isSendingChat &&
                activeChatRequest?.assistantPlaceholderId == null && (
                  <div className="w-full rounded-[22px] bg-surface border border-border/70 shadow-[0_1px_4px_rgba(0,0,0,0.05)] px-4 py-3.5">
                    <div
                      className="flex items-center gap-2 mb-3"
                      role="status"
                      aria-live="polite"
                    >
                      <div className="shrink-0 w-6 h-6 rounded-full bg-linear-to-br from-accent-blue to-accent-blue/70 flex items-center justify-center">
                        <AiChatIcon size={11} className="text-white" />
                      </div>
                      <span className="text-[11px] font-semibold text-muted uppercase tracking-wide">
                        Food Log Parser
                      </span>
                      <div className="flex items-center gap-1 ml-0.5">
                        {[0, 150, 300].map((delay) => (
                          <span
                            key={delay}
                            className="w-1.5 h-1.5 bg-accent-blue/70 rounded-full animate-bounce"
                            style={{
                              animationDelay: `${delay}ms`,
                              animationDuration: '900ms',
                            }}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="relative mb-3 min-h-[1.1rem] overflow-hidden">
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.p
                          key={activeStatusMessageKey}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.4, ease: 'easeOut' }}
                          className="text-[11px] text-muted leading-snug"
                        >
                          {activeStatusLabel} — {activeStatusMessage}
                        </motion.p>
                      </AnimatePresence>
                    </div>

                    {/* Skeleton preview of the entry card(s) taking shape */}
                    <div className="space-y-2.5">
                      <SkeletonEntryCard />
                    </div>
                  </div>
                )}
            </>
          )}
        </div>

        <div
          ref={footerRef}
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10"
        >
          <div ref={footerBannersRef}>
            {chatError && (
              <div className="pointer-events-auto mx-4 mb-1 rounded-xl bg-surface">
                <div className="bg-accent-red/10 border border-accent-red/30 rounded-xl px-3 py-2 text-accent-red text-xs flex items-start gap-2">
                  <AlertCircle size={13} className="mt-0.5 shrink-0" />
                  <span>{chatError}</span>
                </div>
              </div>
            )}

            {Array.isArray(chatAttachmentErrors) &&
              chatAttachmentErrors.length > 0 && (
                <div className="pointer-events-auto mx-4 mb-1 space-y-1">
                  {chatAttachmentErrors.map((attachmentError) => (
                    <div
                      key={attachmentError.id}
                      className="rounded-xl bg-surface"
                    >
                      <div className="bg-accent-amber/10 border border-accent-amber/30 rounded-xl px-3 py-2 text-accent-amber text-xs flex items-start gap-2">
                        <AlertCircle size={13} className="mt-0.5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold truncate">
                            {attachmentError.name}
                          </p>
                          <p>{attachmentError.message}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            removeAttachmentError?.(attachmentError.id)
                          }
                          className="text-accent-amber/80 md:hover:text-accent-amber pressable-inline focus-ring"
                          aria-label="Dismiss attachment error"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
          </div>

          <div className="px-4 pb-3 pt-2">
            <div className="relative">
              {/* Pill-shaped composer, iMessage-style. It grows upward into
                  a rounded card while the camera viewfinder or attached meal
                  photos are present. */}
              <div
                className={`pointer-events-auto overflow-hidden ${GLASS_SURFACE_CLASS} ${
                  isComposerExpanded ? 'rounded-[28px]' : 'rounded-full'
                }`}
              >
                <AnimatePresence
                  initial={false}
                  onExitComplete={() => {
                    if (!isCameraOpen) setIsViewfinderMounted(false);
                  }}
                >
                  {isCameraOpen && (
                    <motion.div
                      key={`camera-${cameraSession}`}
                      initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={
                        reduceMotion ? undefined : { height: 0, opacity: 0 }
                      }
                      transition={{
                        height: { duration: 0.24, ease: [0.32, 0.72, 0, 1] },
                        opacity: { duration: 0.18, ease: 'easeOut' },
                      }}
                      className="overflow-hidden"
                    >
                      <div className="px-1.5 pt-1.5">
                        <FoodSearchCameraViewfinder
                          onCapture={handleCameraCapture}
                          onClose={dismissCamera}
                          onUseSystemCamera={openSystemCamera}
                        />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div ref={attachmentsTrayRef}>
                  <AnimatePresence
                    initial={false}
                    onExitComplete={() => {
                      if (!hasDraftAttachments) {
                        setIsAttachmentTrayMounted(false);
                      }
                    }}
                  >
                    {hasDraftAttachments && (
                      <motion.div
                        key="composer-attachments"
                        initial={
                          reduceMotion ? false : { height: 0, opacity: 0 }
                        }
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={
                          reduceMotion ? undefined : { height: 0, opacity: 0 }
                        }
                        transition={{
                          height: { duration: 0.2, ease: [0.32, 0.72, 0, 1] },
                          opacity: { duration: 0.15, ease: 'easeOut' },
                        }}
                        className="overflow-hidden"
                      >
                        <div
                          className={
                            isCameraOpen
                              ? 'px-2 pt-1.5 pb-0.5'
                              : 'px-2 pt-2 pb-0.5'
                          }
                        >
                          <div className="flex items-center gap-2 overflow-x-auto touch-action-pan-x scrollbar-hide">
                            {chatAttachments.map((attachment, index) => (
                              <motion.div
                                key={attachment.id}
                                layout={!reduceMotion}
                                initial={
                                  reduceMotion
                                    ? false
                                    : { opacity: 0, scale: 0.94 }
                                }
                                animate={{ opacity: 1, scale: 1 }}
                                exit={
                                  reduceMotion
                                    ? undefined
                                    : { opacity: 0, scale: 0.92 }
                                }
                                transition={{
                                  duration: 0.16,
                                  ease: [0.32, 0.72, 0, 1],
                                }}
                                className={`relative overflow-hidden border border-border/60 bg-surface-highlight transition-[height,width,border-radius] duration-200 ${
                                  isCameraOpen
                                    ? 'w-[64px] h-[64px] rounded-[14px] shrink-0'
                                    : 'flex-1 min-w-[96px] max-w-[132px] h-[144px] rounded-[20px]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    openAttachmentPreview(attachment)
                                  }
                                  className="block w-full h-full focus-ring"
                                  aria-label={`View attachment ${index + 1}`}
                                >
                                  <img
                                    src={attachment.previewUrl}
                                    alt={
                                      attachment.name || 'Attachment preview'
                                    }
                                    className="block w-full h-full object-cover"
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    removeAttachment(attachment.id)
                                  }
                                  className="absolute top-1.5 right-1.5 w-[26px] h-[26px] rounded-full bg-background/85 backdrop-blur-md text-foreground border border-border/60 shadow-sm flex items-center justify-center pressable-inline focus-ring before:absolute before:-inset-2 before:content-['']"
                                  aria-label="Remove image"
                                >
                                  <X size={13} strokeWidth={2.5} />
                                </button>
                              </motion.div>
                            ))}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div
                  ref={composerRowRef}
                  className="flex items-center gap-1.5 pl-1.5 pr-1.5 py-1.5 min-h-[calc(56px*var(--density))]"
                >
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        closeCamera();
                        fileInputRef.current?.click();
                      }}
                      disabled={isSendingChat}
                      className="w-10 h-10 rounded-full flex items-center justify-center text-muted md:hover:text-foreground md:hover:bg-surface transition-all pressable-inline focus-ring disabled:opacity-40"
                      aria-label="Attach image"
                    >
                      <Paperclip size={17} />
                    </button>
                    <button
                      ref={cameraButtonRef}
                      type="button"
                      onClick={toggleCamera}
                      disabled={isCameraDisabled}
                      className={`w-10 h-10 rounded-full flex items-center justify-center transition-all pressable-inline focus-ring disabled:opacity-40 ${
                        isCameraOpen
                          ? 'bg-accent-blue/15 text-accent-blue'
                          : 'text-muted md:hover:text-foreground md:hover:bg-surface'
                      }`}
                      aria-label="Take photo"
                      aria-expanded={Boolean(isCameraOpen)}
                    >
                      <Camera size={17} />
                    </button>
                  </div>

                  <textarea
                    ref={chatTextareaRef}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={handleChatInputKeyDown}
                    onPaste={handleChatInputPaste}
                    onFocus={closeCamera}
                    placeholder={chatPlaceholder}
                    rows={1}
                    className="flex-1 resize-none max-h-28 min-h-11 bg-transparent text-foreground placeholder:text-muted outline-hidden py-2.5 px-1 text-[15px] leading-relaxed overflow-y-auto"
                  />

                  <button
                    type="button"
                    onClick={
                      isSendingChat
                        ? stopChatRequest
                        : () => {
                            closeCamera();
                            sendChat();
                          }
                    }
                    disabled={isSendDisabled}
                    className={`shrink-0 w-10 h-10 rounded-full text-primary-foreground transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center press-feedback focus-ring md:hover:brightness-110 ${
                      isSendingChat ? 'bg-accent-red' : 'bg-primary'
                    }`}
                    // The tab bar's active-circle look; a disabled button stays inert.
                    style={
                      isSendingChat || isSendDisabled
                        ? undefined
                        : GLASS_ACCENT_STYLE
                    }
                    aria-label={
                      isSendingChat ? 'Stop generating' : 'Send message'
                    }
                  >
                    {isSendingChat ? (
                      <Square size={14} />
                    ) : (
                      <SendHorizontal size={15} />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={(e) => {
          handleAddAttachmentFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          handleAddAttachmentFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {previewAttachment && (
        <ModalShell
          isOpen
          onClose={() => setPreviewAttachment(null)}
          contentClassName="w-full max-w-[min(92vw,480px)] p-2 bg-surface/95 backdrop-blur-md rounded-[24px] border border-border/70 shadow-2xl overflow-hidden"
        >
          <div className="relative">
            <img
              src={previewAttachment.previewUrl}
              alt={previewAttachment.name || 'Attached meal'}
              className="block w-full max-h-[78dvh] object-contain rounded-[18px] bg-background"
            />
            <button
              type="button"
              onClick={() => setPreviewAttachment(null)}
              className="absolute top-2.5 right-2.5 w-10 h-10 rounded-full flex items-center justify-center border border-border/50 bg-surface/75 text-foreground backdrop-blur-md pressable-inline focus-ring"
              aria-label="Close image preview"
            >
              <X size={18} />
            </button>
          </div>
        </ModalShell>
      )}
    </div>
  );
};
