import { BmrInfoModal } from '../info/BmrInfoModal.tsx';
import { TefInfoModal } from '../info/TefInfoModal.tsx';
import { AdaptiveThermogenesisInfoModal } from '../info/AdaptiveThermogenesisInfoModal.tsx';
import { RollingEnergyBalanceInfoModal } from '../info/RollingEnergyBalanceInfoModal.tsx';
import { EpocInfoModal } from '../info/EpocInfoModal.tsx';
import { CustomTdeeModifierInfoModal } from '../info/CustomTdeeModifierInfoModal.tsx';
import { NeatInfoModal } from '../info/NeatInfoModal.tsx';
import { StepsInfoModal } from '../info/StepsInfoModal.tsx';
import { TrainingInfoModal } from '../info/TrainingInfoModal.tsx';
import { CardioInfoModal } from '../info/CardioInfoModal.tsx';
import { GoalInfoModal } from '../info/GoalInfoModal.tsx';
import { BmiInfoModal } from '../info/BmiInfoModal.tsx';
import { FfmiInfoModal } from '../info/FfmiInfoModal.tsx';
import { HeartRateZonesInfoModal } from '../info/HeartRateZonesInfoModal.tsx';
import type { ModalControl } from '../../../../types/ui.ts';
import type { UserData } from '../../../../types/userData.ts';

type InfoModal =
  | 'bmr'
  | 'tef'
  | 'adaptiveThermogenesis'
  | 'rollingEnergyBalance'
  | 'epoc'
  | 'customTdeeModifier'
  | 'neat'
  | 'steps'
  | 'training'
  | 'cardio'
  | 'goal'
  | 'bmi'
  | 'ffmi'
  | 'heartRateZones';

interface InfoModalsLayerProps {
  modals: Record<InfoModal, ModalControl>;
  userData: UserData;
  bmr: number;
}

/** This layer is always mounted, so a closed modal must not build its contents. */
export const InfoModalsLayer = ({
  modals,
  userData,
  bmr,
}: InfoModalsLayerProps) => (
  <>
    {modals.bmr.isOpen && (
      <BmrInfoModal
        isOpen={modals.bmr.isOpen}
        isClosing={modals.bmr.isClosing}
        userData={userData}
        bmr={bmr}
        onClose={modals.bmr.requestClose}
      />
    )}

    {modals.tef.isOpen && (
      <TefInfoModal
        isOpen={modals.tef.isOpen}
        isClosing={modals.tef.isClosing}
        onClose={modals.tef.requestClose}
      />
    )}

    {modals.adaptiveThermogenesis.isOpen && (
      <AdaptiveThermogenesisInfoModal
        isOpen={modals.adaptiveThermogenesis.isOpen}
        isClosing={modals.adaptiveThermogenesis.isClosing}
        onClose={modals.adaptiveThermogenesis.requestClose}
      />
    )}

    {modals.rollingEnergyBalance.isOpen && (
      <RollingEnergyBalanceInfoModal
        isOpen={modals.rollingEnergyBalance.isOpen}
        isClosing={modals.rollingEnergyBalance.isClosing}
        onClose={modals.rollingEnergyBalance.requestClose}
      />
    )}

    {modals.epoc.isOpen && (
      <EpocInfoModal
        isOpen={modals.epoc.isOpen}
        isClosing={modals.epoc.isClosing}
        onClose={modals.epoc.requestClose}
      />
    )}

    {modals.customTdeeModifier.isOpen && (
      <CustomTdeeModifierInfoModal
        isOpen={modals.customTdeeModifier.isOpen}
        isClosing={modals.customTdeeModifier.isClosing}
        onClose={modals.customTdeeModifier.requestClose}
      />
    )}

    {modals.neat.isOpen && (
      <NeatInfoModal
        isOpen={modals.neat.isOpen}
        isClosing={modals.neat.isClosing}
        onClose={modals.neat.requestClose}
      />
    )}

    {modals.steps.isOpen && (
      <StepsInfoModal
        isOpen={modals.steps.isOpen}
        isClosing={modals.steps.isClosing}
        onClose={modals.steps.requestClose}
      />
    )}

    {modals.training.isOpen && (
      <TrainingInfoModal
        isOpen={modals.training.isOpen}
        isClosing={modals.training.isClosing}
        onClose={modals.training.requestClose}
      />
    )}

    {modals.cardio.isOpen && (
      <CardioInfoModal
        isOpen={modals.cardio.isOpen}
        isClosing={modals.cardio.isClosing}
        onClose={modals.cardio.requestClose}
      />
    )}

    {modals.goal.isOpen && (
      <GoalInfoModal
        isOpen={modals.goal.isOpen}
        isClosing={modals.goal.isClosing}
        onClose={modals.goal.requestClose}
      />
    )}

    {modals.bmi.isOpen && (
      <BmiInfoModal
        isOpen={modals.bmi.isOpen}
        isClosing={modals.bmi.isClosing}
        userData={userData}
        onClose={modals.bmi.requestClose}
      />
    )}

    {modals.ffmi.isOpen && (
      <FfmiInfoModal
        isOpen={modals.ffmi.isOpen}
        isClosing={modals.ffmi.isClosing}
        userData={userData}
        onClose={modals.ffmi.requestClose}
      />
    )}

    {modals.heartRateZones.isOpen && (
      <HeartRateZonesInfoModal
        isOpen={modals.heartRateZones.isOpen}
        isClosing={modals.heartRateZones.isClosing}
        onClose={modals.heartRateZones.requestClose}
      />
    )}
  </>
);
