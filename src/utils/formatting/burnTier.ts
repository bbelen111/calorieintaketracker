import type {
  CardioPricing,
  TrainingPricing,
} from '../calculations/calculations.ts';

/**
 * Which signal priced a session, in the words the forms show beside the
 * estimate (pure; Node-tested in tests/utils/burnTier.test.ts).
 */
const NOT_ENOUGH_DATA = 'Not enough data to estimate';

/** @param pricing resolveCardioPricing */
export const describeCardioTier = ({ tier, inputs }: CardioPricing): string => {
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

/** @param pricing resolveTrainingPricing */
export const describeTrainingTier = ({
  tier,
  inputs,
}: TrainingPricing): string => {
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
