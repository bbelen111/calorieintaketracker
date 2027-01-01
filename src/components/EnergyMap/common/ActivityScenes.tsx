/**
 * The pictures behind the Activity cards: the week's steps, the trained
 * muscles, the recorded route, or the running track. They run off the card's right side and
 * fade out towards the text. Design: docs/agents/activity-cards.md.
 */
import { memo, useEffect, useMemo, useState } from 'react';
import {
  HIDDEN_PARTS,
  getFigureScene,
} from '../../../constants/activity/bodyFigure/scenes.ts';
import {
  getLoadedFigure,
  loadFigure,
} from '../../../constants/activity/bodyFigure/loadFigure.ts';
import { useRevealOnce } from '../../../hooks/useRevealOnce.ts';
import { loadSessionDetails } from '../../../utils/data/sessionDetailsDatabase.ts';
import {
  ELEVATION_VIEW,
  ROUTE_VIEW,
  TRACK_TILT,
  TRACK_VIEW,
  buildElevationShape,
  buildRouteShape,
  buildTrackLanes,
} from '../../../utils/visuals/cardioScene.ts';
import type { CSSProperties, ReactNode } from 'react';
import type {
  BodyFigureDrawing,
  BodyPartId,
} from '../../../constants/activity/bodyFigure/types.ts';
import type { FigureScene } from '../../../constants/activity/bodyFigure/scenes.ts';
import type { EntityId, Gender } from '../../../types/primitives.ts';
import type {
  BodyRegionId,
  CardioSession,
  Intensity,
  SessionDetailsRecord,
} from '../../../types/sessions.ts';

/** The mobile root font size: pictures are drawn for it and grow with it. */
const ROOT_PX = 13.5;
const toRem = (px: number): string => `${px / ROOT_PX}rem`;

/** The cards' pictures come in by turns: Steps, then Workouts, then Cardio. */
type SceneStyle = CSSProperties & { '--scene-turn': 0 | 1 | 2 };

/** How far pictures fade towards the card's top and bottom edge. */
const EDGE_FADE = toRem(30);

/** The part of the picture between the text and the card's right edge. */
const SceneWindow = ({
  playedKey,
  width,
  turn,
  fade,
  children,
}: {
  playedKey: string;
  width: number;
  turn: SceneStyle['--scene-turn'];
  /** Where the picture starts to show, and where it is fully there (%). */
  fade: readonly [from: number, to: number];
  children: ReactNode;
}) => {
  const { ref, isRevealed } = useRevealOnce({ playedKey });
  // On the window and not on the picture, which each crop places differently.
  const mask = [
    `linear-gradient(90deg, transparent ${fade[0]}%, black ${fade[1]}%)`,
    `linear-gradient(transparent, black ${EDGE_FADE}, black calc(100% - ${EDGE_FADE}), transparent)`,
  ].join(', ');
  return (
    <div
      ref={ref}
      data-revealed={isRevealed}
      className="activity-scene absolute inset-y-0 right-0 overflow-hidden"
      style={
        {
          '--scene-turn': turn,
          width: toRem(width),
          maskImage: mask,
          WebkitMaskImage: mask,
          WebkitMaskComposite: 'source-in',
          maskComposite: 'intersect',
        } as SceneStyle
      }
    >
      {children}
    </div>
  );
};

/* ---- Steps ---- */

export interface StepsWeekDay {
  dateKey: string;
  steps: number;
  isToday: boolean;
  goalMet: boolean;
}

/** Room above the goal line, so a day past the goal rises over it. */
const GOAL_HEADROOM = 1.2;
const LOWEST_BAR = 8;

/**
 * The last seven days as columns that run off the bottom of the card, with the
 * goal as a dashed line. The columns stand on the hint footer while it is there
 * and move down with the card's edge when it closes.
 */
export const StepsScene = memo(function StepsScene({
  days,
  stepGoal,
  hasFooter,
}: {
  days: readonly StepsWeekDay[];
  stepGoal: number;
  hasFooter: boolean;
}) {
  const { ref, isRevealed } = useRevealOnce({ playedKey: 'activity-steps' });
  const top = Math.max(
    stepGoal > 0 ? stepGoal * GOAL_HEADROOM : 0,
    ...days.map((day) => day.steps),
    1
  );
  return (
    <div
      ref={ref}
      data-testid="activity-steps-week"
      data-revealed={isRevealed}
      data-footer={hasFooter}
      className="activity-scene activity-scene-grows activity-steps-week absolute right-0 bottom-0 flex items-end"
    >
      {stepGoal > 0 && (
        <div
          className="absolute inset-x-0 border-t border-dashed border-muted/60"
          style={{ bottom: `${(stepGoal / top) * 100}%` }}
        />
      )}
      {days.map((day) => (
        <div
          key={day.dateKey}
          data-day={day.dateKey}
          className={`activity-steps-day ${
            day.steps <= 0
              ? 'bg-surface-highlight'
              : `${day.goalMet ? 'bg-accent-green' : 'bg-accent-blue'} ${
                  day.isToday ? '' : 'opacity-40'
                }`
          }`}
          style={
            {
              '--share': `${day.steps > 0 ? Math.max(LOWEST_BAR, (day.steps / top) * 100) : LOWEST_BAR}%`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
});

/* ---- Workouts ---- */

const FIGURE_WINDOW = 215;
/** From the card's right edge to the middle of the figure. */
const FIGURE_CENTER = 115;
/** Taller than any card, so the figure always runs off the bottom. */
const FIGURE_HEIGHT = 360;

const Figure = ({
  drawing,
  scene: { crop, muscles, light },
}: {
  drawing: BodyFigureDrawing;
  scene: FigureScene;
}) => {
  const width = crop.halfWidth * 2 * crop.scale;
  const frame = {
    viewBox: `${crop.centerX - crop.halfWidth} ${crop.top} ${crop.halfWidth * 2} ${FIGURE_HEIGHT / crop.scale}`,
    style: {
      width: toRem(width),
      height: toRem(FIGURE_HEIGHT),
      right: toRem(FIGURE_CENTER - width / 2),
    } satisfies CSSProperties,
  };
  const parts = Object.entries(drawing.parts) as [BodyPartId, string][];

  return (
    <SceneWindow
      playedKey="activity-workout"
      width={FIGURE_WINDOW}
      turn={1}
      fade={[9, 25]}
    >
      <svg {...frame} className="absolute top-0 max-w-none">
        <path d={drawing.outline} className="fill-surface-highlight/45" />
        {parts
          .filter(([part]) => !HIDDEN_PARTS.includes(part))
          .map(([part, path]) => (
            <path key={part} d={path} className="fill-surface-highlight" />
          ))}
      </svg>
      <svg {...frame} className="absolute top-0 max-w-none">
        {parts
          .filter(([part]) => muscles.includes(part))
          .map(([part, path]) => (
            <path
              key={part}
              d={path}
              data-muscle={part}
              className="fill-accent-blue"
              fillOpacity={light}
            />
          ))}
      </svg>
    </SceneWindow>
  );
};

/** The body, with the trained region lit once one is set on the session. */
export const WorkoutScene = memo(function WorkoutScene({
  gender,
  region,
  intensity,
}: {
  gender?: Gender;
  region?: BodyRegionId | null;
  intensity?: Intensity;
}) {
  const scene = useMemo(
    () => getFigureScene(gender, region, intensity),
    [gender, region, intensity]
  );
  const { view } = scene.crop;
  const [loaded, setLoaded] = useState({
    view,
    drawing: getLoadedFigure(view),
  });
  const drawing = loaded.view === view ? loaded.drawing : getLoadedFigure(view);

  useEffect(() => {
    if (getLoadedFigure(view)) return undefined;
    let isCurrent = true;
    void loadFigure(view).then((next) => {
      if (isCurrent) setLoaded({ view, drawing: next });
    });
    return () => {
      isCurrent = false;
    };
  }, [view]);

  return drawing ? <Figure drawing={drawing} scene={scene} /> : null;
});

/* ---- Cardio ---- */

const Marker = ({
  at: [cx, cy],
  isEnd = false,
}: {
  at: readonly [number, number];
  isEnd?: boolean;
}) => (
  <circle
    cx={cx}
    cy={cy}
    r={isEnd ? 5.5 : 4}
    strokeWidth={isEnd ? 2.5 : 0}
    className={isEnd ? 'fill-white stroke-accent-red' : 'fill-muted'}
  />
);

const Track = ({ minutes }: { minutes: readonly number[] }) => {
  const lanes = useMemo(() => buildTrackLanes(minutes), [minutes]);
  return (
    <SceneWindow
      playedKey="activity-cardio"
      width={TRACK_VIEW.width}
      turn={2}
      fade={[10, 42]}
    >
      <svg
        data-testid="activity-track"
        viewBox={`0 0 ${TRACK_VIEW.width} ${TRACK_VIEW.height}`}
        preserveAspectRatio="xMaxYMin"
        className="absolute inset-0 h-full w-full"
        fill="none"
        strokeWidth={7.5}
        strokeLinecap="round"
      >
        <g transform={TRACK_TILT}>
          {lanes.map((lane) => (
            <path
              key={lane.path}
              d={lane.path}
              className="stroke-surface-highlight/70"
            />
          ))}
          {lanes.map((lane, index) =>
            lane.share > 0 ? (
              <path
                key={lane.path}
                d={lane.path}
                data-lane={index}
                pathLength={1}
                strokeDasharray={`${lane.share} 2`}
                strokeOpacity={lane.opacity}
                className="stroke-accent-red"
              />
            ) : null
          )}
          {lanes[0].share > 0 && <Marker at={lanes[0].end} isEnd />}
        </g>
      </svg>
    </SceneWindow>
  );
};

const Route = ({
  route,
  elevation,
}: {
  route: NonNullable<ReturnType<typeof buildRouteShape>>;
  elevation: ReturnType<typeof buildElevationShape>;
}) => (
  <>
    <SceneWindow
      playedKey="activity-cardio"
      width={ROUTE_VIEW.width}
      turn={2}
      fade={[0, 24]}
    >
      <svg
        data-testid="activity-route"
        viewBox={`0 0 ${ROUTE_VIEW.width} ${ROUTE_VIEW.height}`}
        preserveAspectRatio="xMaxYMin"
        className="absolute inset-0 h-full w-full"
        fill="none"
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {route.paths.map((path) => (
          <path key={path} d={path} className="stroke-accent-red" />
        ))}
        <Marker at={route.start} />
        <Marker at={route.end} isEnd />
      </svg>
    </SceneWindow>
    {elevation && <Elevation {...elevation} />}
  </>
);

const Elevation = ({
  line,
  area,
}: NonNullable<ReturnType<typeof buildElevationShape>>) => {
  const { ref, isRevealed } = useRevealOnce({
    playedKey: 'activity-elevation',
  });
  return (
    <div
      ref={ref}
      data-revealed={isRevealed}
      data-testid="activity-elevation"
      className="activity-scene activity-scene-grows absolute inset-x-0 bottom-0"
      style={
        {
          '--scene-turn': 2,
          height: toRem(ELEVATION_VIEW.height),
        } as SceneStyle
      }
    >
      <svg
        viewBox={`0 0 ${ELEVATION_VIEW.width} ${ELEVATION_VIEW.height}`}
        preserveAspectRatio="none"
        className="h-full w-full"
      >
        <path d={area} className="fill-accent-red/25" />
        <path
          d={line}
          fill="none"
          strokeWidth={1.8}
          vectorEffect="non-scaling-stroke"
          className="stroke-accent-red"
        />
      </svg>
    </div>
  );
};

type LoadedDetails = {
  id: EntityId;
  details: SessionDetailsRecord | null;
};

/** The latest session's route when it has one, else the track. */
export const CardioScene = memo(function CardioScene({
  session,
  minutes,
}: {
  session?: CardioSession | null;
  /** Active minutes of the latest sessions, newest first. */
  minutes: readonly number[];
}) {
  const detailedId = session?.hasDetails ? session.id : null;
  const [loaded, setLoaded] = useState<LoadedDetails | null>(null);

  useEffect(() => {
    if (detailedId == null) return undefined;
    let isCurrent = true;
    void loadSessionDetails(detailedId).then((details) => {
      if (isCurrent) setLoaded({ id: detailedId, details });
    });
    return () => {
      isCurrent = false;
    };
  }, [detailedId]);

  const isWaiting = detailedId != null && loaded?.id !== detailedId;
  const details =
    detailedId != null && loaded?.id === detailedId ? loaded.details : null;
  const route = useMemo(() => buildRouteShape(details?.route), [details]);
  const elevation = useMemo(
    () => buildElevationShape(details?.telemetry),
    [details]
  );

  // Nothing yet, rather than a track that turns into a route.
  if (isWaiting) return null;
  return route ? (
    <Route route={route} elevation={elevation} />
  ) : (
    <Track minutes={minutes} />
  );
});
