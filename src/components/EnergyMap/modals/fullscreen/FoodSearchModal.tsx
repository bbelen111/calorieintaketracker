import {
  useState,
  useReducer,
  useMemo,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
} from 'react';
import {
  Star,
  ScanBarcode,
  Search,
  ChevronDown,
  Edit3,
  X,
  Plus,
  WifiOff,
  Database,
  Globe,
  AlertCircle,
  CheckCircle2,
  CloudOff,
  Sparkles,
  Utensils,
  History,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { resolveScrollBehavior } from '../../../../utils/visuals/motionPreference.ts';
import { shallow } from 'zustand/shallow';
import { ModalShell } from '../../common/ModalShell.tsx';
import { PinHintToast } from '../../common/PinHintToast.tsx';
import {
  FULLSCREEN_HEADER_PILL_CLASS,
  FullscreenBackButton,
  FullscreenHeaderActionDivider,
} from '../../common/FullscreenHeaderButtons.tsx';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { ConfirmActionModal } from '../common/ConfirmActionModal.tsx';
import { AddCustomFoodModal } from '../forms/AddCustomFoodModal.tsx';
import { BarcodeEntryModal } from '../forms/BarcodeEntryModal.tsx';
import { FoodSearchChatPanel } from './panels/FoodSearchChatPanel.tsx';
import {
  FoodSearchResultsPanel,
  SkeletonResultRows,
} from './panels/FoodSearchResultsPanel.tsx';
import { FoodSearchFavouritesPanel } from './panels/FoodSearchFavouritesPanel.tsx';
import { FoodSearchRecentsPanel } from './panels/FoodSearchRecentsPanel.tsx';
import { FoodSearchFilterControls } from './panels/FoodSearchFilterControls.tsx';
import { FoodSearchMealPreviewPanel } from './panels/FoodSearchMealPreviewPanel.tsx';
import { FOOD_CATEGORIES } from '../../../../constants/food/foodDatabase.ts';
import {
  MEAL_TYPE_ORDER,
  getMealTypeById,
} from '../../../../constants/meal/mealTypes.ts';
import { useNetworkStatus } from '../../../../hooks/useNetworkStatus.ts';
import { useInfiniteScrollSentinel } from '../../../../hooks/useInfiniteScrollSentinel.ts';
import { resolveAiEntryCategory } from '../../../../utils/food/aiCategory.ts';
import { buildAiEntryNutrition } from '../../../../utils/food/loggedEntry.ts';
import {
  buildRecipeFood,
  favouriteToIngredientFood,
  getRecipeStartGrams,
  isRecipeFood,
} from '../../../../utils/food/recipe.ts';
import { scaleMacrosFromPer100g } from '../../../../utils/food/portionNormalization.ts';
import {
  ONLINE_FOOD_CATEGORIES,
  appendUniqueFoodsById,
  buildLocalCategoryOptions,
  buildLocalFoodList,
  buildLocalSubcategories,
  buildOnlineFoodList,
  buildOnlineServingOptions,
  getFilterActiveClass,
  getSortLabel as formatSortLabel,
  matchesFoodSearchQuery,
  mergeFoodsById,
  scoreLocalNameRelevance,
} from '../../../../utils/food/foodListing.ts';
import { parseSearchQuery } from '../../../../utils/food/foodSearchQuery.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  addToFoodCache,
  trimFoodCache,
} from '../../../../services/foodCache.ts';
import {
  searchBarcode as searchOpenFoodFactsBarcode,
  OpenFoodFactsError,
} from '../../../../services/openFoodFacts.ts';
import {
  FOOD_SEARCH_SOURCE,
  getFoodSearchSourceLabel,
  recordAcceptedAiFoodLookup,
  resetAiLookupSessionCache,
  searchFoodsLocal,
  searchFoodsOnline,
} from '../../../../services/foodSearch.ts';
import {
  buildLookupContextEntryKey,
  parseLookupContextEntryKeyMessageId,
} from '../../../../services/foodLookupContext.ts';
import {
  CHAT_HISTORY_MESSAGE_LIMIT,
  CHAT_PIPELINE_STAGE,
  mergeEntriesWithLookupContext,
  runRagChatPipeline,
} from '../../../../services/ragChatPipeline.ts';
import {
  BarcodeScannerError,
  canUseNativeBarcodeScanner,
  scanNativeBarcode,
} from '../../../../services/barcodeScanner.ts';
import {
  recordRagExtractionOutcome,
  recordRagImplicitFeedback,
  recordRagLookupStats,
  recordRagPresentationIssues,
  recordRagPresentationNameDrift,
  recordRagStageLatency,
  recordRagTokenUsage,
} from '../../../../services/ragTelemetry.ts';
import { isEventInside } from '../../../../utils/visuals/domEvents.ts';
import { getErrorMessage } from '../../../../utils/formatting/errorMessage.ts';
import type { Easing } from 'framer-motion';
import type {
  ClipboardEvent,
  ComponentProps,
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
} from 'react';
import type {
  AiFoodEntry,
  AiLookupMeta,
  FoodLookupContext,
} from '../../../../types/ai.ts';
import type {
  FoodEntry,
  FoodFavourite,
  FoodItem,
  OnlineFood,
  Recipe,
  FavouriteSourceFood,
} from '../../../../types/food.ts';
import type { EntityId } from '../../../../types/primitives.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type {
  FoodSortKey,
  FoodSortOrder,
} from '../../../../utils/food/foodListing.ts';
import type { RecipeFood } from '../../../../utils/food/recipe.ts';
import type {
  ActiveChatRequest,
  ChatAttachment,
  ChatAttachmentError,
  ChatMessage,
  ChatRequestStage,
  EntryKeyFlags,
} from './panels/chatTypes.ts';
import type { TimeoutHandle } from './trackerTypes.ts';

type SearchMode = 'local' | 'online';
type ViewMode = 'search' | 'favourites' | 'recents' | 'chat';
type CustomFoodFormProps = ComponentProps<typeof AddCustomFoodModal>;
type OpenRouterModule = typeof import('../../../../services/openrouter.ts');
type FoodCatalogModule = typeof import('../../../../services/foodCatalog.ts');
type CardEvent = MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>;
type ErrorsBySource = Record<string, string>;
type ToastTone = 'info' | 'error' | 'success';

interface FoodSearchUiState {
  searchMode: SearchMode;
  viewMode: ViewMode;
  searchQuery: string;
  favouritesSearchQuery: string;
  recentsSearchQuery: string;
  favouritesSortBy: FoodSortKey;
  favouritesSortOrder: FoodSortOrder;
  isFavouritesFilterOpen: boolean;
  selectedCategory: string | null;
  selectedSubcategory: string | null;
  sortBy: FoodSortKey;
  sortOrder: FoodSortOrder;
  isFilterOpen: boolean;
}

type FoodSearchUiAction = {
  [Key in keyof FoodSearchUiState]: {
    type: 'set';
    key: Key;
    value: FoodSearchUiState[Key];
  };
}[keyof FoodSearchUiState];

/** A favourite; saved recipes are listed among them with their servings. */
interface ListedFavourite extends FoodFavourite {
  recipeId?: string;
  servings?: number;
  servingGrams?: number;
}

interface ChatRequest {
  text: string;
  attachments: ChatAttachment[];
  userMessageId?: string | null;
  /** Only messages before this one count as history. */
  beforeMessageId?: string | null;
  assistantPlaceholderId?: string | null;
}

interface FoodSearchModalProps extends ModalBaseProps {
  onSelectFood?: (food: FoodItem) => void;
  onOpenManualEntry?: () => void;
  onAddCustomFood?: CustomFoodFormProps['onSaveFood'];
  onSaveRecipe?: CustomFoodFormProps['onSaveRecipe'];
  favourites?: FoodFavourite[] | null;
  onSelectFavourite?: (
    entry: FoodEntry,
    options?: { closeModal?: boolean }
  ) => void;
  onEditFavourite?: (food: FoodItem, favourite: FoodFavourite) => void;
  onDeleteFavourite?: (id: EntityId) => void;
  onSelectRecent?: (entry: FoodEntry) => void;
  pinnedFoods?: string[] | null;
  onTogglePin?: (foodId: string) => void;
  cachedFoods?: FoodItem[] | null;
  onUpdateCachedFoods?: (foods: FoodItem[]) => void;
  /** Foods created since the app started. */
  customFoods?: FoodItem[];
  onSaveAsFavourite?: (
    entry: FoodEntry,
    sourceFood: FavouriteSourceFood | null
  ) => void;
  selectedMealType?: string;
  mealTypeItemCounts?: Record<string, number> | null;
  mealNutritionEntries?: FoodEntry[];
  onSwitchMealType?: (mealType: string) => void;
  onEditMealEntry?: (mealType: string, entryId: EntityId) => void;
  onDeleteMealEntry?: (mealType: string, entryId: EntityId) => void;
}

const CHAT_TEXTAREA_MAX_HEIGHT = 112;
const DEFAULT_CHAT_PLACEHOLDER = 'Describe food + portion...';
const DEFAULT_MAX_IMAGE_COUNT = 3;
const LOCAL_RESULT_BATCH_SIZE = 120;
// The sheet's slide-in lasts ~200ms. The first local search of an open waits it out
// so the heavy first mount of the result list (and the synchronous sql.js query)
// never competes with that animation.
const FIRST_LOCAL_SEARCH_DELAY_MS = 220;
// Stable empty list for "nothing to show yet" (a fresh [] each render would defeat
// memoisation downstream).
const EMPTY_RESULTS: never[] = [];
const ONLINE_RESULT_BATCH_SIZE = 80;
const LOCAL_DB_QUERY_PAGE_SIZE = 500;
const ONLINE_SEARCH_PAGE_SIZE = 50; // Supabase search RPC caps pageSize at 50
const PANEL_EASE: Easing = [0.32, 0.72, 0, 1];
const CHAT_REQUEST_STAGE = CHAT_PIPELINE_STAGE;
const FOOD_SEARCH_DEFAULT_ENTRY_SET = new Set([
  'search_local',
  'search_online',
  'recents',
  'favourites',
  'chat',
  'manual_entry',
  'barcode',
]);

const initialUiState: FoodSearchUiState = {
  searchMode: 'local',
  viewMode: 'search',
  searchQuery: '',
  favouritesSearchQuery: '',
  recentsSearchQuery: '',
  favouritesSortBy: 'name',
  favouritesSortOrder: 'asc',
  isFavouritesFilterOpen: false,
  selectedCategory: null,
  selectedSubcategory: null,
  sortBy: 'name',
  sortOrder: 'asc',
  isFilterOpen: false,
};

/** The newest delivered reply that lists foods. */
const findLatestEntryBatch = (messages: ChatMessage[]) => {
  for (const message of [...messages].reverse()) {
    const { foodParser } = message;
    if (
      message.role === 'assistant' &&
      message.status === 'sent' &&
      foodParser?.messageType === 'food_entries' &&
      Array.isArray(foodParser.entries) &&
      foodParser.entries.length > 0
    ) {
      return { id: message.id, entries: foodParser.entries };
    }
  }
  return null;
};

const uiStateReducer = (
  state: FoodSearchUiState,
  action: FoodSearchUiAction
): FoodSearchUiState => {
  if (action?.type === 'set') {
    if (Object.is(state[action.key], action.value)) {
      return state;
    }

    return {
      ...state,
      [action.key]: action.value,
    };
  }

  return state;
};

const createAttachmentId = () =>
  `attachment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const createChatAttachment = (file: File): ChatAttachment => ({
  id: createAttachmentId(),
  file,
  previewUrl: URL.createObjectURL(file),
  name: file?.name || 'Meal image',
});

const cloneChatAttachmentForDraft = (
  attachment: ChatAttachment
): ChatAttachment => ({
  id: createAttachmentId(),
  file: attachment.file,
  previewUrl: URL.createObjectURL(attachment.file),
  name: attachment.name || attachment.file?.name || 'Meal image',
});

const revokeChatAttachment = (attachment: ChatAttachment | undefined) => {
  if (attachment?.previewUrl) {
    URL.revokeObjectURL(attachment.previewUrl);
  }
};

const revokeChatAttachments = (attachments: ChatAttachment[] = []) => {
  attachments.forEach((attachment) => revokeChatAttachment(attachment));
};

const createUserChatMessage = ({
  id,
  text,
  attachments = [],
  status = 'sent',
  error = null,
}: Pick<ChatMessage, 'id' | 'text'> & Partial<ChatMessage>): ChatMessage => ({
  id,
  role: 'user',
  text: typeof text === 'string' ? text.trim() : '',
  attachments,
  status,
  error,
  foodParser: null,
  createdAt: Date.now(),
});

const createAssistantChatMessage = ({
  id,
  text,
  foodParser = null,
  status = 'sent',
  error = null,
  replyToUserMessageId = null,
}: Pick<ChatMessage, 'id' | 'text'> & Partial<ChatMessage>): ChatMessage => ({
  id,
  role: 'assistant',
  text: typeof text === 'string' ? text.trim() : '',
  attachments: [],
  status,
  error,
  foodParser,
  replyToUserMessageId,
  createdAt: Date.now(),
});

const createChatRequestId = () =>
  `chat-req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const normalizeFoodSearchDefaultEntry = (value: unknown) => {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();

  return FOOD_SEARCH_DEFAULT_ENTRY_SET.has(normalized)
    ? normalized
    : 'search_local';
};

const getNowMs = () => {
  if (typeof window !== 'undefined' && window.performance?.now) {
    return window.performance.now();
  }

  return Date.now();
};

const resolveChatRequestErrorMessage = ({
  error,
  OpenRouterErrorClass,
}: {
  error: unknown;
  OpenRouterErrorClass: OpenRouterModule['OpenRouterError'] | null;
}) => {
  const fallbackMessage = 'Failed to get AI response. Please try again.';

  if (!(OpenRouterErrorClass && error instanceof OpenRouterErrorClass)) {
    return fallbackMessage;
  }

  const status = Number(error?.status) || 0;
  const normalizedMessage = String(error?.message || '')
    .toLowerCase()
    .trim();
  const isTimeout =
    status === 408 ||
    normalizedMessage.includes('timed out') ||
    normalizedMessage.includes('timeout');

  if (isTimeout) {
    return "That took longer than expected. Please try again — we'll keep this snappy.";
  }

  return error.message || fallbackMessage;
};

let foodCatalogModulePromise: Promise<FoodCatalogModule> | null = null;
const loadFoodCatalogModule = async () => {
  if (!foodCatalogModulePromise) {
    foodCatalogModulePromise = import('../../../../services/foodCatalog.ts');
  }
  return foodCatalogModulePromise;
};

const PIN_HINT_DURATION_MS = 5000;

let openRouterModulePromise: Promise<OpenRouterModule> | null = null;
const loadOpenRouterModule = async () => {
  if (!openRouterModulePromise) {
    openRouterModulePromise = import('../../../../services/openrouter.ts');
  }
  return openRouterModulePromise;
};

export const FoodSearchModal = ({
  isOpen,
  isClosing,
  onClose,
  onSelectFood,
  onOpenManualEntry,
  onAddCustomFood,
  onSaveRecipe,
  favourites = [],
  onSelectFavourite,
  onEditFavourite,
  onDeleteFavourite,
  onSelectRecent,
  pinnedFoods = [],
  onTogglePin,
  cachedFoods = [],
  onUpdateCachedFoods,
  customFoods: sessionCustomFoods = EMPTY_RESULTS,
  onSaveAsFavourite,
  selectedMealType = '',
  mealTypeItemCounts = null,
  mealNutritionEntries = [],
  onSwitchMealType,
  onEditMealEntry,
  onDeleteMealEntry,
}: FoodSearchModalProps) => {
  const prefersReducedMotion = useReducedMotionPreference();
  const units = useUnits();
  const {
    foodFavourites,
    pinnedFoods: storePinnedFoods,
    cachedFoods: storeCachedFoods,
    foodSearchDefaultEntry,
    hasSeenPinHint,
    markPinHintSeen,
    togglePinnedFood,
    updateCachedFoods,
    recipes,
    removeRecipe,
  } = useEnergyMapStore(
    (state) => ({
      foodFavourites: state.foodFavourites,
      pinnedFoods: state.pinnedFoods,
      cachedFoods: state.cachedFoods,
      foodSearchDefaultEntry: state.userData?.foodSearchDefaultEntry,
      hasSeenPinHint: state.userData?.hasSeenPinHint === true,
      markPinHintSeen: state.markPinHintSeen,
      togglePinnedFood: state.togglePinnedFood,
      updateCachedFoods: state.updateCachedFoods,
      recipes: state.recipes,
      removeRecipe: state.removeRecipe,
    }),
    shallow
  );
  const resolvedFavourites = favourites ?? foodFavourites;
  const resolvedPinnedFoods = pinnedFoods ?? storePinnedFoods;
  const resolvedCachedFoods = cachedFoods ?? storeCachedFoods;
  const resolvedTogglePin = onTogglePin ?? togglePinnedFood;
  const resolvedUpdateCachedFoods = onUpdateCachedFoods ?? updateCachedFoods;
  // Saved custom foods persist in `foodFavourites` (auto-favourited on save).
  // Projecting them back into the local list keeps custom foods searchable
  // across reloads instead of disappearing once the session ends.
  const savedCustomFoods = useMemo(
    () =>
      (resolvedFavourites ?? [])
        .filter(
          (fav) =>
            fav &&
            !isRecipeFood(fav) &&
            fav.source !== 'manual' &&
            fav.category !== 'manual' &&
            (fav.source === 'user' || fav.isCustom === true)
        )
        .map(favouriteToIngredientFood)
        .filter(Boolean),
    [resolvedFavourites]
  );
  // Saved recipes are derived into ordinary foods and searched alongside the
  // user's custom foods, so the merge / filter / sort below needs no recipe
  // special-casing. They are NOT favourited on save (a favourite would freeze a
  // stale copy of the nutrition); the store is their only source of truth.
  const recipeFoods = useMemo(
    () => (recipes ?? []).map(buildRecipeFood).filter(Boolean),
    [recipes]
  );
  const recipeFoodsById: Record<string, RecipeFood | undefined> = useMemo(
    () => Object.fromEntries(recipeFoods.map((food) => [food.id, food])),
    [recipeFoods]
  );
  const customFoods = useMemo(
    () => mergeFoodsById(savedCustomFoods, sessionCustomFoods, recipeFoods),
    [recipeFoods, savedCustomFoods, sessionCustomFoods]
  );
  const resolvedFoodSearchDefaultEntry = normalizeFoodSearchDefaultEntry(
    foodSearchDefaultEntry
  );
  const [isAiChatRagEnabled, setIsAiChatRagEnabled] = useState(false);
  const [maxImageCount, setMaxImageCount] = useState(DEFAULT_MAX_IMAGE_COUNT);
  const fetchLocalSubcategories = useCallback(async (category: string) => {
    const { getDistinctSubcategories } = await loadFoodCatalogModule();
    return getDistinctSubcategories(category);
  }, []);
  const fetchLocalFoodById = useCallback(async (foodId: string) => {
    const { getFoodById } = await loadFoodCatalogModule();
    return getFoodById(foodId);
  }, []);
  const LONG_PRESS_DURATION = 650;
  const DEBOUNCE_DELAY = 500;

  const [uiState, dispatchUiState] = useReducer(uiStateReducer, initialUiState);
  const {
    searchMode,
    viewMode,
    searchQuery,
    favouritesSearchQuery,
    recentsSearchQuery,
    favouritesSortBy,
    favouritesSortOrder,
    isFavouritesFilterOpen,
    selectedCategory,
    selectedSubcategory,
    sortBy,
    sortOrder,
    isFilterOpen,
  } = uiState;
  const setSearchMode = (value: SearchMode) =>
    dispatchUiState({ type: 'set', key: 'searchMode', value });
  const setViewMode = (value: ViewMode) =>
    dispatchUiState({ type: 'set', key: 'viewMode', value });
  const setSearchQuery = (value: string) =>
    dispatchUiState({ type: 'set', key: 'searchQuery', value });
  const setFavouritesSearchQuery = (value: string) =>
    dispatchUiState({ type: 'set', key: 'favouritesSearchQuery', value });
  const setRecentsSearchQuery = (value: string) =>
    dispatchUiState({ type: 'set', key: 'recentsSearchQuery', value });
  const setFavouritesSortBy = (value: FoodSortKey) =>
    dispatchUiState({ type: 'set', key: 'favouritesSortBy', value });
  const setFavouritesSortOrder = (value: FoodSortOrder) =>
    dispatchUiState({ type: 'set', key: 'favouritesSortOrder', value });
  const setIsFavouritesFilterOpen = (value: boolean) =>
    dispatchUiState({ type: 'set', key: 'isFavouritesFilterOpen', value });
  const favouritesDropdownRef = useRef<HTMLDivElement>(null);
  const setSelectedCategory = (value: string | null) =>
    dispatchUiState({ type: 'set', key: 'selectedCategory', value });
  const setSelectedSubcategory = (value: string | null) =>
    dispatchUiState({ type: 'set', key: 'selectedSubcategory', value });
  const setSortBy = (value: FoodSortKey) =>
    dispatchUiState({ type: 'set', key: 'sortBy', value });
  const setSortOrder = (value: FoodSortOrder) =>
    dispatchUiState({ type: 'set', key: 'sortOrder', value });
  const setIsFilterOpen = (value: boolean) =>
    dispatchUiState({ type: 'set', key: 'isFilterOpen', value });
  const dropdownRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<TimeoutHandle | null>(null);
  const skipNextClickRef = useRef(false);
  const mealTypeDropdownRef = useRef<HTMLDivElement>(null);
  const mealLabelFrameRef = useRef<HTMLSpanElement>(null);
  const mealLabelSizerRef = useRef<HTMLSpanElement>(null);
  const [longPressingId, setLongPressingId] = useState<string | null>(null);
  // One-time "hold a food to pin it" helper (see the latch after the skeleton
  // rules below). Declared up here so the long-press handler can dismiss it.
  const [isPinHintVisible, setIsPinHintVisible] = useState(false);
  const [hasPinHintShown, setHasPinHintShown] = useState(false);
  const [isMealTypeMenuOpen, setIsMealTypeMenuOpen] = useState(false);
  const [isMealPreviewOpen, setIsMealPreviewOpen] = useState(false);
  const [isMealCountFlashing, setIsMealCountFlashing] = useState(false);
  const mealCountFlashTimeoutRef = useRef<TimeoutHandle | null>(null);
  const previousMealEntryCountRef = useRef<number | null>(null);
  const entryIdRef = useRef(1);
  const [pendingDeleteTarget, setPendingDeleteTarget] =
    useState<ListedFavourite | null>(null);
  const [pendingDeleteMealEntry, setPendingDeleteMealEntry] =
    useState<FoodEntry | null>(null);
  const [pendingManualAdd, setPendingManualAdd] =
    useState<FoodFavourite | null>(null);
  const {
    isOpen: isDeleteConfirmOpen,
    isClosing: isDeleteConfirmClosing,
    open: openDeleteConfirm,
    requestClose: requestDeleteConfirmClose,
    forceClose: forceDeleteConfirmClose,
  } = useAnimatedModal(false);

  const {
    isOpen: isDeleteMealEntryConfirmOpen,
    isClosing: isDeleteMealEntryConfirmClosing,
    open: openDeleteMealEntryConfirm,
    requestClose: requestDeleteMealEntryConfirmClose,
  } = useAnimatedModal(false);

  const {
    isOpen: isManualAddConfirmOpen,
    isClosing: isManualAddConfirmClosing,
    open: openManualAddConfirm,
    requestClose: requestManualAddConfirmClose,
    forceClose: forceManualAddConfirmClose,
  } = useAnimatedModal(false);

  // Add Custom Food modal state
  const {
    isOpen: isAddCustomFoodOpen,
    isClosing: isAddCustomFoodClosing,
    open: openAddCustomFood,
    requestClose: requestAddCustomFoodClose,
    forceClose: forceAddCustomFoodClose,
  } = useAnimatedModal(false);

  // The recipe or custom food being edited in the same form (null = creating
  // something new). Both are kept until the form has finished closing so its
  // title and fields do not flip mid-animation.
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [editingCustomFood, setEditingCustomFood] =
    useState<FoodFavourite | null>(null);

  useEffect(() => {
    if (!isAddCustomFoodClosing) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setEditingRecipe(null);
      setEditingCustomFood(null);
    }, 250);
    return () => clearTimeout(timer);
  }, [isAddCustomFoodClosing]);

  const handleOpenAddCustomFood = () => {
    setEditingRecipe(null);
    setEditingCustomFood(null);
    openAddCustomFood();
  };

  const handleEditCustomFood = (favourite: FoodFavourite) => {
    if (!favourite) {
      return;
    }
    setEditingRecipe(null);
    setEditingCustomFood(favourite);
    openAddCustomFood();
  };

  const handleEditRecipe = (food: {
    id: EntityId;
    foodId?: string | null;
    recipeId?: string;
  }) => {
    const recipe = (recipes ?? []).find(
      (item) => item.id === (food?.recipeId ?? food?.foodId ?? food?.id)
    );
    if (!recipe) {
      return;
    }
    setEditingCustomFood(null);
    setEditingRecipe(recipe);
    openAddCustomFood();
  };

  const handleDeleteRecipeWithCleanup = (recipeId: string) => {
    if (!recipeId) {
      return;
    }
    removeRecipe(recipeId);
    // Drop any legacy manually-favourited copy pointing at this recipe too.
    (resolvedFavourites ?? []).forEach((fav) => {
      if (fav?.foodId === recipeId && fav.id != null) {
        onDeleteFavourite?.(fav.id);
      }
    });
  };

  const {
    isOpen: isBarcodeEntryOpen,
    isClosing: isBarcodeEntryClosing,
    open: openBarcodeEntry,
    requestClose: requestBarcodeEntryClose,
    forceClose: forceBarcodeEntryClose,
  } = useAnimatedModal(false);

  // Online search state
  const [onlineResults, setOnlineResults] = useState<OnlineFood[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  // False from open until the first local search of that open has finished. While
  // it is false the list shows ONLY a skeleton: rendering a partial list (cached /
  // custom foods) first, then covering it with a skeleton, then swapping in the
  // database page - while the old rows were still playing their exit animation -
  // was the open-time flicker. The ref mirrors it for the effect that must read it
  // without re-running when it flips.
  const [hasLocalSearchCompleted, setHasLocalSearchCompleted] = useState(false);
  const hasLocalSearchCompletedRef = useRef(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeSearchSource, setActiveSearchSource] = useState<string>(
    FOOD_SEARCH_SOURCE.LOCAL
  );
  const [searchFallbackUsed, setSearchFallbackUsed] = useState(false);
  const [, setSearchErrorsBySource] = useState<ErrorsBySource>({});
  const [hasMoreOnlineResults, setHasMoreOnlineResults] = useState(false);
  const [isOnlineLoadingMore, setIsOnlineLoadingMore] = useState(false);
  const [loadingFoodId, setLoadingFoodId] = useState<string | null>(null);
  const [localDbResults, setLocalDbResults] = useState<FoodItem[]>([]);
  const [isLocalSearching, setIsLocalSearching] = useState(false);
  const [isLocalLoadingMore, setIsLocalLoadingMore] = useState(false);
  const [localSearchError, setLocalSearchError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [localDbOffset, setLocalDbOffset] = useState(0);
  const [hasMoreLocalDbResults, setHasMoreLocalDbResults] = useState(false);
  const [localSubcategories, setLocalSubcategories] = useState<string[]>([]);
  const [favouriteFoodLookup, setFavouriteFoodLookup] = useState<
    Record<string, FoodItem | null | undefined>
  >({});
  const [manualBarcodeInput, setManualBarcodeInput] = useState('');
  const [isBarcodeScanning, setIsBarcodeScanning] = useState(false);
  const [isBarcodeLookupPending, setIsBarcodeLookupPending] = useState(false);
  const [visibleResultCount, setVisibleResultCount] = useState(
    LOCAL_RESULT_BATCH_SIZE
  );
  const [browsePanelDirection, setBrowsePanelDirection] = useState(1);
  const [barcodeToast, setBarcodeToast] = useState<{
    id: number;
    message: string;
    tone: ToastTone;
  } | null>(null);
  const barcodeToastTimerRef = useRef<TimeoutHandle | null>(null);
  const searchTimeoutRef = useRef<TimeoutHandle | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasAppliedDefaultEntryRef = useRef(false);
  const onlineSearchRequestIdRef = useRef(0);
  const onlinePageRef = useRef(0);
  const resultsScrollRef = useRef<HTMLDivElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  // Network status
  const { isOnline } = useNetworkStatus();

  // Action-button row: the scroller element (state, not a ref, because the modal
  // body mounts after the component does) so the edge-fade effect below can attach
  // once it exists.
  const [actionScrollEl, setActionScrollEl] = useState<HTMLDivElement | null>(
    null
  );

  // AI chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatPlaceholder, setChatPlaceholder] = useState(
    DEFAULT_CHAT_PLACEHOLDER
  );
  const [chatAttachments, setChatAttachments] = useState<ChatAttachment[]>([]);
  const [chatAttachmentErrors, setChatAttachmentErrors] = useState<
    ChatAttachmentError[]
  >([]);
  const [chatError, setChatError] = useState<string | null>(null);
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [chatStatusNowMs, setChatStatusNowMs] = useState(() => Date.now());
  const [queuedChatMessageIds, setQueuedChatMessageIds] = useState<string[]>(
    []
  );
  const [activeChatRequest, setActiveChatRequest] =
    useState<ActiveChatRequest | null>(null);
  const [expandedAiEntryKeys, setExpandedAiEntryKeys] = useState<EntryKeyFlags>(
    {}
  );
  const [aiEntryLookupByKey, setAiEntryLookupByKey] =
    useState<FoodLookupContext>({});
  const [loggedAiEntryKeys, setLoggedAiEntryKeys] = useState<EntryKeyFlags>({});
  const [favouritedAiEntryKeys, setFavouritedAiEntryKeys] =
    useState<EntryKeyFlags>({});
  const chatAbortControllerRef = useRef<AbortController | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement>(null);
  const latestChatAttachmentsRef = useRef<ChatAttachment[]>([]);
  const latestChatMessagesRef = useRef<ChatMessage[]>([]);
  const localSearchRequestIdRef = useRef(0);
  const recordedFeedbackEventsRef = useRef(new Set<string>());
  const queuedReplayInFlightRef = useRef(false);
  const previousViewModeRef = useRef(viewMode);

  // The AI chat's inline camera viewfinder. It lives only on an open, idle chat
  // view with a free photo slot.
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  if (
    isCameraOpen &&
    (viewMode !== 'chat' ||
      isClosing ||
      isSendingChat ||
      chatAttachments.length >= maxImageCount)
  ) {
    setIsCameraOpen(false);
  }

  // Escape / Android back close the viewfinder before they close the page.
  const handleShellDismiss = useCallback(() => {
    if (isCameraOpen) {
      setIsCameraOpen(false);
      return;
    }
    onClose?.();
  }, [isCameraOpen, onClose]);

  // Close dropdown when clicking outside
  useEffect(() => {
    let cancelled = false;

    const resolveAiChatFeatureFlag = async () => {
      try {
        const { AI_CHAT_RAG_ENABLED } = await loadOpenRouterModule();
        if (!cancelled) {
          setIsAiChatRagEnabled(Boolean(AI_CHAT_RAG_ENABLED));
        }
      } catch {
        if (!cancelled) {
          setIsAiChatRagEnabled(false);
        }
      }
    };

    void resolveAiChatFeatureFlag();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const resolveMaxImageCount = async () => {
      try {
        const { MAX_IMAGE_COUNT } = await loadOpenRouterModule();
        if (!cancelled && Number.isFinite(MAX_IMAGE_COUNT)) {
          setMaxImageCount(Math.max(1, Math.round(MAX_IMAGE_COUNT)));
        }
      } catch {
        if (!cancelled) {
          setMaxImageCount(DEFAULT_MAX_IMAGE_COUNT);
        }
      }
    };

    void resolveMaxImageCount();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: globalThis.MouseEvent) => {
      if (dropdownRef.current && !isEventInside(event, dropdownRef.current)) {
        dispatchUiState({ type: 'set', key: 'isFilterOpen', value: false });
      }
      if (
        favouritesDropdownRef.current &&
        !isEventInside(event, favouritesDropdownRef.current)
      ) {
        dispatchUiState({
          type: 'set',
          key: 'isFavouritesFilterOpen',
          value: false,
        });
      }
      if (
        mealTypeDropdownRef.current &&
        !isEventInside(event, mealTypeDropdownRef.current)
      ) {
        setIsMealTypeMenuOpen(false);
      }
    };

    if (isFilterOpen || isFavouritesFilterOpen || isMealTypeMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () =>
        document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isFilterOpen, isFavouritesFilterOpen, isMealTypeMenuOpen]);

  // Reset state when modal closes
  useEffect(() => {
    if (isClosing) {
      // Clear online search state on close
      setOnlineResults([]);
      setSearchError(null);
      setSearchFallbackUsed(false);
      setSearchErrorsBySource({});
      setActiveSearchSource(FOOD_SEARCH_SOURCE.LOCAL);
      setLocalDbResults([]);
      hasLocalSearchCompletedRef.current = false;
      setHasLocalSearchCompleted(false);
      setLocalSearchError(null);
      setLoadMoreError(null);
      setIsSearching(false);
      setIsLocalSearching(false);
      setIsLocalLoadingMore(false);
      setIsOnlineLoadingMore(false);
      setLoadingFoodId(null);
      setLocalDbOffset(0);
      setHasMoreLocalDbResults(false);
      dispatchUiState({ type: 'set', key: 'viewMode', value: 'search' });
      dispatchUiState({
        type: 'set',
        key: 'favouritesSearchQuery',
        value: '',
      });
      dispatchUiState({ type: 'set', key: 'favouritesSortBy', value: 'name' });
      dispatchUiState({
        type: 'set',
        key: 'favouritesSortOrder',
        value: 'asc',
      });
      dispatchUiState({
        type: 'set',
        key: 'isFavouritesFilterOpen',
        value: false,
      });
      setChatMessages([]);
      setChatInput('');
      setChatPlaceholder(DEFAULT_CHAT_PLACEHOLDER);
      setChatAttachmentErrors([]);
      setExpandedAiEntryKeys({});
      setAiEntryLookupByKey({});
      setLoggedAiEntryKeys({});
      setFavouritedAiEntryKeys({});
      setChatError(null);
      setIsSendingChat(false);
      setQueuedChatMessageIds([]);
      setActiveChatRequest(null);
      setIsBarcodeScanning(false);
      setIsBarcodeLookupPending(false);
      setManualBarcodeInput('');
      setBarcodeToast(null);
      setIsMealTypeMenuOpen(false);
      setIsMealPreviewOpen(false);
      if (barcodeToastTimerRef.current) {
        clearTimeout(barcodeToastTimerRef.current);
        barcodeToastTimerRef.current = null;
      }
      revokeChatAttachments(latestChatAttachmentsRef.current);
      latestChatMessagesRef.current.forEach((message) => {
        revokeChatAttachments(message.attachments);
      });
      setChatAttachments([]);
      forceDeleteConfirmClose();
      forceManualAddConfirmClose();
      forceAddCustomFoodClose();
      forceBarcodeEntryClose();
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (chatAbortControllerRef.current) {
        chatAbortControllerRef.current.abort();
      }
      resetAiLookupSessionCache();
      recordedFeedbackEventsRef.current.clear();
    }
  }, [
    forceDeleteConfirmClose,
    forceManualAddConfirmClose,
    forceAddCustomFoodClose,
    forceBarcodeEntryClose,
    isClosing,
  ]);

  // Keep the request cursor reset if searchMode changes outside button clicks
  // (for example via defaultEntry on open). Tab-switch state resets happen
  // synchronously inside `switchBrowseTab` to avoid a stale intermediate frame.
  useEffect(() => {
    setActiveSearchSource(
      searchMode === 'online'
        ? FOOD_SEARCH_SOURCE.CLOUD
        : FOOD_SEARCH_SOURCE.LOCAL
    );
  }, [searchMode]);

  useEffect(() => {
    if (!isSendingChat) {
      return undefined;
    }

    const timerId = window.setInterval(() => {
      setChatStatusNowMs(Date.now());
    }, 250);

    return () => {
      window.clearInterval(timerId);
    };
  }, [isSendingChat]);

  useEffect(() => {
    const previousViewMode = previousViewModeRef.current;
    if (previousViewMode === 'chat' && viewMode !== 'chat') {
      resetAiLookupSessionCache();
    }

    previousViewModeRef.current = viewMode;
  }, [viewMode]);

  const resolveSourceSearchError = useCallback(
    (errorsBySource: ErrorsBySource | null | undefined) => {
      const cloudMessage = errorsBySource?.[FOOD_SEARCH_SOURCE.CLOUD];

      return cloudMessage || null;
    },
    []
  );

  const runLocalSearch = useCallback(
    async ({ append, offset }: { append: boolean; offset: number }) => {
      const requestId = localSearchRequestIdRef.current + 1;
      localSearchRequestIdRef.current = requestId;

      if (append) {
        setIsLocalLoadingMore(true);
        setLoadMoreError(null);
      } else {
        setIsLocalSearching(true);
        setLocalSearchError(null);
        setLoadMoreError(null);
        setSearchError(null);
      }

      try {
        const result = await searchFoodsLocal({
          query: searchQuery,
          category: selectedCategory,
          subcategory: selectedSubcategory,
          sortBy,
          sortOrder,
          limit: LOCAL_DB_QUERY_PAGE_SIZE,
          offset,
          pinnedFoodIds: resolvedPinnedFoods,
        });

        if (requestId !== localSearchRequestIdRef.current) {
          return;
        }

        const safeResults = Array.isArray(result?.results)
          ? result.results
          : [];

        setActiveSearchSource(FOOD_SEARCH_SOURCE.LOCAL);
        setSearchFallbackUsed(false);
        setSearchErrorsBySource({});
        setOnlineResults([]);
        setLoadMoreError(null);

        setLocalDbResults((previousRows) =>
          append
            ? appendUniqueFoodsById(previousRows, safeResults)
            : safeResults
        );
        setLocalDbOffset(
          Number(result?.nextOffset) || offset + safeResults.length
        );
        setHasMoreLocalDbResults(Boolean(result?.hasMoreLocal));
      } catch (error) {
        if (requestId !== localSearchRequestIdRef.current) {
          return;
        }

        console.error('Local food search error:', error);
        if (append) {
          setLoadMoreError("Couldn't load more foods.");
          return;
        }
        setLocalDbResults([]);
        setOnlineResults([]);
        setLocalSearchError('Local database search failed.');
        setHasMoreLocalDbResults(false);
      } finally {
        if (requestId === localSearchRequestIdRef.current) {
          if (append) {
            setIsLocalLoadingMore(false);
          } else {
            setIsLocalSearching(false);
            hasLocalSearchCompletedRef.current = true;
            setHasLocalSearchCompleted(true);
          }
        }
      }
    },
    [
      resolvedPinnedFoods,
      searchQuery,
      selectedCategory,
      selectedSubcategory,
      sortBy,
      sortOrder,
    ]
  );

  useEffect(() => {
    if (!isOpen || searchMode !== 'local' || viewMode !== 'search') {
      return undefined;
    }

    setLocalDbOffset(0);
    setHasMoreLocalDbResults(false);

    // Only the first search of an open waits for the slide-in; later ones (typing,
    // filters, coming back from Favourites) run immediately. Read from the ref so
    // this effect does not re-run - and re-search - when the flag flips.
    if (hasLocalSearchCompletedRef.current) {
      // Start synchronously, exactly as before: deferring even by a macrotask
      // leaves a frame where nothing is "searching" yet (a no-match query would
      // flash "No foods found" before the skeleton).
      runLocalSearch({ append: false, offset: 0 });
      return undefined;
    }

    const timerId = window.setTimeout(() => {
      runLocalSearch({ append: false, offset: 0 });
    }, FIRST_LOCAL_SEARCH_DELAY_MS);

    return () => window.clearTimeout(timerId);
  }, [isOpen, runLocalSearch, searchMode, viewMode]);

  useEffect(() => {
    const batchSize =
      searchMode === 'online'
        ? ONLINE_RESULT_BATCH_SIZE
        : LOCAL_RESULT_BATCH_SIZE;
    setVisibleResultCount(batchSize);
  }, [
    searchMode,
    viewMode,
    searchQuery,
    selectedCategory,
    selectedSubcategory,
    sortBy,
    sortOrder,
  ]);

  useEffect(() => {
    if (searchMode !== 'local' || !selectedCategory) {
      setLocalSubcategories([]);
      return;
    }

    let cancelled = false;

    fetchLocalSubcategories(selectedCategory)
      .then((subcategories) => {
        if (cancelled) {
          return;
        }
        setLocalSubcategories(
          Array.isArray(subcategories) ? subcategories : []
        );
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }
        console.error('Failed to load local subcategories:', error);
        setLocalSubcategories([]);
      });

    return () => {
      cancelled = true;
    };
  }, [fetchLocalSubcategories, searchMode, selectedCategory]);

  useEffect(() => {
    const uniqueFoodIds = Array.from(
      new Set(
        (resolvedFavourites ?? [])
          .filter(
            (favourite) =>
              favourite &&
              !isRecipeFood(favourite) &&
              favourite.source !== 'user' &&
              favourite.isCustom !== true
          )
          .flatMap(({ foodId }) => (typeof foodId === 'string' ? [foodId] : []))
          .filter(
            (foodId) =>
              foodId.length > 0 &&
              !foodId.startsWith('user_') &&
              !foodId.startsWith('recipe_')
          )
      )
    );

    if (uniqueFoodIds.length === 0) {
      setFavouriteFoodLookup({});
      return;
    }

    let cancelled = false;

    Promise.all(
      uniqueFoodIds.map(async (foodId) => ({
        foodId,
        food: await fetchLocalFoodById(foodId),
      }))
    )
      .then((found) => {
        if (cancelled) {
          return;
        }

        const nextLookup: Record<string, FoodItem> = {};
        found.forEach(({ foodId, food }) => {
          if (food) nextLookup[foodId] = food;
        });
        setFavouriteFoodLookup(nextLookup);
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }
        console.error('Failed to resolve favourite foods:', error);
        setFavouriteFoodLookup({});
      });

    return () => {
      cancelled = true;
    };
  }, [fetchLocalFoodById, resolvedFavourites]);

  useEffect(() => {
    if (!isDeleteConfirmOpen && !isDeleteConfirmClosing) {
      const timeout = setTimeout(() => {
        setPendingDeleteTarget(null);
      }, 0);
      return () => clearTimeout(timeout);
    }
  }, [isDeleteConfirmClosing, isDeleteConfirmOpen]);

  useEffect(() => {
    if (!isDeleteMealEntryConfirmOpen && !isDeleteMealEntryConfirmClosing) {
      const timeout = setTimeout(() => {
        setPendingDeleteMealEntry(null);
      }, 0);
      return () => clearTimeout(timeout);
    }
  }, [isDeleteMealEntryConfirmClosing, isDeleteMealEntryConfirmOpen]);

  useEffect(() => {
    if (!isManualAddConfirmOpen && !isManualAddConfirmClosing) {
      const timeout = setTimeout(() => {
        setPendingManualAdd(null);
      }, 0);
      return () => clearTimeout(timeout);
    }
  }, [isManualAddConfirmClosing, isManualAddConfirmOpen]);

  // Debounced online search. `append` fetches the next server page and appends
  // it to the existing results; a request-id guard drops stale responses so a
  // slow earlier query can never overwrite a newer one.
  const performOnlineSearch = useCallback(
    async (query: string, { append = false }: { append?: boolean } = {}) => {
      if (!query || query.trim().length < 2) {
        onlineSearchRequestIdRef.current += 1;
        onlinePageRef.current = 0;
        setOnlineResults([]);
        setIsSearching(false);
        setIsOnlineLoadingMore(false);
        setSearchFallbackUsed(false);
        setSearchErrorsBySource({});
        setActiveSearchSource(FOOD_SEARCH_SOURCE.CLOUD);
        setHasMoreOnlineResults(false);
        setLoadMoreError(null);
        return;
      }

      if (!isOnline) {
        onlineSearchRequestIdRef.current += 1;
        if (append) {
          setLoadMoreError('You are offline. Connect to load more foods.');
        } else {
          setOnlineResults([]);
          setSearchError('You are offline. Connect to search online foods.');
          setHasMoreOnlineResults(false);
        }
        setIsSearching(false);
        setIsOnlineLoadingMore(false);
        return;
      }

      const requestId = onlineSearchRequestIdRef.current + 1;
      onlineSearchRequestIdRef.current = requestId;
      const page = append ? Math.max(onlinePageRef.current + 1, 1) : 1;

      if (append) {
        setIsOnlineLoadingMore(true);
        setLoadMoreError(null);
      } else {
        setIsSearching(true);
        setIsOnlineLoadingMore(false);
        setHasMoreOnlineResults(false);
        setLoadMoreError(null);
        setSearchError(null);
      }

      try {
        const result = await searchFoodsOnline({
          query,
          onlinePage: page,
          onlinePageSize: ONLINE_SEARCH_PAGE_SIZE,
        });

        if (requestId !== onlineSearchRequestIdRef.current) {
          return;
        }

        const safeResults = Array.isArray(result?.results)
          ? result.results
          : [];

        setOnlineResults((prev) => {
          if (!append) {
            return safeResults;
          }
          const seenIds = new Set(
            prev.map((food) => food?.id).filter((id) => Boolean(id))
          );
          return [
            ...prev,
            ...safeResults.filter((food) => !seenIds.has(food?.id)),
          ];
        });
        onlinePageRef.current = page;
        setHasMoreOnlineResults(safeResults.length >= ONLINE_SEARCH_PAGE_SIZE);
        setActiveSearchSource(result?.source || FOOD_SEARCH_SOURCE.CLOUD);
        setSearchFallbackUsed(Boolean(result?.fallbackUsed));
        setSearchErrorsBySource(result?.errorsBySource || {});
        setLoadMoreError(null);
        if (append) {
          const appendSourceError = resolveSourceSearchError(
            result?.errorsBySource
          );
          if (appendSourceError) {
            setLoadMoreError(appendSourceError);
          }
        } else {
          setSearchError(resolveSourceSearchError(result?.errorsBySource));
        }
      } catch (error) {
        if (requestId !== onlineSearchRequestIdRef.current) {
          return;
        }
        console.error('Online search error:', error);
        if (append) {
          setLoadMoreError("Couldn't load more online results.");
          return;
        }
        setSearchError(
          getErrorMessage(error, 'Search failed. Please try again.')
        );
        setOnlineResults([]);
      } finally {
        if (requestId === onlineSearchRequestIdRef.current) {
          setIsSearching(false);
          setIsOnlineLoadingMore(false);
        }
      }
    },
    [isOnline, resolveSourceSearchError]
  );

  // Handle search query changes with debouncing for online mode
  useEffect(() => {
    if (searchMode !== 'online') return;

    // Invalidate any in-flight response for the previous query/window so it can
    // never resolve into state after the query changed.
    onlineSearchRequestIdRef.current += 1;
    onlinePageRef.current = 0;

    // Clear previous timeout
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    // Short queries clear through the same performOnlineSearch path — scheduled
    // like the normal debounce so results, loading flags and the paging cursor
    // reset consistently (and are cancelable by the effect cleanup).
    if (searchQuery.trim().length < 2) {
      searchTimeoutRef.current = setTimeout(() => {
        performOnlineSearch(searchQuery);
      }, 0);
      return;
    }

    // Set loading state immediately for feedback
    setIsSearching(true);

    // Debounce the actual API call
    searchTimeoutRef.current = setTimeout(() => {
      performOnlineSearch(searchQuery);
    }, DEBOUNCE_DELAY);

    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, [searchQuery, searchMode, performOnlineSearch]);

  // When switching in/out of online mode, drop any in-flight online response
  // and reset the paging cursor. Results/loading flags are reset by the next
  // performOnlineSearch call (fresh query or short-query reset).
  useEffect(() => {
    onlineSearchRequestIdRef.current += 1;
    onlinePageRef.current = 0;
  }, [searchMode]);

  // Handle selecting an online food (cache and select)
  const handleOnlineFoodSelect = async (previewFood: OnlineFood) => {
    setLoadingFoodId(previewFood.id);
    setSearchError(null);

    try {
      const fullFood = previewFood;

      if (resolvedUpdateCachedFoods) {
        const updatedCache = addToFoodCache(resolvedCachedFoods, fullFood);
        const trimmedCache = trimFoodCache(updatedCache, 200);
        resolvedUpdateCachedFoods(trimmedCache);
      }

      // Pass to parent
      onSelectFood?.(fullFood);
    } catch (error) {
      console.error('Failed to fetch food details:', error);
      setSearchError(getErrorMessage(error, 'Failed to load food details'));
    } finally {
      setLoadingFoodId(null);
    }
  };

  const resolveBarcodeErrorMessage = useCallback((error: unknown) => {
    if (error instanceof OpenFoodFactsError) {
      return error.message;
    }

    if (error instanceof BarcodeScannerError) {
      return error.message;
    }

    return 'Unable to read that barcode. Please try again.';
  }, []);

  const showBarcodeToast = useCallback(
    (message: string, tone: ToastTone = 'info', durationMs = 2600) => {
      if (barcodeToastTimerRef.current) {
        clearTimeout(barcodeToastTimerRef.current);
      }

      setBarcodeToast({ id: Date.now(), message, tone });

      if (durationMs > 0) {
        barcodeToastTimerRef.current = setTimeout(() => {
          setBarcodeToast(null);
          barcodeToastTimerRef.current = null;
        }, durationMs);
      }
    },
    []
  );

  const clearBarcodeToast = useCallback(() => {
    if (barcodeToastTimerRef.current) {
      clearTimeout(barcodeToastTimerRef.current);
      barcodeToastTimerRef.current = null;
    }
    setBarcodeToast(null);
  }, []);

  const activeBarcodeStatusToastMessage = useMemo(() => {
    if (isBarcodeScanning) {
      return 'Scanning barcode…';
    }

    if (isBarcodeLookupPending) {
      return 'Searching product database…';
    }

    return null;
  }, [isBarcodeLookupPending, isBarcodeScanning]);

  const lookupBarcodeAndSelectFood = useCallback(
    async (
      rawBarcode: string,
      { closeEntryModal = false }: { closeEntryModal?: boolean } = {}
    ) => {
      const cleanedBarcode = String(rawBarcode ?? '').replace(/\D/g, '');
      if (!cleanedBarcode || cleanedBarcode.length < 8) {
        showBarcodeToast(
          'Please enter a valid barcode (at least 8 digits).',
          'error'
        );
        return false;
      }

      if (!isOnline) {
        showBarcodeToast(
          'You are offline. Connect to the internet to look up barcodes.',
          'error'
        );
        return false;
      }

      clearBarcodeToast();
      setIsBarcodeLookupPending(true);

      try {
        const fullFood = await searchOpenFoodFactsBarcode(cleanedBarcode);

        if (resolvedUpdateCachedFoods) {
          const updatedCache = addToFoodCache(resolvedCachedFoods, fullFood);
          const trimmedCache = trimFoodCache(updatedCache, 200);
          resolvedUpdateCachedFoods(trimmedCache);
        }

        onSelectFood?.(fullFood);

        if (closeEntryModal) {
          requestBarcodeEntryClose();
        }

        setManualBarcodeInput('');
        showBarcodeToast(
          'Product found. Choose a portion to continue.',
          'info'
        );
        return true;
      } catch (error) {
        console.error('Barcode lookup error:', error);
        showBarcodeToast(resolveBarcodeErrorMessage(error), 'error');
        return false;
      } finally {
        setIsBarcodeLookupPending(false);
      }
    },
    [
      isOnline,
      onSelectFood,
      requestBarcodeEntryClose,
      resolveBarcodeErrorMessage,
      clearBarcodeToast,
      resolvedCachedFoods,
      resolvedUpdateCachedFoods,
      showBarcodeToast,
    ]
  );

  const handleBarcodeScanClick = useCallback(async () => {
    clearBarcodeToast();

    if (!isOnline) {
      showBarcodeToast(
        'You are offline. Connect to the internet to look up barcodes.',
        'error'
      );
      return;
    }

    if (!canUseNativeBarcodeScanner()) {
      openBarcodeEntry();
      return;
    }

    setIsBarcodeScanning(true);

    try {
      const result = await scanNativeBarcode();
      await lookupBarcodeAndSelectFood(result?.barcode ?? '');
    } catch (error) {
      if (error instanceof BarcodeScannerError && error.code === 'CANCELLED') {
        return;
      }

      console.error('Native barcode scan error:', error);
      showBarcodeToast(resolveBarcodeErrorMessage(error), 'error');
    } finally {
      setIsBarcodeScanning(false);
    }
  }, [
    clearBarcodeToast,
    isOnline,
    lookupBarcodeAndSelectFood,
    openBarcodeEntry,
    resolveBarcodeErrorMessage,
    showBarcodeToast,
  ]);

  const handleManualBarcodeSubmit = useCallback(() => {
    lookupBarcodeAndSelectFood(manualBarcodeInput, { closeEntryModal: true });
  }, [lookupBarcodeAndSelectFood, manualBarcodeInput]);

  useLayoutEffect(() => {
    if (!isOpen) {
      hasAppliedDefaultEntryRef.current = false;
      return;
    }

    if (hasAppliedDefaultEntryRef.current) {
      return;
    }

    hasAppliedDefaultEntryRef.current = true;

    const selectedDefault = normalizeFoodSearchDefaultEntry(
      resolvedFoodSearchDefaultEntry
    );

    if (selectedDefault === 'search_local') {
      dispatchUiState({ type: 'set', key: 'viewMode', value: 'search' });
      dispatchUiState({ type: 'set', key: 'searchMode', value: 'local' });
      return;
    }

    if (selectedDefault === 'search_online') {
      dispatchUiState({ type: 'set', key: 'viewMode', value: 'search' });
      dispatchUiState({ type: 'set', key: 'searchMode', value: 'online' });
      return;
    }

    if (selectedDefault === 'recents') {
      dispatchUiState({ type: 'set', key: 'viewMode', value: 'recents' });
      return;
    }

    if (selectedDefault === 'favourites') {
      dispatchUiState({ type: 'set', key: 'viewMode', value: 'favourites' });
      return;
    }

    if (selectedDefault === 'chat') {
      dispatchUiState({ type: 'set', key: 'viewMode', value: 'chat' });
      return;
    }

    if (selectedDefault === 'manual_entry') {
      onOpenManualEntry?.();
      return;
    }

    if (selectedDefault === 'barcode') {
      void handleBarcodeScanClick();
    }
  }, [
    dispatchUiState,
    handleBarcodeScanClick,
    isOpen,
    onOpenManualEntry,
    resolvedFoodSearchDefaultEntry,
  ]);

  // Long-press handlers
  const handlePressStart = (
    foodId: string,
    event?: PointerEvent<HTMLElement>
  ) => {
    if (event?.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    setLongPressingId(foodId);
    skipNextClickRef.current = false;

    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
    }

    longPressTimerRef.current = setTimeout(() => {
      if (resolvedTogglePin) {
        resolvedTogglePin(foodId);
        skipNextClickRef.current = true;
        // They found the gesture - the helper has done its job.
        setIsPinHintVisible(false);
      }
      setLongPressingId(null);
      longPressTimerRef.current = null;
    }, LONG_PRESS_DURATION);
  };

  const handlePressEnd = (shouldResetSkip = false) => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    setLongPressingId(null);

    if (shouldResetSkip) {
      skipNextClickRef.current = false;
    }
  };

  const handleFoodClick = (food: FoodItem) => {
    if (skipNextClickRef.current) {
      skipNextClickRef.current = false;
      return;
    }

    onSelectFood?.(food);
  };

  const handleFavouriteInstantAdd = (
    favourite: FoodFavourite,
    event?: CardEvent
  ) => {
    event?.stopPropagation();

    const entryId = entryIdRef.current;
    entryIdRef.current += 1;

    const foodEntry: FoodEntry = {
      id: entryId,
      foodId: favourite.foodId,
      name: favourite.name || 'Custom Food',
      brand: favourite.brand || null,
      ...(favourite.category ? { category: favourite.category } : {}),
      calories: favourite.calories || 0,
      protein: favourite.protein || 0,
      carbs: favourite.carbs || 0,
      fats: favourite.fats || 0,
      fiber: favourite.fiber ?? null,
      sodium: favourite.sodium ?? null,
      saturatedFats: favourite.saturatedFats ?? null,
      sugars: favourite.sugars ?? null,
      grams: favourite.grams || null,
      timestamp: new Date().toISOString(),
    };

    onSelectFavourite?.(foodEntry);
  };

  const resolveFoodById = (foodId: string | null | undefined) => {
    if (!foodId) return null;
    // A favourited recipe resolves to the LIVE recipe, so editing the recipe
    // updates what the favourite shows; a deleted recipe falls back to the
    // favourite's own saved snapshot.
    return favouriteFoodLookup[foodId] ?? recipeFoodsById[foodId] ?? null;
  };
  const toPer100g = (value: number, grams: number | null | undefined) => {
    if (!grams || grams <= 0) return 0;
    return Math.round((value / grams) * 100 * 10) / 10;
  };

  const buildDisplayFood = (favourite: FoodFavourite) => {
    if (!favourite) return null;

    if (favourite.foodId) {
      const dbFood = resolveFoodById(favourite.foodId);
      if (dbFood) {
        return {
          ...dbFood,
          savedGrams: favourite.grams,
          savedCalories: favourite.calories,
          savedProtein: favourite.protein,
          savedCarbs: favourite.carbs,
          savedFats: favourite.fats,
          savedFiber: favourite.fiber ?? null,
          savedSodium: favourite.sodium ?? null,
          savedSaturatedFats: favourite.saturatedFats ?? null,
          savedSugars: favourite.sugars ?? null,
        };
      }
    }

    const savedGrams = favourite.grams ?? 0;
    const hasGrams = savedGrams > 0;
    return {
      id: String(favourite.id),
      foodId: favourite.foodId,
      name: favourite.name || 'Custom Food',
      brand: favourite.brand || null,
      category: favourite.category || 'supplements',
      isCustom: favourite.isCustom ?? true,
      per100g: favourite.per100g || {
        calories: hasGrams
          ? Math.round(((favourite.calories ?? 0) / savedGrams) * 100)
          : 0,
        protein: hasGrams
          ? toPer100g(favourite.protein || 0, favourite.grams)
          : 0,
        carbs: hasGrams ? toPer100g(favourite.carbs || 0, favourite.grams) : 0,
        fats: hasGrams ? toPer100g(favourite.fats || 0, favourite.grams) : 0,
        fiber:
          hasGrams && favourite.fiber != null
            ? toPer100g(Number(favourite.fiber) || 0, favourite.grams)
            : null,
        sodium:
          hasGrams && favourite.sodium != null
            ? toPer100g(Number(favourite.sodium) || 0, favourite.grams)
            : null,
        saturatedFats:
          hasGrams && favourite.saturatedFats != null
            ? toPer100g(Number(favourite.saturatedFats) || 0, favourite.grams)
            : null,
        sugars:
          hasGrams && favourite.sugars != null
            ? toPer100g(Number(favourite.sugars) || 0, favourite.grams)
            : null,
      },
      portions: favourite.portions || [],
      savedGrams: favourite.grams,
      savedCalories: favourite.calories,
      savedProtein: favourite.protein,
      savedCarbs: favourite.carbs,
      savedFats: favourite.fats,
      savedFiber: favourite.fiber ?? null,
      savedSodium: favourite.sodium ?? null,
      savedSaturatedFats: favourite.saturatedFats ?? null,
      savedSugars: favourite.sugars ?? null,
    };
  };

  const handleFavouriteEdit = (favourite: FoodFavourite, event?: CardEvent) => {
    event?.stopPropagation();

    const displayFood = buildDisplayFood(favourite);
    if (!displayFood) return;

    onEditFavourite?.(displayFood, favourite);
  };

  // An AI estimate without a weight has no per-100 g values, so the portion
  // wheel would scale it to zero: it is logged as saved, like a manual one.
  const hasPortionBasis = (favourite: FoodFavourite) =>
    Boolean(favourite.per100g) ||
    Number(favourite.grams) > 0 ||
    resolveFoodById(favourite.foodId) != null;

  const handleFavouriteCardClick = (
    favourite: FoodFavourite,
    isManual: boolean,
    event?: CardEvent
  ) => {
    event?.stopPropagation();

    if (isManual || !hasPortionBasis(favourite)) {
      setPendingManualAdd(favourite);
      openManualAddConfirm();
      return;
    }

    handleFavouriteEdit(favourite, event);
  };

  // Project saved recipes live into the Favourites tab alongside normal & custom
  // food favourites so every user-created item lives in Favourites and stays
  // editable from one place (without freezing stale recipe nutrition in the
  // favourites list). Any legacy favourite referencing a live recipe is replaced
  // by the live projection.
  const combinedFavourites = useMemo((): ListedFavourite[] => {
    const baseFavourites = Array.isArray(resolvedFavourites)
      ? resolvedFavourites.filter(
          (fav) => fav && !(fav.foodId && recipeFoodsById[fav.foodId])
        )
      : [];

    const liveRecipeFavourites = recipeFoods.map((recipeFood) => {
      const perServing = scaleMacrosFromPer100g(
        recipeFood.per100g,
        recipeFood.servingGrams
      );
      return {
        id: recipeFood.id,
        foodId: recipeFood.id,
        recipeId: recipeFood.id,
        name: recipeFood.name,
        brand: null,
        category: recipeFood.category,
        tags: recipeFood.tags,
        grams: getRecipeStartGrams(recipeFood) ?? recipeFood.servingGrams,
        calories: perServing.calories,
        protein: perServing.protein,
        carbs: perServing.carbs,
        fats: perServing.fats,
        fiber: perServing.fiber,
        sodium: perServing.sodium,
        saturatedFats: perServing.saturatedFats,
        sugars: perServing.sugars,
        servings: recipeFood.servings,
        servingGrams: recipeFood.servingGrams,
        isCustom: true,
        isRecipe: true,
        source: 'recipe',
        per100g: recipeFood.per100g,
        portions: recipeFood.portions,
      };
    });

    return [...baseFavourites, ...liveRecipeFavourites];
  }, [recipeFoods, recipeFoodsById, resolvedFavourites]);

  const sortedFavourites = useMemo(() => {
    let results = combinedFavourites.filter(Boolean);
    const parsedFavQuery = parseSearchQuery(favouritesSearchQuery);

    // Apply search filter (multi-word, inverted USDA names, plurals, brand/tags)
    if (parsedFavQuery) {
      results = results.filter((fav) =>
        matchesFoodSearchQuery(parsedFavQuery, fav)
      );
    }

    // Apply sorting (relevance-first while searching on the default name sort)
    if (
      parsedFavQuery &&
      favouritesSortBy === 'name' &&
      favouritesSortOrder === 'asc'
    ) {
      const scoreByFav = new Map<ListedFavourite, number>();
      results.forEach((fav) => {
        scoreByFav.set(fav, scoreLocalNameRelevance(parsedFavQuery, fav));
      });
      return [...results].sort((a, b) => {
        const scoreA = scoreByFav.get(a) ?? 0;
        const scoreB = scoreByFav.get(b) ?? 0;
        if (scoreA !== scoreB) {
          return scoreB - scoreA;
        }
        return (a.name || '').localeCompare(b.name || '');
      });
    }

    results = [...results].sort((a, b) => {
      let compareValue = 0;

      if (favouritesSortBy === 'name') {
        const nameA = (a.name || '').toLowerCase();
        const nameB = (b.name || '').toLowerCase();
        compareValue = nameA.localeCompare(nameB);
      } else {
        const aValue = a[favouritesSortBy] || 0;
        const bValue = b[favouritesSortBy] || 0;
        compareValue = aValue - bValue;
      }

      return favouritesSortOrder === 'asc' ? compareValue : -compareValue;
    });

    return results;
  }, [
    combinedFavourites,
    favouritesSearchQuery,
    favouritesSortBy,
    favouritesSortOrder,
  ]);

  const hasFavourites = sortedFavourites.length > 0;

  const resolvedMealEntries = useMemo(
    () => (Array.isArray(mealNutritionEntries) ? mealNutritionEntries : []),
    [mealNutritionEntries]
  );

  const resolvedMealType = useMemo(
    () => getMealTypeById(selectedMealType || 'other'),
    [selectedMealType]
  );

  const mealTypeLabel = selectedMealType
    ? resolvedMealType.label
    : 'Select meal';

  const resolvedMealTypeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const mealTypeId of MEAL_TYPE_ORDER) {
      if (
        mealTypeItemCounts &&
        Object.prototype.hasOwnProperty.call(mealTypeItemCounts, mealTypeId)
      ) {
        counts[mealTypeId] = Number(mealTypeItemCounts[mealTypeId]) || 0;
      } else if (mealTypeId === selectedMealType) {
        counts[mealTypeId] = resolvedMealEntries.length;
      } else {
        counts[mealTypeId] = 0;
      }
    }
    return counts;
  }, [mealTypeItemCounts, resolvedMealEntries.length, selectedMealType]);

  // Measure the natural (capped) width of the current label and write it to
  // the frame imperatively so CSS transitions width immediately on meal switch
  // instead of snapping when AnimatePresence swaps nodes.
  useLayoutEffect(() => {
    const frame = mealLabelFrameRef.current;
    const sizer = mealLabelSizerRef.current;
    if (!frame || !sizer) {
      return undefined;
    }

    const measure = () => {
      const computedWidth = Number.parseFloat(
        window.getComputedStyle(sizer).width
      );
      const rawWidth =
        Number.isFinite(computedWidth) && computedWidth > 0
          ? computedWidth
          : sizer.offsetWidth;
      const nextWidth = Math.ceil(rawWidth);
      if (nextWidth > 0) {
        frame.style.width = `${nextWidth}px`;
      }
    };

    measure();

    if (typeof ResizeObserver !== 'function') {
      return undefined;
    }

    const observer = new ResizeObserver(measure);
    observer.observe(sizer);

    return () => {
      observer.disconnect();
    };
  }, [mealTypeLabel, isOpen]);

  const handleSwitchMealType = useCallback(
    (mealTypeId: string) => {
      if (!mealTypeId) {
        return;
      }
      onSwitchMealType?.(mealTypeId);
      setIsMealTypeMenuOpen(false);
    },
    [onSwitchMealType]
  );

  const handleEditMealEntry = useCallback(
    (entry: FoodEntry) => {
      if (!selectedMealType || !entry?.id) {
        return;
      }
      onEditMealEntry?.(selectedMealType, entry.id);
      setIsMealPreviewOpen(false);
    },
    [onEditMealEntry, selectedMealType]
  );

  const handleDeleteMealEntry = useCallback(
    (entry: FoodEntry) => {
      if (!selectedMealType || !entry?.id) {
        return;
      }
      setPendingDeleteMealEntry(entry);
      openDeleteMealEntryConfirm();
    },
    [openDeleteMealEntryConfirm, selectedMealType]
  );

  useEffect(() => {
    const previousCount = previousMealEntryCountRef.current;
    const currentCount = resolvedMealEntries.length;

    if (previousCount === null) {
      previousMealEntryCountRef.current = currentCount;
      return;
    }

    if (previousCount !== currentCount) {
      setIsMealCountFlashing(true);

      if (mealCountFlashTimeoutRef.current) {
        clearTimeout(mealCountFlashTimeoutRef.current);
      }

      mealCountFlashTimeoutRef.current = setTimeout(() => {
        setIsMealCountFlashing(false);
        mealCountFlashTimeoutRef.current = null;
      }, 420);
    }

    previousMealEntryCountRef.current = currentCount;
  }, [resolvedMealEntries.length]);

  useEffect(() => {
    latestChatAttachmentsRef.current = chatAttachments;
  }, [chatAttachments]);

  useEffect(() => {
    latestChatMessagesRef.current = chatMessages;
  }, [chatMessages]);

  // Cleanup timer on unmount
  useEffect(() => {
    const recordedFeedbackEvents = recordedFeedbackEventsRef.current;

    return () => {
      if (barcodeToastTimerRef.current) {
        clearTimeout(barcodeToastTimerRef.current);
        barcodeToastTimerRef.current = null;
      }
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
      }
      if (mealCountFlashTimeoutRef.current) {
        clearTimeout(mealCountFlashTimeoutRef.current);
        mealCountFlashTimeoutRef.current = null;
      }
      if (chatAbortControllerRef.current) {
        chatAbortControllerRef.current.abort();
      }
      resetAiLookupSessionCache();
      recordedFeedbackEvents.clear();
      revokeChatAttachments(latestChatAttachmentsRef.current);
      latestChatMessagesRef.current.forEach((message) => {
        revokeChatAttachments(message.attachments);
      });
    };
  }, []);

  // Edge fade for the scrollable action-button row (`.fade-scroll-x` in
  // index.css). Strength per side is derived from the scroll position and written
  // straight onto the element - no state, so scrolling never re-renders this
  // 3,800-line modal. A ramp only shows on a side that actually has more content,
  // and eases in over the first/last 16px of travel.
  const updateActionFade = useCallback(() => {
    if (!actionScrollEl) return;
    const maxScroll = actionScrollEl.scrollWidth - actionScrollEl.clientWidth;
    const left = Math.min(1, Math.max(0, actionScrollEl.scrollLeft / 16));
    const right = Math.min(
      1,
      Math.max(0, (maxScroll - actionScrollEl.scrollLeft) / 16)
    );
    actionScrollEl.style.setProperty('--fade-left', left.toFixed(2));
    actionScrollEl.style.setProperty('--fade-right', right.toFixed(2));
  }, [actionScrollEl]);

  useEffect(() => {
    if (!actionScrollEl) return undefined;
    updateActionFade();
    // The row's width changes without a scroll event (the Search pill expands to
    // reveal "Add"), so watch the box sizes too.
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(updateActionFade);
    observer.observe(actionScrollEl);
    if (actionScrollEl.firstElementChild) {
      observer.observe(actionScrollEl.firstElementChild);
    }
    return () => observer.disconnect();
  }, [actionScrollEl, updateActionFade]);

  const localCategoryOptions = useMemo(
    () =>
      buildLocalCategoryOptions(
        FOOD_CATEGORIES,
        resolvedCachedFoods.length > 0,
        recipeFoods.length > 0
      ),
    [recipeFoods.length, resolvedCachedFoods]
  );

  const categoryOptions =
    searchMode === 'online' ? ONLINE_FOOD_CATEGORIES : localCategoryOptions;

  // Get unique subcategories for selected category
  const availableSubcategories = useMemo(() => {
    if (!selectedCategory) return [];

    if (searchMode === 'online') {
      return buildOnlineServingOptions({
        category: selectedCategory,
        foods: onlineResults,
      });
    }

    // Include both local DB-derived and cached foods
    return buildLocalSubcategories({
      category: selectedCategory,
      foods: [...localDbResults, ...resolvedCachedFoods, ...customFoods],
      catalogSubcategories: localSubcategories,
    });
  }, [
    customFoods,
    localDbResults,
    localSubcategories,
    selectedCategory,
    searchMode,
    onlineResults,
    resolvedCachedFoods,
  ]);

  // Apply search, filter, and sort for LOCAL mode
  const localSearchResults = useMemo(
    () =>
      buildLocalFoodList({
        foods: mergeFoodsById(localDbResults, resolvedCachedFoods, customFoods),
        query: searchQuery,
        category: selectedCategory,
        subcategory: selectedSubcategory,
        sortBy,
        sortOrder,
        pinnedIds: resolvedPinnedFoods,
      }),
    [
      customFoods,
      localDbResults,
      resolvedCachedFoods,
      searchQuery,
      selectedCategory,
      selectedSubcategory,
      sortBy,
      sortOrder,
      resolvedPinnedFoods,
    ]
  );

  const onlineSearchResults = useMemo(
    () =>
      buildOnlineFoodList({
        foods: onlineResults,
        query: searchQuery,
        category: selectedCategory,
        subcategory: selectedSubcategory,
        sortBy,
        sortOrder,
      }),
    [
      onlineResults,
      searchQuery,
      selectedCategory,
      selectedSubcategory,
      sortBy,
      sortOrder,
    ]
  );

  // Current results based on selected browse mode
  const displayResults =
    searchMode === 'local' ? localSearchResults : onlineSearchResults;

  const visibleDisplayResults = useMemo(
    () => displayResults.slice(0, visibleResultCount),
    [displayResults, visibleResultCount]
  );

  // Skeleton rules for local and online lists:
  //  - initial load (or empty list): full shimmer skeleton;
  //  - refining a query with rows already on screen: keep showing the current
  //    rows softly dimmed with a slim progress bar instead of flashing a
  //    skeleton on every keystroke.
  const isFirstLocalLoad = searchMode === 'local' && !hasLocalSearchCompleted;
  const showLocalSkeleton =
    searchMode === 'local' &&
    (isFirstLocalLoad ||
      (isLocalSearching && visibleDisplayResults.length === 0));
  const showOnlineSkeleton =
    searchMode === 'online' && isSearching && onlineResults.length === 0;
  const isRefreshingResults =
    (searchMode === 'local' &&
      isLocalSearching &&
      !isFirstLocalLoad &&
      visibleDisplayResults.length > 0) ||
    (searchMode === 'online' && isSearching && onlineResults.length > 0);

  // One-time pin helper: shown the first time real result rows are on screen,
  // recorded as seen immediately (so it never returns, even if the modal is
  // closed mid-hint), and faded by a timer or by the first successful pin.
  // Visibility is derived in render; the effect only writes the store flag and
  // arms the timer callback. `hasPinHintShown` is a local latch because the
  // persisted flag lands a render later.
  const canShowPinHint =
    isOpen &&
    !isClosing &&
    viewMode === 'search' &&
    !showLocalSkeleton &&
    visibleDisplayResults.length > 0;
  if (canShowPinHint && !hasSeenPinHint && !hasPinHintShown) {
    setHasPinHintShown(true);
    setIsPinHintVisible(true);
  }

  useEffect(() => {
    if (!isPinHintVisible) return undefined;
    markPinHintSeen?.();
    const timer = setTimeout(
      () => setIsPinHintVisible(false),
      PIN_HINT_DURATION_MS
    );
    return () => clearTimeout(timer);
  }, [isPinHintVisible, markPinHintSeen]);

  const hasMoreResults =
    visibleResultCount < displayResults.length ||
    (searchMode === 'local' && hasMoreLocalDbResults) ||
    (searchMode === 'online' && hasMoreOnlineResults);

  const handleLoadMoreResults = useCallback(() => {
    if (!isOpen || viewMode !== 'search') {
      return;
    }

    const batchSize =
      searchMode === 'online'
        ? ONLINE_RESULT_BATCH_SIZE
        : LOCAL_RESULT_BATCH_SIZE;

    const nextVisibleCount = Math.min(
      visibleResultCount + batchSize,
      displayResults.length + batchSize
    );
    // Keep room for the next fetched page instead of clamping to the current
    // `displayResults.length` (online batch size > page size).
    setVisibleResultCount((current) =>
      Math.min(current + batchSize, displayResults.length + batchSize)
    );

    // Reveal in-memory rows before requesting the next SQLite page.
    if (searchMode === 'local' && nextVisibleCount < displayResults.length) {
      return;
    }

    if (
      searchMode === 'local' &&
      !isLocalSearching &&
      !isLocalLoadingMore &&
      hasMoreLocalDbResults
    ) {
      runLocalSearch({ append: true, offset: localDbOffset });
      return;
    }

    if (
      searchMode === 'online' &&
      !isSearching &&
      !isOnlineLoadingMore &&
      hasMoreOnlineResults
    ) {
      void performOnlineSearch(searchQuery, { append: true });
    }
  }, [
    displayResults.length,
    hasMoreLocalDbResults,
    hasMoreOnlineResults,
    isLocalLoadingMore,
    isLocalSearching,
    isOnlineLoadingMore,
    isOpen,
    isSearching,
    localDbOffset,
    performOnlineSearch,
    runLocalSearch,
    searchMode,
    searchQuery,
    viewMode,
    visibleResultCount,
  ]);

  const isLoadingMoreResults = isLocalLoadingMore || isOnlineLoadingMore;
  const canAutoLoadMore =
    isOpen &&
    !isClosing &&
    viewMode === 'search' &&
    hasMoreResults &&
    !showLocalSkeleton &&
    !showOnlineSkeleton &&
    !isLoadingMoreResults &&
    !loadMoreError &&
    !(searchMode === 'local' && isLocalSearching) &&
    !(searchMode === 'online' && isSearching);

  useInfiniteScrollSentinel({
    scrollContainerRef: resultsScrollRef,
    sentinelRef: loadMoreSentinelRef,
    onLoadMore: handleLoadMoreResults,
    enabled: canAutoLoadMore,
    resetKey: `${searchMode}:${visibleDisplayResults.length}:${displayResults.length}:${localDbOffset}`,
  });

  const clearFilters = () => {
    setSelectedCategory(null);
    setSelectedSubcategory(null);
    setSortBy('name');
    setSortOrder('asc');
  };

  const hasActiveFilters =
    Boolean(selectedCategory || selectedSubcategory) ||
    sortBy !== 'name' ||
    sortOrder !== 'asc';

  const hasActiveFavouritesFilters =
    favouritesSortBy !== 'name' || favouritesSortOrder !== 'asc';

  const clearFavouritesFilters = () => {
    setFavouritesSortBy('name');
    setFavouritesSortOrder('asc');
  };

  const getFavouritesSortLabel = () => {
    const labels: Record<FoodSortKey, string> = {
      name: 'Name',
      calories: units.energy.noun,
      protein: 'Protein',
      carbs: 'Carbs',
      fats: 'Fats',
    };
    const orderLabel = favouritesSortOrder === 'asc' ? '↑' : '↓';
    return `${labels[favouritesSortBy]} ${orderLabel}`;
  };

  const getSortLabel = () =>
    formatSortLabel(sortBy, sortOrder, units.energy.noun);

  const isSearchAddExpanded =
    viewMode === 'search' || viewMode === 'favourites';
  const toggleSegmentIndex =
    viewMode === 'favourites' ? 2 : searchMode === 'online' ? 1 : 0;

  const switchBrowseTab = useCallback(
    (nextViewMode: ViewMode, nextSearchMode = searchMode) => {
      if (
        nextViewMode === 'search' &&
        nextSearchMode === 'online' &&
        !isOnline
      ) {
        return;
      }

      const nextIndex =
        nextViewMode === 'favourites' ? 2 : nextSearchMode === 'online' ? 1 : 0;
      if (nextIndex !== toggleSegmentIndex) {
        setBrowsePanelDirection(nextIndex > toggleSegmentIndex ? 1 : -1);
      }

      if (nextViewMode === 'search' && nextSearchMode !== searchMode) {
        if (searchTimeoutRef.current) {
          clearTimeout(searchTimeoutRef.current);
          searchTimeoutRef.current = null;
        }
        onlineSearchRequestIdRef.current += 1;
        onlinePageRef.current = 0;

        setSearchError(null);
        setSearchFallbackUsed(false);
        setSearchErrorsBySource({});
        setLocalSearchError(null);
        setLoadMoreError(null);
        setIsOnlineLoadingMore(false);
        setHasMoreOnlineResults(false);
        dispatchUiState({ type: 'set', key: 'selectedCategory', value: null });
        dispatchUiState({
          type: 'set',
          key: 'selectedSubcategory',
          value: null,
        });
        dispatchUiState({ type: 'set', key: 'isFilterOpen', value: false });

        if (nextSearchMode === 'online') {
          setOnlineResults([]);
          setActiveSearchSource(FOOD_SEARCH_SOURCE.CLOUD);
          setIsSearching(searchQuery.trim().length >= 2);
        } else {
          setOnlineResults([]);
          setActiveSearchSource(FOOD_SEARCH_SOURCE.LOCAL);
          setIsSearching(false);
        }
        dispatchUiState({
          type: 'set',
          key: 'searchMode',
          value: nextSearchMode,
        });
      }

      dispatchUiState({ type: 'set', key: 'viewMode', value: nextViewMode });
    },
    [isOnline, searchMode, searchQuery, toggleSegmentIndex]
  );

  const activeBrowseTab = viewMode === 'favourites' ? 'favourites' : searchMode;
  const browsePanelEnterClass = prefersReducedMotion
    ? ''
    : browsePanelDirection >= 0
      ? 'food-browse-enter-right'
      : 'food-browse-enter-left';

  const resizeChatTextarea = useCallback(() => {
    const textarea = chatTextareaRef.current;
    if (!textarea) return;

    textarea.style.height = '0px';
    // The chat textarea grows with Density too (its `max-h-28` class is a
    // spacing unit); mirror the same multiplier on the JS clamp.
    const density = parseFloat(
      window
        .getComputedStyle(document.documentElement)
        .getPropertyValue('--density')
    );
    const maxHeight =
      CHAT_TEXTAREA_MAX_HEIGHT * (Number.isFinite(density) ? density : 1);
    const nextHeight = Math.min(textarea.scrollHeight, maxHeight);
    textarea.style.height = `${nextHeight}px`;
  }, []);

  useEffect(() => {
    resizeChatTextarea();
  }, [chatInput, resizeChatTextarea]);

  const handleAddAttachmentFiles = useCallback(
    async (fileList: FileList | File[] | null) => {
      const files = Array.from(fileList || []);
      if (files.length === 0) return;

      setChatError(null);
      const nextErrors: ChatAttachmentError[] = [];

      let validateAttachment:
        OpenRouterModule['validateAttachmentFile'] | null = null;
      try {
        const { validateAttachmentFile } = await loadOpenRouterModule();
        validateAttachment = validateAttachmentFile;
      } catch {
        setChatError('AI tools are unavailable right now. Please try again.');
        return;
      }

      setChatAttachments((prev) => {
        const remainingSlots = Math.max(maxImageCount - prev.length, 0);
        const acceptedFiles = files.slice(0, remainingSlots);
        const nextAttachments = [...prev];

        acceptedFiles.forEach((file) => {
          try {
            validateAttachment(file);
            nextAttachments.push(createChatAttachment(file));
          } catch (error) {
            nextErrors.push({
              id: `attachment-error-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name: file?.name || 'Attachment',
              message: getErrorMessage(error, 'Invalid image attachment'),
            });
          }
        });

        if (files.length > acceptedFiles.length) {
          files.slice(remainingSlots).forEach((file) => {
            nextErrors.push({
              id: `attachment-error-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name: file?.name || 'Attachment',
              message: `You can attach up to ${maxImageCount} images per message.`,
            });
          });
        }

        return nextAttachments;
      });

      if (nextErrors.length > 0) {
        setChatAttachmentErrors((prev) => [...nextErrors, ...prev].slice(0, 8));
      }
    },
    [maxImageCount]
  );

  const removeAttachmentError = useCallback((errorId: string) => {
    setChatAttachmentErrors((prev) =>
      prev.filter((entry) => entry.id !== errorId)
    );
  }, []);

  const updateMessageById = useCallback(
    (messageId: string, updater: (message: ChatMessage) => ChatMessage) => {
      setChatMessages((prev) =>
        prev.map((message) =>
          message.id === messageId ? (updater(message) ?? message) : message
        )
      );
    },
    []
  );

  const queueChatMessageForReplay = useCallback(
    (messageId: string) => {
      if (!messageId) {
        return;
      }

      setQueuedChatMessageIds((prev) => {
        if (prev.includes(messageId)) {
          return prev;
        }
        return [...prev, messageId];
      });

      updateMessageById(messageId, (current) => ({
        ...current,
        status: 'queued',
        error: null,
      }));
    },
    [updateMessageById]
  );

  const removeAttachment = useCallback((attachmentId: string) => {
    setChatAttachments((prev) => {
      const attachment = prev.find((item) => item.id === attachmentId);
      revokeChatAttachment(attachment);
      return prev.filter((item) => item.id !== attachmentId);
    });
  }, []);

  const focusChatComposer = useCallback(() => {
    requestAnimationFrame(() => {
      chatTextareaRef.current?.focus();
      resizeChatTextarea();
    });
  }, [resizeChatTextarea]);

  const copyChatText = useCallback(async (text: string) => {
    const resolvedText = typeof text === 'string' ? text.trim() : '';
    if (!resolvedText) return;

    try {
      if (!window.navigator?.clipboard?.writeText) {
        throw new Error('Clipboard unavailable');
      }

      await window.navigator.clipboard.writeText(resolvedText);
      setChatError(null);
    } catch {
      setChatError('Copy failed. Your browser blocked clipboard access.');
    }
  }, []);

  // Category an AI entry is saved/logged under. Shares one resolver with the chat
  // card's tag (`utils/food/aiCategory.ts`) so the two never disagree; 'custom' is
  // only the *saved* fallback when nothing at all is known (the card shows no tag).
  const resolveAiCategory = useCallback(
    (entry: AiFoodEntry, lookupMeta: AiLookupMeta | null = null) =>
      resolveAiEntryCategory(entry, lookupMeta) ?? 'custom',
    []
  );

  const resolveAiSubcategory = useCallback(
    (lookupMeta: AiLookupMeta | null = null) => {
      const matchedSubcategory = String(
        lookupMeta?.matchedFood?.subcategory || ''
      ).trim();
      return matchedSubcategory || 'ai_estimate';
    },
    []
  );

  const getFinalizedLookupMeta = useCallback(
    (entry: AiFoodEntry, entryKey: string) => {
      if (!entryKey) {
        return null;
      }

      if (entry?.lookupMeta && typeof entry.lookupMeta === 'object') {
        return entry.lookupMeta;
      }

      return aiEntryLookupByKey[entryKey] || null;
    },
    [aiEntryLookupByKey]
  );

  const toggleAiEntryExpansion = useCallback(
    (_entry: AiFoodEntry, entryKey: string) => {
      setExpandedAiEntryKeys((prev) => ({
        ...prev,
        [entryKey]: !prev[entryKey],
      }));
    },
    []
  );

  const parseEntryKeyMessageId = useCallback(
    (entryKey: string) => parseLookupContextEntryKeyMessageId(entryKey),
    []
  );

  const recordImplicitFeedbackForEntry = useCallback(
    async ({
      entry,
      entryKey,
      eventType,
      lookupMeta = null,
    }: {
      entry: AiFoodEntry;
      entryKey: string;
      eventType: string;
      lookupMeta?: AiLookupMeta | null;
    }) => {
      if (!entryKey || !eventType) {
        return;
      }

      const dedupeKey = `${eventType}:${entryKey}`;
      if (recordedFeedbackEventsRef.current.has(dedupeKey)) {
        return;
      }
      recordedFeedbackEventsRef.current.add(dedupeKey);

      const resolvedLookup =
        lookupMeta || getFinalizedLookupMeta(entry, entryKey);

      void recordRagImplicitFeedback({
        eventType,
        messageId: parseEntryKeyMessageId(entryKey),
        entryKey,
        source: resolvedLookup?.usedSource || entry?.source || 'estimate',
        confidence:
          resolvedLookup?.matchConfidence || entry?.confidence || 'low',
        category: resolveAiCategory(entry, resolvedLookup),
      }).catch(() => {});
    },
    [getFinalizedLookupMeta, parseEntryKeyMessageId, resolveAiCategory]
  );

  const loadComposerDraft = useCallback(
    ({
      text = '',
      attachments = [],
    }: Partial<Pick<ChatMessage, 'text' | 'attachments'>>) => {
      setChatInput(text);
      setChatError(null);
      setChatAttachments((prev) => {
        revokeChatAttachments(prev);
        return attachments.map((attachment) =>
          cloneChatAttachmentForDraft(attachment)
        );
      });
      focusChatComposer();
    },
    [focusChatComposer]
  );

  const handleEditUserMessage = useCallback(
    (message: ChatMessage) => {
      loadComposerDraft({
        text: message?.text || '',
        attachments: message?.attachments || [],
      });
    },
    [loadComposerDraft]
  );

  const handleReuseUserAttachments = useCallback(
    (message: ChatMessage) => {
      if (
        !Array.isArray(message?.attachments) ||
        message.attachments.length === 0
      )
        return;

      setChatError(null);
      setChatAttachments((prev) => {
        const remainingSlots = Math.max(maxImageCount - prev.length, 0);
        const cloned = message.attachments
          .slice(0, remainingSlots)
          .map((attachment) => cloneChatAttachmentForDraft(attachment));

        if (message.attachments.length > cloned.length) {
          setChatError(
            `You can attach up to ${maxImageCount} images per message.`
          );
        }

        return [...prev, ...cloned];
      });
      focusChatComposer();
    },
    [focusChatComposer, maxImageCount]
  );

  const submitChatRequest = useCallback(
    async ({
      text,
      attachments,
      userMessageId = null,
      beforeMessageId = null,
      assistantPlaceholderId = null,
    }: ChatRequest) => {
      if (isSendingChat) return;

      const trimmedText = typeof text === 'string' ? text.trim() : '';
      if (!trimmedText && attachments.length === 0) {
        setChatError('Type a message or attach at least one image.');
        return;
      }

      setChatError(null);
      setIsSendingChat(true);
      const requestId = createChatRequestId();
      setActiveChatRequest({
        userMessageId,
        assistantPlaceholderId,
        requestId,
        startedAtMs: Date.now(),
        currentStage: isAiChatRagEnabled
          ? CHAT_REQUEST_STAGE.EXTRACTION
          : CHAT_REQUEST_STAGE.PROCESSING,
      });

      const transitionRequestStage = (nextStage: ChatRequestStage) => {
        setActiveChatRequest((previousRequest) => {
          if (!previousRequest || previousRequest.requestId !== requestId) {
            return previousRequest;
          }

          if (previousRequest.currentStage === nextStage) {
            return previousRequest;
          }

          return {
            ...previousRequest,
            currentStage: nextStage,
          };
        });
      };

      const requestStartedAt = getNowMs();
      let extractionSchemaVersion: string | null = null;
      let resultSchemaVersion: string | null = null;
      let OpenRouterErrorClass: OpenRouterModule['OpenRouterError'] | null =
        null;

      const controller = new window.AbortController();
      chatAbortControllerRef.current = controller;

      try {
        const openRouterModule = await loadOpenRouterModule();
        const {
          fetchMacrosWithGrounding,
          sendOpenRouterMessage,
          sendOpenRouterExtraction,
          sendOpenRouterPresentation,
          OpenRouterError,
        } = openRouterModule;
        OpenRouterErrorClass = OpenRouterError;

        const assistantMessageId =
          assistantPlaceholderId || `assistant-${Date.now()}`;

        const pipelineResult = await runRagChatPipeline({
          message: trimmedText,
          files: attachments.map((attachment) => attachment.file),
          chatMessages,
          beforeMessageId,
          assistantMessageId,
          isOnline,
          enableRag: isAiChatRagEnabled,
          displayUnits: units.preferences,
          signal: controller.signal,
          modules: {
            fetchMacrosWithGrounding,
            sendOpenRouterMessage,
            sendOpenRouterExtraction,
            sendOpenRouterPresentation,
            OpenRouterError,
          },
          lookupOptions: {
            allowGroundingFallback: false,
            enableDeferredGrounding: true,
            localLimit: 25,
            onlinePageSize: 20,
          },
          onStageChange: transitionRequestStage,
          telemetry: {
            recordRagStageLatency,
            recordRagExtractionOutcome,
            recordRagLookupStats,
            recordRagPresentationNameDrift,
            recordRagPresentationIssues,
            recordRagTokenUsage,
          },
        });

        const result = pipelineResult.result;
        const lookupContext = pipelineResult.lookupContext || null;
        const hasLookupContext = Boolean(lookupContext);
        resultSchemaVersion =
          pipelineResult.schemaVersion ||
          pipelineResult.extractionSchemaVersion;
        extractionSchemaVersion = pipelineResult.extractionSchemaVersion;
        if (userMessageId) {
          updateMessageById(userMessageId, (message) => ({
            ...message,
            status: 'sent',
            error: null,
          }));
          setQueuedChatMessageIds((prev) =>
            prev.filter((queuedId) => queuedId !== userMessageId)
          );
        }

        const assistantMessage = createAssistantChatMessage({
          id: assistantMessageId,
          text: result.text,
          foodParser:
            result?.foodParser?.messageType === 'food_entries' &&
            Array.isArray(result?.foodParser?.entries)
              ? {
                  ...result.foodParser,
                  entries: mergeEntriesWithLookupContext({
                    entries: result.foodParser.entries,
                    messageId: assistantMessageId,
                    lookupContext: hasLookupContext ? lookupContext : null,
                  }),
                }
              : (result.foodParser ?? null),
          status: 'sent',
          replyToUserMessageId: userMessageId,
        });

        setChatMessages((prev) => {
          if (assistantPlaceholderId) {
            return prev.map((message) =>
              message.id === assistantPlaceholderId ? assistantMessage : message
            );
          }

          return [...prev.slice(-CHAT_HISTORY_MESSAGE_LIMIT), assistantMessage];
        });

        if (hasLookupContext) {
          setAiEntryLookupByKey((prev) => ({
            ...prev,
            ...lookupContext,
          }));
        }

        void recordRagStageLatency({
          stage: 'endToEnd',
          durationMs: getNowMs() - requestStartedAt,
          schemaVersion: resultSchemaVersion || extractionSchemaVersion,
        }).catch(() => {});
      } catch (error) {
        const message = resolveChatRequestErrorMessage({
          error,
          OpenRouterErrorClass,
        });

        if (assistantPlaceholderId) {
          updateMessageById(assistantPlaceholderId, (assistantMessage) => ({
            ...assistantMessage,
            status: 'error',
            error: message,
          }));
        } else if (userMessageId) {
          if (!isOnline) {
            queueChatMessageForReplay(userMessageId);
          } else {
            updateMessageById(userMessageId, (userMessage) => ({
              ...userMessage,
              status: 'error',
              error: message,
            }));
            setQueuedChatMessageIds((prev) =>
              prev.filter((queuedId) => queuedId !== userMessageId)
            );
          }
        } else {
          setChatError(message);
        }
      } finally {
        setIsSendingChat(false);
        setActiveChatRequest(null);
        chatAbortControllerRef.current = null;
      }
    },
    [
      chatMessages,
      isOnline,
      isAiChatRagEnabled,
      isSendingChat,
      queueChatMessageForReplay,
      units.preferences,
      updateMessageById,
    ]
  );

  useEffect(() => {
    if (!isOnline || isSendingChat || queuedReplayInFlightRef.current) {
      return;
    }

    const nextQueuedId = queuedChatMessageIds[0];
    if (!nextQueuedId) {
      return;
    }

    const queuedMessage = chatMessages.find(
      (message) => message.id === nextQueuedId && message.role === 'user'
    );

    if (!queuedMessage) {
      setQueuedChatMessageIds((prev) =>
        prev.filter((queuedId) => queuedId !== nextQueuedId)
      );
      return;
    }

    queuedReplayInFlightRef.current = true;
    updateMessageById(nextQueuedId, (message) => ({
      ...message,
      status: 'sending',
      error: null,
    }));

    void submitChatRequest({
      text: queuedMessage.text || '',
      attachments: queuedMessage.attachments || [],
      userMessageId: queuedMessage.id,
    }).finally(() => {
      queuedReplayInFlightRef.current = false;
    });
  }, [
    chatMessages,
    isOnline,
    isSendingChat,
    queuedChatMessageIds,
    submitChatRequest,
    updateMessageById,
  ]);

  const sendChat = useCallback(async () => {
    if (isSendingChat) return;

    const currentText = chatInput;
    const currentAttachments = [...chatAttachments];
    const trimmedText = currentText.trim();

    if (!trimmedText && currentAttachments.length === 0) {
      setChatError('Type a message or attach at least one image.');
      return;
    }

    const latestAssistantBatch = findLatestEntryBatch(chatMessages);

    if (latestAssistantBatch) {
      const entries = latestAssistantBatch.entries;
      const keyedEntries = entries.map((entry, index) => ({
        entry,
        entryKey: buildLookupContextEntryKey(
          latestAssistantBatch.id,
          index,
          entry?.name
        ),
      }));

      const actedEntries = keyedEntries.filter(
        ({ entryKey }) =>
          loggedAiEntryKeys[entryKey] || favouritedAiEntryKeys[entryKey]
      );
      const unactedEntries = keyedEntries.filter(
        ({ entryKey }) =>
          !loggedAiEntryKeys[entryKey] && !favouritedAiEntryKeys[entryKey]
      );

      if (unactedEntries.length > 0) {
        unactedEntries.forEach(({ entry, entryKey }) => {
          void recordImplicitFeedbackForEntry({
            entry,
            entryKey,
            eventType: 'query_again_reject',
          });
        });
      }

      if (actedEntries.length > 0 && unactedEntries.length > 0) {
        unactedEntries.forEach(({ entry, entryKey }) => {
          void recordImplicitFeedbackForEntry({
            entry,
            entryKey,
            eventType: 'partial_batch_reject',
          });
        });
      }
    }

    const userMessageId = `user-${Date.now()}`;
    const shouldQueue = !isOnline;
    const userMessage = createUserChatMessage({
      id: userMessageId,
      text: currentText,
      attachments: currentAttachments,
      status: shouldQueue ? 'queued' : 'sending',
    });

    setChatMessages((prev) => [
      ...prev.slice(-CHAT_HISTORY_MESSAGE_LIMIT),
      userMessage,
    ]);
    setChatInput('');
    setChatPlaceholder(DEFAULT_CHAT_PLACEHOLDER);
    setChatAttachments([]);
    setChatAttachmentErrors([]);
    setChatError(null);

    if (shouldQueue) {
      setQueuedChatMessageIds((prev) => [...prev, userMessageId]);
      setChatError(
        'Message queued offline. It will send automatically once reconnected.'
      );
      return;
    }

    await submitChatRequest({
      text: currentText,
      attachments: currentAttachments,
      userMessageId,
    });
  }, [
    chatAttachments,
    chatInput,
    chatMessages,
    favouritedAiEntryKeys,
    isOnline,
    isSendingChat,
    loggedAiEntryKeys,
    recordImplicitFeedbackForEntry,
    submitChatRequest,
  ]);

  const retryUserMessage = useCallback(
    async (
      message: ChatMessage,
      { asDraft = false }: { asDraft?: boolean } = {}
    ) => {
      if (!message) return;

      if (asDraft) {
        loadComposerDraft({
          text: message.text || '',
          attachments: message.attachments || [],
        });
        return;
      }

      if (!isOnline) {
        queueChatMessageForReplay(message.id);
        setChatError(
          'Message queued offline. It will send automatically once reconnected.'
        );
        return;
      }

      updateMessageById(message.id, (current) => ({
        ...current,
        status: 'sending',
        error: null,
      }));

      await submitChatRequest({
        text: message.text || '',
        attachments: message.attachments || [],
        userMessageId: message.id,
      });
    },
    [
      isOnline,
      loadComposerDraft,
      queueChatMessageForReplay,
      submitChatRequest,
      updateMessageById,
    ]
  );

  const regenerateAssistantReply = useCallback(
    async (assistantMessage: ChatMessage) => {
      if (!assistantMessage?.replyToUserMessageId || isSendingChat) return;

      const sourceUserMessage = chatMessages.find(
        (message) => message.id === assistantMessage.replyToUserMessageId
      );
      if (!sourceUserMessage) return;

      const placeholderId = `assistant-${Date.now()}`;
      const placeholderMessage = createAssistantChatMessage({
        id: placeholderId,
        text: '',
        status: 'sending',
        replyToUserMessageId: sourceUserMessage.id,
      });

      setChatMessages((prev) => [
        ...prev.slice(-CHAT_HISTORY_MESSAGE_LIMIT),
        placeholderMessage,
      ]);

      await submitChatRequest({
        text: sourceUserMessage.text || '',
        attachments: sourceUserMessage.attachments || [],
        beforeMessageId: sourceUserMessage.id,
        assistantPlaceholderId: placeholderId,
        userMessageId: sourceUserMessage.id,
      });
    },
    [chatMessages, isSendingChat, submitChatRequest]
  );

  const answerClarification = useCallback(
    (message: ChatMessage) => {
      const question = message?.foodParser?.followUpQuestion?.trim() || '';
      if (question) {
        setChatPlaceholder(question);
        focusChatComposer();
      }
    },
    [focusChatComposer]
  );

  const stopChatRequest = useCallback(() => {
    chatAbortControllerRef.current?.abort();
  }, []);

  const handleChatInputPaste = useCallback(
    (event: ClipboardEvent<HTMLTextAreaElement>) => {
      const clipboardData = event.clipboardData;
      const imageFiles = Array.from(clipboardData?.items || [])
        .filter(
          (item) => item.kind === 'file' && item.type.startsWith('image/')
        )
        .map((item) => item.getAsFile())
        .filter(Boolean);

      if (imageFiles.length === 0) {
        return;
      }

      event.preventDefault();

      const pastedText = clipboardData?.getData('text/plain') || '';
      if (pastedText) {
        const textarea = chatTextareaRef.current;
        const start = textarea?.selectionStart ?? chatInput.length;
        const end = textarea?.selectionEnd ?? chatInput.length;

        setChatInput((prev) => {
          const nextValue = `${prev.slice(0, start)}${pastedText}${prev.slice(end)}`;
          requestAnimationFrame(() => {
            if (textarea) {
              const cursor = start + pastedText.length;
              textarea.selectionStart = cursor;
              textarea.selectionEnd = cursor;
            }
          });
          return nextValue;
        });
      }

      handleAddAttachmentFiles(imageFiles);
    },
    [chatInput.length, handleAddAttachmentFiles]
  );

  const buildAiFoodEntry = useCallback(
    (
      entry: AiFoodEntry,
      index = 0,
      entryKey: string | null = null,
      providedLookupMeta: AiLookupMeta | null = null
    ) => {
      if (!entry?.name) {
        return null;
      }

      const entryId = entryIdRef.current;
      entryIdRef.current += 1;

      const lookupMeta =
        providedLookupMeta || (entryKey ? aiEntryLookupByKey[entryKey] : null);
      // True only when verification built the card's numbers from the database.
      const usedLookupNutrition =
        lookupMeta?.verificationMethod === 'lookup_per100g';

      return {
        id: entryId,
        foodId: `ai_${Date.now()}_${index}`,
        name: entry.name,
        category: resolveAiCategory(entry, lookupMeta),
        subcategory: resolveAiSubcategory(lookupMeta),
        ...buildAiEntryNutrition(entry),
        source: 'ai',
        aiLookupUsed: usedLookupNutrition,
        aiLookupSource: usedLookupNutrition
          ? lookupMeta.usedSource || null
          : null,
        timestamp: new Date().toISOString(),
      };
    },
    [aiEntryLookupByKey, entryIdRef, resolveAiCategory, resolveAiSubcategory]
  );

  const buildAiSourceFood = useCallback((foodEntry: FoodEntry) => {
    if (!foodEntry?.name) {
      return null;
    }

    const grams = Number(foodEntry.grams);
    const divisor = Number.isFinite(grams) && grams > 0 ? grams / 100 : null;

    return {
      id: foodEntry.foodId,
      name: foodEntry.name,
      category: foodEntry.category || 'custom',
      subcategory: foodEntry.subcategory || 'ai_estimate',
      source: 'ai',
      per100g:
        divisor && divisor > 0
          ? {
              calories: Math.round(foodEntry.calories / divisor),
              protein: Math.round((foodEntry.protein / divisor) * 10) / 10,
              carbs: Math.round((foodEntry.carbs / divisor) * 10) / 10,
              fats: Math.round((foodEntry.fats / divisor) * 10) / 10,
              fiber:
                foodEntry.fiber != null
                  ? Math.max(0, Number(foodEntry.fiber) / divisor)
                  : null,
              sodium:
                foodEntry.sodium != null
                  ? Math.max(0, Number(foodEntry.sodium) / divisor)
                  : null,
              saturatedFats:
                foodEntry.saturatedFats != null
                  ? Math.max(0, Number(foodEntry.saturatedFats) / divisor)
                  : null,
              sugars:
                foodEntry.sugars != null
                  ? Math.max(0, Number(foodEntry.sugars) / divisor)
                  : null,
            }
          : null,
      portions: [],
    };
  }, []);

  const handleLogAiEntry = useCallback(
    async (
      entry: AiFoodEntry,
      entryKey: string,
      {
        closeModal = false,
        index = 0,
      }: { closeModal?: boolean; index?: number } = {
        closeModal: false,
        index: 0,
      }
    ) => {
      if (!entryKey || loggedAiEntryKeys[entryKey]) {
        return;
      }

      const lookupMeta = getFinalizedLookupMeta(entry, entryKey);
      const foodEntry = buildAiFoodEntry(entry, index, entryKey, lookupMeta);
      if (!foodEntry) return;

      onSelectFavourite?.(foodEntry, { closeModal });

      setLoggedAiEntryKeys((prev) => ({
        ...prev,
        [entryKey]: true,
      }));

      recordAcceptedAiFoodLookup({
        entry,
        lookupMeta,
      });

      void recordImplicitFeedbackForEntry({
        entry,
        entryKey,
        eventType: closeModal ? 'log_exit_accept' : 'log_accept',
        lookupMeta,
      });
    },
    [
      buildAiFoodEntry,
      loggedAiEntryKeys,
      onSelectFavourite,
      recordImplicitFeedbackForEntry,
      getFinalizedLookupMeta,
    ]
  );

  const handleSaveAiFavourite = useCallback(
    async (entry: AiFoodEntry, entryKey: string, index = 0) => {
      if (!entryKey || favouritedAiEntryKeys[entryKey]) {
        return;
      }

      const lookupMeta = getFinalizedLookupMeta(entry, entryKey);
      const foodEntry = buildAiFoodEntry(entry, index, entryKey, lookupMeta);
      if (!foodEntry) return;

      const sourceFood = buildAiSourceFood(foodEntry);
      onSaveAsFavourite?.(foodEntry, sourceFood);

      setFavouritedAiEntryKeys((prev) => ({
        ...prev,
        [entryKey]: true,
      }));

      recordAcceptedAiFoodLookup({
        entry,
        lookupMeta,
      });

      void recordImplicitFeedbackForEntry({
        entry,
        entryKey,
        eventType: 'save_favourite_accept',
        lookupMeta,
      });
    },
    [
      buildAiFoodEntry,
      buildAiSourceFood,
      favouritedAiEntryKeys,
      onSaveAsFavourite,
      recordImplicitFeedbackForEntry,
      getFinalizedLookupMeta,
    ]
  );

  useEffect(() => {
    if (!isClosing) {
      return;
    }

    const latestAssistantBatch = findLatestEntryBatch(chatMessages);

    if (!latestAssistantBatch) {
      return;
    }

    latestAssistantBatch.entries.forEach((entry, index) => {
      const entryKey = buildLookupContextEntryKey(
        latestAssistantBatch.id,
        index,
        entry?.name
      );
      const hasAction =
        loggedAiEntryKeys[entryKey] || favouritedAiEntryKeys[entryKey];

      if (!hasAction) {
        void recordImplicitFeedbackForEntry({
          entry,
          entryKey,
          eventType: 'ignored_no_action',
        });
      }
    });
  }, [
    chatMessages,
    favouritedAiEntryKeys,
    isClosing,
    loggedAiEntryKeys,
    recordImplicitFeedbackForEntry,
  ]);

  const handleLogAllAiEntries = useCallback(
    async (messageId: string, entries: AiFoodEntry[], closeModal = false) => {
      if (!Array.isArray(entries) || entries.length === 0) return;

      const unloggedEntries = entries
        .map((entry, index) => ({
          entry,
          entryIndex: index,
          entryKey: buildLookupContextEntryKey(messageId, index, entry?.name),
        }))
        .filter(({ entryKey }) => !loggedAiEntryKeys[entryKey]);

      for (let index = 0; index < unloggedEntries.length; index += 1) {
        const { entry, entryIndex, entryKey } = unloggedEntries[index];
        const isLast = index === unloggedEntries.length - 1;
        await handleLogAiEntry(entry, entryKey, {
          closeModal: closeModal && isLast,
          index: entryIndex,
        });
      }
    },
    [handleLogAiEntry, loggedAiEntryKeys]
  );

  const handleChatInputKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendChat();
    }
  };

  useEffect(() => {
    if (viewMode !== 'chat') return;
    chatScrollRef.current?.scrollTo({
      top: chatScrollRef.current.scrollHeight,
      behavior: resolveScrollBehavior('smooth'),
    });
  }, [chatMessages, chatAttachments, viewMode]);

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={handleShellDismiss}
      fullHeight
      overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch!"
      contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col overflow-x-hidden pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      {/* Using anything outside the chat releases the camera (the barcode
          scanner needs it, and other sheets would cover the preview). */}
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0"
        onClickCapture={() => setIsCameraOpen(false)}
      >
        <div className="flex items-center gap-3 min-w-0">
          <FullscreenBackButton onClick={() => onClose?.()} />
          <h3 className="text-foreground font-bold text-xl leading-tight truncate">
            Add Food
          </h3>
        </div>

        <div
          role="group"
          aria-label="Meal actions"
          className={FULLSCREEN_HEADER_PILL_CLASS}
        >
          <div className="relative" ref={mealTypeDropdownRef}>
            <button
              type="button"
              onClick={() => setIsMealTypeMenuOpen((previous) => !previous)}
              className="group/btn flex items-center justify-center gap-1.5 rounded-l-xl px-3 py-2 text-sm font-semibold text-primary-foreground transition-colors active:bg-white/15 focus-ring md:hover:bg-white/10"
            >
              <Utensils
                size={16}
                aria-hidden="true"
                className="shrink-0 opacity-90 transition-transform group-active/btn:scale-90"
              />
              <span
                ref={mealLabelFrameRef}
                style={{
                  transition: prefersReducedMotion
                    ? undefined
                    : 'width 260ms cubic-bezier(0.32, 0.72, 0, 1)',
                }}
                className="relative inline-flex max-w-24 shrink-0 overflow-hidden md:max-w-29"
              >
                <span
                  ref={mealLabelSizerRef}
                  aria-hidden="true"
                  className="invisible max-w-24 shrink-0 overflow-hidden text-ellipsis whitespace-nowrap pointer-events-none select-none md:max-w-29"
                >
                  {mealTypeLabel}
                </span>
                <span className="absolute inset-0 transition-transform group-active/btn:scale-95">
                  <AnimatePresence initial={false}>
                    <motion.span
                      key={`meal-type-${mealTypeLabel}`}
                      initial={
                        prefersReducedMotion
                          ? false
                          : { opacity: 0, y: 6, filter: 'blur(1px)' }
                      }
                      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0, transition: { duration: 0 } }
                          : { opacity: 0, y: -6, filter: 'blur(1px)' }
                      }
                      transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
                      className="absolute inset-0 truncate text-left"
                    >
                      {mealTypeLabel}
                    </motion.span>
                  </AnimatePresence>
                </span>
              </span>
              <ChevronDown
                size={14}
                aria-hidden="true"
                className={`shrink-0 opacity-85 transition-transform ${
                  isMealTypeMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <AnimatePresence>
              {isMealTypeMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: [0.4, 0, 0.2, 1] }}
                  className="absolute right-0 top-full mt-2 w-56 max-h-72 overflow-y-auto rounded-lg border border-border bg-surface text-foreground shadow-2xl z-50"
                >
                  <div className="p-2 space-y-1">
                    {MEAL_TYPE_ORDER.map((mealTypeId) => {
                      const option = getMealTypeById(mealTypeId);
                      const OptionIcon = option.icon;
                      const isActive = selectedMealType === mealTypeId;
                      const itemCount = resolvedMealTypeCounts[mealTypeId] || 0;
                      return (
                        <button
                          key={mealTypeId}
                          type="button"
                          onClick={() => handleSwitchMealType(mealTypeId)}
                          aria-label={`${option.label}, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`}
                          className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm transition-all text-left pressable-card focus-ring ${
                            isActive
                              ? 'bg-accent-blue text-primary-foreground'
                              : 'text-foreground md:hover:bg-surface-highlight'
                          }`}
                        >
                          <OptionIcon
                            size={15}
                            aria-hidden="true"
                            className="shrink-0"
                          />
                          <span className="truncate">{option.label}</span>
                          <span
                            aria-hidden="true"
                            className={`ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 text-xs font-bold leading-none tabular-nums ${
                              isActive
                                ? itemCount > 0
                                  ? 'bg-black/20 text-primary-foreground'
                                  : 'bg-black/20 text-primary-foreground/80'
                                : itemCount > 0
                                  ? 'bg-foreground/10 text-foreground'
                                  : 'bg-foreground/5 text-muted'
                            }`}
                          >
                            {itemCount}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <FullscreenHeaderActionDivider />

          <button
            type="button"
            onClick={() => setIsMealPreviewOpen(true)}
            data-flashing={isMealCountFlashing ? 'true' : 'false'}
            className={`group/btn flex items-center justify-center gap-1.5 rounded-r-xl px-3 py-2 text-sm font-semibold text-primary-foreground transition-colors duration-300 active:bg-white/15 focus-ring md:hover:bg-white/10 ${
              isMealCountFlashing ? 'bg-white/25' : ''
            }`}
          >
            <span className="transition-transform group-active/btn:scale-95">
              In meal
            </span>
            <span className="inline-flex min-w-5 items-center justify-center rounded-md bg-black/20 px-1.5 py-0.5 text-xs font-bold leading-none text-primary-foreground tabular-nums transition-transform group-active/btn:scale-95">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={`meal-count-${resolvedMealEntries.length}`}
                  initial={{ opacity: 0, y: 6, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.9 }}
                  transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
                >
                  {resolvedMealEntries.length}
                </motion.span>
              </AnimatePresence>
            </span>
          </button>
        </div>
      </div>

      <div className="flex-1 fullscreen-body bg-surface border-t border-border overflow-y-auto flex flex-col">
        {/* Action Buttons - Always on top */}
        <div
          className="px-4 pt-4 pb-3 border-b border-border"
          onClickCapture={() => setIsCameraOpen(false)}
        >
          <div className="relative overflow-hidden">
            <div
              ref={setActionScrollEl}
              onScroll={updateActionFade}
              className="fade-scroll-x relative overflow-x-auto touch-action-pan-x scrollbar-hide"
            >
              <div className="flex gap-2 w-max mx-2 py-2">
                {/* Search + Add Food as single pill when search is active */}
                <motion.div
                  className="relative flex items-center bg-primary rounded-full shadow-md overflow-hidden"
                  initial={false}
                  layout
                  transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                >
                  <motion.button
                    onClick={() => setViewMode('search')}
                    aria-label="Search"
                    whileTap={{ scale: 0.98 }}
                    whileHover={{ y: -1 }}
                    className={`relative flex items-center gap-2 px-3 py-2 text-sm font-semibold transition-all whitespace-nowrap border rounded-full ${
                      isSearchAddExpanded
                        ? 'text-primary-foreground border-[rgb(var(--action-border)/0.7)] bg-primary'
                        : 'text-primary-foreground/80 border-transparent md:hover:text-primary-foreground'
                    }`}
                  >
                    <Search size={16} />
                    <span>Search</span>
                  </motion.button>

                  {/* Add Food button - animate width + slide in to push layout */}
                  <motion.div
                    className="overflow-hidden"
                    initial={false}
                    animate={
                      isSearchAddExpanded
                        ? {
                            maxWidth: 160,
                            opacity: 1,
                            pointerEvents: 'auto',
                          }
                        : {
                            maxWidth: 0,
                            opacity: 0,
                            marginLeft: 0,
                            pointerEvents: 'none',
                          }
                    }
                    transition={{ type: 'spring', stiffness: 300, damping: 28 }}
                    style={{ display: 'inline-flex' }}
                  >
                    <motion.button
                      onClick={handleOpenAddCustomFood}
                      aria-label="Add Food"
                      whileHover={{ y: -2 }}
                      whileTap={{ scale: 0.99 }}
                      className="flex items-center gap-2 px-3 py-2 text-primary-foreground/80 md:hover:text-primary-foreground text-sm font-semibold transition-colors whitespace-nowrap press-feedback focus-ring"
                    >
                      <Plus size={16} />
                      <span className="whitespace-nowrap">Add</span>
                    </motion.button>
                  </motion.div>
                </motion.div>

                <button
                  onClick={() => setViewMode('recents')}
                  aria-label="Recents"
                  className={`shrink-0 flex items-center gap-2 px-3 py-2 bg-primary md:hover:brightness-110 text-primary-foreground rounded-full text-sm font-semibold transition-all shadow-md whitespace-nowrap press-feedback focus-ring border ${
                    viewMode === 'recents'
                      ? 'border-[rgb(var(--action-border)/0.7)]'
                      : 'border-transparent'
                  }`}
                >
                  <History size={16} />
                  <span>Recents</span>
                </button>

                <button
                  onClick={() => setViewMode('chat')}
                  aria-label="AI Chat"
                  className={`shrink-0 flex items-center gap-2 px-3 py-2 bg-primary md:hover:brightness-110 text-primary-foreground rounded-full text-sm font-semibold transition-all shadow-md whitespace-nowrap press-feedback focus-ring border ${
                    viewMode === 'chat'
                      ? 'border-[rgb(var(--action-border)/0.7)]'
                      : 'border-transparent'
                  }`}
                >
                  <Sparkles size={16} />
                  <span>AI Chat</span>
                </button>

                <button
                  onClick={onOpenManualEntry}
                  aria-label="Manual Entry"
                  className="shrink-0 flex items-center gap-2 px-3 py-2 bg-primary md:hover:brightness-110 text-primary-foreground rounded-full text-sm font-semibold transition-all shadow-md whitespace-nowrap press-feedback focus-ring border border-transparent"
                >
                  <Edit3 size={16} />
                  <span>Manual Entry</span>
                </button>

                <button
                  onClick={handleBarcodeScanClick}
                  aria-label="Barcode Scan"
                  disabled={isBarcodeScanning || isBarcodeLookupPending}
                  className="shrink-0 flex items-center gap-2 px-3 py-2 bg-primary md:hover:brightness-110 text-primary-foreground rounded-full text-sm font-semibold transition-all shadow-md whitespace-nowrap press-feedback focus-ring border border-transparent disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <ScanBarcode size={16} />
                  <span>Barcode Scan</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <AnimatePresence>
          {activeBarcodeStatusToastMessage ? (
            <motion.div
              key={`barcode-status-${activeBarcodeStatusToastMessage}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.16, ease: [0.4, 0, 0.2, 1] }}
              className="fixed inset-x-0 z-1300 flex justify-center pointer-events-none px-4"
              style={{ bottom: 'calc(var(--sab) + var(--spacing) * 6)' }}
              role="status"
              aria-live="polite"
            >
              <div className="max-w-sm w-full rounded-xl border border-accent-blue/30 bg-surface/95 px-3 py-2.5 shadow-xl backdrop-blur-xs flex items-center gap-2 text-sm text-foreground">
                <div className="w-4 h-4 border-2 border-accent-blue/30 border-t-accent-blue rounded-full animate-spin-fast shrink-0" />
                <span className="leading-tight">
                  {activeBarcodeStatusToastMessage}
                </span>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
          {barcodeToast && !activeBarcodeStatusToastMessage ? (
            <motion.div
              key={barcodeToast.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
              className="fixed inset-x-0 z-1300 flex justify-center pointer-events-none px-4"
              style={{ bottom: 'calc(var(--sab) + var(--spacing) * 6)' }}
              role="status"
              aria-live="polite"
            >
              <div
                className={`max-w-sm w-full rounded-xl border px-3 py-2.5 shadow-xl backdrop-blur-xs flex items-center gap-2 text-sm leading-tight ${
                  barcodeToast.tone === 'error'
                    ? 'border-accent-red/35 bg-accent-red/10 text-accent-red'
                    : barcodeToast.tone === 'success'
                      ? 'border-accent-green/35 bg-surface/95 text-foreground'
                      : 'border-accent-blue/30 bg-surface/95 text-foreground'
                }`}
              >
                {barcodeToast.tone === 'error' ? (
                  <AlertCircle size={15} className="shrink-0" />
                ) : barcodeToast.tone === 'success' ? (
                  <CheckCircle2
                    size={15}
                    className="shrink-0 text-accent-green"
                  />
                ) : (
                  <ScanBarcode size={15} className="shrink-0" />
                )}
                <span>{barcodeToast.message}</span>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <AnimatePresence mode="wait" initial={false}>
          {viewMode === 'chat' ? (
            <motion.div
              key="food-panel-chat"
              initial={prefersReducedMotion ? false : { opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: -14 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.22, ease: PANEL_EASE }
              }
              className="flex-1 min-h-0 flex flex-col overflow-hidden"
            >
              <FoodSearchChatPanel
                isOnline={isOnline}
                chatMessages={chatMessages}
                chatAttachments={chatAttachments}
                chatError={chatError}
                chatAttachmentErrors={chatAttachmentErrors}
                removeAttachmentError={removeAttachmentError}
                isSendingChat={isSendingChat}
                chatStatusNowMs={chatStatusNowMs}
                activeChatRequest={activeChatRequest}
                chatScrollRef={chatScrollRef}
                fileInputRef={fileInputRef}
                cameraInputRef={cameraInputRef}
                chatTextareaRef={chatTextareaRef}
                chatPlaceholder={chatPlaceholder}
                chatInput={chatInput}
                setChatInput={setChatInput}
                answerClarification={answerClarification}
                expandedAiEntryKeys={expandedAiEntryKeys}
                aiEntryLookupByKey={aiEntryLookupByKey}
                getFoodSearchSourceLabel={getFoodSearchSourceLabel}
                toggleAiEntryExpansion={toggleAiEntryExpansion}
                loggedAiEntryKeys={loggedAiEntryKeys}
                favouritedAiEntryKeys={favouritedAiEntryKeys}
                handleLogAiEntry={handleLogAiEntry}
                handleSaveAiFavourite={handleSaveAiFavourite}
                handleLogAllAiEntries={handleLogAllAiEntries}
                copyChatText={copyChatText}
                handleEditUserMessage={handleEditUserMessage}
                handleReuseUserAttachments={handleReuseUserAttachments}
                retryUserMessage={retryUserMessage}
                regenerateAssistantReply={regenerateAssistantReply}
                removeAttachment={removeAttachment}
                stopChatRequest={stopChatRequest}
                handleChatInputKeyDown={handleChatInputKeyDown}
                handleChatInputPaste={handleChatInputPaste}
                sendChat={sendChat}
                handleAddAttachmentFiles={handleAddAttachmentFiles}
                isCameraOpen={isCameraOpen}
                onCameraOpenChange={setIsCameraOpen}
                maxImageCount={maxImageCount}
              />
            </motion.div>
          ) : viewMode === 'recents' ? (
            <motion.div
              key="food-panel-recents"
              initial={prefersReducedMotion ? false : { opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: -14 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.22, ease: PANEL_EASE }
              }
              className="flex-1 min-h-0 flex flex-col"
            >
              <FoodSearchRecentsPanel
                searchQuery={recentsSearchQuery}
                onSearchQueryChange={setRecentsSearchQuery}
                onSelectRecent={onSelectRecent}
                prefersReducedMotion={prefersReducedMotion}
              />
            </motion.div>
          ) : (
            <motion.div
              key="food-panel-browse"
              initial={
                prefersReducedMotion
                  ? false
                  : {
                      opacity: 0,
                      x: viewMode === 'favourites' ? 12 : -12,
                    }
              }
              animate={{ opacity: 1, x: 0 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : {
                      opacity: 0,
                      x: viewMode === 'favourites' ? -12 : 12,
                    }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.2, ease: PANEL_EASE }
              }
              className="flex-1 min-h-0 flex flex-col"
            >
              {/* Search Input - for search mode */}
              {viewMode === 'search' && (
                <div className="px-4 mt-3">
                  <div className="relative flex items-center">
                    <Search
                      className="absolute left-3 text-muted shrink-0 pointer-events-none"
                      size={20}
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                      }}
                      placeholder={
                        searchMode === 'online'
                          ? 'Search the online food database...'
                          : 'Search local foods...'
                      }
                      className="w-full bg-surface-highlight border border-border rounded-lg pl-11 pr-10 py-3 text-foreground placeholder:text-muted focus:outline-hidden focus:ring-1 focus:ring-accent-blue"
                    />
                    {searchQuery && (
                      <button
                        onClick={() => setSearchQuery('')}
                        className="absolute right-3 text-muted md:hover:text-foreground pressable-inline focus-ring shrink-0"
                        aria-label="Clear search"
                      >
                        <X size={18} />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Search Input - for favourites mode */}
              {viewMode === 'favourites' && (
                <div className="px-4 mt-3">
                  <div className="relative flex items-center">
                    <Search
                      className="absolute left-3 text-muted shrink-0 pointer-events-none"
                      size={20}
                    />
                    <input
                      type="text"
                      value={favouritesSearchQuery}
                      onChange={(e) => setFavouritesSearchQuery(e.target.value)}
                      placeholder="Search favourites..."
                      className="w-full bg-surface-highlight border border-border rounded-lg pl-11 pr-10 py-3 text-foreground placeholder:text-muted focus:outline-hidden focus:ring-1 focus:ring-accent-blue"
                    />
                    {favouritesSearchQuery && (
                      <button
                        onClick={() => setFavouritesSearchQuery('')}
                        className="absolute right-3 text-muted md:hover:text-foreground pressable-inline focus-ring shrink-0"
                        aria-label="Clear search"
                      >
                        <X size={18} />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Local/Online/Favorites Toggle */}
              <div className="px-4 mt-3">
                <div className="relative flex items-center p-1 bg-surface-highlight rounded-lg">
                  <div
                    className={`absolute inset-y-1 left-1 rounded-md shadow-md ${
                      viewMode === 'favourites'
                        ? 'bg-accent-indigo'
                        : searchMode === 'local'
                          ? 'bg-accent-blue'
                          : 'bg-accent-emerald'
                    }`}
                    style={{
                      width: 'calc((100% - var(--spacing) * 2) / 3)',
                      transform: `translateX(${toggleSegmentIndex * 100}%)`,
                      transition:
                        'transform 0.2s cubic-bezier(0.32, 0.72, 0, 1), background-color 0.2s ease-out',
                    }}
                  />
                  <button
                    onClick={() => switchBrowseTab('search', 'local')}
                    className={`relative z-10 flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                      viewMode === 'search' && searchMode === 'local'
                        ? 'text-primary-foreground'
                        : 'text-muted md:hover:text-foreground'
                    }`}
                  >
                    <Database size={16} />
                    <span>Local</span>
                  </button>
                  <button
                    onClick={() => switchBrowseTab('search', 'online')}
                    disabled={!isOnline}
                    className={`relative z-10 flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                      viewMode === 'search' && searchMode === 'online'
                        ? 'text-primary-foreground'
                        : isOnline
                          ? 'text-muted md:hover:text-foreground'
                          : 'text-muted cursor-not-allowed opacity-50'
                    }`}
                  >
                    {isOnline ? <Globe size={16} /> : <WifiOff size={16} />}
                    <span>Online</span>
                  </button>
                  <button
                    onClick={() => switchBrowseTab('favourites')}
                    className={`relative z-10 flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                      viewMode === 'favourites'
                        ? 'text-primary-foreground'
                        : 'text-muted md:hover:text-foreground'
                    }`}
                  >
                    <Star size={16} />
                    <span>Favorites</span>
                  </button>
                </div>
                {!isOnline && (
                  <div className="mt-2 flex items-center gap-2 px-3 py-2 bg-accent-amber/10 border border-accent-amber/30 rounded-lg">
                    <CloudOff
                      size={16}
                      className="text-accent-amber shrink-0"
                    />
                    <p className="text-accent-amber text-xs">
                      You&apos;re offline. Online search requires an internet
                      connection.
                    </p>
                  </div>
                )}
              </div>

              <FoodSearchFilterControls
                viewMode={viewMode}
                searchMode={searchMode}
                displayResults={displayResults}
                visibleResultsCount={visibleDisplayResults.length}
                sortedFavourites={sortedFavourites}
                favouritesSearchQuery={favouritesSearchQuery}
                resolvedFavourites={combinedFavourites}
                isSearching={isSearching}
                isLocalSearching={showLocalSkeleton}
                resolvedCachedFoods={resolvedCachedFoods}
                favouritesDropdownRef={favouritesDropdownRef}
                dropdownRef={dropdownRef}
                isFavouritesFilterOpen={isFavouritesFilterOpen}
                setIsFavouritesFilterOpen={setIsFavouritesFilterOpen}
                hasActiveFavouritesFilters={hasActiveFavouritesFilters}
                clearFavouritesFilters={clearFavouritesFilters}
                favouritesSortBy={favouritesSortBy}
                setFavouritesSortBy={setFavouritesSortBy}
                favouritesSortOrder={favouritesSortOrder}
                setFavouritesSortOrder={setFavouritesSortOrder}
                getFavouritesSortLabel={getFavouritesSortLabel}
                isFilterOpen={isFilterOpen}
                setIsFilterOpen={setIsFilterOpen}
                hasActiveFilters={hasActiveFilters}
                clearFilters={clearFilters}
                selectedCategory={selectedCategory}
                setSelectedCategory={setSelectedCategory}
                selectedSubcategory={selectedSubcategory}
                setSelectedSubcategory={setSelectedSubcategory}
                categoryOptions={categoryOptions}
                availableSubcategories={availableSubcategories}
                sortBy={sortBy}
                setSortBy={setSortBy}
                sortOrder={sortOrder}
                setSortOrder={setSortOrder}
                getFilterActiveClass={getFilterActiveClass}
                getSortLabel={getSortLabel}
              />

              {/* Search Results */}
              <div className="flex-1 min-h-0 px-4 pb-4 relative">
                <PinHintToast isVisible={isPinHintVisible && canShowPinHint}>
                  Hold a food to pin it to the top
                </PinHintToast>
                <div
                  ref={resultsScrollRef}
                  className="h-full overflow-y-auto overflow-x-hidden touch-action-pan-y space-y-2"
                >
                  <div
                    key={activeBrowseTab}
                    className={`${browsePanelEnterClass} space-y-2`}
                  >
                    {viewMode === 'favourites' ? (
                      <FoodSearchFavouritesPanel
                        sortedFavourites={sortedFavourites}
                        hasFavourites={hasFavourites}
                        handleFavouriteCardClick={handleFavouriteCardClick}
                        handleFavouriteEdit={handleFavouriteEdit}
                        onEditCustomFood={handleEditCustomFood}
                        onEditRecipe={handleEditRecipe}
                        onDeleteFavourite={onDeleteFavourite}
                        onRequestDeleteFavourite={(favourite) => {
                          setPendingDeleteTarget(favourite);
                          openDeleteConfirm();
                        }}
                      />
                    ) : (
                      <FoodSearchResultsPanel
                        searchMode={searchMode}
                        activeSearchSource={activeSearchSource}
                        fallbackUsed={searchFallbackUsed}
                        searchError={searchError}
                        localSearchError={localSearchError}
                        isLocalSearching={showLocalSkeleton}
                        isSearching={showOnlineSkeleton}
                        isRefreshing={isRefreshingResults}
                        displayResults={
                          isFirstLocalLoad
                            ? EMPTY_RESULTS
                            : visibleDisplayResults
                        }
                        searchQuery={searchQuery}
                        loadingFoodId={loadingFoodId}
                        handleOnlineFoodSelect={handleOnlineFoodSelect}
                        resolvedPinnedFoods={resolvedPinnedFoods}
                        longPressingId={longPressingId}
                        handleFoodClick={handleFoodClick}
                        handlePressStart={handlePressStart}
                        handlePressEnd={handlePressEnd}
                        performOnlineSearch={performOnlineSearch}
                        prefersReducedMotion={prefersReducedMotion}
                      />
                    )}
                  </div>

                  {viewMode === 'search' &&
                    !showLocalSkeleton &&
                    !showOnlineSkeleton &&
                    (isLoadingMoreResults ||
                      loadMoreError ||
                      hasMoreResults) && (
                      <div className="pt-1 pb-2">
                        {isLoadingMoreResults && (
                          <div role="status" aria-busy="true">
                            <span className="sr-only">Loading more foods</span>
                            <SkeletonResultRows
                              count={3}
                              searchMode={searchMode}
                              keyPrefix={`${searchMode}-load-more`}
                              startIndex={visibleDisplayResults.length}
                            />
                          </div>
                        )}
                        {loadMoreError && !isLoadingMoreResults && (
                          <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-highlight/70 px-3 py-2.5 text-xs text-muted">
                            <span>{loadMoreError}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setLoadMoreError(null);
                                handleLoadMoreResults();
                              }}
                              className="font-semibold text-accent-blue pressable-inline focus-ring md:hover:text-accent-blue/80"
                            >
                              Retry
                            </button>
                          </div>
                        )}
                        {hasMoreResults && !loadMoreError && (
                          <div
                            ref={loadMoreSentinelRef}
                            aria-hidden="true"
                            className="h-px w-full"
                          />
                        )}
                      </div>
                    )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <ConfirmActionModal
        isOpen={isDeleteConfirmOpen}
        isClosing={isDeleteConfirmClosing}
        title={
          isRecipeFood(pendingDeleteTarget)
            ? 'Delete this recipe?'
            : 'Remove favourite food?'
        }
        description={
          isRecipeFood(pendingDeleteTarget)
            ? 'The recipe is removed from your foods. Meals you already logged with it keep their calories and macros.'
            : 'This food will be removed from your favourites list. You can add it back anytime.'
        }
        confirmLabel="Delete"
        cancelLabel="Keep"
        tone="danger"
        onConfirm={() => {
          requestDeleteConfirmClose();
          if (!pendingDeleteTarget) {
            return;
          }
          if (isRecipeFood(pendingDeleteTarget)) {
            handleDeleteRecipeWithCleanup(
              String(
                pendingDeleteTarget.recipeId ??
                  pendingDeleteTarget.foodId ??
                  pendingDeleteTarget.id
              )
            );
          } else if (pendingDeleteTarget.id != null) {
            onDeleteFavourite?.(pendingDeleteTarget.id);
          }
        }}
        onCancel={() => requestDeleteConfirmClose()}
      />

      <ConfirmActionModal
        isOpen={isManualAddConfirmOpen}
        isClosing={isManualAddConfirmClosing}
        title="Add this food now?"
        description="This will add the favourite to the current meal as it was saved."
        confirmLabel="Add"
        cancelLabel="Cancel"
        tone="success"
        onConfirm={() => {
          requestManualAddConfirmClose();
          if (pendingManualAdd) {
            handleFavouriteInstantAdd(pendingManualAdd);
          }
        }}
        onCancel={() => requestManualAddConfirmClose()}
      />

      <ConfirmActionModal
        isOpen={isDeleteMealEntryConfirmOpen}
        isClosing={isDeleteMealEntryConfirmClosing}
        title="Delete Food Entry"
        description={
          pendingDeleteMealEntry?.name
            ? `Remove "${pendingDeleteMealEntry.name}" from ${mealTypeLabel}? This action cannot be undone.`
            : 'Are you sure you want to delete this food entry? This action cannot be undone.'
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          requestDeleteMealEntryConfirmClose();
          if (selectedMealType && pendingDeleteMealEntry?.id != null) {
            onDeleteMealEntry?.(selectedMealType, pendingDeleteMealEntry.id);
          }
        }}
        onCancel={() => requestDeleteMealEntryConfirmClose()}
      />

      <AddCustomFoodModal
        isOpen={isAddCustomFoodOpen}
        isClosing={isAddCustomFoodClosing}
        onClose={requestAddCustomFoodClose}
        onSaveFood={(customFood, options) => {
          onAddCustomFood?.(customFood, options);
          if (!options?.log) {
            if (options?.isEditing || viewMode === 'favourites') {
              setViewMode('favourites');
              if (
                favouritesSearchQuery.trim() &&
                !String(customFood?.name ?? '')
                  .toLowerCase()
                  .includes(favouritesSearchQuery.toLowerCase().trim())
              ) {
                setFavouritesSearchQuery('');
              }
            } else {
              setViewMode('search');
              setSearchMode('local');
              setSelectedCategory(null);
              setSelectedSubcategory(null);
              setSearchQuery(customFood?.name ?? '');
            }
            showBarcodeToast(
              options?.isEditing
                ? `Updated "${customFood?.name || 'Custom food'}"`
                : `Saved "${customFood?.name || 'Custom food'}"`,
              'success'
            );
          }
        }}
        onSaveRecipe={(recipe, options) => {
          onSaveRecipe?.(recipe, options);
          if (!options?.log) {
            if (options?.isEditing || viewMode === 'favourites') {
              setViewMode('favourites');
              if (
                favouritesSearchQuery.trim() &&
                !String(recipe?.name ?? '')
                  .toLowerCase()
                  .includes(favouritesSearchQuery.toLowerCase().trim())
              ) {
                setFavouritesSearchQuery('');
              }
            } else {
              setViewMode('search');
              setSearchMode('local');
              setSelectedCategory(null);
              setSelectedSubcategory(null);
              setSearchQuery(recipe?.name ?? '');
            }
            showBarcodeToast(
              options?.isEditing
                ? `Updated recipe "${recipe?.name || 'Recipe'}"`
                : `Saved recipe "${recipe?.name || 'Recipe'}"`,
              'success'
            );
          }
        }}
        editingRecipe={editingRecipe}
        onDeleteRecipe={(recipe) => handleDeleteRecipeWithCleanup(recipe.id)}
        editingFood={editingCustomFood}
        onDeleteFood={(food) => {
          if (food?.id != null) {
            onDeleteFavourite?.(food.id);
          }
        }}
        userFoods={sessionCustomFoods}
      />

      <BarcodeEntryModal
        isOpen={isBarcodeEntryOpen}
        isClosing={isBarcodeEntryClosing}
        value={manualBarcodeInput}
        isSubmitting={isBarcodeLookupPending}
        onValueChange={(value) => {
          setManualBarcodeInput(value.replace(/[^\d]/g, ''));
          clearBarcodeToast();
        }}
        onSubmit={handleManualBarcodeSubmit}
        onClose={requestBarcodeEntryClose}
      />

      <AnimatePresence>
        {isMealPreviewOpen && (
          <FoodSearchMealPreviewPanel
            isOpen={isMealPreviewOpen}
            onClose={() => setIsMealPreviewOpen(false)}
            mealLabel={mealTypeLabel}
            mealEntries={resolvedMealEntries}
            onEditMealEntry={onEditMealEntry ? handleEditMealEntry : undefined}
            onDeleteMealEntry={
              onDeleteMealEntry ? handleDeleteMealEntry : undefined
            }
          />
        )}
      </AnimatePresence>
    </ModalShell>
  );
};
