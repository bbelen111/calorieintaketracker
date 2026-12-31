import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CardioScene, WorkoutScene } from './ActivityScenes.tsx';
import { loadSessionDetails } from '../../../utils/data/sessionDetailsDatabase.ts';
import { encodePolyline } from '../../../utils/sessions/routePolyline.ts';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
import type { CardioSession } from '../../../types/sessions.ts';

// jsdom has no IndexedDB, so the real table always answers "nothing".
vi.mock('../../../utils/data/sessionDetailsDatabase.ts', () => ({
  loadSessionDetails: vi.fn(async () => null),
}));

const getLitMuscles = (container: HTMLElement) =>
  [...container.querySelectorAll<SVGElement>('[data-muscle]')]
    .map((path) => path.dataset.muscle)
    .sort();

const run: CardioSession = {
  id: 'run',
  date: getTodayDateKey(),
  type: 'running',
  activeDurationSeconds: 1800,
  intensity: 'moderate',
  effortType: 'intensity',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WorkoutScene', () => {
  it('lights the trained region, and nothing without one', async () => {
    const { container, rerender } = render(
      <WorkoutScene gender="male" region="arms_core" />
    );
    await waitFor(() =>
      expect(getLitMuscles(container)).toEqual([
        'abs',
        'biceps',
        'forearm',
        'obliques',
        'triceps',
      ])
    );

    rerender(<WorkoutScene gender="male" />);
    expect(container.querySelector('svg')).toBeInTheDocument();
    expect(getLitMuscles(container)).toEqual([]);
  });

  it('switches to the other figure', async () => {
    const { container, rerender } = render(<WorkoutScene gender="male" />);
    const readOutline = () =>
      container.querySelector('path')?.getAttribute('d');
    await waitFor(() => expect(readOutline()).toBeTruthy());
    const male = readOutline();
    rerender(<WorkoutScene gender="female" />);
    await waitFor(() => {
      expect(readOutline()).toBeTruthy();
      expect(readOutline()).not.toBe(male);
    });
  });
});

describe('CardioScene', () => {
  it('runs one lane a session when there is no route', () => {
    const { container } = render(
      <CardioScene session={run} minutes={[24, 31, 38]} />
    );
    expect(screen.getByTestId('activity-track')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-lane]')).toHaveLength(3);
  });

  it('draws a recorded route with its elevation instead', async () => {
    const t = Array.from({ length: 20 }, (_, index) => index * 10);
    vi.mocked(loadSessionDetails).mockResolvedValueOnce({
      id: 'run',
      route: {
        polylines: [
          encodePolyline([
            { lat: 51.5, lng: -0.1 },
            { lat: 51.51, lng: -0.09 },
            { lat: 51.52, lng: -0.11 },
          ]),
        ],
        bounds: { minLat: 51.5, maxLat: 51.52, minLng: -0.11, maxLng: -0.09 },
      },
      telemetry: { t, altitudeM: t.map((time) => 40 + (time % 70)) },
    });
    render(
      <CardioScene session={{ ...run, hasDetails: true }} minutes={[30]} />
    );
    expect(screen.queryByTestId('activity-track')).not.toBeInTheDocument();
    expect(await screen.findByTestId('activity-route')).toBeInTheDocument();
    expect(screen.getByTestId('activity-elevation')).toBeInTheDocument();
    expect(screen.queryByTestId('activity-track')).not.toBeInTheDocument();
  });

  it('falls back to the track when the details hold no route', async () => {
    render(
      <CardioScene session={{ ...run, hasDetails: true }} minutes={[30]} />
    );
    expect(await screen.findByTestId('activity-track')).toBeInTheDocument();
  });

  it('waits to be seen before it comes in', () => {
    let show: (entries: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof show) {
          show = callback;
        }
        observe() {}
        disconnect() {}
      }
    );
    render(<CardioScene session={run} minutes={[24]} />);
    const scene = screen
      .getByTestId('activity-track')
      .closest('.activity-scene');
    expect(scene).toHaveAttribute('data-revealed', 'false');
    act(() => show([{ isIntersecting: true }]));
    expect(scene).toHaveAttribute('data-revealed', 'true');
  });
});
