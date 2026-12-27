import ReactDOM from 'react-dom/client';
import { Keyboard } from '@capacitor/keyboard';
import App from './App.tsx';
import { isAndroid, isIOS } from './utils/platform.ts';
import { resolveMotionMode } from './constants/appearance/motion.ts';
import { setMotionMode } from './utils/visuals/motionPreference.ts';
import './index.css';
import type { KeyboardResize } from '@capacitor/keyboard';

// Publish a motion mode BEFORE React renders: index.css keys its reduced/off rules
// on `<html data-motion>`, so without this a device that asks for reduced motion
// would see one un-reduced first frame. This is the device default (`system`); App.tsx
// replaces it with the user's saved preference as soon as the store has hydrated.
if (typeof document !== 'undefined') {
  const deviceQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  setMotionMode(
    resolveMotionMode('system', Boolean(deviceQuery?.matches)),
    document.documentElement
  );
}

if (typeof document !== 'undefined') {
  const preventGesture = (event: Event) => event.preventDefault();

  // `gesture*` is a WebKit-only event set, so this is the iOS/WKWebView
  // pinch-to-zoom guard. Everywhere else the CSS `touch-action: pan-x pan-y`
  // declaration is what suppresses the gesture (the listeners stay registered
  // for all platforms because they are inert outside WebKit).
  document.addEventListener('gesturestart', preventGesture);
  document.addEventListener('gesturechange', preventGesture);
  document.addEventListener('gestureend', preventGesture);

  document.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey) {
        event.preventDefault();
      }
    },
    { passive: false }
  );
}

// Both calls below are iOS-ONLY APIs (`@capacitor/keyboard` documents
// setResizeMode/setScroll as "only supported on iOS", and setAccessoryBarVisible
// as iPhone-only). They used to run on every native platform, which on Android
// meant two rejected promises swallowed by the `.catch` on every cold start.
// `resize: "none"` is also declared in capacitor.config.json, so the mode is
// already applied before the WebView first lays out; these calls keep a
// long-lived session honest if the mode is ever changed at runtime.
if (isIOS()) {
  Keyboard.setResizeMode({ mode: 'none' as KeyboardResize }).catch(() => null);
  Keyboard.setScroll({ isDisabled: true }).catch(() => null);
}

// `resize: "none"` (iOS) means the keyboard OVERLAYS a full-height WebView, so
// nothing resizes for it there: `hooks/useKeyboardVisible.ts` publishes
// `--keyboard-inset` and `.keyboard-bottom-inset` / `ModalShell` use it to lift
// bottom chrome and the modal centering band clear of the keyboard. Android
// needs none of that — its `android:windowSoftInputMode="adjustResize"`
// (AndroidManifest.xml) makes the layout viewport the visible band.

// Suppress the broken native context menu on the Android WebView (a white panel
// with a logo). Deliberately NOT applied on iOS: there it also removes the
// long-press callout / copy-paste affordance inside text inputs, which are the
// only elements with `user-select` re-enabled.
if (isAndroid()) {
  document.addEventListener('contextmenu', (e) => e.preventDefault());
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('index.html has no #root element.');
}
ReactDOM.createRoot(rootElement).render(<App />);
