import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TrackerRangeSwitch } from './TrackerRangeSwitch.tsx';

const OPTIONS = [
  { key: '7d', label: '7 Days' },
  { key: '30d', label: '30 Days' },
  { key: '12m', label: '12 Months' },
] as const;

const pressed = () =>
  screen
    .getAllByRole('button')
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent);

describe('TrackerRangeSwitch', () => {
  it('moves on the tap, before the parent has followed', () => {
    const onChange = vi.fn();
    render(
      <TrackerRangeSwitch options={OPTIONS} value="7d" onChange={onChange} />
    );
    fireEvent.click(screen.getByRole('button', { name: '30 Days' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('30d');
    expect(pressed()).toEqual(['30 Days']);
  });

  it('follows a range that changes without a tap', () => {
    const props = { options: OPTIONS, onChange: vi.fn() };
    const { rerender } = render(<TrackerRangeSwitch {...props} value="7d" />);
    fireEvent.click(screen.getByRole('button', { name: '30 Days' }));
    rerender(<TrackerRangeSwitch {...props} value="30d" />);
    rerender(<TrackerRangeSwitch {...props} value="7d" />);
    expect(pressed()).toEqual(['7 Days']);
  });

  it('shows no range as chosen while inactive, and still takes taps', () => {
    const onChange = vi.fn();
    render(
      <TrackerRangeSwitch
        options={OPTIONS}
        value="7d"
        onChange={onChange}
        isActive={false}
      />
    );
    expect(pressed()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: '7 Days' }));
    expect(onChange).toHaveBeenCalledWith('7d');
  });
});
