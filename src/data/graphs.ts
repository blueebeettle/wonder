import type { Topic } from '../types/discovery';
import type { KnowledgeGraphDataset } from '../types/graph';
import type { KnowledgeTopic } from '../types/knowledge';
import { getVerifiedWikidataId } from '../services/knowledge/graphIdentity.ts';

const BLACK_HOLES_GRAPH: KnowledgeGraphDataset = {
  rootTopicId: 'black-holes',
  mode: 'real-world',
  initialNodes: [
    {
      id: 'black-holes',
      title: 'Black Holes',
      category: 'Core Topic',
      mode: 'real-world',
      isCentral: true,
      summary:
        'Regions of spacetime where gravitational collapse curves geometry so intensely that nothing—not even light—can escape beyond the event horizon.',
      tags: ['Spacetime', 'Astrophysics', 'Gravity'],
    },
    {
      id: 'event-horizon',
      title: 'Event Horizon',
      category: 'Structure',
      mode: 'real-world',
      summary:
        'The causal boundary around a black hole beyond which escape velocity exceeds the speed of light.',
      tags: ['Boundary', 'Light Cone'],
    },
    {
      id: 'singularity',
      title: 'Singularity',
      category: 'Structure',
      mode: 'real-world',
      summary:
        'The central region predicted by general relativity where matter density and spacetime curvature approach infinity.',
      tags: ['Core', 'Infinite Density'],
    },
    {
      id: 'accretion-disk',
      title: 'Accretion Disk',
      category: 'Phenomenon',
      mode: 'real-world',
      summary:
        'A superheated, spiraling disk of gas and plasma orbiting a black hole, emitting intense X-rays before crossing inward.',
      tags: ['Plasma', 'X-Ray Emission'],
    },
    {
      id: 'general-relativity',
      title: 'General Relativity',
      category: 'Theory',
      mode: 'real-world',
      summary:
        'Einstein’s geometric theory of gravitation that describes gravity as the curvature of four-dimensional spacetime.',
      tags: ['Einstein', 'Spacetime Curvature'],
    },
    {
      id: 'hawking-radiation',
      title: 'Hawking Radiation',
      category: 'Phenomenon',
      mode: 'real-world',
      summary:
        'Faint thermal radiation predicted to emerge near the event horizon due to quantum field effects, slowly evaporating a black hole.',
      tags: ['Quantum Mechanics', 'Evaporation'],
    },
    {
      id: 'neutron-stars',
      title: 'Neutron Stars',
      category: 'Astrophysics',
      mode: 'real-world',
      summary:
        'Ultra-dense stellar remnants formed by core-collapse supernovae; massive ones can collapse further into black holes.',
      tags: ['Stellar Remnant', 'Supernova'],
    },
    {
      id: 'gravitational-waves',
      title: 'Gravitational Waves',
      category: 'Phenomenon',
      mode: 'real-world',
      summary:
        'Ripples in spacetime propagating at the speed of light, famously detected from merging binary black holes.',
      tags: ['LIGO', 'Binary Merger'],
    },
  ],
  initialEdges: [
    {
      id: 'e-bh-eh',
      source: 'black-holes',
      target: 'event-horizon',
      label: 'bounded by',
    },
    {
      id: 'e-bh-sing',
      source: 'black-holes',
      target: 'singularity',
      label: 'harbors at core',
    },
    {
      id: 'e-bh-acc',
      source: 'black-holes',
      target: 'accretion-disk',
      label: 'feeds via',
    },
    {
      id: 'e-bh-gr',
      source: 'black-holes',
      target: 'general-relativity',
      label: 'predicted by',
    },
    {
      id: 'e-bh-hr',
      source: 'black-holes',
      target: 'hawking-radiation',
      label: 'evaporates via',
    },
    {
      id: 'e-bh-ns',
      source: 'black-holes',
      target: 'neutron-stars',
      label: 'stellar cousin of',
    },
    {
      id: 'e-bh-gw',
      source: 'black-holes',
      target: 'gravitational-waves',
      label: 'mergers emit',
    },
  ],
  expansions: {
    'event-horizon': {
      nodes: [
        {
          id: 'schwarzschild-radius',
          title: 'Schwarzschild Radius',
          category: 'Theory',
          mode: 'real-world',
          summary:
            'The critical radius to which a given mass must be compressed to form a non-rotating black hole’s event horizon.',
        },
        {
          id: 'time-dilation',
          title: 'Gravitational Time Dilation',
          category: 'Phenomenon',
          mode: 'real-world',
          summary:
            'Clocks run noticeably slower near strong gravitational fields; to a distant observer, infalling matter appears frozen at the horizon.',
        },
      ],
      edges: [
        {
          id: 'e-eh-sr',
          source: 'event-horizon',
          target: 'schwarzschild-radius',
          label: 'measured by',
        },
        {
          id: 'e-eh-td',
          source: 'event-horizon',
          target: 'time-dilation',
          label: 'exhibits extreme',
        },
      ],
    },
    singularity: {
      nodes: [
        {
          id: 'quantum-gravity',
          title: 'Quantum Gravity',
          category: 'Theory',
          mode: 'real-world',
          summary:
            'The sought-after framework uniting general relativity and quantum mechanics to resolve what actually happens at a singularity.',
        },
        {
          id: 'penrose-theorems',
          title: 'Penrose Singularity Theorems',
          category: 'Theory',
          mode: 'real-world',
          summary:
            'Mathematical proofs by Roger Penrose showing that gravitational collapse inevitably forms singularities under general conditions.',
        },
      ],
      edges: [
        {
          id: 'e-sing-qg',
          source: 'singularity',
          target: 'quantum-gravity',
          label: 'demands',
        },
        {
          id: 'e-sing-pt',
          source: 'singularity',
          target: 'penrose-theorems',
          label: 'formalized by',
        },
      ],
    },
    'accretion-disk': {
      nodes: [
        {
          id: 'relativistic-jets',
          title: 'Relativistic Jets',
          category: 'Phenomenon',
          mode: 'real-world',
          summary:
            'Collimated beams of ionized matter accelerated near the speed of light along the magnetic poles of spinning black holes.',
        },
        {
          id: 'eht-imaging',
          title: 'Event Horizon Telescope',
          category: 'Astrophysics',
          mode: 'real-world',
          summary:
            'A global Earth-sized radio interferometer that captured the first direct shadow image of M87* and Sagittarius A*.',
        },
      ],
      edges: [
        {
          id: 'e-acc-jets',
          source: 'accretion-disk',
          target: 'relativistic-jets',
          label: 'launches',
        },
        {
          id: 'e-acc-eht',
          source: 'accretion-disk',
          target: 'eht-imaging',
          label: 'imaged by',
        },
      ],
    },
    'general-relativity': {
      nodes: [
        {
          id: 'spacetime-curvature',
          title: 'Spacetime Curvature',
          category: 'Theory',
          mode: 'real-world',
          summary:
            'Mass and energy bend the four-dimensional fabric of space and time, guiding the paths of planets and light.',
        },
        {
          id: 'gravitational-lensing',
          title: 'Gravitational Lensing',
          category: 'Phenomenon',
          mode: 'real-world',
          summary:
            'The bending of light from distant galaxies as it passes near massive objects, distorting or magnifying background views.',
        },
      ],
      edges: [
        {
          id: 'e-gr-sc',
          source: 'general-relativity',
          target: 'spacetime-curvature',
          label: 'describes',
        },
        {
          id: 'e-gr-gl',
          source: 'general-relativity',
          target: 'gravitational-lensing',
          label: 'causes',
        },
      ],
    },
    'hawking-radiation': {
      nodes: [
        {
          id: 'information-paradox',
          title: 'Information Paradox',
          category: 'Theory',
          mode: 'real-world',
          summary:
            'The unresolved tension between quantum mechanics (information cannot be destroyed) and black hole evaporation.',
        },
        {
          id: 'virtual-particles',
          title: 'Quantum Vacuum Fluctuations',
          category: 'Phenomenon',
          mode: 'real-world',
          summary:
            'Short-lived particle-antiparticle pairs near the horizon that give rise to outgoing thermal radiation.',
        },
      ],
      edges: [
        {
          id: 'e-hr-ip',
          source: 'hawking-radiation',
          target: 'information-paradox',
          label: 'creates',
        },
        {
          id: 'e-hr-vp',
          source: 'hawking-radiation',
          target: 'virtual-particles',
          label: 'arises from',
        },
      ],
    },
    'neutron-stars': {
      nodes: [
        {
          id: 'tolman-oppenheimer-limit',
          title: 'TOV Mass Limit',
          category: 'Theory',
          mode: 'real-world',
          summary:
            'The upper mass threshold (~2.1–2.3 solar masses) above which neutron degeneracy pressure fails and collapse forms a black hole.',
        },
        {
          id: 'pulsars',
          title: 'Pulsars',
          category: 'Astrophysics',
          mode: 'real-world',
          summary:
            'Rapidly rotating, magnetized neutron stars that sweep beams of electromagnetic radiation across space like cosmic lighthouses.',
        },
      ],
      edges: [
        {
          id: 'e-ns-tov',
          source: 'neutron-stars',
          target: 'tolman-oppenheimer-limit',
          label: 'bounded by',
        },
        {
          id: 'e-ns-pul',
          source: 'neutron-stars',
          target: 'pulsars',
          label: 'observed as',
        },
      ],
    },
    'gravitational-waves': {
      nodes: [
        {
          id: 'ligo-virgo',
          title: 'Laser Interferometry (LIGO)',
          category: 'Astrophysics',
          mode: 'real-world',
          summary:
            'Kilometer-scale optical interferometers capable of measuring spacetime distortions smaller than a proton’s width.',
        },
        {
          id: 'binary-mergers',
          title: 'Binary Black Hole Mergers',
          category: 'Phenomenon',
          mode: 'real-world',
          summary:
            'Two orbiting black holes spiraling inward until they coalesce, releasing immense energy in gravitational radiation.',
        },
      ],
      edges: [
        {
          id: 'e-gw-ligo',
          source: 'gravitational-waves',
          target: 'ligo-virgo',
          label: 'detected by',
        },
        {
          id: 'e-gw-bm',
          source: 'gravitational-waves',
          target: 'binary-mergers',
          label: 'originates in',
        },
      ],
    },
  },
};

/**
 * `reviewed-safe` is only ever assigned by a maintainer review of the text shown for the entry. This note
 * records what was reviewed so the status is auditable. It is deliberately narrow: premise-level facts only.
 */
const ONE_PIECE_PREMISE_REVIEW_NOTE =
  'Reviewed during the Independent Browser QA Corrections stage: limited to series premise and setting (a pirate-adventure manga set on a sea called the Grand Line) with no plot developments, character fates or story reveals. Owner re-confirmation recommended.';

const ONE_PIECE_GRAPH: KnowledgeGraphDataset = {
  rootTopicId: 'one-piece',
  mode: 'fictional',
  initialNodes: [
    {
      id: 'one-piece',
      title: 'One Piece',
      category: 'Core Topic',
      mode: 'fictional',
      // The topic anchor is the real-world creative work; the characters/places inside it are in-universe.
      classification: 'fictional-work',
      spoilerStatus: 'reviewed-safe',
      spoilerReviewNote: ONE_PIECE_PREMISE_REVIEW_NOTE,
      // Replaces the (unreviewed) live Wikipedia summary while Cautious mode is active.
      reviewedSummary:
        'A Japanese manga series written and illustrated by Eiichiro Oda, following a crew of pirates who sail the Grand Line in search of a legendary treasure.',
      isCentral: true,
      summary:
        'Eiichiro Oda’s maritime epic set across a fractured oceanic world of charted islands, suppressed centuries, and competing dreams of freedom.',
      tags: ['Worldbuilding', 'Grand Line', 'Mystery'],
    },
    {
      id: 'devil-fruits',
      title: 'Devil Fruits',
      category: 'Power System',
      mode: 'fictional',
      classification: 'fictional-entity',
      fictionalCategory: 'Ability',
      universeName: 'One Piece universe',
      spoilerStatus: 'reviewed-safe',
      spoilerReviewNote: ONE_PIECE_PREMISE_REVIEW_NOTE,
      summary:
        'Mysterious fruits that grant permanent supernatural abilities at the cost of losing the ability to swim in the sea.',
      tags: ['Paramecia', 'Logia', 'Zoan'],
    },
    {
      id: 'haki',
      title: 'Haki',
      category: 'Power System',
      mode: 'fictional',
      classification: 'fictional-entity',
      fictionalCategory: 'Ability',
      universeName: 'One Piece universe',
      summary:
        'A latent spiritual energy present in every living creature, manifested as heightened perception, spiritual armor, or overwhelming willpower.',
      tags: ['Willpower', 'Combat'],
    },
    {
      id: 'grand-line',
      title: 'Grand Line',
      category: 'Geography',
      mode: 'fictional',
      classification: 'fictional-entity',
      fictionalCategory: 'Location',
      universeName: 'One Piece universe',
      spoilerStatus: 'reviewed-safe',
      spoilerReviewNote: ONE_PIECE_PREMISE_REVIEW_NOTE,
      summary:
        'The treacherous equatorial sea current bisecting the world, where erratic magnetic fields and extreme weather isolate island civilizations.',
      // 'New World' was dropped from the tags during the spoiler review: it refers to a later part of the story.
      tags: ['Log Pose'],
    },
    {
      id: 'world-government',
      title: 'World Government',
      category: 'Faction',
      mode: 'fictional',
      classification: 'fictional-entity',
      fictionalCategory: 'Faction',
      universeName: 'One Piece universe',
      summary:
        'A centuries-old global coalition of over 170 nations that enforces order through the Marines and strictly forbids Void Century research.',
      tags: ['Mary Geoise', 'Marines'],
    },
    {
      id: 'yonko',
      title: 'Yonko',
      category: 'Faction',
      mode: 'fictional',
      classification: 'fictional-entity',
      fictionalCategory: 'Faction',
      universeName: 'One Piece universe',
      summary:
        'The Four Emperors of the Sea—dominant pirate captains whose territories and fleets rival the World Government’s own balance of power.',
      tags: ['Four Emperors', 'New World'],
    },
    {
      id: 'void-century',
      title: 'Void Century',
      category: 'Lore',
      mode: 'fictional',
      classification: 'fictional-entity',
      fictionalCategory: 'Fictional Concept',
      universeName: 'One Piece universe',
      // Matches the lore pack, which marks the Void Century as a spoiler topic.
      spoilerStatus: 'contains-spoilers',
      summary:
        'A blank, forbidden hundred-year gap in recorded history (800–900 years ago) tied to the fall of an ancient civilization.',
      tags: ['True History', 'Taboo'],
    },
    {
      id: 'straw-hat-pirates',
      title: 'Straw Hat Pirates',
      category: 'Faction',
      mode: 'fictional',
      classification: 'fictional-entity',
      fictionalCategory: 'Faction',
      universeName: 'One Piece universe',
      summary:
        'A small, fiercely loyal crew led by Monkey D. Luffy, sailing across the Grand Line in pursuit of the legendary treasure One Piece.',
      tags: ['Luffy', 'Thousand Sunny'],
    },
  ],
  initialEdges: [
    {
      id: 'e-op-df',
      source: 'one-piece',
      target: 'devil-fruits',
      label: 'shaped by',
      perspective: 'in-universe',
      spoilerStatus: 'reviewed-safe',
    },
    {
      id: 'e-op-haki',
      source: 'one-piece',
      target: 'haki',
      label: 'powered by',
      perspective: 'in-universe',
    },
    {
      id: 'e-op-gl',
      source: 'one-piece',
      target: 'grand-line',
      label: 'set along',
      perspective: 'in-universe',
      spoilerStatus: 'reviewed-safe',
    },
    {
      id: 'e-op-wg',
      source: 'one-piece',
      target: 'world-government',
      label: 'ruled by',
      perspective: 'in-universe',
    },
    {
      id: 'e-op-yonko',
      source: 'one-piece',
      target: 'yonko',
      label: 'contested by',
      perspective: 'in-universe',
    },
    {
      id: 'e-op-vc',
      source: 'one-piece',
      target: 'void-century',
      label: 'anchored in',
      perspective: 'in-universe',
      spoilerStatus: 'contains-spoilers',
    },
    {
      id: 'e-op-sh',
      source: 'one-piece',
      target: 'straw-hat-pirates',
      label: 'followed through',
      perspective: 'in-universe',
    },
  ],
  expansions: {
    'devil-fruits': {
      nodes: [
        {
          id: 'paramecia-logia-zoan',
          title: 'Three Fruit Classes',
          category: 'Power System',
          mode: 'fictional',
          summary:
            'Devil Fruits fall into Paramecia (superhuman/environmental), Zoan (beast transformation), and Logia (elemental intangibility).',
        },
        {
          id: 'fruit-awakening',
          title: 'Devil Fruit Awakening',
          category: 'Power System',
          mode: 'fictional',
          summary:
            'A rare mastery state where a user’s power extends beyond their body to transform the surrounding environment.',
        },
      ],
      edges: [
        {
          id: 'e-df-classes',
          source: 'devil-fruits',
          target: 'paramecia-logia-zoan',
          label: 'classified into',
        },
        {
          id: 'e-df-awake',
          source: 'devil-fruits',
          target: 'fruit-awakening',
          label: 'peaks at',
        },
      ],
    },
    haki: {
      nodes: [
        {
          id: 'observation-armament',
          title: 'Observation & Armament',
          category: 'Power System',
          mode: 'fictional',
          summary:
            'Trainable forms of Haki granting precognitive spatial awareness and invisible defensive or offensive plating.',
        },
        {
          id: 'conquerors-haki',
          title: 'Conqueror’s Haki',
          category: 'Power System',
          mode: 'fictional',
          summary:
            'An innate, un-trainable mark of a supreme king that allows its wielder to impose their willpower over others.',
        },
      ],
      edges: [
        {
          id: 'e-haki-oa',
          source: 'haki',
          target: 'observation-armament',
          label: 'trains as',
        },
        {
          id: 'e-haki-ch',
          source: 'haki',
          target: 'conquerors-haki',
          label: 'culminates in',
        },
      ],
    },
    'grand-line': {
      nodes: [
        {
          id: 'red-line-calm-belt',
          title: 'Red Line & Calm Belt',
          category: 'Geography',
          mode: 'fictional',
          summary:
            'A towering continent-ring and windless Sea King-infested waters that divide the oceans into four isolated Blues.',
        },
        {
          id: 'laugh-tale',
          title: 'Laugh Tale',
          category: 'Geography',
          mode: 'fictional',
          summary:
            'The final, uncharted island at the end of the Grand Line where Gol D. Roger left the One Piece.',
        },
      ],
      edges: [
        {
          id: 'e-gl-rl',
          source: 'grand-line',
          target: 'red-line-calm-belt',
          label: 'bordered by',
        },
        {
          id: 'e-gl-lt',
          source: 'grand-line',
          target: 'laugh-tale',
          label: 'leads to',
        },
      ],
    },
    'world-government': {
      nodes: [
        {
          id: 'five-elders',
          title: 'The Five Elders',
          category: 'Faction',
          mode: 'fictional',
          summary:
            'The highest visible authority in Mary Geoise, governing global policy, Buster Calls, and the suppression of forbidden history.',
        },
        {
          id: 'marine-headquarters',
          title: 'Marine Admirals',
          category: 'Faction',
          mode: 'fictional',
          summary:
            'The World Government’s primary military force patrolling the seas against pirates and revolutionaries.',
        },
      ],
      edges: [
        {
          id: 'e-wg-fe',
          source: 'world-government',
          target: 'five-elders',
          label: 'directed by',
        },
        {
          id: 'e-wg-mh',
          source: 'world-government',
          target: 'marine-headquarters',
          label: 'enforced by',
        },
      ],
    },
    yonko: {
      nodes: [
        {
          id: 'road-poneglyphs',
          title: 'Road Poneglyphs',
          category: 'Lore',
          mode: 'fictional',
          summary:
            'Four crimson stone monoliths guarded by the Emperors; together they triangulate the location of Laugh Tale.',
        },
        {
          id: 'three-great-powers',
          title: 'Three Great Powers',
          category: 'Lore',
          mode: 'fictional',
          summary:
            'The fragile geopolitical equilibrium between Marine Headquarters, the Emperors, and the Seraphim/Warlord system.',
        },
      ],
      edges: [
        {
          id: 'e-yonko-rp',
          source: 'yonko',
          target: 'road-poneglyphs',
          label: 'guard',
        },
        {
          id: 'e-yonko-tgp',
          source: 'yonko',
          target: 'three-great-powers',
          label: 'anchor',
        },
      ],
    },
    'void-century': {
      nodes: [
        {
          id: 'poneglyphs',
          title: 'Poneglyphs',
          category: 'Lore',
          mode: 'fictional',
          summary:
            'Indestructible stone steles carved by the Kozuki Clan to preserve the true history of the Void Century.',
        },
        {
          id: 'joy-boy',
          title: 'Joy Boy',
          category: 'Lore',
          mode: 'fictional',
          summary:
            'A legendary figure from the Void Century whose unfulfilled promise echoes across Fish-Man Island and Laugh Tale.',
        },
      ],
      edges: [
        {
          id: 'e-vc-pon',
          source: 'void-century',
          target: 'poneglyphs',
          label: 'recorded on',
        },
        {
          id: 'e-vc-jb',
          source: 'void-century',
          target: 'joy-boy',
          label: 'centered on',
        },
      ],
    },
    'straw-hat-pirates': {
      nodes: [
        {
          id: 'monkey-d-luffy',
          title: 'Monkey D. Luffy',
          category: 'Faction',
          mode: 'fictional',
          summary:
            'Captain of the Straw Hats and bearer of the Straw Hat, driven to become the Pirate King—the freest person on the seas.',
        },
        {
          id: 'will-of-d',
          title: 'Will of D.',
          category: 'Lore',
          mode: 'fictional',
          summary:
            'A mysterious middle initial shared by pivotal figures across history, often called the natural enemy of the Celestial Dragons.',
        },
      ],
      edges: [
        {
          id: 'e-sh-luffy',
          source: 'straw-hat-pirates',
          target: 'monkey-d-luffy',
          label: 'captained by',
        },
        {
          id: 'e-sh-d',
          source: 'straw-hat-pirates',
          target: 'will-of-d',
          label: 'linked to',
        },
      ],
    },
  },
};

const GRAPH_DATASETS: Record<string, KnowledgeGraphDataset> = {
  'black-holes': BLACK_HOLES_GRAPH,
  'one-piece': ONE_PIECE_GRAPH,
};

function attachCuratedMetadata(
  dataset: KnowledgeGraphDataset
): KnowledgeGraphDataset {
  return {
    ...dataset,
    initialNodes: dataset.initialNodes.map((n) => ({
      ...n,
      provenance: n.provenance ?? 'curated-local',
      wikidataId: getVerifiedWikidataId(n.id, n.wikidataId) ?? undefined,
    })),
    expansions: Object.fromEntries(
      Object.entries(dataset.expansions).map(([key, exp]) => [
        key,
        {
          nodes: exp.nodes.map((n) => ({
            ...n,
            provenance: n.provenance ?? 'curated-local',
            wikidataId: getVerifiedWikidataId(n.id, n.wikidataId) ?? undefined,
          })),
          edges: exp.edges,
        },
      ])
    ),
  };
}

export function getGraphDatasetForTopic(topic: Topic): KnowledgeGraphDataset {
  const existing = GRAPH_DATASETS[topic.id];
  if (existing && existing.mode === topic.mode) {
    return attachCuratedMetadata(existing);
  }

  // Fallback dataset built from structured topic connections, keeping real-world & fictional separate
  const initialNodes = [
    {
      id: topic.id,
      title: topic.title,
      category: 'Core Topic',
      mode: topic.mode,
      isCentral: true,
      provenance: 'curated-local' as const,
      wikidataId: getVerifiedWikidataId(topic.id) ?? undefined,
      summary: topic.summary,
      tags: topic.tags,
    },
    ...topic.connections.map((conn) => ({
      id: conn.id,
      title: conn.title,
      category: topic.category,
      mode: topic.mode,
      provenance: 'curated-local' as const,
      wikidataId: getVerifiedWikidataId(conn.id) ?? undefined,
      summary: `Seed link from ${topic.title} (${conn.relation}). Select this node to load full details.`,
    })),
  ];

  const initialEdges = topic.connections.map((conn) => ({
    id: `e-${topic.id}-${conn.id}`,
    source: topic.id,
    target: conn.id,
    label: conn.relation,
  }));

  return {
    rootTopicId: topic.id,
    mode: topic.mode,
    initialNodes,
    initialEdges,
    expansions: {},
  };
}

export function buildSingleNodeGraphDataset(
  knowledgeTopic: KnowledgeTopic
): KnowledgeGraphDataset {
  return {
    rootTopicId: knowledgeTopic.id,
    mode: knowledgeTopic.mode,
    initialNodes: [
      {
        id: knowledgeTopic.id,
        title: knowledgeTopic.title,
        category: knowledgeTopic.isDisambiguation
          ? 'Disambiguation'
          : knowledgeTopic.category || 'Retrieved Topic',
        mode: knowledgeTopic.mode,
        isCentral: true,
        summary: knowledgeTopic.summary,
      },
    ],
    initialEdges: [],
    expansions: {},
  };
}
