import type { ComponentPropsWithoutRef, ComponentType, ReactNode } from 'react';
import type { EnergyMapActions } from '../../../../types/store.ts';

/** Saves one profile field at once. */
export type SettingsFieldChange = EnergyMapActions['handleUserDataChange'];

export interface BinarySwitchProps {
  checked: boolean;
  onClick: () => void;
  ariaLabel: string;
  disabled?: boolean;
}

export interface SegmentedButtonProps extends ComponentPropsWithoutRef<'button'> {
  active: boolean;
  activeClassName: string;
}

export interface TimePickerRequest {
  title: string;
  /** `HH:mm`. */
  value: string;
  onSave: (time: string) => void;
}

// `SettingsModal` hands its own controls to the sections that live in other
// files, so every page looks the same.
export type BinarySwitchComponent = ComponentType<BinarySwitchProps>;
export type SegmentedButtonComponent = ComponentType<SegmentedButtonProps>;
export type SettingLabelComponent = ComponentType<{ children: ReactNode }>;
