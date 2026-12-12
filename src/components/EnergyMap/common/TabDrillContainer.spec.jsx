import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TabDrillContainer } from './TabDrillContainer';

describe('TabDrillContainer', () => {
  it('skips entrance animation on initial mount and animates forward/back on navigation', () => {
    const { container, rerender } = render(
      <TabDrillContainer isDetail={false} viewKey="root">
        <div>Root view</div>
      </TabDrillContainer>
    );

    let wrapper = container.firstElementChild;
    expect(wrapper).toHaveAttribute('data-drill-direction', 'none');
    expect(wrapper.className).toBe('');
    expect(screen.getByText('Root view')).toBeInTheDocument();

    // Root -> Detail: forward animation
    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-1">
        <div>Detail view 1</div>
      </TabDrillContainer>
    );
    wrapper = container.firstElementChild;
    expect(wrapper).toHaveAttribute('data-drill-direction', 'forward');
    expect(wrapper).toHaveClass('tab-drill-forward');

    // Same viewKey update: preserves wrapper and does not remount child
    const prevNode = screen.getByText('Detail view 1');
    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-1">
        <div>Detail view 1</div>
      </TabDrillContainer>
    );
    expect(screen.getByText('Detail view 1')).toBe(prevNode);
    expect(container.firstElementChild).toHaveAttribute(
      'data-drill-direction',
      'forward'
    );

    // Detail A -> Detail B: forward animation
    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-2">
        <div>Detail view 2</div>
      </TabDrillContainer>
    );
    wrapper = container.firstElementChild;
    expect(wrapper).toHaveAttribute('data-drill-direction', 'forward');
    expect(wrapper).toHaveClass('tab-drill-forward');

    // Detail -> Root: back animation
    rerender(
      <TabDrillContainer isDetail={false} viewKey="root">
        <div>Root view</div>
      </TabDrillContainer>
    );
    wrapper = container.firstElementChild;
    expect(wrapper).toHaveAttribute('data-drill-direction', 'back');
    expect(wrapper).toHaveClass('tab-drill-back');
  });
});
