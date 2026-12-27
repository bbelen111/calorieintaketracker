/** The signal that priced a session, and the values it used. */
export interface PricedBy {
  tier: string | null;
  inputs: { climbKnown?: boolean; rpe?: number | null };
}

/**
 * Which signal priced a session, in the words the forms show beside the
 * estimate (pure; Node-tested in tests/utils/burnTier.test.ts).
 */
const NOT_ENOUGH_DATA = 'Not enough data to estimate';

/** @param {{ tier: string|null, inputs: object }} pricing resolveCardioPricing */
export const describeCardioTier = ({ tier, inputs }: PricedBy): string => {
  switch (tier) {
    case 'power':
      return 'Based on power';
    case 'distance':
      return inputs.climbKnown
        ? 'Based on distance and climb'
        : 'Based on distance, assumed flat';
    case 'heartRate':
      return 'Based on heart rate';
    case 'met':
      return 'Based on intensity';
    default:
      return NOT_ENOUGH_DATA;
  }
};

/** @param {{ tier: string|null, inputs: object }} pricing resolveTrainingPricing */
export const describeTrainingTier = ({ tier, inputs }: PricedBy): string => {
  switch (tier) {
    case 'heartRate':
      return 'Based on heart rate';
    case 'rpe':
      return `Based on RPE ${inputs.rpe}`;
    case 'intensity':
      return 'Based on intensity';
    default:
      return NOT_ENOUGH_DATA;
  }
};
