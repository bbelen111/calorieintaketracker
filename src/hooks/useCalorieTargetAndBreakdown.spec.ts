import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HealthConnectStatus } from '../constants/health/healthSources.ts';
import { STEP_SOURCES } from '../utils/calculations/steps.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import { useAnimatedModal } from './useAnimatedModal.ts';
import {
  type CalorieTargetOption,
  useCalorieTargetAndBreakdown,
} from './useCalorieTargetAndBreakdown.ts';
import type { UserData } from '../types/userData.ts';
import type { DateKey } from '../types/primitives.ts';
import type { Loose, Overrides } from '../tests/types.ts';
import type { DailySnapshots } from '../types/snapshots.ts';

type Options = Parameters<typeof useCalorieTargetAndBreakdown>[0];

const TODAY = getTodayDateKey();
const PAST_DATE = '2026-01-10' as DateKey;

const buildUserData = (overrides: Loose<UserData> = {}) => ({
  stepRanges: ['6k-8k', '10k-12k'],
  calorieTargetSelection: {
    type: 'step_range',
    stepRange: '10k-12k',
    averageWindow: '7d',
  },
  smartTefQuickEstimatesTargetMode: true,
  smartTefLiveCardTargetMode: false,
  adaptiveThermogenesisEnabled: false,
  adaptiveThermogenesisSmartMode: false,
  customTdeeModifierEnabled: false,
  customTdeeModifierPercent: 0,
  stepEntries: [],
  dailySnapshots: {},
  ...overrides,
});

const createCalculateTargetForGoal = () =>
  vi.fn(
    (steps: unknown, isTrainingDay: boolean, goalKey: string, options = {}) => {
      const base = typeof steps === 'number' ? steps : 10000;
      const total = Math.round(2000 + base * 0.04 + (isTrainingDay ? 200 : 0));
      const goalOffset =
        goalKey === 'cutting' ? -300 : goalKey === 'bulking' ? 300 : 0;
      return {
        targetCalories: total + goalOffset,
        difference: goalOffset,
        breakdown: { total },
        meta: { isTrainingDay, goalKey, options },
      };
    }
  );

const renderController = (overrides: Overrides<Options> = {}) => {
  const calculateTargetForGoal =
    overrides.calculateTargetForGoal ?? createCalculateTargetForGoal();
  const setCalorieTargetSelection =
    overrides.setCalorieTargetSelection ?? vi.fn();
  const openGoalModal = overrides.openGoalModal ?? vi.fn();
  const setTempSelectedGoal = overrides.setTempSelectedGoal ?? vi.fn();

  const initialProps = {
    userData: overrides.userData ?? buildUserData(),
    bmr: overrides.bmr ?? 1700,
    cardioTypes: overrides.cardioTypes ?? {},
    trainingTypes: overrides.trainingTypes ?? {},
    trainingSessions: overrides.trainingSessions ?? [],
    stepEntries: overrides.stepEntries ?? [],
    stepGoal: overrides.stepGoal ?? 10000,
    nutritionData: overrides.nutritionData ?? {},
    heartRateProfile: overrides.heartRateProfile ?? null,
    isGoalSetByPhase: overrides.isGoalSetByPhase ?? false,
    todayDateKey: overrides.todayDateKey ?? TODAY,
    trackerSelectedDate: overrides.trackerSelectedDate ?? TODAY,
    selectedDay: overrides.selectedDay ?? 'rest',
    selectedGoal: overrides.selectedGoal ?? 'maintenance',
    healthConnect: overrides.healthConnect ?? {
      status: HealthConnectStatus.DISCONNECTED,
      steps: null,
      distanceMeters: null,
      flightsClimbed: null,
      lastSynced: null,
    },
    calculateTargetForGoal,
    setCalorieTargetSelection,
    openGoalModal,
    setTempSelectedGoal,
  };

  const view = renderHook(
    (props) => {
      const calorieBreakdownModal = useAnimatedModal(false, 180);
      const goalModal = useAnimatedModal(false, 180);
      const controller = useCalorieTargetAndBreakdown({
        ...props,
        calorieBreakdownModal,
        goalModal,
      } as unknown as Options);
      return { calorieBreakdownModal, goalModal, controller };
    },
    { initialProps }
  );

  return {
    ...view,
    calculateTargetForGoal,
    setCalorieTargetSelection,
    openGoalModal,
    setTempSelectedGoal,
  };
};

describe('useCalorieTargetAndBreakdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('derives TEF, AT, and custom TDEE modifier contexts from userData', () => {
    const nutritionData = {
      [TODAY]: {
        breakfast: [{ calories: 500, protein: 40, carbs: 50, fats: 15 }],
      },
    };
    const { result, rerender } = renderController({
      nutritionData,
      userData: buildUserData({
        smartTefQuickEstimatesTargetMode: false,
        smartTefLiveCardTargetMode: true,
        adaptiveThermogenesisEnabled: true,
        adaptiveThermogenesisSmartMode: true,
        customTdeeModifierEnabled: true,
        customTdeeModifierPercent: 99,
      }),
      healthConnect: {
        status: HealthConnectStatus.CONNECTED,
        steps: 8500,
        distanceMeters: 6200,
        flightsClimbed: 5,
        lastSynced: '2026-01-15T12:00:00Z',
      },
    });

    // When quick estimates are dynamic, live card is forced dynamic too.
    expect(result.current.controller.quickEstimateTefContext).toMatchObject({
      mode: 'dynamic',
      totals: { calories: 500, protein: 40, carbs: 50, fats: 15 },
    });
    expect(result.current.controller.liveStepData!.tefContext).toMatchObject({
      mode: 'dynamic',
    });
    expect(result.current.controller.defaultAdaptiveThermogenesisMode).toBe(
      'smart'
    );
    expect(result.current.controller.defaultCustomTdeeModifierContext).toEqual({
      enabled: true,
      percent: 25,
    });

    // Re-render with target mode enabled for quick estimates + crude AT + disabled modifier
    rerender({
      userData: buildUserData({
        smartTefQuickEstimatesTargetMode: true,
        smartTefLiveCardTargetMode: true,
        adaptiveThermogenesisEnabled: true,
        adaptiveThermogenesisSmartMode: false,
        customTdeeModifierEnabled: false,
        customTdeeModifierPercent: 12,
      }),
      bmr: 1700,
      cardioTypes: {},
      trainingTypes: {},
      trainingSessions: [],
      stepEntries: [],
      stepGoal: 10000,
      nutritionData,
      heartRateProfile: null,
      isGoalSetByPhase: false,
      todayDateKey: TODAY,
      trackerSelectedDate: TODAY,
      selectedDay: 'rest',
      selectedGoal: 'maintenance',
      healthConnect: {
        status: HealthConnectStatus.CONNECTED,
        steps: 8500,
        distanceMeters: 6200,
        flightsClimbed: 5,
        lastSynced: '2026-01-15T12:00:00Z',
      },
      calculateTargetForGoal: createCalculateTargetForGoal(),
      setCalorieTargetSelection: vi.fn(),
      openGoalModal: vi.fn(),
      setTempSelectedGoal: vi.fn(),
    });

    expect(result.current.controller.quickEstimateTefContext).toEqual({
      mode: 'target',
    });
    expect(result.current.controller.liveStepData!.tefContext).toEqual({
      mode: 'target',
    });
    expect(result.current.controller.defaultAdaptiveThermogenesisMode).toBe(
      'crude'
    );
    expect(result.current.controller.defaultCustomTdeeModifierContext).toEqual({
      enabled: false,
      percent: 0,
    });
  });

  it('normalizes legacy and object breakdown requests and clears via derived idle state after close', () => {
    const { result } = renderController();

    act(() => {
      result.current.controller.openCalorieBreakdown('10k-12k');
    });
    expect(result.current.calorieBreakdownModal.isOpen).toBe(true);
    expect(result.current.controller.selectedBreakdownRequest).toMatchObject({
      steps: '10k-12k',
      stepMetrics: null,
      stepSource: 'estimate',
      stepSourceLabel: '10k-12k steps',
      tefContext: { mode: 'target' },
      adaptiveThermogenesisContext: { mode: 'off' },
    });
    expect(result.current.controller.isSelectedRange('10k-12k')).toBe(true);
    expect(result.current.controller.isSelectedRange('6k-8k')).toBe(false);

    // Close starts animation: request stays populated during isClosing (isOpen remains true)
    act(() => {
      result.current.controller.closeCalorieBreakdown();
    });
    expect(result.current.calorieBreakdownModal.isClosing).toBe(true);
    expect(result.current.controller.selectedBreakdownRequest?.steps).toBe(
      '10k-12k'
    );
    expect(result.current.controller.isSelectedRange('10k-12k')).toBe(true);

    // After close delay, derived idle clears request to null
    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(result.current.calorieBreakdownModal.isOpen).toBe(false);
    expect(result.current.controller.isSelectedRange('10k-12k')).toBe(false);
    expect(result.current.controller.selectedBreakdownRequest).toBeNull();
  });

  it('opens goal breakdown for live_steps, step_goal, average_steps, and step_range', () => {
    const stepEntries = [
      { date: TODAY, steps: 9000 },
      { date: '2026-01-14', steps: 7000 },
    ];

    // 1. live_steps
    const liveView = renderController({
      userData: buildUserData({
        calorieTargetSelection: { type: 'live_steps' },
      }),
      healthConnect: {
        status: HealthConnectStatus.CONNECTED,
        steps: 8200,
        distanceMeters: 6100,
        flightsClimbed: 4,
        lastSynced: '2026-01-15T12:00:00Z',
      },
      stepEntries,
    });
    expect(liveView.result.current.controller.effectiveCalorieTargetType).toBe(
      'live_steps'
    );
    act(() => {
      liveView.result.current.controller.openGoalCalorieBreakdown();
    });
    expect(
      liveView.result.current.controller.selectedBreakdownRequest
    ).toMatchObject({
      steps: 8200,
      stepMetrics: { distanceMeters: 6100, flightsClimbed: 4 },
      stepSource: STEP_SOURCES.TRACKED,
      stepSourceLabel: null,
      isToday: true,
    });

    // 2. step_goal
    const goalView = renderController({
      userData: buildUserData({
        calorieTargetSelection: { type: 'step_goal' },
      }),
      stepGoal: 12000,
    });
    expect(goalView.result.current.controller.effectiveCalorieTargetType).toBe(
      'step_goal'
    );
    act(() => {
      goalView.result.current.controller.openGoalCalorieBreakdown();
    });
    expect(
      goalView.result.current.controller.selectedBreakdownRequest
    ).toMatchObject({
      steps: 12000,
      stepMetrics: null,
      stepSource: STEP_SOURCES.CALORIE_TARGET,
      stepSourceLabel: 'Daily Step Target',
      isToday: true,
    });

    // 3. average_steps
    const avgView = renderController({
      userData: buildUserData({
        calorieTargetSelection: {
          type: 'average_steps',
          averageWindow: '7d',
        },
      }),
      stepEntries: [{ date: TODAY, steps: 9000 }],
    });
    expect(avgView.result.current.controller.effectiveCalorieTargetType).toBe(
      'average_steps'
    );
    act(() => {
      avgView.result.current.controller.openGoalCalorieBreakdown();
    });
    expect(
      avgView.result.current.controller.selectedBreakdownRequest
    ).toMatchObject({
      stepMetrics: null,
      stepSource: STEP_SOURCES.CALORIE_TARGET,
      isToday: true,
    });
    expect(
      avgView.result.current.controller.selectedBreakdownRequest!
        .stepSourceLabel
    ).toMatch(/avg$/);

    // 4. step_range fallback when no ranges configured (Option A falls back to stepGoal, then 2500 if nothing exists)
    const emptyRangeView = renderController({
      userData: buildUserData({
        stepRanges: [],
        calorieTargetSelection: { type: 'step_range', stepRange: '10k-12k' },
      }),
    });
    expect(
      emptyRangeView.result.current.controller.selectedCalorieTargetData
    ).toMatchObject({
      type: 'step_goal',
      targetCalories: 2400,
      tdee: 2400,
    });

    const noTargetView = renderController({
      stepGoal: 0,
      userData: buildUserData({
        stepGoal: 0,
        stepRanges: [],
        calorieTargetSelection: { type: 'step_range', stepRange: '10k-12k' },
      }),
    });
    expect(
      noTargetView.result.current.controller.selectedCalorieTargetData
    ).toMatchObject({
      type: 'step_range',
      targetCalories: 2500,
      tdee: null,
    });
  });

  it('recomputes historical ledger breakdown using snapshot provenance and goalAtSnapshot', () => {
    const userData = buildUserData({
      stepEntries: [
        {
          date: PAST_DATE,
          steps: 11234,
          distanceMeters: 8500,
          flightsClimbed: 7,
        },
      ],
      dailySnapshots: {
        [PAST_DATE]: {
          goalAtSnapshot: 'cutting',
          stepSource: STEP_SOURCES.TRACKED,
          stepCount: 11234,
          tefMode: 'target',
          adaptiveThermogenesisMode: 'smart',
          customTdeeModifierPercent: 5,
        },
        '2026-01-11': {
          goalAtSnapshot: 'bulking',
          stepSource: STEP_SOURCES.CALORIE_TARGET,
          stepSourceLabel: '10k-12k steps',
          stepCount: 11000,
          tefMode: 'off',
          adaptiveThermogenesisMode: 'off',
        },
      } as unknown as DailySnapshots,
    });
    const trainingSessions = [{ id: 't1', date: PAST_DATE }];
    const { result, calculateTargetForGoal } = renderController({
      userData,
      trainingSessions,
    });

    // Tracked historical day
    act(() => {
      result.current.controller.handleOpenDayLedgerBreakdown(PAST_DATE);
    });
    expect(result.current.controller.isHistoricalBreakdownRequest).toBe(true);
    expect(result.current.controller.breakdownRequestDateKey).toBe(PAST_DATE);
    expect(result.current.controller.historicalSnapshotGoal).toBe('cutting');
    expect(result.current.controller.historicalBreakdownIsTrainingDay).toBe(
      true
    );
    expect(result.current.controller.selectedBreakdownRequest).toMatchObject({
      steps: 11234,
      stepMetrics: { distanceMeters: 8500, flightsClimbed: 7 },
      stepSource: STEP_SOURCES.TRACKED,
      dateKey: PAST_DATE,
    });
    expect(calculateTargetForGoal).toHaveBeenCalledWith(
      11234,
      true,
      'cutting',
      expect.objectContaining({ dateKey: PAST_DATE })
    );

    // Calorie-target historical day
    act(() => {
      result.current.controller.handleOpenDayLedgerBreakdown('2026-01-11');
    });
    expect(result.current.controller.historicalSnapshotGoal).toBe('bulking');
    expect(result.current.controller.historicalBreakdownIsTrainingDay).toBe(
      false
    );
    expect(result.current.controller.selectedBreakdownRequest).toMatchObject({
      steps: 11000,
      stepMetrics: null,
      stepSource: STEP_SOURCES.CALORIE_TARGET,
      stepSourceLabel: '10k-12k steps',
      dateKey: '2026-01-11',
    });

    // Missing snapshot is a no-op
    act(() => {
      result.current.controller.handleOpenDayLedgerBreakdown('2026-01-12');
    });
    expect(result.current.controller.breakdownRequestDateKey).toBe(
      '2026-01-11'
    );
  });

  it('orders calorieTargetOptions and routes selection callbacks', () => {
    const { result, setCalorieTargetSelection } = renderController({
      healthConnect: {
        status: HealthConnectStatus.CONNECTED,
        steps: 8500,
        distanceMeters: 6200,
        flightsClimbed: 5,
        lastSynced: '2026-01-15T12:00:00Z',
      },
      stepEntries: [{ date: TODAY, steps: 8500 }],
      stepGoal: 10000,
    });

    const optionTypes = result.current.controller.calorieTargetOptions.map(
      (opt) => opt.type
    );
    expect(optionTypes[0]).toBe('live_steps');
    expect(optionTypes[1]).toBe('step_goal');
    expect(optionTypes).toContain('average_steps');
    expect(optionTypes.slice(-2)).toEqual(['step_range', 'step_range']);

    act(() => {
      result.current.controller.handleCalorieTargetSelect({
        type: 'live_steps',
      } as CalorieTargetOption);
      result.current.controller.handleCalorieTargetSelect({
        type: 'step_goal',
      } as CalorieTargetOption);
      result.current.controller.handleCalorieTargetSelect({
        type: 'average_steps',
        key: 'average_steps:7d',
      } as CalorieTargetOption);
      result.current.controller.handleCalorieTargetSelect({
        type: 'step_range',
        steps: '6k-8k',
      } as CalorieTargetOption);
      result.current.controller.handleSelectActiveStepRange('10k-12k');
      result.current.controller.handleCalorieTargetSelect(null);
      result.current.controller.handleSelectActiveStepRange('   ');
    });

    expect(setCalorieTargetSelection.mock.calls).toEqual([
      [{ type: 'live_steps' }],
      [{ type: 'step_goal' }],
      [{ type: 'average_steps', averageWindow: '7d' }],
      [{ type: 'step_range', stepRange: '6k-8k' }],
      [{ type: 'step_range', stepRange: '10k-12k' }],
    ]);
  });

  it('guards bidirectional Goal <-> Breakdown modal links ', () => {
    const { result, openGoalModal, setTempSelectedGoal } = renderController();

    // Opening breakdown from goal modal opens breakdown when closed
    act(() => {
      result.current.goalModal.open();
    });
    act(() => {
      result.current.controller.handleOpenBreakdownFromGoalModal();
    });
    expect(result.current.calorieBreakdownModal.isOpen).toBe(true);

    // Calling again while breakdown is already open closes goal modal instead of looping
    act(() => {
      result.current.controller.handleOpenBreakdownFromGoalModal();
    });
    expect(result.current.goalModal.isClosing).toBe(true);

    // Re-open goal modal and call handleOpenGoalModalFromBreakdown: updates staged goal and closes breakdown
    act(() => {
      result.current.goalModal.open();
    });
    act(() => {
      result.current.controller.handleOpenGoalModalFromBreakdown('cutting');
    });
    expect(setTempSelectedGoal).toHaveBeenCalledWith('cutting');
    expect(result.current.calorieBreakdownModal.isClosing).toBe(true);
    expect(openGoalModal).not.toHaveBeenCalled();

    // When goal modal is closed, delegates to openGoalModal
    act(() => {
      result.current.goalModal.forceClose();
    });
    act(() => {
      result.current.controller.handleOpenGoalModalFromBreakdown('bulking');
    });
    expect(openGoalModal).toHaveBeenCalledWith('bulking');

    // During a phase it leads to editing or ending that phase.
    const phased = renderController({ isGoalSetByPhase: true });
    act(() => {
      phased.result.current.controller.handleOpenGoalModalFromBreakdown(
        'cutting'
      );
    });
    expect(phased.openGoalModal).toHaveBeenCalledTimes(1);
  });

  it('prices auto-bumped eating targets with quickEstimateTefContext so crossing the plan never drops the target', () => {
    const calculateTargetForGoal = vi.fn(
      (
        steps: unknown,
        _isTrainingDay: boolean,
        _goalKey: string,
        options?: { tefContext?: { mode?: string } }
      ) => {
        const numeric = typeof steps === 'number' ? steps : 10000;
        // Simulate real Smart TEF: dynamic TEF = 0 (no food logged), target TEF = +200.
        const tef = options?.tefContext?.mode === 'target' ? 200 : 0;
        const total = Math.round(2000 + numeric * 0.04 + tef);
        return {
          targetCalories: total - 300,
          difference: -300,
          breakdown: { total },
        };
      }
    );

    const { result } = renderController({
      stepGoal: 10000,
      nutritionData: {},
      userData: buildUserData({
        stepGoal: 10000,
        calorieTargetSelection: {
          type: 'step_goal',
          stepRange: '10k-12k',
          averageWindow: '7d',
        },
        smartTefQuickEstimatesTargetMode: true,
        smartTefLiveCardTargetMode: false,
      }),
      healthConnect: {
        status: HealthConnectStatus.CONNECTED,
        steps: 10001,
        distanceMeters: 7000,
        flightsClimbed: 4,
        lastSynced: '2026-01-15T12:00:00Z',
      },
      calculateTargetForGoal,
    });

    const targetAt10k = 2000 + 10000 * 0.04 + 200 - 300;
    expect(result.current.controller.activeTargetResolution.mode).toBe(
      'auto_bumped'
    );
    expect(result.current.controller.selectedCalorieTargetData.type).toBe(
      'step_goal'
    );
    expect(result.current.controller.selectedCalorieTargetData.key).toBe(
      'step_goal'
    );
    expect(
      result.current.controller.selectedCalorieTargetData.targetCalories
    ).toBeGreaterThanOrEqual(targetAt10k);
    expect(result.current.controller.activeTargetCue.isAutoBumped).toBe(true);
    expect(result.current.controller.isExplicitStepRangeSelected).toBe(false);

    act(() => {
      result.current.controller.openGoalCalorieBreakdown();
    });
    expect(result.current.controller.selectedBreakdownRequest).toMatchObject({
      steps: 10001,
      stepMetrics: null,
      stepSource: 'tracked',
      tefContext: { mode: 'target' },
    });
  });

  it('falls back to step_goal when disconnected on live_steps and keeps implicit range fallback unlocked', () => {
    const withGoal = renderController({
      stepGoal: 10000,
      userData: buildUserData({
        stepGoal: 10000,
        stepRanges: ['12k'],
        calorieTargetSelection: {
          type: 'live_steps',
          stepRange: '12k',
          averageWindow: '7d',
        },
      }),
      healthConnect: {
        status: HealthConnectStatus.DISCONNECTED,
        steps: null,
        distanceMeters: null,
        flightsClimbed: null,
        lastSynced: null,
      },
    });
    expect(withGoal.result.current.controller.activeTargetResolution.mode).toBe(
      'est_fallback'
    );
    expect(withGoal.result.current.controller.effectiveCalorieTargetType).toBe(
      'step_goal'
    );
    expect(withGoal.result.current.controller.isExplicitStepRangeSelected).toBe(
      false
    );

    const noGoal = renderController({
      stepGoal: 0,
      userData: buildUserData({
        stepGoal: 0,
        stepRanges: ['12k'],
        calorieTargetSelection: {
          type: 'live_steps',
          stepRange: '12k',
          averageWindow: '7d',
        },
      }),
      healthConnect: {
        status: HealthConnectStatus.DISCONNECTED,
        steps: null,
        distanceMeters: null,
        flightsClimbed: null,
        lastSynced: null,
      },
    });
    expect(noGoal.result.current.controller.activeTargetResolution.mode).toBe(
      'est_fallback'
    );
    expect(
      noGoal.result.current.controller.activeTargetResolution
        .isImplicitRangeFallback
    ).toBe(true);
    expect(noGoal.result.current.controller.isExplicitStepRangeSelected).toBe(
      false
    );

    const explicitRange = renderController({
      userData: buildUserData({
        stepGoal: 10000,
        stepRanges: ['12k'],
        calorieTargetSelection: {
          type: 'step_range',
          stepRange: '12k',
          averageWindow: '7d',
        },
      }),
    });
    expect(
      explicitRange.result.current.controller.isExplicitStepRangeSelected
    ).toBe(true);
  });

  it('maps HealthConnectStatus to three-state healthSyncConnected signal', () => {
    const connecting = renderController({
      healthConnect: {
        status: HealthConnectStatus.CONNECTING,
        steps: null,
        distanceMeters: null,
        flightsClimbed: null,
        lastSynced: null,
      },
    });
    expect(connecting.result.current.controller.healthSyncConnected).toBeNull();

    // At launch the store has not answered yet: unknown, not "not synced".
    const checking = renderController({
      healthConnect: {
        status: HealthConnectStatus.UNAVAILABLE,
        isChecking: true,
        steps: null,
        distanceMeters: null,
        flightsClimbed: null,
        lastSynced: null,
      },
    });
    expect(checking.result.current.controller.healthSyncConnected).toBeNull();

    const connected = renderController({
      healthConnect: {
        status: HealthConnectStatus.CONNECTED,
        steps: 0,
        distanceMeters: null,
        flightsClimbed: null,
        lastSynced: null,
      },
    });
    expect(connected.result.current.controller.healthSyncConnected).toBe(true);

    for (const status of [
      HealthConnectStatus.DISCONNECTED,
      HealthConnectStatus.UNAVAILABLE,
      HealthConnectStatus.NOT_INSTALLED,
      HealthConnectStatus.ERROR,
    ]) {
      const view = renderController({
        healthConnect: {
          status,
          steps: null,
          distanceMeters: null,
          flightsClimbed: null,
          lastSynced: null,
        },
      });
      expect(view.result.current.controller.healthSyncConnected).toBe(false);
    }
  });

  it('forwards healthSyncConnected into openTodayCalorieBreakdown when disconnected with zero tracked steps', () => {
    const { result } = renderController({
      stepGoal: 10000,
      userData: buildUserData({
        stepGoal: 10000,
        stepEntries: [],
        calorieTargetSelection: {
          type: 'step_goal',
          stepRange: '10k',
          averageWindow: '7d',
        },
      }),
      healthConnect: {
        status: HealthConnectStatus.DISCONNECTED,
        steps: null,
        distanceMeters: null,
        flightsClimbed: null,
        lastSynced: null,
      },
    });

    act(() => {
      result.current.controller.openTodayCalorieBreakdown();
    });
    expect(result.current.controller.selectedBreakdownRequest).toMatchObject({
      steps: 10000,
      stepSource: 'calorie_target',
      stepMetrics: null,
    });
  });
});
