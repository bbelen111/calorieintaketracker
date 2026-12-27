import type { FoodPortion, MacroValues, MicroValues } from './food.ts';

/** How sure the lookup is, as text (`high`, `medium`, `low`). */
export type LookupConfidence = string;

/** Multiplier per lookup source, learned from what the user accepts. */
export type SourceWeights = Record<string, number>;

export type LookupPer100g = MacroValues & Partial<MicroValues>;

/** The food a lookup settled on. */
export interface MatchedFood {
  name?: string;
  brand: string | null;
  category: string | null;
  subcategory: string | null;
  per100g: LookupPer100g | null;
}

export interface ConfidenceComponents {
  rawScore: number;
  trustMultiplier: number;
  weightedScore: number;
}

/** Why a lookup stopped where it did. */
export interface LookupDecision {
  decision: string;
  decisionReason: string | null;
  dataQuality: string;
  acceptedFromHistory: boolean;
  escalationAttempted: boolean;
  escalationReason: string | null;
}

/** The outcome of looking up one AI entry in the food sources. */
export interface FoodLookupResult extends LookupDecision {
  /** `resolved`, `weak_match`, `needs_grounding`, `no_match`, … */
  status: string;
  usedSource: string;
  queryUsed: string | null;
  groundingQuery?: string | null;
  sourcesTried: string[];
  fallbackUsed: boolean;
  matchedFood: MatchedFood | null;
  errorsBySource: Record<string, string>;
  errorReasonsBySource: Record<string, string>;
  matchConfidence: LookupConfidence;
  matchScore: number;
  weightedMatchScore: number;
  confidenceComponents: ConfidenceComponents;
  sourcePreferenceWeights?: SourceWeights | null;
}

/** How one entry was matched to a food, plus how it was then verified. */
export interface AiLookupMeta extends Partial<FoodLookupResult> {
  entryName?: string | null;
  originalMatchConfidence?: LookupConfidence;
  penalizedMatchConfidence?: LookupConfidence | null;
  confidenceScore?: number;
  confidencePenaltyMultiplier?: number;
  confidencePenaltyApplied?: boolean;
  confidencePenaltyReason?: string | null;
  verificationFallbackUsed?: boolean;
  verificationMethod?: string;
  fallbackDerivedPer100g?: boolean;
}

/** Lookup results by entry key; see `buildLookupContextEntryKey`. */
export type FoodLookupContext = Record<string, AiLookupMeta>;

/** One food the AI parser found, with the nutrition that was verified for it. */
export interface AiFoodEntry extends MacroValues, Partial<MicroValues> {
  name: string;
  grams: number | null;
  category?: string | null;
  source?: string | null;
  confidence?: LookupConfidence | null;
  rationale?: string | null;
  assumptions?: string[];
  /** Other names to search for. */
  lookupTerms?: string[];
  /** Older spelling of `lookupTerms`. */
  lookup_queries?: string[];
  aiLookupUsed?: boolean;
  aiLookupSource?: string | null;
  confidenceScore?: number;
  microNutrientsSource?: string;
  portionResolutionMethod?: string;
  portionAssumed?: boolean;
  /** The nutrition contradicts itself, so the card asks for a review. */
  nutritionIntegrityIssue?: boolean;
  nutritionIntegrityReason?: string | null;
  nutritionValuesSource?: string;
  nameRewriteSuppressed?: boolean;
  nameRewriteWarning?: boolean | string;
  lookupMeta?: AiLookupMeta | null;
}

/** The parsed `<food_parser_json>` block of an AI reply. */
export interface FoodParserPayload {
  version?: string | null;
  messageType: string;
  entries: AiFoodEntry[];
  followUpQuestion: string | null;
  lookupTerms?: string[];
}

export interface AiChatResult {
  text: string;
  /** The provider's response, unvalidated. */
  raw: unknown;
  foodParser: FoodParserPayload | null;
  /** Set when one entry made the second AI call unnecessary. */
  presentationSkipped?: boolean;
}

/** Nutrition the AI estimated from a web search, scaled to 100 g. */
export interface GroundedEstimate {
  name: string;
  per100g: LookupPer100g;
  /** The portion the request described, 100 when it named none. */
  portionGrams: number;
  confidence: LookupConfidence;
  rationale: string | null;
  assumptions: string[];
  source: string;
}

export interface GroundedBatch {
  estimates: { requestedFoodName: string; estimate: GroundedEstimate | null }[];
}

/** A food as the lookup compares it; any source can supply one. */
export interface LookupCandidateFood {
  id?: string;
  name?: string;
  brand?: string | null;
  category?: string | null;
  subcategory?: string | null;
  per100g?: LookupPer100g | null;
  portions?: FoodPortion[];
}
