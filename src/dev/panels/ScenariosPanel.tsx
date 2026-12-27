import { useState } from 'react';
import { DEV_SCENARIOS } from '../scenarios.ts';
import { applyDevScenario } from '../devApply.ts';
import { DevCard, DevConfirmButton, DevFeedback } from '../ui.tsx';
import type { DevScenario } from '../scenarios.ts';
import type { DevFeedbackMessage } from '../ui.tsx';

const describeScenarioTags = (scenario: DevScenario) => {
  const options = scenario.options ?? {};
  const tags: string[] = [];
  if (options.days) tags.push(`${options.days} days`);
  if (options.food?.enabled && options.food?.perDay) {
    tags.push(`${options.food.perDay} foods/day`);
  }
  if (options.steps?.enabled) tags.push('steps');
  if (options.cardio?.enabled) tags.push(`${options.cardio.count} cardio`);
  if (options.training?.enabled)
    tags.push(`${options.training.count} training`);
  if (options.heartRate?.enabled)
    tags.push(`${options.heartRate.count} HR days`);
  if (typeof scenario.phase === 'function') tags.push('active phase');
  if (scenario.id === 'fresh_defaults') tags.push('empty');
  return tags;
};

const runApplyScenario = async (scenarioId: string) => {
  const started =
    typeof performance !== 'undefined' && performance.now
      ? performance.now()
      : Date.now();
  const result = await applyDevScenario(scenarioId);
  const ended =
    typeof performance !== 'undefined' && performance.now
      ? performance.now()
      : Date.now();
  return { ...result, durationMs: Math.max(0, Math.round(ended - started)) };
};

export const ScenariosPanel = () => {
  const [feedback, setFeedback] = useState<DevFeedbackMessage | null>(null);
  const [appliedId, setAppliedId] = useState<string | null>(null);

  const handleApply = async (scenario: DevScenario) => {
    const result = await runApplyScenario(scenario.id);
    if (result.ok) {
      setAppliedId(scenario.id);
    }
    return result;
  };

  return (
    <div className="space-y-4">
      <DevCard
        title="Named scenarios"
        description="Replace all current data with a deterministic, freshly generated history. A backup is saved automatically before each apply; Undo restores it from the header."
      >
        <p className="text-[11px] leading-relaxed text-muted">
          Scenarios build metric-stored profile + history data and apply through
          the normal import path, then backfill daily snapshots and create any
          active phase with the canonical store action.
        </p>
        <DevFeedback feedback={feedback} />
      </DevCard>

      <div className="space-y-2.5">
        {DEV_SCENARIOS.map((scenario) => {
          const tags = describeScenarioTags(scenario);
          const isApplied = appliedId === scenario.id;
          return (
            <DevCard
              key={scenario.id}
              title={scenario.name}
              description={scenario.description}
              className={isApplied ? 'border-accent-blue/60' : ''}
              right={
                isApplied ? (
                  <span className="rounded-full border border-accent-blue/40 bg-accent-blue/15 px-2 py-0.5 text-[10px] font-semibold text-accent-blue">
                    Applied
                  </span>
                ) : null
              }
            >
              {tags.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-medium text-muted"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}
              <DevConfirmButton
                label="Apply scenario"
                confirmLabel="Replace data with scenario"
                tone="primary"
                prompt={`Replace ALL current data with "${scenario.name}"? A full backup is saved first so Undo can restore it.`}
                onConfirm={() => handleApply(scenario)}
                onResult={(result) => {
                  if (result?.ok) {
                    setFeedback({
                      tone: 'ok',
                      text: `Applied "${scenario.name}" · ${result.stats.totalEntries.toLocaleString()} entries, ${result.affectedDates} dated snapshots refreshed${result.phaseId ? ', active phase created' : ''} · ${result.durationMs} ms.`,
                    });
                  } else {
                    setFeedback({
                      tone: 'error',
                      text: result?.error ?? 'Scenario apply failed.',
                    });
                  }
                }}
              />
            </DevCard>
          );
        })}
      </div>
    </div>
  );
};
