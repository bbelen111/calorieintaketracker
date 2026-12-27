import type { FoodItem, MacroValues, MicroValues } from './food.ts';

/** How sure the lookup is, as text (`high`, `medium`, `low`). */
export type LookupConfidence = string;

/** One food the AI parser found, with the nutrition that was verified for it. */
export interface AiFoodEntry extends MacroValues, Partial<MicroValues> {
  name: string;
  grams: number | null;
  category?: string | null;
  source?: string | null;
  confidence?: LookupConfidence | null;
  rationale?: string | null;
  assumptions?: string[];
  aiLookupUsed?: boolean;
  aiLookupSource?: string | null;
  /** The nutrition contradicts itself, so the card asks for a review. */
  nutritionIntegrityIssue?: boolean;
  nutritionIntegrityReason?: string | null;
  nutritionValuesSource?: string;
  nameRewriteSuppressed?: boolean;
  nameRewriteWarning?: boolean | string;
  lookupMeta?: AiLookupMeta | null;
}

/** How one entry was matched to a food. */
export interface AiLookupMeta {
  status?: string | null;
  usedSource?: string | null;
  decisionReason?: string | null;
  matchConfidence?: LookupConfidence | null;
  matchedFood?: Partial<FoodItem> | null;
  acceptedFromHistory?: boolean;
  verificationFallbackUsed?: boolean;
}
