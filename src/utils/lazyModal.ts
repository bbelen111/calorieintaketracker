import { createElement, lazy, useState } from 'react';
import type { ComponentType, FunctionComponent } from 'react';

export type Preload = () => Promise<unknown>;

export type LazyModalComponent<Props extends object> =
  FunctionComponent<Props> & {
    /** Loads the modal's code. Safe to call repeatedly; retries after a failure. */
    preload: Preload;
  };

const allPreloads = new Set<Preload>();

/** The loaders of every lazy modal defined so far, in definition order. */
export const getModalPreloads = (): Preload[] => [...allPreloads];

/**
 * `React.lazy` for modals, except that a modal whose code is already loaded
 * renders at once. `React.lazy` suspends for at least one extra pass on its first
 * render even then, so a first open could never start on the frame of the tap.
 *
 * Every modal defined here is loaded while the app is idle after launch
 * (`hooks/useModalWarmUp.ts`), and stays out of the startup bundle. Render it
 * inside `Suspense` as usual, for a tap that beats the warm-up.
 */
export const lazyModal = <Props extends object>(
  load: () => Promise<ComponentType<Props>>
): LazyModalComponent<Props> => {
  let loaded: ComponentType<Props> | null = null;
  let loading: Promise<ComponentType<Props>> | null = null;

  const preload = () => {
    loading ??= load().then(
      (component) => {
        loaded = component;
        return component;
      },
      (error: unknown) => {
        loading = null;
        throw error;
      }
    );
    return loading;
  };

  const Fallback = lazy(async () => ({ default: await preload() }));

  const LazyModal = (props: Props) => {
    // Chosen once per mount: swapping it later would remount an open modal.
    const [Component] = useState<ComponentType<Props>>(
      () => loaded ?? (Fallback as unknown as ComponentType<Props>)
    );
    return createElement(Component, props);
  };

  allPreloads.add(preload);
  return Object.assign(LazyModal, { preload });
};
