/** Every part of the drawings; a view only holds the ones seen from its side. */
export type BodyPartId =
  | 'abs'
  | 'adductors'
  | 'ankles'
  | 'biceps'
  | 'calves'
  | 'chest'
  | 'deltoids'
  | 'feet'
  | 'forearm'
  | 'gluteal'
  | 'hair'
  | 'hamstring'
  | 'hands'
  | 'head'
  | 'knees'
  | 'lowerBack'
  | 'neck'
  | 'obliques'
  | 'quadriceps'
  | 'tibialis'
  | 'trapezius'
  | 'triceps'
  | 'upperBack';

/** SVG path data in the drawing's own coordinates (see `bodyFigureCrops.ts`). */
export interface BodyFigureDrawing {
  outline: string;
  /** One path per part, both sides of the body together. */
  parts: Partial<Record<BodyPartId, string>>;
}

export type BodyFigureView =
  'maleFront' | 'maleBack' | 'femaleFront' | 'femaleBack';
