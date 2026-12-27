import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Pin } from 'lucide-react';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode';
import type { ReactNode } from 'react';

/**
 * The one-time "hold to pin" helper, over the bottom of a `relative` list. Flex
 * centering (not translate) because Motion owns the inner element's transform;
 * pointer-transparent so it never eats a press on the list.
 */
export const PinHintToast = ({
  isVisible,
  children,
}: {
  isVisible: boolean;
  children: ReactNode;
}) => {
  const reduceMotion = useReducedMotionPreference();

  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-x-0 bottom-6 z-10 flex justify-center"
    >
      <AnimatePresence>
        {isVisible && (
          <motion.div
            key="pin-hint"
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{
              opacity: 1,
              y: 0,
              transition: { duration: 0.22, delay: 0.35 },
            }}
            exit={{ opacity: 0, y: 8, transition: { duration: 0.22 } }}
          >
            <span className="flex items-center gap-1.5 rounded-full border border-border/40 bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-lg">
              <Pin size={14} aria-hidden="true" />
              {children}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
