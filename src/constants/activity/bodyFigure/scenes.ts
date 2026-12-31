/**
 * What the Workouts card shows of the body figure: which part of which drawing,
 * and which muscles light up for a trained region.
 */
import type { Gender } from '../../../types/primitives.ts';
import type { BodyRegionId, Intensity } from '../../../types/sessions.ts';
import type { BodyFigureView, BodyPartId } from './types.ts';

type FigureCropId = 'torsoFront' | 'torsoBack' | 'legsFront' | 'legsBack';

/** A window on a drawing, in its own coordinates. */
export interface FigureCrop {
  view: BodyFigureView;
  centerX: number;
  top: number;
  /** Card pixels (at the 13.5px mobile root) per drawing unit. */
  scale: number;
  halfWidth: number;
}

/** Tuned by eye with the approved mockups; the back views await set tracking. */
export const FIGURE_CROPS: Record<Gender, Record<FigureCropId, FigureCrop>> = {
  male: {
    torsoFront: {
      view: 'maleFront',
      centerX: 363,
      top: 212,
      scale: 0.31,
      halfWidth: 322,
    },
    torsoBack: {
      view: 'maleBack',
      centerX: 1083,
      top: 212,
      scale: 0.31,
      halfWidth: 322,
    },
    legsFront: {
      view: 'maleFront',
      centerX: 363,
      top: 645,
      scale: 0.37,
      halfWidth: 140,
    },
    legsBack: {
      view: 'maleBack',
      centerX: 1083,
      top: 600,
      scale: 0.36,
      halfWidth: 140,
    },
  },
  female: {
    torsoFront: {
      view: 'femaleFront',
      centerX: 320,
      top: 250,
      scale: 0.33,
      halfWidth: 345,
    },
    torsoBack: {
      view: 'femaleBack',
      centerX: 1143,
      top: 254,
      scale: 0.33,
      halfWidth: 345,
    },
    legsFront: {
      view: 'femaleFront',
      centerX: 320,
      top: 600,
      scale: 0.36,
      halfWidth: 150,
    },
    legsBack: {
      view: 'femaleBack',
      centerX: 1143,
      top: 572,
      scale: 0.36,
      halfWidth: 150,
    },
  },
};

interface RegionScene {
  /** The region in the card's own words. */
  label: string;
  crop: FigureCropId;
  muscles: readonly BodyPartId[];
}

const ARMS: readonly BodyPartId[] = ['biceps', 'triceps', 'forearm'];
const CORE: readonly BodyPartId[] = ['abs', 'obliques'];
const LEGS: readonly BodyPartId[] = [
  'quadriceps',
  'adductors',
  'tibialis',
  'calves',
];
const CHEST_AND_SHOULDERS: readonly BodyPartId[] = [
  'chest',
  'deltoids',
  'trapezius',
];

export const REGION_SCENES: Record<BodyRegionId, RegionScene> = {
  upper: {
    label: 'Upper body',
    crop: 'torsoFront',
    muscles: [...CHEST_AND_SHOULDERS, ...ARMS],
  },
  lower: { label: 'Lower body', crop: 'legsFront', muscles: LEGS },
  full_body: {
    label: 'Full body',
    crop: 'torsoFront',
    muscles: [...CHEST_AND_SHOULDERS, ...ARMS, ...CORE, ...LEGS],
  },
  arms_core: {
    label: 'Arms and core',
    crop: 'torsoFront',
    muscles: [...ARMS, ...CORE],
  },
};

/** How strongly trained muscles light up. */
const EFFORT_LIGHT: Record<Intensity, number> = {
  light: 0.6,
  moderate: 0.8,
  vigorous: 1,
};

/** Never drawn: a crop shows the body, not a face. */
export const HIDDEN_PARTS: readonly BodyPartId[] = ['head', 'hair'];

export interface FigureScene {
  crop: FigureCrop;
  muscles: readonly BodyPartId[];
  light: number;
}

/** Without a known region the figure is there, but nothing is lit. */
export const getFigureScene = (
  gender: Gender | undefined,
  region?: BodyRegionId | null,
  intensity: Intensity = 'moderate'
): FigureScene => {
  const crops = FIGURE_CROPS[gender === 'female' ? 'female' : 'male'];
  const scene = region ? REGION_SCENES[region] : undefined;
  return {
    crop: crops[scene?.crop ?? 'torsoFront'],
    muscles: scene?.muscles ?? [],
    light: EFFORT_LIGHT[intensity] ?? EFFORT_LIGHT.moderate,
  };
};
