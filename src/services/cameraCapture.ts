/**
 * Camera bridge for the AI chat's inline viewfinder: a live `getUserMedia`
 * preview inside the page, and a still frame turned into an attachment file.
 *
 * Native permissions are handled by the shell: Capacitor's Android WebChromeClient
 * turns the WebView request into the CAMERA runtime prompt, and iOS shows its own
 * prompt using `NSCameraUsageDescription`. Frames never leave the device unless
 * the user sends the captured photo.
 */
import {
  computeCoverCrop,
  fitWithinMaxEdge,
} from '../utils/visuals/cameraFrame.ts';
import { isRecord } from '../utils/data/typedObject.ts';
import type { CropRect } from '../utils/visuals/cameraFrame.ts';

type CanvasSource = HTMLVideoElement | HTMLCanvasElement | HTMLImageElement;

/**
 * Size budget for one captured photo. The AI proxy rejects a `messages` payload
 * over 500,000 bytes (`api/openrouter.ts`), images travel as base64 (4/3 larger)
 * and a message holds up to 3 of them: 3 x 110 KiB encodes to about 450 KB,
 * which leaves room for the chat text.
 */
export const CAMERA_CAPTURE_MAX_BYTES = 110 * 1024;

// Tried in order until one fits the budget.
const ENCODE_STEPS = [
  { maxEdge: 1024, quality: 0.82 },
  { maxEdge: 1024, quality: 0.7 },
  { maxEdge: 896, quality: 0.65 },
  { maxEdge: 768, quality: 0.6 },
  { maxEdge: 640, quality: 0.5 },
];

export const CAMERA_ERROR = {
  PERMISSION: 'permission',
  UNAVAILABLE: 'unavailable',
  BUSY: 'busy',
  UNKNOWN: 'unknown',
};

export const isCameraCaptureSupported = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.mediaDevices?.getUserMedia === 'function';

export const openCameraStream = async ({
  facingMode = 'environment',
}: { facingMode?: string } = {}) =>
  navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: facingMode },
      width: { ideal: 1920 },
      height: { ideal: 1440 },
    },
  });

export const stopCameraStream = (stream: MediaStream | null | undefined) => {
  stream?.getTracks().forEach((track) => track.stop());
};

export const classifyCameraError = (error: unknown): string => {
  switch (isRecord(error) ? error.name : null) {
    case 'NotAllowedError':
    case 'SecurityError':
      return CAMERA_ERROR.PERMISSION;
    case 'NotFoundError':
    case 'OverconstrainedError':
      return CAMERA_ERROR.UNAVAILABLE;
    case 'NotReadableError':
    case 'AbortError':
      return CAMERA_ERROR.BUSY;
    default:
      return CAMERA_ERROR.UNKNOWN;
  }
};

/** Number of cameras; only meaningful once permission has been granted. */
export const countCameras = async () => {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((device) => device.kind === 'videoinput').length;
  } catch {
    return 1;
  }
};

export const supportsTorch = (track: MediaStreamTrack | null | undefined) =>
  Boolean(track?.getCapabilities?.()?.torch);

/** Resolves to whether the torch accepted the change. */
export const setTorch = async (track: MediaStreamTrack, enabled: boolean) => {
  try {
    await track.applyConstraints({
      advanced: [{ torch: enabled }],
    });
    return true;
  } catch {
    return false;
  }
};

const drawToCanvas = (
  source: CanvasSource,
  crop: CropRect,
  size: { width: number; height: number },
  backgroundColor?: string
) => {
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas is unavailable');
  }
  if (backgroundColor) {
    context.fillStyle = backgroundColor;
    context.fillRect(0, 0, size.width, size.height);
  }
  context.drawImage(
    source,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    size.width,
    size.height
  );
  return canvas;
};

const encodeJpeg = (
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error('Could not encode the photo')),
      'image/jpeg',
      quality
    );
  });

const encodeCanvasToBudget = async (
  frame: HTMLCanvasElement,
  maxBytes: number
): Promise<Blob> => {
  const wholeFrame = { x: 0, y: 0, width: frame.width, height: frame.height };

  let blob: Blob | null = null;
  for (const { maxEdge, quality } of ENCODE_STEPS) {
    const size = fitWithinMaxEdge(frame.width, frame.height, maxEdge);
    const canvas =
      size.width === frame.width && size.height === frame.height
        ? frame
        : drawToCanvas(frame, wholeFrame, size);
    blob = await encodeJpeg(canvas, quality);
    if (blob.size <= maxBytes) break;
  }

  if (!blob) {
    throw new Error('Could not encode the photo');
  }

  return blob;
};

const loadImageFromFile = async (
  file: File
): Promise<{
  source: HTMLImageElement;
  width: number;
  height: number;
  cleanup: () => void;
}> => {
  if (
    typeof Image === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    throw new Error('Could not decode the image');
  }

  const objectUrl = URL.createObjectURL(file);
  const cleanup = () => {
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Could not decode the image'));
      image.src = objectUrl;
    });
  } catch (error) {
    cleanup();
    throw error;
  }

  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    cleanup();
    throw new Error('Could not decode the image');
  }

  return { source: image, width, height, cleanup };
};

/**
 * Downscales and re-encodes an image attachment to JPEG until it fits within
 * `maxBytes`, leaving files already within budget untouched.
 */
export const compressImageFileToBudget = async (
  file: File,
  maxBytes: number = CAMERA_CAPTURE_MAX_BYTES
): Promise<File> => {
  if (file.size <= maxBytes) {
    return file;
  }

  const decoded = await loadImageFromFile(file);
  let frame: HTMLCanvasElement;
  try {
    const crop: CropRect = {
      x: 0,
      y: 0,
      width: decoded.width,
      height: decoded.height,
    };
    frame = drawToCanvas(
      decoded.source,
      crop,
      fitWithinMaxEdge(decoded.width, decoded.height, ENCODE_STEPS[0].maxEdge),
      '#ffffff'
    );
  } finally {
    decoded.cleanup();
  }

  const blob = await encodeCanvasToBudget(frame, maxBytes);
  if (blob.size > maxBytes) {
    throw new Error('Could not compress the image to fit the upload limit');
  }

  const baseName = file.name.replace(/\.[^/.]+$/, '') || 'meal-photo';
  return new File([blob], `${baseName}.jpg`, {
    type: 'image/jpeg',
  });
};

/**
 * Turns the video's current frame into a JPEG attachment, cropped to what the
 * viewport shows and kept within `CAMERA_CAPTURE_MAX_BYTES`.
 *
 * The frame is copied before the first `await`, so a caller may pause or tear
 * down the video as soon as this returns its promise.
 */
export const captureMealPhoto = async (
  video: HTMLVideoElement,
  {
    viewportWidth,
    viewportHeight,
  }: { viewportWidth: number; viewportHeight: number }
): Promise<File> => {
  const crop = computeCoverCrop(
    video?.videoWidth,
    video?.videoHeight,
    viewportWidth,
    viewportHeight
  );
  if (!crop) {
    throw new Error('The camera has no frame yet');
  }

  const frame = drawToCanvas(
    video,
    crop,
    fitWithinMaxEdge(crop.width, crop.height, ENCODE_STEPS[0].maxEdge)
  );
  const blob = await encodeCanvasToBudget(frame, CAMERA_CAPTURE_MAX_BYTES);

  return new File([blob], `meal-photo-${Date.now()}.jpg`, {
    type: 'image/jpeg',
  });
};
