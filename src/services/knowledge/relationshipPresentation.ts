/**
 * Deterministic Relationship Presentation Engine (Stage 3G.3 & 3G.4).
 *
 * Turns verified Wikidata property IDs, relationship direction, classifications, and qualifiers into
 * human-readable labels, conservative contextual sentences (when supported), and meaningful topic groups.
 *
 * Strict rules:
 * - Never fabricate causal explanations, significance, or classifications.
 * - Unknown or ambiguous properties use a conservative readable fallback with no invented prose.
 * - Hidden/spoiler-protected items are never named in generated sentences or group headings.
 */
import type {
  EntityClassification,
  ExplorationPerspective,
  KnowledgeQualifier,
} from '../../types/knowledge.ts';
import type { JourneyConnection } from './journeyModel.ts';

export interface PresentedRelationship {
  /** Clean display label (e.g. "Educated at", "Created by", or conservative fallback). */
  label: string;
  /** Short contextual sentence when deterministically supported by property + direction; otherwise null. */
  sentence: string | null;
  /** Concise qualifier note when omitting qualifiers would materially alter meaning (e.g. dates/roles). */
  qualifierNote: string | null;
}

const MATERIAL_QUALIFIER_IDS = new Set([
  'P580', // start time
  'P582', // end time
  'P585', // point in time
  'P3831', // object of statement has role
  'P518', // applies to part
  'P1545', // series ordinal
  'P1013', // criterion used
]);

function sentenceCase(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function formatMaterialQualifiers(
  qualifiers?: KnowledgeQualifier[]
): string | null {
  if (!qualifiers || qualifiers.length === 0) return null;
  const parts: string[] = [];
  for (const q of qualifiers) {
    if (!q.value) continue;
    if (
      MATERIAL_QUALIFIER_IDS.has(q.propertyId) ||
      Boolean(q.propertyLabel)
    ) {
      const label = q.propertyLabel ?? q.propertyId;
      parts.push(`${label}: ${q.value}`);
    }
    if (parts.length >= 2) break;
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function presentRelationship(params: {
  sourceTitle: string;
  targetTitle: string;
  relationLabel: string;
  direction: 'outgoing' | 'incoming';
  propertyId?: string;
  qualifiers?: KnowledgeQualifier[];
  isHidden?: boolean;
}): PresentedRelationship {
  const {
    sourceTitle,
    targetTitle,
    relationLabel,
    direction,
    propertyId,
    qualifiers,
    isHidden = false,
  } = params;

  if (isHidden) {
    return {
      label: relationLabel,
      sentence: null,
      qualifierNote: null,
    };
  }

  const qualifierNote = formatMaterialQualifiers(qualifiers);
  const qSuffix = qualifierNote ? ` (${qualifierNote})` : '';
  const prop = propertyId?.trim();

  if (prop === 'P69') {
    return {
      label: direction === 'outgoing' ? 'Educated at' : 'Alumni',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} studied at ${targetTitle}${qSuffix}.`
          : `${targetTitle} studied at ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P106') {
    return {
      label: direction === 'outgoing' ? 'Occupation' : 'Practitioner',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} worked as ${targetTitle}${qSuffix}.`
          : `${targetTitle} worked as ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P101') {
    return {
      label: direction === 'outgoing' ? 'Field of work' : 'Contributor',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} worked in ${targetTitle}${qSuffix}.`
          : `${targetTitle} worked in ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P108') {
    return {
      label: direction === 'outgoing' ? 'Worked at' : 'Employed',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} worked at ${targetTitle}${qSuffix}.`
          : `${sourceTitle} employed ${targetTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P463') {
    return {
      label: direction === 'outgoing' ? 'Member of' : 'Includes member',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} was a member of ${targetTitle}${qSuffix}.`
          : `${targetTitle} was a member of ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P800') {
    return {
      label: direction === 'outgoing' ? 'Notable work' : 'Created by',
      sentence:
        direction === 'outgoing'
          ? `${targetTitle} is a notable work of ${sourceTitle}${qSuffix}.`
          : `${sourceTitle} is a notable work of ${targetTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P737') {
    return {
      label: direction === 'outgoing' ? 'Influenced by' : 'Influenced',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} was influenced by ${targetTitle}${qSuffix}.`
          : `${targetTitle} was influenced by ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P50' || prop === 'P170' || prop === 'lore:created_by') {
    return {
      label: direction === 'outgoing' ? 'Created by' : 'Created',
      sentence:
        direction === 'outgoing'
          ? `Created by ${targetTitle}${qSuffix}.`
          : `${sourceTitle} created ${targetTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P527') {
    return {
      label: direction === 'outgoing' ? 'Has part' : 'Part of',
      sentence:
        direction === 'outgoing'
          ? `${targetTitle} is a part of ${sourceTitle}${qSuffix}.`
          : `${sourceTitle} includes ${targetTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P361') {
    return {
      label: direction === 'outgoing' ? 'Part of' : 'Has part',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} is part of ${targetTitle}${qSuffix}.`
          : `${targetTitle} is part of ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P279') {
    return {
      label: direction === 'outgoing' ? 'Subclass of' : 'Has subclass',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} is a type of ${targetTitle}${qSuffix}.`
          : `${targetTitle} is a type of ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P31') {
    return {
      label: direction === 'outgoing' ? 'Instance of' : 'Has instance',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} is an instance of ${targetTitle}${qSuffix}.`
          : `${targetTitle} is an instance of ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P61') {
    return {
      label:
        direction === 'outgoing'
          ? 'Discovered or invented by'
          : 'Discovered or invented',
      sentence:
        direction === 'outgoing'
          ? `Discovered or invented by ${targetTitle}${qSuffix}.`
          : `${sourceTitle} discovered or invented ${targetTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P19') {
    return {
      label: direction === 'outgoing' ? 'Place of birth' : 'Birthplace of',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} was born in ${targetTitle}${qSuffix}.`
          : `${targetTitle} was born in ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P20') {
    return {
      label: direction === 'outgoing' ? 'Place of death' : 'Place of death for',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} died in ${targetTitle}${qSuffix}.`
          : `${targetTitle} died in ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P131' || prop === 'P276') {
    return {
      label: direction === 'outgoing' ? 'Located in' : 'Location of',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} is located in ${targetTitle}${qSuffix}.`
          : `${targetTitle} is located in ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P166') {
    return {
      label: direction === 'outgoing' ? 'Award received' : 'Recipient',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} received ${targetTitle}${qSuffix}.`
          : `${targetTitle} received ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P674') {
    return {
      label: direction === 'outgoing' ? 'Character' : 'Appears in',
      sentence:
        direction === 'outgoing'
          ? `${targetTitle} appears as a character in ${sourceTitle}${qSuffix}.`
          : `${sourceTitle} appears as a character in ${targetTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P840') {
    return {
      label: direction === 'outgoing' ? 'Narrative setting' : 'Setting for',
      sentence:
        direction === 'outgoing'
          ? `${sourceTitle} is set in ${targetTitle}${qSuffix}.`
          : `${targetTitle} is set in ${sourceTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  if (prop === 'P155' || prop === 'P156') {
    const isFollows = prop === 'P155';
    return {
      label: sentenceCase(relationLabel),
      sentence:
        (isFollows && direction === 'outgoing') ||
        (!isFollows && direction === 'incoming')
          ? `${sourceTitle} follows ${targetTitle}${qSuffix}.`
          : `${sourceTitle} is followed by ${targetTitle}${qSuffix}.`,
      qualifierNote,
    };
  }

  // Unknown or ambiguous property: conservative readable fallback with no invented prose.
  return {
    label: relationLabel.trim(),
    sentence: null,
    qualifierNote,
  };
}

export interface JourneyConnectionGroup {
  id: string;
  label: string;
  cards: JourneyConnection[];
}

export function classifyConnectionGroup(params: {
  card: Pick<
    JourneyConnection,
    'topicHidden' | 'category' | 'targetClassification' | 'relations'
  >;
  sourceClassification?: EntityClassification;
  sourceCategory?: string;
  isFictionalContext: boolean;
}): { id: string; label: string } {
  const { card, sourceClassification, sourceCategory, isFictionalContext } =
    params;

  if (card.topicHidden || card.relations.every((r) => r.hidden)) {
    return { id: 'protected', label: 'Protected topics' };
  }

  const primary = card.relations.find((r) => !r.hidden) ?? card.relations[0];
  const prop = primary?.propertyId;
  const persp: ExplorationPerspective | undefined = primary?.perspective;
  const targetCat = (card.category ?? '').toLowerCase();
  const targetCls = card.targetClassification;
  const sourceCat = (sourceCategory ?? '').toLowerCase();

  // Fictional / Mythological context
  if (
    isFictionalContext ||
    sourceClassification === 'fictional-entity' ||
    sourceClassification === 'fictional-work' ||
    sourceClassification === 'mythological' ||
    targetCls === 'fictional-entity' ||
    targetCls === 'fictional-work' ||
    targetCls === 'mythological' ||
    persp === 'in-universe'
  ) {
    if (
      prop === 'P50' ||
      prop === 'P170' ||
      prop === 'lore:created_by' ||
      persp === 'real-world' ||
      targetCls === 'real-world'
    ) {
      return { id: 'creators', label: 'Creators and real-world connections' };
    }
    if (prop === 'P674' || targetCat.includes('character')) {
      return { id: 'characters', label: 'Characters' };
    }
    if (
      prop === 'P840' ||
      prop === 'P131' ||
      prop === 'P276' ||
      targetCat.includes('location') ||
      targetCat.includes('geography')
    ) {
      return { id: 'locations', label: 'Locations' };
    }
    if (
      prop === 'P463' ||
      targetCat.includes('faction') ||
      targetCat.includes('organization')
    ) {
      return { id: 'factions', label: 'Factions' };
    }
    if (targetCat.includes('power') || targetCat.includes('ability')) {
      return { id: 'powers', label: 'Powers and abilities' };
    }
    if (
      targetCat.includes('lore') ||
      targetCat.includes('history') ||
      targetCat.includes('artifact')
    ) {
      return { id: 'world-history', label: 'World history' };
    }
  }

  const isPersonSource =
    sourceCat.includes('person') ||
    sourceCat.includes('biograph') ||
    sourceCat.includes('scientist') ||
    sourceCat.includes('mathematician') ||
    sourceCat.includes('creator') ||
    sourceCat.includes('ruler') ||
    prop === 'P69' ||
    prop === 'P19' ||
    prop === 'P20' ||
    prop === 'P106' ||
    prop === 'P108';

  const isPersonTarget =
    targetCat.includes('person') ||
    targetCat.includes('scientist') ||
    targetCat.includes('mathematician') ||
    targetCat.includes('researcher') ||
    targetCat.includes('ruler');

  // People
  if (isPersonSource) {
    if (prop === 'P69') {
      return { id: 'education', label: 'Education and background' };
    }
    if (prop === 'P108' || prop === 'P463') {
      return { id: 'organizations', label: 'Organizations' };
    }
    if (
      prop === 'P800' ||
      prop === 'P166' ||
      prop === 'P101' ||
      prop === 'P106'
    ) {
      return { id: 'contributions', label: 'Contributions and achievements' };
    }
    if (prop === 'P737' || isPersonTarget) {
      return { id: 'people', label: 'Important people' };
    }
  }

  // Scientific / Natural phenomenon (supported by either source or target category/property)
  if (
    sourceCat.includes('astrophysics') ||
    sourceCat.includes('science') ||
    sourceCat.includes('physics') ||
    sourceCat.includes('phenomenon') ||
    sourceCat.includes('theory') ||
    targetCat.includes('structure') ||
    targetCat.includes('theory') ||
    targetCat.includes('phenomenon') ||
    targetCat.includes('astrophysics') ||
    targetCat.includes('physics')
  ) {
    if (prop === 'P527' || prop === 'P361' || targetCat.includes('structure')) {
      return { id: 'structure', label: 'Structure and components' };
    }
    if (prop === 'P279' || prop === 'P31') {
      return { id: 'broader', label: 'Broader concepts' };
    }
    if (prop === 'P61' || prop === 'P138' || isPersonTarget) {
      return { id: 'researchers', label: 'Researchers and discoveries' };
    }
    if (targetCat.includes('theory')) {
      return { id: 'theories', label: 'Related theories' };
    }
    if (targetCat.includes('phenomenon')) {
      return { id: 'phenomena', label: 'Phenomena' };
    }
    if (targetCat.includes('astrophysics') || targetCat.includes('physics')) {
      return { id: 'astrophysics', label: 'Astrophysics and cosmos' };
    }
  }

  // Historical / Places / Events
  if (
    sourceCat.includes('history') ||
    sourceCat.includes('civilization') ||
    sourceCat.includes('empire')
  ) {
    if (isPersonTarget) {
      return { id: 'people', label: 'People and rulers' };
    }
    if (
      prop === 'P131' ||
      prop === 'P276' ||
      prop === 'P17' ||
      targetCat.includes('place') ||
      targetCat.includes('geography')
    ) {
      return { id: 'places', label: 'Places' };
    }
    if (prop === 'P155' || prop === 'P156' || targetCat.includes('period')) {
      return { id: 'periods', label: 'Historical periods' };
    }
  }

  // General structural fallbacks when property itself is clear
  if (prop === 'P279' || prop === 'P31') {
    return { id: 'broader', label: 'Broader concepts' };
  }
  if (prop === 'P527' || prop === 'P361') {
    return { id: 'structure', label: 'Structure and components' };
  }

  return { id: 'related', label: 'Related topics' };
}

/**
 * Groups connected-topic cards into meaningful sections supported by available knowledge.
 * - Never emits empty groups.
 * - Keeps one card per canonical connected topic (no cross-group duplication).
 * - Uses neutral "Related topics" when classification/property is insufficient.
 */
export function groupJourneyConnections(params: {
  connections: JourneyConnection[];
  sourceClassification?: EntityClassification;
  sourceCategory?: string;
  isFictionalContext: boolean;
}): JourneyConnectionGroup[] {
  const {
    connections,
    sourceClassification,
    sourceCategory,
    isFictionalContext,
  } = params;

  const groups = new Map<string, JourneyConnectionGroup>();

  for (const card of connections) {
    const { id, label } = classifyConnectionGroup({
      card,
      sourceClassification,
      sourceCategory,
      isFictionalContext,
    });
    let group = groups.get(id);
    if (!group) {
      group = { id, label, cards: [] };
      groups.set(id, group);
    }
    group.cards.push(card);
  }

  return [...groups.values()];
}
