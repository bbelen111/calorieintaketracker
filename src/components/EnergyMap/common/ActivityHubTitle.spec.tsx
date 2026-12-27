import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActivityHubTitle } from './ActivityHubTitle';

const words = (container: HTMLElement) =>
  Object.fromEntries(
    [...container.querySelectorAll<HTMLElement>('.hub-title-word')].map(
      (node) => [node.dataset.label, node]
    )
  );

describe('ActivityHubTitle', () => {
  it('keeps one title mounted while a hub opens and closes, holding the name on the way out', () => {
    const { container, rerender } = render(<ActivityHubTitle />);
    const title = screen.getByRole('heading', { name: 'Activity', level: 1 });
    const { Workouts } = words(container);
    expect(title).toHaveAttribute('data-open', 'false');

    rerender(<ActivityHubTitle activeHub="workout" />);
    expect(
      screen.getByRole('heading', { name: 'Activity / Workouts', level: 1 })
    ).toBe(title);
    expect(title).toHaveAttribute('data-open', 'true');
    expect(Workouts).toHaveAttribute('data-place', 'here');
    expect(Workouts).toHaveAttribute('data-rolls', 'false');

    rerender(<ActivityHubTitle activeHub={null} />);
    expect(screen.getByRole('heading', { name: 'Activity' })).toBe(title);
    expect(title).toHaveAttribute('data-open', 'false');
    expect(Workouts).toHaveAttribute('data-place', 'here');
  });

  it('goes back from the Activity text, only while a hub is open', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    const { rerender } = render(<ActivityHubTitle onBack={onBack} />);
    expect(screen.queryByRole('button')).toBeNull();

    rerender(<ActivityHubTitle activeHub="steps" onBack={onBack} />);
    await user.click(screen.getByRole('button', { name: 'Activity overview' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('rolls the name only when going straight from one hub to another', () => {
    const { container, rerender } = render(
      <ActivityHubTitle activeHub="workout" />
    );
    rerender(<ActivityHubTitle activeHub="cardio" />);

    const { Steps, Workouts, Cardio } = words(container);
    expect(Cardio).toHaveAttribute('data-place', 'here');
    expect(Cardio).toHaveAttribute('data-rolls', 'true');
    expect(Workouts).toHaveAttribute('data-place', 'above');

    rerender(<ActivityHubTitle activeHub={null} />);
    rerender(<ActivityHubTitle activeHub="steps" />);
    expect(Steps).toHaveAttribute('data-place', 'here');
    expect(Steps).toHaveAttribute('data-rolls', 'false');
  });
});
