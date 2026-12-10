import type { SpoilerPolicy, SpoilerStatus } from '../../types/knowledge.ts';

export const DEFAULT_SPOILER_POLICY: SpoilerPolicy = 'balanced';

export const SPOILER_POLICY_OPTIONS: Array<{
  id: SpoilerPolicy;
  label: string;
  description: string;
}> = [
  {
    id: 'cautious',
    label: 'Cautious',
    description:
      'Hide explicitly marked spoilers and content with unknown spoiler status.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description:
      'Hide explicitly marked spoilers; show unverified content with a general notice.',
  },
  {
    id: 'unrestricted',
    label: 'Unrestricted',
    description: 'Show all available fictional content without redaction.',
  },
];

export const SPOILER_DISCLAIMER =
  'Spoiler controls are best-effort display filters based on available metadata, not a security boundary or complete spoiler guarantee.';

export function shouldHideSpoiler(params: {
  spoilerStatus?: SpoilerStatus;
  policy: SpoilerPolicy;
  isMythological?: boolean;
  isIndividuallyRevealed?: boolean;
  isFictionalContext?: boolean;
}): boolean {
  const {
    spoilerStatus = 'unknown',
    policy,
    isMythological = false,
    isIndividuallyRevealed = false,
    isFictionalContext = true,
  } = params;

  if (!isFictionalContext) return false;
  if (isIndividuallyRevealed) return false;
  if (policy === 'unrestricted') return false;

  if (
    spoilerStatus === 'contains-spoilers' ||
    spoilerStatus === 'explicitly-marked'
  ) {
    return true;
  }

  // Mythological traditions do not hide unknown status as narrative plot spoilers
  if (policy === 'cautious' && !isMythological && spoilerStatus === 'unknown') {
    return true;
  }

  return false;
}
