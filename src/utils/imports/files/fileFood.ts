/** Meal names of other apps as meal types of this one (pure). */
const MEAL_BY_NAME: Record<string, string> = {
  breakfast: 'breakfast',
  'morning snack': 'morning_snack',
  lunch: 'lunch',
  'afternoon snack': 'afternoon_snack',
  dinner: 'dinner',
  supper: 'dinner',
  'evening snack': 'evening_snack',
};

/** A plain "Snacks" fits any time of day, so it goes to Other. */
export const toMealType = (name: string): string =>
  MEAL_BY_NAME[name.trim().toLowerCase().replace(/[_-]/g, ' ')] ?? 'other';
