import { useRef, useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FoodSearchChatPanel } from './FoodSearchChatPanel.tsx';
import { captureMealPhoto } from '../../../../../services/cameraCapture.ts';
import { installFakeCamera } from '../../../../../tests/helpers/fakeCamera.ts';
import type { Mock } from 'vitest';
import type { ComponentProps, ComponentType } from 'react';
import type { ChatAttachment, ChatMessage } from './chatTypes.ts';

type PanelProps = ComponentProps<typeof FoodSearchChatPanel>;

// The camera cases never reach the props left out below.
const ChatPanel = FoodSearchChatPanel as ComponentType<Partial<PanelProps>>;

vi.mock('../../../../../services/cameraCapture.ts', async (importOriginal) => ({
  ...(await importOriginal()),
  captureMealPhoto: vi.fn(),
}));

const photo = new File(['x'], 'meal-photo-1.jpg', { type: 'image/jpeg' });
const noop = () => {};

const Harness = ({
  messages = [],
  attachments = [],
  onAddFiles,
  onSend = noop,
  onSetChatInput = noop,
  onRemoveAttachment = noop,
}: {
  messages?: object[];
  attachments?: object[];
  onAddFiles: PanelProps['handleAddAttachmentFiles'];
  onSend?: PanelProps['sendChat'];
  onSetChatInput?: PanelProps['setChatInput'];
  onRemoveAttachment?: PanelProps['removeAttachment'];
}) => {
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const chatScrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const chatTextareaRef = useRef(null);

  return (
    <ChatPanel
      isOnline
      chatMessages={messages as ChatMessage[]}
      chatAttachments={attachments as ChatAttachment[]}
      chatAttachmentErrors={[]}
      isSendingChat={false}
      chatStatusNowMs={0}
      chatScrollRef={chatScrollRef}
      fileInputRef={fileInputRef}
      cameraInputRef={cameraInputRef}
      chatTextareaRef={chatTextareaRef}
      chatPlaceholder="Describe food + portion..."
      chatInput="eggs"
      setChatInput={onSetChatInput}
      handleChatInputKeyDown={noop}
      handleChatInputPaste={noop}
      sendChat={onSend}
      handleAddAttachmentFiles={onAddFiles}
      removeAttachment={onRemoveAttachment}
      isCameraOpen={isCameraOpen}
      onCameraOpenChange={setIsCameraOpen}
      maxImageCount={3}
    />
  );
};

const cameraButton = () => screen.getByRole('button', { name: 'Take photo' });
const viewfinder = () => screen.queryByRole('group', { name: 'Camera' });
const systemCameraInput = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('input[capture="environment"]')!;

describe('FoodSearchChatPanel inline camera', () => {
  let camera: ReturnType<typeof installFakeCamera>;

  beforeEach(() => {
    camera = installFakeCamera();
    (captureMealPhoto as Mock).mockReset();
    (captureMealPhoto as Mock).mockResolvedValue(photo);
  });

  afterEach(() => {
    camera.uninstall();
  });

  it('opens a viewfinder inside the composer, not the system camera', async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness onAddFiles={vi.fn()} />);
    const systemCamera = vi.spyOn(systemCameraInput(container), 'click');

    await user.click(cameraButton());

    expect(viewfinder()).toBeInTheDocument();
    expect(cameraButton()).toHaveAttribute('aria-expanded', 'true');
    expect(systemCamera).not.toHaveBeenCalled();
  });

  it('attaches the shot, then collapses and releases the camera', async () => {
    const user = userEvent.setup();
    const onAddFiles = vi.fn();
    render(<Harness onAddFiles={onAddFiles} />);

    await user.click(cameraButton());
    await user.click(
      await screen.findByRole('button', { name: 'Capture photo' })
    );

    expect(onAddFiles).toHaveBeenCalledWith([photo]);
    await waitFor(() => expect(viewfinder()).not.toBeInTheDocument());
    expect(camera.streams[0].track.stop).toHaveBeenCalled();
    expect(cameraButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it.each([
    ['the camera button', () => cameraButton()],
    ['the text box', () => screen.getByRole('textbox')],
    ['Send', () => screen.getByRole('button', { name: 'Send message' })],
    ['Attach', () => screen.getByRole('button', { name: 'Attach image' })],
    ['Close', () => screen.getByRole('button', { name: 'Close camera' })],
  ])('closes through %s', async (_label, target) => {
    const user = userEvent.setup();
    render(<Harness onAddFiles={vi.fn()} />);
    await user.click(cameraButton());
    await screen.findByRole('button', { name: 'Capture photo' });

    await user.click(target());

    await waitFor(() => expect(viewfinder()).not.toBeInTheDocument());
    expect(camera.streams[0].track.stop).toHaveBeenCalled();
  });

  it('falls back to the system camera without live preview support', async () => {
    camera.uninstall();
    const user = userEvent.setup();
    const { container } = render(<Harness onAddFiles={vi.fn()} />);
    const systemCamera = vi.spyOn(systemCameraInput(container), 'click');

    await user.click(cameraButton());

    expect(systemCamera).toHaveBeenCalled();
    expect(viewfinder()).not.toBeInTheDocument();
  });

  it('disables the camera once every photo slot is used', () => {
    const attachments = [1, 2, 3].map((id) => ({
      id,
      previewUrl: `blob:${id}`,
    }));
    render(<Harness attachments={attachments} onAddFiles={vi.fn()} />);

    expect(cameraButton()).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Parse text + image' })
    ).toBeDisabled();
  });

  it('opens the camera from the Parse text + image quick-start tile without overwriting input', async () => {
    const user = userEvent.setup();
    const onSetChatInput = vi.fn();
    render(<Harness onAddFiles={vi.fn()} onSetChatInput={onSetChatInput} />);

    await user.click(
      screen.getByRole('button', { name: 'Parse text + image' })
    );

    expect(viewfinder()).toBeInTheDocument();
    expect(cameraButton()).toHaveAttribute('aria-expanded', 'true');
    expect(onSetChatInput).not.toHaveBeenCalled();
  });

  it('renders draft photos inside the composer, compacts them while the camera is open, and opens a lightbox on tap', async () => {
    const user = userEvent.setup();
    const onRemoveAttachment = vi.fn();
    render(
      <Harness
        attachments={[
          { id: 'att-1', previewUrl: 'blob:meal-1', name: 'Lunch bowl' },
        ]}
        onAddFiles={vi.fn()}
        onRemoveAttachment={onRemoveAttachment}
      />
    );

    const viewDraftButton = screen.getByRole('button', {
      name: 'View attachment 1',
    });
    expect(viewDraftButton.parentElement).toHaveClass('h-[144px]');

    await user.click(cameraButton());
    expect(viewDraftButton.parentElement).toHaveClass('h-[64px]');

    await user.click(viewDraftButton);
    expect(
      await screen.findByRole('button', { name: 'Close image preview' })
    ).toBeInTheDocument();
    await waitFor(() => expect(viewfinder()).not.toBeInTheDocument());

    await user.click(
      screen.getByRole('button', { name: 'Close image preview' })
    );
    expect(
      screen.queryByRole('button', { name: 'Close image preview' })
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove image' }));
    expect(onRemoveAttachment).toHaveBeenCalledWith('att-1');
  });

  it('renders adaptive sent-message photo galleries and omits empty text bubbles on image-only messages', async () => {
    const user = userEvent.setup();
    const messages = [
      {
        id: 'm1',
        role: 'user',
        text: '',
        status: 'sent',
        attachments: [
          { id: 'a1', previewUrl: 'blob:single', name: 'Salmon plate' },
        ],
      },
      {
        id: 'm2',
        role: 'user',
        text: 'Dinner spread',
        status: 'sent',
        attachments: [
          { id: 'b1', previewUrl: 'blob:1', name: 'Main dish' },
          { id: 'b2', previewUrl: 'blob:2', name: 'Side salad' },
          { id: 'b3', previewUrl: 'blob:3', name: 'Drink' },
        ],
      },
    ];
    render(<Harness messages={messages} onAddFiles={vi.fn()} />);

    // Image-only message hides the Copy text action and shows a large hero preview.
    expect(screen.getAllByRole('button', { name: 'Copy text' })).toHaveLength(
      1
    );
    const singlePhotoButton = screen.getByRole('button', {
      name: 'View Salmon plate',
    });
    expect(singlePhotoButton).toHaveClass('rounded-br-lg');

    // 3-photo message uses the 5-column Bento collage with hero first tile.
    const heroBentoButton = screen.getByRole('button', {
      name: 'View Main dish',
    });
    expect(heroBentoButton).toHaveClass('col-span-3', 'row-span-2');

    // Tapping a sent photo opens the full-size preview modal.
    await user.click(singlePhotoButton);
    expect(
      await screen.findByRole('button', { name: 'Close image preview' })
    ).toBeInTheDocument();
  });
});
