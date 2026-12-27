import React from 'react';
import { SessionPickerField } from './SessionFormShell';
import { DualWheelModal } from '../modals/pickers/DualWheelModal';
import { useAnimatedModal } from '../../../hooks/useAnimatedModal';
import { roundTo } from '../../../utils/units/unitFormatter';
import type { WheelConfig } from '../../../utils/units/wheelConfigs.ts';

interface OptionalWheelFieldProps {
  label: string;
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  config: WheelConfig;
  startAt: number;
  decimals?: number;
  format: (value: number) => string;
}

/**
 * A number picked on two wheels that may be left unset. `value` and `onChange`
 * use display units; `config` is a stable `DualWheel` config and `startAt` is
 * where the wheels open while nothing is set.
 */
export const OptionalWheelField = ({
  label,
  value,
  onChange,
  config,
  startAt,
  decimals = 0,
  format,
}: OptionalWheelFieldProps) => {
  const picker = useAnimatedModal(false);
  const shown = value == null ? null : roundTo(value, decimals);

  const handleSave = (picked: number) => {
    // Re-confirming the shown number keeps an import's exact value.
    if (picked !== shown) {
      onChange(picked);
    }
    picker.requestClose();
  };

  return (
    <>
      <SessionPickerField
        label={label}
        value={shown == null ? 'Not set' : format(shown)}
        isEmpty={shown == null}
        onClick={picker.open}
        ariaLabel={`Open ${label.toLowerCase()} picker`}
        onClear={() => onChange(null)}
        clearLabel={`Clear ${label.toLowerCase()}`}
      />
      <DualWheelModal
        isOpen={picker.isOpen}
        isClosing={picker.isClosing}
        title={label}
        value={shown ?? startAt}
        config={config}
        preview={format}
        onCancel={picker.requestClose}
        onSave={handleSave}
      />
    </>
  );
};
