import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TabDrillContainer, TabHeaderAction } from './TabDrillContainer';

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

describe('TabHeaderAction', () => {
  it('animates forward/back only when toggling between root and detail and handles falsy children', () => {
    const { container, rerender } = render(
      <TabHeaderAction isDetail={false}>
        <button type="button">Root action</button>
      </TabHeaderAction>
    );

    let wrapper = container.firstElementChild;
    expect(wrapper).toHaveAttribute('data-header-action-direction', 'none');
    expect(wrapper).toHaveClass('shrink-0');
    expect(wrapper).not.toHaveClass('tab-header-action-forward');
    expect(wrapper).not.toHaveClass('tab-header-action-back');

    // false -> true: forward animation
    rerender(
      <TabHeaderAction isDetail={true}>
        <button type="button">Back</button>
      </TabHeaderAction>
    );
    wrapper = container.firstElementChild;
    expect(wrapper).toHaveAttribute('data-header-action-direction', 'forward');
    expect(wrapper).toHaveClass('tab-header-action-forward');

    // true -> true: preserves node without remounting
    const prevNode = wrapper;
    rerender(
      <TabHeaderAction isDetail={true}>
        <button type="button">Back</button>
      </TabHeaderAction>
    );
    expect(container.firstElementChild).toBe(prevNode);
    expect(container.firstElementChild).toHaveAttribute(
      'data-header-action-direction',
      'forward'
    );

    // true -> false: back animation
    rerender(
      <TabHeaderAction isDetail={false}>
        <button type="button">Root action</button>
      </TabHeaderAction>
    );
    wrapper = container.firstElementChild;
    expect(wrapper).toHaveAttribute('data-header-action-direction', 'back');
    expect(wrapper).toHaveClass('tab-header-action-back');

    // Falsy children returns null while still tracking direction on transition
    rerender(<TabHeaderAction isDetail={false}>{null}</TabHeaderAction>);
    expect(container.firstElementChild).toBeNull();

    rerender(
      <TabHeaderAction isDetail={true}>
        <button type="button">Back</button>
      </TabHeaderAction>
    );
    wrapper = container.firstElementChild;
    expect(wrapper).toHaveAttribute('data-header-action-direction', 'forward');
    expect(wrapper).toHaveClass('tab-header-action-forward');
  });
});
