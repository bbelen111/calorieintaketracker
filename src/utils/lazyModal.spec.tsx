import { act, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { getModalPreloads, lazyModal } from './lazyModal.ts';

const Sheet = ({ name }: { name: string }) => <p>sheet {name}</p>;

describe('lazyModal', () => {
  it('falls back to Suspense until its code has loaded', async () => {
    const Modal = lazyModal(async () => Sheet);

    render(
      <Suspense fallback={<p>loading</p>}>
        <Modal name="a" />
      </Suspense>
    );

    expect(screen.getByText('loading')).toBeInTheDocument();
    expect(await screen.findByText('sheet a')).toBeInTheDocument();
  });

  it('renders at once, without suspending, when preloaded', async () => {
    const load = vi.fn(async () => Sheet);
    const Modal = lazyModal(load);
    await Modal.preload();

    render(
      <Suspense fallback={<p>loading</p>}>
        <Modal name="b" />
      </Suspense>
    );

    expect(screen.getByText('sheet b')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('tries again after a failed load', async () => {
    const load = vi
      .fn<() => Promise<typeof Sheet>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(Sheet);
    const Modal = lazyModal(load);

    await expect(Modal.preload()).rejects.toThrow('offline');
    await act(async () => {
      await Modal.preload();
    });

    render(<Modal name="c" />);
    expect(screen.getByText('sheet c')).toBeInTheDocument();
  });

  it('registers each modal for the warm-up', () => {
    const Modal = lazyModal(async () => Sheet);
    expect(getModalPreloads()).toContain(Modal.preload);
  });
});
