import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { HeroActionTile } from './HeroActionTile.tsx';
import {
  type HeroActionModel,
  buildHeroActionModel,
} from '../../../utils/calculations/heroActionMetrics.ts';
import type { UserDataInput } from '../../../types/userData.ts';
import type { DeficitKcal } from '../../../types/primitives.ts';

const attrValue = (element: Element | null, name: string) =>
  Array.from(element!.attributes).find(
    (attribute) => attribute.name.toLowerCase() === name.toLowerCase()
  )?.value ?? null;

describe('HeroActionTile', () => {
  it('reads label / value / caption like the original tiles and is one tap target', async () => {
    const user = userEvent.setup();
    const onPress = vi.fn();
    render(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'steps',
          steps: 6420,
          stepGoal: 10000,
        })}
        onPress={onPress}
      />
    );

    const tile = screen.getByRole('button', {
      name: /^Steps today,.*Open step tracker$/,
    });
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(tile).toHaveTextContent('Steps');
    expect(tile).toHaveTextContent('6,420');
    expect(tile).toHaveTextContent('of 10,000 steps');

    await user.click(tile);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('copies the sibling tiles’ design classes and uses only theme tokens', () => {
    const { container } = render(
      <HeroActionTile model={buildHeroActionModel({ metric: 'burn' })} />
    );

    const tile = screen.getByRole('button');
    // Same surface, radius, border and press behaviour as Weight / Body Fat.
    expect(tile).toHaveClass(
      'bg-surface-highlight/50',
      'rounded-2xl',
      'border',
      'border-border/50',
      'pressable-card',
      'focus-ring'
    );
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3}/);
  });

  it('draws a blue progress rim and track for a goal', () => {
    const { container } = render(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'steps',
          steps: 5000,
          stepGoal: 10000,
        })}
      />
    );

    // `--accent-blue` on the neutral tile surface across every theme.
    const rect = container.querySelector('rect[data-part="progress"]');
    expect(attrValue(rect, 'stroke')).toBe('rgb(var(--accent-blue) / 1)');
    expect(attrValue(rect, 'stroke-opacity')).toBe('1');
    expect(attrValue(rect, 'stroke-dasharray')).toBe('50 100');
    expect(attrValue(rect, 'pathlength')).toBe('100');
    expect(attrValue(rect, 'rx')).toBe('11');

    const track = container.querySelector('rect[data-part="track"]');
    expect(attrValue(track, 'stroke')).toBe('rgb(var(--accent-blue) / 0.2)');
    expect(attrValue(track, 'stroke-opacity')).toBe('1');
    expect(attrValue(track, 'rx')).toBe('11');

    // Glow not clipped.
    const svg = container.querySelector('svg');
    expect(svg!.getAttribute('style')).toContain('overflow: visible');
  });

  it('stays flat for a plain reading and shows the track for an empty goal', () => {
    const opacities = (model: HeroActionModel) => {
      const { container, unmount } = render(<HeroActionTile model={model} />);
      const result = ['track', 'progress'].map((part) =>
        attrValue(
          container.querySelector(`rect[data-part="${part}"]`),
          'stroke-opacity'
        )
      );
      unmount();
      return result;
    };

    // A reading with no goal (Weight) and a goal with nothing done yet (0 steps).
    expect(
      opacities(
        buildHeroActionModel({ metric: 'weight', weight: { display: '74' } })
      )
    ).toEqual(['0', '0']);
    expect(
      opacities(
        buildHeroActionModel({ metric: 'steps', steps: 0, stepGoal: 10000 })
      )
    ).toEqual(['1', '0']);
  });

  it('shows the staleness note beside Weight and Body Fat values and turns red when critical', () => {
    const { container, rerender } = render(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'weight',
          weight: {
            display: '74',
            dateLabel: 'Tue, Nov 24, 2026',
            warning: '9d old',
          },
        })}
      />
    );

    const tile = screen.getByRole('button', {
      name: 'Weight, 74 kg. Open weight tracker',
    });
    expect(tile).toHaveTextContent('74 kg');
    expect(tile).toHaveTextContent('9d old');
    expect(tile).toHaveTextContent('Tue, Nov 24, 2026');
    expect(tile).toHaveAttribute('data-tone', 'default');
    expect(tile).toHaveClass('border-border/50');
    expect(tile.querySelector('span.text-accent-yellow')).toHaveTextContent(
      '9d old'
    );
    expect(screen.queryByTestId('hero-tile-warning-icon')).toBeNull();

    rerender(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'weight',
          weight: {
            display: '74',
            dateLabel: 'Tue, Nov 10, 2026',
            warning: '14d old',
            warningSeverity: 'critical',
          },
        })}
      />
    );
    const criticalTile = screen.getByRole('button', {
      name: 'Weight, 74 kg. Open weight tracker',
    });
    expect(criticalTile).toHaveAttribute('data-tone', 'over');
    expect(criticalTile).toHaveClass('border-accent-red/50');
    expect(
      criticalTile.querySelector('span.text-accent-red')
    ).toHaveTextContent('14d old');
    expect(criticalTile.querySelectorAll('p')[0]).toHaveClass('text-muted');
    expect(criticalTile.querySelectorAll('p')[2]).toHaveClass('text-muted');
    expect(screen.getAllByTestId('hero-tile-warning-icon')).toHaveLength(1);
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3}/);
  });

  it('keeps its third line when a metric has no caption', () => {
    render(
      <HeroActionTile
        model={{ ...buildHeroActionModel({ metric: 'burn' }), caption: '' }}
      />
    );

    // A non-breaking space holds the line so the tile is as tall as its
    // neighbour; it must never collapse and resize the row.
    const lines = screen.getByRole('button').querySelectorAll('p');
    expect(lines).toHaveLength(3);
    expect(lines[2].textContent).toBe(' ');
  });

  it('uses an opaque straddle surface class when variant="straddle"', () => {
    const { container } = render(
      <HeroActionTile
        variant="straddle"
        model={buildHeroActionModel({
          metric: 'weight',
          weight: { display: '88.2' },
        })}
      />
    );

    const tile = screen.getByRole('button');
    expect(tile).toHaveClass(
      'home-hero-straddle-tile',
      'z-10',
      'rounded-2xl',
      'border-border/80'
    );
    expect(tile).not.toHaveClass('bg-surface-highlight/50');
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3}/);
  });

  it('renders an inline muted unit when primaryUnit is provided and omits it when empty', () => {
    const { rerender } = render(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'calories',
          consumed: 668,
          calorieTarget: 2332,
        })}
      />
    );

    const caloriesTile = screen.getByRole('button');
    expect(caloriesTile).toHaveTextContent('Calories logged');
    expect(caloriesTile).toHaveTextContent('668kcal');
    expect(caloriesTile).toHaveTextContent('1,664 left');
    expect(
      caloriesTile.querySelector('span.text-muted.font-semibold')
    ).toHaveTextContent('kcal');

    rerender(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'caloriesLeft',
          consumed: 2900,
          calorieTarget: 2332,
        })}
      />
    );
    const overTile = screen.getByRole('button');
    expect(overTile).toHaveTextContent('Calories over target');
    expect(overTile).toHaveTextContent('568kcal');
    expect(overTile).toHaveTextContent('2,900 logged');

    rerender(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'steps',
          steps: 6420,
          stepGoal: 10000,
        })}
      />
    );
    expect(
      screen.getByRole('button').querySelector('span.text-muted.font-semibold')
    ).toBeNull();

    rerender(
      <HeroActionTile model={buildHeroActionModel({ metric: 'restingHr' })} />
    );
    const emptyHr = screen.getByRole('button');
    expect(emptyHr).toHaveTextContent('No entries yet');
    expect(emptyHr.querySelector('span.text-muted.font-semibold')).toBeNull();
  });

  it('shows a plus icon for add-meal metrics and a chevron for navigation metrics', () => {
    const trailingIcon = (
      metric: NonNullable<Parameters<typeof buildHeroActionModel>[0]>['metric']
    ) => {
      const { container, unmount } = render(
        <HeroActionTile model={buildHeroActionModel({ metric })} />
      );
      const icon = container
        .querySelector('[data-trailing-icon]')
        ?.getAttribute('data-trailing-icon');
      unmount();
      return icon;
    };

    expect(trailingIcon('calories')).toBe('plus');
    expect(trailingIcon('caloriesLeft')).toBe('plus');
    expect(trailingIcon('protein')).toBe('plus');

    expect(trailingIcon('steps')).toBe('chevron');
    expect(trailingIcon('weight')).toBe('chevron');
    expect(trailingIcon('restingHr')).toBe('chevron');
  });

  it('renders red outline, red copy and warning icon for over-target tiles', () => {
    const { container, rerender } = render(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'calories',
          consumed: 5929,
          calorieTarget: 3423,
        })}
      />
    );

    const calTile = screen.getByRole('button');
    expect(calTile).toHaveAttribute('data-tone', 'over');
    expect(
      attrValue(container.querySelector('rect[data-part="progress"]'), 'stroke')
    ).toBe('rgb(var(--accent-red) / 1)');
    expect(calTile).toHaveTextContent('2,506 over target');
    expect(calTile.querySelectorAll('p')[2]).toHaveClass('text-accent-red');
    expect(
      calTile
        .querySelectorAll('p')[2]
        .querySelector('[data-testid="hero-tile-warning-icon"]')
    ).not.toBeNull();
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3}/);

    rerender(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'caloriesLeft',
          consumed: 2900,
          calorieTarget: 2332,
        })}
      />
    );
    const leftTile = screen.getByRole('button');
    expect(leftTile).toHaveAttribute('data-tone', 'over');
    expect(leftTile).toHaveTextContent('Calories over target');
    expect(leftTile.querySelectorAll('p')[0]).toHaveClass('text-accent-red');
    expect(
      leftTile
        .querySelectorAll('p')[0]
        .querySelector('[data-testid="hero-tile-warning-icon"]')
    ).not.toBeNull();
    expect(leftTile.querySelectorAll('p')[2]).toHaveClass('text-muted');

    const proteinUser = {
      weight: 80,
      height: 180,
      age: 30,
      gender: 'male',
    } as UserDataInput;
    const proteinBase = buildHeroActionModel({
      metric: 'protein',
      userData: proteinUser,
      proteinGrams: 0,
      calorieTarget: 2500,
    });
    const targetProtein = Number(
      proteinBase.value.split(' / ')[1].replace(/,/g, '')
    );
    rerender(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'protein',
          userData: proteinUser,
          proteinGrams: Math.round(targetProtein * 1.2),
          calorieTarget: 2500,
        })}
      />
    );
    const proteinTile = screen.getByRole('button');
    expect(proteinTile).toHaveAttribute('data-tone', 'over');
    expect(
      attrValue(container.querySelector('rect[data-part="progress"]'), 'stroke')
    ).toBe('rgb(var(--accent-red) / 1)');
    expect(proteinTile).toHaveTextContent('over target');
    expect(screen.getByTestId('hero-tile-warning-icon')).toBeInTheDocument();

    rerender(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'deficit',
          tdee: 2500,
          consumed: 2700,
          goalDailyBalanceTarget: 0 as DeficitKcal,
        })}
      />
    );
    const balanceTile = screen.getByRole('button');
    // Today's balance never judges the day, so it stays as plain as Weight.
    expect(balanceTile).toHaveAttribute('data-tone', 'default');
    expect(balanceTile).toHaveClass('border-border/50');
    expect(balanceTile).toHaveTextContent('+200kcal');
    expect(balanceTile).toHaveTextContent('Surplus so far');
    expect(
      attrValue(
        container.querySelector('rect[data-part="track"]'),
        'stroke-opacity'
      )
    ).toBe('0');
    expect(screen.queryByTestId('hero-tile-warning-icon')).toBeNull();
  });

  it('colours only the balance word, as the Logbook does', () => {
    const { rerender } = render(<HeroActionTile model={null} />);
    for (const [consumed, word, colour] of [
      [334, 'Deficit', 'text-accent-red'],
      [2500, 'Maintenance', 'text-accent-slate'],
      [2700, 'Surplus', 'text-accent-green'],
    ] as const) {
      rerender(
        <HeroActionTile
          model={buildHeroActionModel({
            metric: 'deficit',
            tdee: 2500,
            consumed,
          })}
        />
      );
      const lines = screen.getByRole('button').querySelectorAll('p');
      expect(screen.getByText(word)).toHaveClass(colour);
      expect(lines[2].textContent).toBe(`${word} so far`);
      expect(lines[2]).toHaveClass('text-muted');
      expect(lines[1].innerHTML).not.toContain('text-accent');
    }
  });

  it('renders green outline and no warning icon for on-target and reached goals', () => {
    const { container, rerender } = render(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'calories',
          consumed: 2520,
          calorieTarget: 2500,
          userData: { onTargetToleranceKcal: 100 },
        })}
      />
    );

    const calTile = screen.getByRole('button');
    expect(calTile).toHaveAttribute('data-tone', 'onTarget');
    expect(
      attrValue(container.querySelector('rect[data-part="progress"]'), 'stroke')
    ).toBe('rgb(var(--accent-green) / 1)');
    expect(calTile.querySelectorAll('p')[2]).toHaveClass('text-accent-green');
    expect(screen.queryByTestId('hero-tile-warning-icon')).toBeNull();
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3}/);

    const proteinUser = {
      weight: 80,
      height: 180,
      age: 30,
      gender: 'male',
    } as UserDataInput;
    const proteinBase = buildHeroActionModel({
      metric: 'protein',
      userData: proteinUser,
      proteinGrams: 0,
      calorieTarget: 2500,
    });
    const targetProtein = Number(
      proteinBase.value.split(' / ')[1].replace(/,/g, '')
    );
    rerender(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'protein',
          userData: proteinUser,
          proteinGrams: targetProtein,
          calorieTarget: 2500,
        })}
      />
    );
    expect(screen.getByRole('button')).toHaveAttribute('data-tone', 'onTarget');
    expect(
      attrValue(container.querySelector('rect[data-part="progress"]'), 'stroke')
    ).toBe('rgb(var(--accent-green) / 1)');
    expect(screen.queryByTestId('hero-tile-warning-icon')).toBeNull();

    rerender(
      <HeroActionTile
        model={buildHeroActionModel({
          metric: 'steps',
          steps: 12000,
          stepGoal: 10000,
        })}
      />
    );
    expect(screen.getByRole('button')).toHaveAttribute('data-tone', 'onTarget');
    expect(
      attrValue(container.querySelector('rect[data-part="progress"]'), 'stroke')
    ).toBe('rgb(var(--accent-green) / 1)');
    expect(screen.queryByTestId('hero-tile-warning-icon')).toBeNull();
  });
});
