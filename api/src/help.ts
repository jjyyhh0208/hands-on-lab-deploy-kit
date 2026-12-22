import type { Cursor } from './domain';
import type { ParticipantPatch, ParticipantRecord } from './store/types';

export type HelpFields = Pick<
  ParticipantRecord,
  'helpRaised' | 'helpCount' | 'helpSince' | 'helpSectionId' | 'helpStepId' | 'helpResolvedAt' | 'helpChangedAt'
>;

export interface HelpView {
  raised: boolean;
  since?: string;
  sectionId?: string;
  stepId?: string;
  count: number;
  lastResolvedAt?: string;
}

/** Everything cleared, including the cumulative count (new participants and admin reset). */
export const NO_HELP: HelpFields = {
  helpRaised: false,
  helpCount: 0,
  helpSince: '',
  helpSectionId: '',
  helpStepId: '',
  helpResolvedAt: '',
  helpChangedAt: '',
};

/** Lowers the hand without touching the cumulative count, history or rate-limit anchor. */
export const LOWERED: ParticipantPatch = { helpRaised: false, helpSince: '', helpSectionId: '', helpStepId: '' };

type MaybeHelp = Partial<HelpFields>;

export const isRaised = (p: MaybeHelp) => p.helpRaised === true;

/** Tolerates records written before the help feature existed (fields missing). */
export function helpView(p: MaybeHelp): HelpView {
  const raised = isRaised(p);
  return {
    raised,
    ...(raised && p.helpSince ? { since: p.helpSince } : {}),
    ...(raised && p.helpSectionId ? { sectionId: p.helpSectionId } : {}),
    ...(raised && p.helpStepId ? { stepId: p.helpStepId } : {}),
    count: p.helpCount ?? 0,
    ...(p.helpResolvedAt ? { lastResolvedAt: p.helpResolvedAt } : {}),
  };
}

export const raisePatch = (current: MaybeHelp, cursor: Cursor | null, at: string): ParticipantPatch => ({
  helpRaised: true,
  helpCount: (current.helpCount ?? 0) + 1,
  helpSince: at,
  helpSectionId: cursor?.sectionId ?? '',
  helpStepId: cursor?.stepId ?? '',
  helpChangedAt: at,
  lastSeenAt: at,
});

export const lowerPatch = (at: string): ParticipantPatch => ({ ...LOWERED, helpChangedAt: at, lastSeenAt: at });
