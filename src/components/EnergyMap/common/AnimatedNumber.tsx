import React, { useEffect, useRef, useState } from 'react';
import { useSpring } from 'framer-motion';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode';

interface AnimatedNumberProps {
  value: number;
  format: (value: number) => string;
  className?: string;
}

const NUMBER_SPRING = { stiffness: 340, damping: 32, mass: 0.55 };

/**
 * Spring-interpolated numeric readout that updates its DOM textContent
 * directly on spring frames (zero per-frame React re-renders, interruptible
 * mid-flight, instant under reduced motion). Keep `format` stable.
 */
export const AnimatedNumber = ({
  value,
  format,
  className = '',
}: AnimatedNumberProps) => {
  const reduceMotion = useReducedMotionPreference();
  const numeric = Number.isFinite(Number(value)) ? Number(value) : 0;
  const spring = useSpring(numeric, NUMBER_SPRING);
  const spanRef = useRef<HTMLSpanElement>(null);
  const formatRef = useRef(format);
  const [initialText] = useState(() => format(numeric));

  useEffect(() => {
    formatRef.current = format;
    if (spanRef.current) {
      spanRef.current.textContent = format(spring.get());
    }
  }, [format, spring]);

  useEffect(() => {
    const unsubscribe = spring.on('change', (latest) => {
      if (spanRef.current) {
        spanRef.current.textContent = formatRef.current(latest);
      }
    });
    return unsubscribe;
  }, [spring]);

  useEffect(() => {
    if (reduceMotion) {
      spring.jump(numeric);
      if (spanRef.current) {
        spanRef.current.textContent = formatRef.current(numeric);
      }
    } else {
      spring.set(numeric);
    }
  }, [numeric, reduceMotion, spring]);

  return (
    <span ref={spanRef} className={className}>
      {initialText}
    </span>
  );
};
