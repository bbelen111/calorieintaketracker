import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FoodSearchModal } from './FoodSearchModal.tsx';
import { closeTopmostStackedModal } from '../../../../utils/visuals/modalStack.ts';
import { installFakeCamera } from '../../../../tests/helpers/fakeCamera.ts';
import { CAMERA_CAPTURE_MAX_BYTES } from '../../../../services/cameraCapture.ts';
import type { UserEvent } from '@testing-library/user-event';

vi.mock('../../../../services/foodSearch.ts', async (importOriginal) => ({
  ...(await importOriginal()),
  searchFoodsLocal: vi.fn(async () => ({ results: [], nextOffset: 0 })),
}));

vi.mock('../../../../services/foodCatalog.ts', () => ({
  getDistinctSubcategories: vi.fn(async () => []),
  searchFoods: vi.fn(async () => []),
  getFoodById: vi.fn(),
  getFoodsByIds: vi.fn(async () => []),
  warmUpFoodCatalog: vi.fn(),
}));

// The modal's `[]` prop defaults are new on every render and would re-run its
// search effects forever; the orchestrator always passes these.
const STABLE_LISTS = {
  favourites: [],
  pinnedFoods: [],
  cachedFoods: [],
  mealNutritionEntries: [],
};

const renderModal = (onClose = vi.fn()) =>
  render(
    <FoodSearchModal
      isOpen
      isClosing={false}
      onClose={onClose}
      {...STABLE_LISTS}
    />
  );

const viewfinder = () => screen.queryByRole('group', { name: 'Camera' });

const openCamera = async (user: UserEvent) => {
  await user.click(screen.getByRole('button', { name: 'AI Chat' }));
  await user.click(await screen.findByRole('button', { name: 'Take photo' }));
  await screen.findByRole('button', { name: 'Capture photo' });
};

const installImageCompressionStubs = (compressedSize: number | null) => {
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const createdByUrl = new Map<string, Blob>();
  let nextUrlId = 0;

  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn((blob: Blob) => {
      nextUrlId += 1;
      const url = `blob:test-${nextUrlId}`;
      createdByUrl.set(url, blob);
      return url;
    }),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });

  const OriginalImage = window.Image;
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 2000;
    naturalHeight = 1500;
    width = 2000;
    height = 1500;
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  vi.stubGlobal('Image', FakeImage);

  const getContextSpy = vi
    .spyOn(window.HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(() =>
      compressedSize === null
        ? null
        : ({
            drawImage: vi.fn(),
            fillRect: vi.fn(),
            fillStyle: '',
          } as unknown as RenderingContext)
    );
  const toBlobSpy = vi
    .spyOn(window.HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation(function toBlob(callback, type) {
      callback(
        compressedSize === null
          ? null
          : new Blob([new Uint8Array(compressedSize)], { type })
      );
    });

  return {
    createdByUrl,
    restore: () => {
      getContextSpy.mockRestore();
      toBlobSpy.mockRestore();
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

describe('FoodSearchModal inline camera', () => {
  let camera: ReturnType<typeof installFakeCamera>;

  beforeEach(() => {
    camera = installFakeCamera();
  });

  afterEach(() => {
    camera.uninstall();
  });

  it('lets Escape close the camera before the page', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal(onClose);
    await openCamera(user);

    await user.keyboard('{Escape}');

    await waitFor(() => expect(viewfinder()).not.toBeInTheDocument());
    expect(onClose).not.toHaveBeenCalled();
    expect(camera.streams[0].track.stop).toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('treats the Android back press the same way', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal(onClose);
    await openCamera(user);

    // Pressed once, and outside `waitFor`: a retried press would close the page.
    let consumed;
    act(() => {
      consumed = closeTopmostStackedModal();
    });

    expect(consumed).toBe(true);
    await waitFor(() => expect(viewfinder()).not.toBeInTheDocument());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('releases the camera when the user leaves the chat view', async () => {
    const user = userEvent.setup();
    renderModal();
    await openCamera(user);

    await user.click(screen.getByRole('button', { name: 'Recents' }));

    await waitFor(() => expect(viewfinder()).not.toBeInTheDocument());
    expect(camera.streams[0].track.stop).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'AI Chat' }));
    await screen.findByRole('button', { name: 'Take photo' });
    expect(viewfinder()).not.toBeInTheDocument();
  });
});

describe('FoodSearchModal attachment image compression', () => {
  let camera: ReturnType<typeof installFakeCamera>;
  let restoreStubs: (() => void) | null = null;

  beforeEach(() => {
    camera = installFakeCamera();
  });

  afterEach(() => {
    restoreStubs?.();
    restoreStubs = null;
    camera.uninstall();
    vi.unstubAllGlobals();
  });

  it('restricts the system camera input accept attribute to supported MIME types', async () => {
    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole('button', { name: 'AI Chat' }));
    await screen.findByRole('button', { name: 'Take photo' });

    const cameraInput = document.querySelector(
      'input[type="file"][capture="environment"]'
    );
    expect(cameraInput).toHaveAttribute(
      'accept',
      'image/jpeg,image/png,image/webp'
    );
  });

  it('compresses 1 MB gallery images so three attachments stay under the 500 KB proxy limit', async () => {
    const stubs = installImageCompressionStubs(80 * 1024);
    restoreStubs = stubs.restore;
    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole('button', { name: 'AI Chat' }));
    await screen.findByRole('button', { name: 'Take photo' });

    const galleryInput = document.querySelector(
      'input[type="file"][multiple]'
    ) as HTMLInputElement;
    const files = [
      new File([new Uint8Array(1024 * 1024)], 'one.jpg', {
        type: 'image/jpeg',
      }),
      new File([new Uint8Array(1024 * 1024)], 'two.png', {
        type: 'image/png',
      }),
      new File([new Uint8Array(1024 * 1024)], 'three.webp', {
        type: 'image/webp',
      }),
    ];

    fireEvent.change(galleryInput, { target: { files } });

    const previewButtons = await screen.findAllByRole('button', {
      name: /^View attachment \d+$/,
    });
    expect(previewButtons).toHaveLength(3);

    const attachedFiles = previewButtons.map((button) => {
      const img = button.querySelector('img');
      const src = img?.getAttribute('src') ?? '';
      return stubs.createdByUrl.get(src);
    });
    const totalBase64Bytes = attachedFiles.reduce((sum, file) => {
      expect(file).toBeInstanceOf(File);
      expect(file!.size).toBeLessThanOrEqual(CAMERA_CAPTURE_MAX_BYTES);
      return sum + Math.ceil(file!.size / 3) * 4;
    }, 0);
    expect(totalBase64Bytes).toBeLessThan(500000 - 40000);
  });

  it('compresses pasted 1 MB images before attaching', async () => {
    const stubs = installImageCompressionStubs(75 * 1024);
    restoreStubs = stubs.restore;
    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole('button', { name: 'AI Chat' }));
    const textbox = await screen.findByPlaceholderText(
      /Describe food|What did you eat/i
    );

    const pastedFile = new File([new Uint8Array(1024 * 1024)], 'pasted.png', {
      type: 'image/png',
    });
    fireEvent.paste(textbox, {
      clipboardData: {
        items: [
          {
            kind: 'file',
            type: 'image/png',
            getAsFile: () => pastedFile,
          },
        ],
        getData: () => '',
      },
    });

    const previewButton = await screen.findByRole('button', {
      name: 'View attachment 1',
    });
    const src = previewButton.querySelector('img')?.getAttribute('src') ?? '';
    const attached = stubs.createdByUrl.get(src);
    expect(attached).toBeInstanceOf(File);
    expect(attached!.size).toBeLessThanOrEqual(CAMERA_CAPTURE_MAX_BYTES);
  });

  it('surfaces an attachment error instead of attaching when canvas compression fails', async () => {
    const stubs = installImageCompressionStubs(null);
    restoreStubs = stubs.restore;
    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole('button', { name: 'AI Chat' }));
    await screen.findByRole('button', { name: 'Take photo' });

    const galleryInput = document.querySelector(
      'input[type="file"][multiple]'
    ) as HTMLInputElement;
    const bigFile = new File([new Uint8Array(1024 * 1024)], 'huge.jpg', {
      type: 'image/jpeg',
    });

    fireEvent.change(galleryInput, { target: { files: [bigFile] } });

    expect(await screen.findByText(/Canvas is unavailable/i)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'View attachment 1' })
    ).not.toBeInTheDocument();
  });

  it('serializes overlapping async uploads and reports overflow errors', async () => {
    const stubs = installImageCompressionStubs(70 * 1024);
    restoreStubs = stubs.restore;

    let releaseFirstBatch!: () => void;
    const firstBatchGate = new Promise<void>((resolve) => {
      releaseFirstBatch = resolve;
    });
    let holdFirstBatch = true;
    let pausedCount = 0;

    vi.spyOn(window.HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function toBlob(callback, type) {
        const complete = () =>
          callback(new Blob([new Uint8Array(70 * 1024)], { type }));
        if (holdFirstBatch) {
          pausedCount += 1;
          void firstBatchGate.then(complete);
        } else {
          complete();
        }
      }
    );

    const user = userEvent.setup();
    renderModal();
    await user.click(screen.getByRole('button', { name: 'AI Chat' }));
    const textbox = await screen.findByPlaceholderText(
      /Describe food|What did you eat/i
    );
    const galleryInput = document.querySelector(
      'input[type="file"][multiple]'
    ) as HTMLInputElement;

    const firstBatch = [
      new File([new Uint8Array(1024 * 1024)], 'one.jpg', {
        type: 'image/jpeg',
      }),
      new File([new Uint8Array(1024 * 1024)], 'two.jpg', {
        type: 'image/jpeg',
      }),
    ];
    const secondBatch = [
      new File([new Uint8Array(1024 * 1024)], 'three.png', {
        type: 'image/png',
      }),
      new File([new Uint8Array(1024 * 1024)], 'four.png', {
        type: 'image/png',
      }),
    ];

    fireEvent.change(galleryInput, { target: { files: firstBatch } });
    await vi.waitFor(() => {
      expect(pausedCount).toBeGreaterThan(0);
    });

    fireEvent.paste(textbox, {
      clipboardData: {
        items: secondBatch.map((file) => ({
          kind: 'file',
          type: file.type,
          getAsFile: () => file,
        })),
        getData: () => '',
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    holdFirstBatch = false;
    releaseFirstBatch();

    await waitFor(() => {
      const previewButtons = screen.getAllByRole('button', {
        name: /^View attachment \d+$/,
      });
      expect(previewButtons).toHaveLength(3);
    });
    expect(await screen.findByText(/up to 3 images/i)).toBeVisible();
  });

  it('drops stale compressed files if the modal resets mid-compression', async () => {
    const stubs = installImageCompressionStubs(70 * 1024);
    restoreStubs = stubs.restore;

    let releaseCompression!: () => void;
    const compressionGate = new Promise<void>((resolve) => {
      releaseCompression = resolve;
    });
    let pausedCount = 0;

    vi.spyOn(window.HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function toBlob(callback, type) {
        pausedCount += 1;
        void compressionGate.then(() =>
          callback(new Blob([new Uint8Array(70 * 1024)], { type }))
        );
      }
    );

    const user = userEvent.setup();
    const { rerender } = render(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        {...STABLE_LISTS}
      />
    );
    await user.click(screen.getByRole('button', { name: 'AI Chat' }));
    await screen.findByRole('button', { name: 'Take photo' });

    const galleryInput = document.querySelector(
      'input[type="file"][multiple]'
    ) as HTMLInputElement;
    const file = new File([new Uint8Array(1024 * 1024)], 'late.jpg', {
      type: 'image/jpeg',
    });

    fireEvent.change(galleryInput, { target: { files: [file] } });
    await vi.waitFor(() => {
      expect(pausedCount).toBeGreaterThan(0);
    });

    // Close (triggers reset) and reopen before compression resolves.
    rerender(
      <FoodSearchModal isOpen isClosing onClose={vi.fn()} {...STABLE_LISTS} />
    );
    rerender(
      <FoodSearchModal
        isOpen={false}
        isClosing={false}
        onClose={vi.fn()}
        {...STABLE_LISTS}
      />
    );
    rerender(
      <FoodSearchModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        {...STABLE_LISTS}
      />
    );
    await user.click(screen.getByRole('button', { name: 'AI Chat' }));
    await screen.findByRole('button', { name: 'Take photo' });

    releaseCompression();
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(
      screen.queryByRole('button', { name: 'View attachment 1' })
    ).not.toBeInTheDocument();
  });
});
