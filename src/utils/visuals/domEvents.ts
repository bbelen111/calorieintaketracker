/** Whether the event started in `element` or something inside it. */
export const isEventInside = (
  event: Event,
  element: Element | null | undefined
): boolean =>
  Boolean(
    element && event.target instanceof Node && element.contains(event.target)
  );

/** Drops focus, which closes an open on-screen keyboard. */
export const blurActiveElement = (): void => {
  const { activeElement } = document;
  if (activeElement instanceof HTMLElement) {
    activeElement.blur();
  }
};
