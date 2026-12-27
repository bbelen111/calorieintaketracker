import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Flame, Info, ListChecks } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import {
  FullscreenBackButton,
  FullscreenHeaderActionButton,
  FullscreenHeaderActionDivider,
  FullscreenHeaderActionPill,
} from './FullscreenHeaderButtons';

describe('FullscreenHeaderButtons', () => {
  it('renders FullscreenBackButton with Calorie Map padding and calls onClick', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(<FullscreenBackButton onClick={onClick} />);

    const button = screen.getByRole('button', { name: 'Back' });
    expect(button).toHaveClass(
      'p-2',
      '-ml-2',
      'rounded-lg',
      'md:hover:bg-surface-highlight'
    );

    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('toggles role="group" and aria-label on FullscreenHeaderActionPill via isGroup', () => {
    const { rerender } = render(
      <FullscreenHeaderActionPill ariaLabel="Single action">
        <span>Child</span>
      </FullscreenHeaderActionPill>
    );

    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    const wrapper = screen.getByText('Child').parentElement;
    expect(wrapper).toHaveClass(
      'fullscreen-action-pill',
      'rounded-xl',
      'bg-primary',
      'text-primary-foreground'
    );

    rerender(
      <FullscreenHeaderActionPill isGroup ariaLabel="Grouped actions">
        <span>Child</span>
      </FullscreenHeaderActionPill>
    );

    const group = screen.getByRole('group', { name: 'Grouped actions' });
    expect(group).toHaveClass(
      'fullscreen-action-pill',
      'rounded-xl',
      'bg-primary',
      'text-primary-foreground'
    );
  });

  it('applies corner radii for only, first, middle, and last positions', () => {
    render(
      <div>
        <FullscreenHeaderActionButton
          icon={Info}
          label="Only"
          position="only"
          ariaLabel="Only action"
          onClick={vi.fn()}
        />
        <FullscreenHeaderActionButton
          icon={Flame}
          label="First"
          position="first"
          ariaLabel="First action"
          onClick={vi.fn()}
        />
        <FullscreenHeaderActionButton
          icon={Info}
          label="Middle"
          position="middle"
          ariaLabel="Middle action"
          onClick={vi.fn()}
        />
        <FullscreenHeaderActionButton
          icon={ListChecks}
          label="Last"
          position="last"
          ariaLabel="Last action"
          onClick={vi.fn()}
        />
      </div>
    );

    expect(screen.getByRole('button', { name: 'Only action' })).toHaveClass(
      'rounded-xl'
    );
    expect(screen.getByRole('button', { name: 'First action' })).toHaveClass(
      'rounded-l-xl'
    );
    expect(screen.getByRole('button', { name: 'Middle action' })).toHaveClass(
      'rounded-none'
    );
    expect(screen.getByRole('button', { name: 'Last action' })).toHaveClass(
      'rounded-r-xl'
    );
  });

  it('hides labels on mobile by default and shows them when showLabelOnMobile is set', () => {
    render(
      <div>
        <FullscreenHeaderActionButton
          icon={Info}
          label="Hidden mobile"
          ariaLabel="Hidden mobile action"
          onClick={vi.fn()}
        />
        <FullscreenHeaderActionButton
          icon={Info}
          label="Visible mobile"
          showLabelOnMobile
          ariaLabel="Visible mobile action"
          onClick={vi.fn()}
        />
      </div>
    );

    expect(screen.getByText('Hidden mobile')).toHaveClass(
      'hidden',
      'md:inline'
    );
    const visibleLabel = screen.getByText('Visible mobile');
    expect(visibleLabel).toHaveClass('inline');
    expect(visibleLabel).not.toHaveClass('hidden');
  });

  it('renders FullscreenHeaderActionDivider with aria-hidden and pill divider styling', () => {
    const { container } = render(<FullscreenHeaderActionDivider />);
    const divider = container.firstChild;

    expect(divider).toHaveAttribute('aria-hidden', 'true');
    expect(divider).toHaveClass(
      'h-5',
      'w-[1.5px]',
      'rounded-full',
      'bg-black/35'
    );
  });
});
