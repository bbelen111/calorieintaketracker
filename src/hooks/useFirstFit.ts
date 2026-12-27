import { useLayoutEffect, useRef, useState } from 'react';

/**
 * The index of the first child of `probeRef` (each laid out at its natural
 * width) that fits inside `frameRef`, or the child count when none does.
 * Re-checked when any of them resizes or `measureKey` changes, so it follows
 * the screen width, the Text size setting, the values, and the units.
 */
export const useFirstFit = <
  Frame extends HTMLElement = HTMLDivElement,
  Probe extends HTMLElement = HTMLDivElement,
>(
  measureKey = ''
) => {
  const frameRef = useRef<Frame>(null);
  const probeRef = useRef<Probe>(null);
  const [firstFit, setFirstFit] = useState(0);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const probe = probeRef.current;
    if (!frame || !probe) {
      return undefined;
    }
    const candidates = [...probe.children];
    const measure = () => {
      const index = candidates.findIndex(
        (candidate) => !(candidate.scrollWidth > frame.clientWidth)
      );
      setFirstFit(index === -1 ? candidates.length : index);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    [frame, ...candidates].forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [measureKey]);

  return { frameRef, probeRef, firstFit };
};
