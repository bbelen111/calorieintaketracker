import 'react';

declare module 'react' {
  // Every element's attributes extend `AriaAttributes`; it is augmented rather
  // than `HTMLAttributes<T>` because it takes no type parameter to repeat.
  interface AriaAttributes {
    /** React 18 passes `inert` through as a string: `''` turns it on. */
    inert?: '';
  }

  /** Lets `style` set CSS custom properties. */
  interface CSSProperties {
    [customProperty: `--${string}`]: string | number | undefined;
  }
}
