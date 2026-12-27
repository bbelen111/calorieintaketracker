import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CardioFavouritesModal } from './CardioFavouritesModal';
import { TrainingFavouritesModal } from './TrainingFavouritesModal';

const DRAFT = { type: 'draft', activeDurationSeconds: 1800 };

describe.each([
  ['CardioFavouritesModal', CardioFavouritesModal, 'treadmill_walk'],
  ['TrainingFavouritesModal', TrainingFavouritesModal, 'trainingtype_1'],
])('%s', (name, Modal, type) => {
  const renderModal = (favourites: object[]) => {
    const onCreateFavourite = vi.fn();
    render(
      <Modal
        isOpen
        isClosing={false}
        favourites={favourites as never[]}
        currentSession={DRAFT}
        onCreateFavourite={onCreateFavourite}
        onClose={vi.fn()}
      />
    );
    return onCreateFavourite;
  };

  it('offers one way to add the first favourite when empty', async () => {
    const user = userEvent.setup();
    const onCreateFavourite = renderModal([]);

    expect(
      screen.getByRole('heading', { name: 'No favourites yet' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add favourite' }));
    expect(onCreateFavourite).toHaveBeenCalledWith(DRAFT);
  });

  it('lists the favourites, with Add in the header, once there are some', () => {
    renderModal([
      {
        id: 'f1',
        type,
        startTime: '07:00',
        activeDurationSeconds: 1800,
        effortType: 'intensity',
        intensity: 'moderate',
      },
    ]);

    expect(screen.queryByText('No favourites yet')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });
});
