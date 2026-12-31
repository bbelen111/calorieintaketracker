import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CAMERA_CAPTURE_MAX_BYTES,
  CAMERA_ERROR,
  captureMealPhoto,
  classifyCameraError,
  compressImageFileToBudget,
} from './cameraCapture.ts';

const video = {
  videoWidth: 1440,
  videoHeight: 1920,
} as HTMLVideoElement;
const viewport = { viewportWidth: 320, viewportHeight: 240 };

// jsdom has no canvas: record what is drawn and hand back blobs of chosen sizes.
const stubCanvas = (blobSizes: number[]) => {
  const drawImage = vi.fn();
  const fillRect = vi.fn();
  const operations: string[] = [];
  let fillStyle = '';
  const fillStyleHistory: string[] = [];
  const context = {
    drawImage: (...args: unknown[]) => {
      operations.push('drawImage');
      drawImage(...args);
    },
    fillRect: (...args: unknown[]) => {
      operations.push(`fillRect:${fillStyle}`);
      fillRect(...args);
    },
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value: string) {
      fillStyle = value;
      fillStyleHistory.push(value);
    },
  };
  vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as RenderingContext
  );
  const encodes: {
    width: number;
    height: number;
    type?: string;
    quality?: number;
  }[] = [];
  vi.spyOn(window.HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
    function toBlob(this: HTMLCanvasElement, callback, type, quality) {
      encodes.push({ width: this.width, height: this.height, type, quality });
      const size = blobSizes[Math.min(encodes.length, blobSizes.length) - 1];
      callback(new Blob([new Uint8Array(size)], { type }));
    }
  );
  return { drawImage, fillRect, fillStyleHistory, operations, encodes };
};

const stubImageDecode = ({
  width = 2000,
  height = 1500,
  fail = false,
}: {
  width?: number;
  height?: number;
  fail?: boolean;
} = {}) => {
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const createObjectURL = vi.fn(() => 'blob:mock-image');
  const revokeObjectURL = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: revokeObjectURL,
  });

  const OriginalImage = window.Image;
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = width;
    naturalHeight = height;
    width = width;
    height = height;
    set src(_value: string) {
      queueMicrotask(() => {
        if (fail) {
          this.onerror?.();
        } else {
          this.onload?.();
        }
      });
    }
  }
  vi.stubGlobal('Image', FakeImage);

  return {
    createObjectURL,
    revokeObjectURL,
    restore: () => {
      vi.stubGlobal('Image', OriginalImage);
      if (originalCreate) {
        Object.defineProperty(URL, 'createObjectURL', {
          configurable: true,
          writable: true,
          value: originalCreate,
        });
      } else {
        delete (URL as { createObjectURL?: unknown }).createObjectURL;
      }
      if (originalRevoke) {
        Object.defineProperty(URL, 'revokeObjectURL', {
          configurable: true,
          writable: true,
          value: originalRevoke,
        });
      } else {
        delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
      }
    },
  };
};

describe('captureMealPhoto', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('crops to the visible region and returns a JPEG file', async () => {
    const { drawImage, fillRect, encodes } = stubCanvas([1000]);

    const file = await captureMealPhoto(video, viewport);

    expect(file).toBeInstanceOf(File);
    expect(file.type).toBe('image/jpeg');
    expect(file.name).toMatch(/^meal-photo-\d+\.jpg$/);
    expect(fillRect).not.toHaveBeenCalled();
    expect(drawImage).toHaveBeenCalledWith(
      video,
      0,
      420,
      1440,
      1080,
      0,
      0,
      1024,
      768
    );
    expect(encodes).toEqual([
      { width: 1024, height: 768, type: 'image/jpeg', quality: 0.82 },
    ]);
  });

  it('keeps compressing until the photo fits the upload budget', async () => {
    const tooBig = CAMERA_CAPTURE_MAX_BYTES + 1;
    const { encodes } = stubCanvas([tooBig, tooBig, 2000]);

    const file = await captureMealPhoto(video, viewport);

    expect(file.size).toBe(2000);
    expect(encodes.map((step) => step.width)).toEqual([1024, 1024, 896]);
  });

  it('lets three photos fit the proxy payload cap once base64 encoded', () => {
    const encodedBytes = Math.ceil(CAMERA_CAPTURE_MAX_BYTES / 3) * 4;
    // MAX_CONTENTS_PAYLOAD_BYTES in api/openrouter.ts, less room for text.
    expect(encodedBytes * 3).toBeLessThan(500000 - 40000);
  });

  it('rejects while the video has no frame', async () => {
    stubCanvas([1000]);

    await expect(
      captureMealPhoto(
        { videoWidth: 0, videoHeight: 0 } as HTMLVideoElement,
        viewport
      )
    ).rejects.toThrow('no frame');
  });
});

describe('compressImageFileToBudget', () => {
  let restoreImage: (() => void) | null = null;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    restoreImage?.();
    restoreImage = null;
    vi.unstubAllGlobals();
  });

  it('leaves files already within CAMERA_CAPTURE_MAX_BYTES untouched', async () => {
    const { createObjectURL, restore } = stubImageDecode();
    restoreImage = restore;
    const getContext = vi.spyOn(
      window.HTMLCanvasElement.prototype,
      'getContext'
    );
    const smallFile = new File(
      [new Uint8Array(CAMERA_CAPTURE_MAX_BYTES)],
      'meal.png',
      { type: 'image/png' }
    );

    const result = await compressImageFileToBudget(smallFile);

    expect(result).toBe(smallFile);
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(getContext).not.toHaveBeenCalled();
  });

  it('iteratively resizes and re-encodes oversized JPEG, PNG, and WebP files within budget', async () => {
    const { revokeObjectURL, restore } = stubImageDecode({
      width: 2400,
      height: 1800,
    });
    restoreImage = restore;
    const tooBig = CAMERA_CAPTURE_MAX_BYTES + 1;

    for (const [name, mimeType] of [
      ['lunch.jpg', 'image/jpeg'],
      ['salad.png', 'image/png'],
      ['pasta.webp', 'image/webp'],
    ] as const) {
      const { encodes } = stubCanvas([tooBig, tooBig, 42000]);
      const largeFile = new File([new Uint8Array(1024 * 1024)], name, {
        type: mimeType,
      });

      const result = await compressImageFileToBudget(largeFile);

      expect(result).toBeInstanceOf(File);
      expect(result.size).toBeLessThanOrEqual(CAMERA_CAPTURE_MAX_BYTES);
      expect(['image/jpeg', 'image/webp']).toContain(result.type);
      expect(encodes.map((step) => step.width)).toEqual([1024, 1024, 896]);
      expect(encodes.map((step) => step.quality)).toEqual([0.82, 0.7, 0.65]);
      const expectedExt = result.type === 'image/webp' ? '.webp' : '.jpg';
      expect(result.name.endsWith(expectedExt)).toBe(true);
    }

    expect(revokeObjectURL).toHaveBeenCalledTimes(3);
  });

  it('fills a white background before drawing transparent PNG and WebP files', async () => {
    const { restore } = stubImageDecode({
      width: 2000,
      height: 1500,
    });
    restoreImage = restore;

    for (const [name, mimeType] of [
      ['nutrition-label.png', 'image/png'],
      ['nutrition-label.webp', 'image/webp'],
    ] as const) {
      const { drawImage, fillRect, fillStyleHistory, operations } = stubCanvas([
        42000,
      ]);
      const largeFile = new File([new Uint8Array(500 * 1024)], name, {
        type: mimeType,
      });

      await compressImageFileToBudget(largeFile);

      expect(fillStyleHistory).toEqual(['#ffffff']);
      expect(fillRect).toHaveBeenCalledWith(0, 0, 1024, 768);
      expect(drawImage).toHaveBeenCalledTimes(1);
      expect(operations).toEqual(['fillRect:#ffffff', 'drawImage']);
    }
  });

  it('rejects when canvas 2d context is unavailable', async () => {
    const { revokeObjectURL, restore } = stubImageDecode();
    restoreImage = restore;
    vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      null
    );
    const largeFile = new File([new Uint8Array(500 * 1024)], 'big.jpg', {
      type: 'image/jpeg',
    });

    await expect(compressImageFileToBudget(largeFile)).rejects.toThrow(
      'Canvas is unavailable'
    );
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
  });

  it('rejects when image decoding fails and cleans up the object URL', async () => {
    const { revokeObjectURL, restore } = stubImageDecode({ fail: true });
    restoreImage = restore;
    const largeFile = new File([new Uint8Array(500 * 1024)], 'corrupt.jpg', {
      type: 'image/jpeg',
    });

    await expect(compressImageFileToBudget(largeFile)).rejects.toThrow(
      'Could not decode'
    );
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
  });

  it('rejects when every compression step still exceeds the byte budget', async () => {
    const { restore } = stubImageDecode();
    restoreImage = restore;
    stubCanvas([CAMERA_CAPTURE_MAX_BYTES + 1]);
    const largeFile = new File([new Uint8Array(1024 * 1024)], 'noise.png', {
      type: 'image/png',
    });

    await expect(compressImageFileToBudget(largeFile)).rejects.toThrow(
      'upload limit'
    );
  });
});

describe('classifyCameraError', () => {
  it.each([
    ['NotAllowedError', CAMERA_ERROR.PERMISSION],
    ['NotFoundError', CAMERA_ERROR.UNAVAILABLE],
    ['NotReadableError', CAMERA_ERROR.BUSY],
    ['SomethingElse', CAMERA_ERROR.UNKNOWN],
  ])('maps %s', (name, expected) => {
    expect(classifyCameraError({ name })).toBe(expected);
  });
});
