/**
 * Draft edits the cardio form makes to optional fields (pure; Node-tested in
 * tests/utils/sessionEdits.test.js). A cleared field is removed, never null.
 */

/**
 * Sets or (with null) removes one metric. A typed incline replaces a recorded
 * climb, which would otherwise keep deciding the price.
 */
export const setSessionMetric = (session, key, value) => {
  const metrics = { ...session.metrics };
  if (value == null) {
    delete metrics[key];
  } else {
    metrics[key] = value;
    if (key === 'avgInclinePercent') {
      delete metrics.elevationGainMeters;
    }
  }
  return { ...session, metrics };
};

/** Deducts the recorded count, else the estimate. */
export const clearManualSteps = (session) => {
  const next = { ...session };
  delete next.stepOverlapMode;
  delete next.manualSteps;
  return next;
};

/** @param {number | null} steps null while the user has not typed one */
export const setManualSteps = (session, steps) => ({
  ...session,
  stepOverlapMode: 'manual',
  manualSteps: steps,
});

/** Forgets the recorded count, so the cadence estimate applies. */
export const dropRecordedSteps = (session) =>
  setSessionMetric(
    setSessionMetric(session, 'recordedSteps', null),
    'recordedStepsSource',
    null
  );
