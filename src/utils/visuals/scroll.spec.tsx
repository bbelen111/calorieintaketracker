import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DualWheel } from '../../components/EnergyMap/common/DualWheel.tsx';
import {
  BodyFatPicker,
  BodyFatPickerModal,
} from '../../components/EnergyMap/modals/forms/BodyFatEntryModal.tsx';
import { DailyActivityCustomModal } from '../../components/EnergyMap/modals/forms/DailyActivityCustomModal.tsx';
import { buildTenthsWheel } from '../units/wheelConfigs.ts';
import { SCROLL_SETTLE_DELAY } from './scroll.ts';

/**
 * jsdom has no layout, so give wheel rows real positions and make `scrollTo`
 * behave like a browser: an instant scroll moves at once and then fires one event.
 */
const ROW_PX = 64;

const settle = () =>
  act(async () => {
    await new Promise((resolve) =>
      setTimeout(resolve, SCROLL_SETTLE_DELAY + 60)
    );
  });

const rowTop = (value: number, wheel: HTMLElement) =>
  [...wheel.querySelectorAll('[data-value]')].findIndex(
    (row) => row.getAttribute('data-value') === String(value)
  ) * ROW_PX;

describe('wheel scroll events', () => {
  let scrollTo: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(
      function (this: HTMLElement) {
        const rows = [
          ...(this.parentElement?.querySelectorAll('[data-value]') ?? []),
        ];
        return (rows.indexOf(this) + 1) * ROW_PX;
      }
    );
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(
      ROW_PX
    );
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(
      ROW_PX * 3
    );
    scrollTo = vi.fn(function (this: HTMLElement, options: ScrollToOptions) {
      if (options.behavior !== 'instant') return;
      this.scrollTop = options.top ?? 0;
      requestAnimationFrame(() => fireEvent.scroll(this));
    });
    vi.spyOn(Element.prototype, 'scrollTo').mockImplementation(
      scrollTo as unknown as Element['scrollTo']
    );
  });

  afterEach(() => vi.restoreAllMocks());

  const config = buildTenthsWheel({ min: 30, max: 220, majorLabel: 'Whole' });

  it('opening a wheel reports nothing and starts no settle animation', async () => {
    const onChange = vi.fn();
    render(<DualWheel value={74.3} config={config} onChange={onChange} />);
    await settle();

    const wheel = screen.getByRole('listbox', { name: 'Whole' });
    expect(wheel.scrollTop).toBe(rowTop(74, wheel));
    expect(onChange).not.toHaveBeenCalled();
    expect(
      scrollTo.mock.calls.every(([options]) => options.behavior === 'instant')
    ).toBe(true);
  });

  it('opening the body fat wheel reports nothing either', async () => {
    const onChange = vi.fn();
    render(<BodyFatPicker value={18.4} onChange={onChange} />);
    await settle();

    expect(scrollTo).toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reports a real scroll once per row, then settles', async () => {
    const onChange = vi.fn();
    render(<DualWheel value={74.3} config={config} onChange={onChange} />);
    await settle();
    const wheel = screen.getByRole('listbox', { name: 'Whole' });

    // Three frames, of which only the last reaches the next row.
    for (const offset of [10, 20, 60]) {
      wheel.scrollTop = rowTop(74, wheel) + offset;
      fireEvent.scroll(wheel);
    }
    expect(onChange.mock.calls).toEqual([[75.3]]);

    await settle();
    expect(scrollTo).toHaveBeenLastCalledWith(
      expect.objectContaining({ behavior: 'smooth' })
    );
  });

  it('starts from the current value again after a cancelled body fat pick', async () => {
    const onSave = vi.fn();
    const sheet = (isOpen: boolean) => (
      <BodyFatPickerModal
        isOpen={isOpen}
        isClosing={false}
        value={18}
        onCancel={() => {}}
        onSave={onSave}
      />
    );
    const { rerender } = render(sheet(true));
    await settle();
    fireEvent.click(document.querySelector('[data-value="25"]')!);

    rerender(sheet(false));
    rerender(sheet(true));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    expect(onSave).toHaveBeenCalledWith(18);
  });

  it('follows a new activity value when its sheet is opened again', async () => {
    const onSave = vi.fn();
    const sheet = (isOpen: boolean, value: number) => (
      <DailyActivityCustomModal
        isOpen={isOpen}
        isClosing={false}
        dayType="rest"
        value={value}
        onCancel={() => {}}
        onSave={onSave}
      />
    );
    const { rerender } = render(sheet(false, 20));
    rerender(sheet(true, 35));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    expect(onSave).toHaveBeenCalledWith(35);
  });
});
