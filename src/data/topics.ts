import type { DiscoveryChallenge, RecentExploration, Topic } from '../types/discovery';

export const SAMPLE_TOPICS: Topic[] = [
  {
    id: 'black-holes',
    slug: 'black-holes',
    title: 'Black Holes',
    category: 'Astrophysics',
    mode: 'real-world',
    shortDescription:
      'Regions of spacetime where gravity warps geometry so intensely that not even light escapes.',
    summary:
      'Born from the gravitational collapse of massive stars or the slow accumulation of cosmic matter, black holes test the limits of general relativity and quantum mechanics. At the event horizon, time itself appears to slow for distant observers.',
    accent: 'violet',
    visualMotif: 'orbit',
    readingMinutes: 6,
    tags: ['General Relativity', 'Event Horizon', 'Hawking Radiation'],
    connections: [
      { id: 'spacetime', title: 'Spacetime Curvature', relation: 'Governing geometry' },
      { id: 'hawking', title: 'Hawking Radiation', relation: 'Quantum boundary effect' },
      { id: 'sagittarius-a', title: 'Sagittarius A*', relation: 'Galactic center' },
      { id: 'artificial-intelligence', title: 'Artificial Intelligence', relation: 'Used in EHT imaging' },
    ],
  },
  {
    id: 'ancient-egypt',
    slug: 'ancient-egypt',
    title: 'Ancient Egypt',
    category: 'History & Civilization',
    mode: 'real-world',
    shortDescription:
      'Three millennia of Nile-born statecraft, monumental stone architecture, and sacred writing.',
    summary:
      'Anchored by the predictable flooding of the Nile, Ancient Egypt sustained one of history’s longest-lived civilizations. Its hieroglyphic records, funerary astronomy, and engineering feats still shape how we understand early human states.',
    accent: 'cyan',
    visualMotif: 'pyramid',
    readingMinutes: 8,
    tags: ['Old Kingdom', 'Hieroglyphs', 'Nile Basin'],
    connections: [
      { id: 'rosetta', title: 'The Rosetta Stone', relation: 'Key to decipherment' },
      { id: 'giza', title: 'Great Pyramid of Giza', relation: 'Architectural milestone' },
      { id: 'greek-mythology', title: 'Greek Mythology', relation: 'Hellenistic syncretism' },
      { id: 'the-ocean', title: 'The Ocean', relation: 'Mediterranean trade routes' },
    ],
  },
  {
    id: 'artificial-intelligence',
    slug: 'artificial-intelligence',
    title: 'Artificial Intelligence',
    category: 'Computer Science',
    mode: 'real-world',
    shortDescription:
      'The pursuit of machines that perceive, reason, learn patterns, and augment human thought.',
    summary:
      'Tracing its roots from Alan Turing’s foundational questions and symbolic logic to modern neural architectures, artificial intelligence bridges mathematics, cognitive science, and philosophy of mind.',
    accent: 'cyan',
    visualMotif: 'neural',
    readingMinutes: 7,
    tags: ['Neural Networks', 'Turing Test', 'Epistemology'],
    connections: [
      { id: 'turing', title: 'Alan Turing', relation: 'Foundational theory' },
      { id: 'attention', title: 'Transformer Architecture', relation: 'Modern paradigm' },
      { id: 'black-holes', title: 'Black Holes', relation: 'Scientific simulation' },
      { id: 'alignment', title: 'Machine Ethics', relation: 'Open philosophical question' },
    ],
  },
  {
    id: 'the-ocean',
    slug: 'the-ocean',
    title: 'The Ocean',
    category: 'Earth & Marine Science',
    mode: 'real-world',
    shortDescription:
      'Earth’s interconnected abyssal plains, thermohaline currents, and unexplored deep-sea ecosystems.',
    summary:
      'Covering over seventy percent of the planet’s surface, the global ocean regulates climate, harbors bioluminescent life in crushing trenches, and remains less mapped than the surface of Mars.',
    accent: 'cyan',
    visualMotif: 'waves',
    readingMinutes: 5,
    tags: ['Abyssal Zone', 'Bioluminescence', 'Thermohaline'],
    connections: [
      { id: 'mariana', title: 'Mariana Trench', relation: 'Deepest frontier' },
      { id: 'hydrothermal', title: 'Hydrothermal Vents', relation: 'Chemosynthetic life' },
      { id: 'one-piece', title: 'One Piece', relation: 'Maritime inspiration' },
      { id: 'ancient-egypt', title: 'Ancient Egypt', relation: 'Early navigation' },
    ],
  },
  {
    id: 'one-piece',
    slug: 'one-piece',
    title: 'One Piece',
    category: 'Manga & Worldbuilding',
    mode: 'fictional',
    shortDescription:
      'An expansive maritime epic of charted islands, lost centuries, and the pursuit of freedom.',
    summary:
      'Created by Eiichiro Oda, One Piece constructs a vast geopolitical world across the Grand Line—blending folklore, real-world Age of Sail history, and intricate mysteries spanning eight hundred years of suppressed history.',
    accent: 'violet',
    visualMotif: 'compass',
    readingMinutes: 7,
    tags: ['Grand Line', 'Void Century', 'Worldbuilding'],
    connections: [
      { id: 'void-century', title: 'The Void Century', relation: 'Central historical mystery' },
      { id: 'poneglyphs', title: 'Poneglyphs', relation: 'Indestructible records' },
      { id: 'the-ocean', title: 'The Ocean', relation: 'Geographic parallel' },
      { id: 'greek-mythology', title: 'Greek Mythology', relation: 'Mythic motifs' },
    ],
  },
  {
    id: 'greek-mythology',
    slug: 'greek-mythology',
    title: 'Greek Mythology',
    category: 'Mythology & Literature',
    mode: 'fictional',
    shortDescription:
      'Stories of Olympian deities, hubris, labyrinths, and heroes that shaped Western storytelling.',
    summary:
      'Passed down through Homer, Hesiod, and Athenian tragedy, Greek mythology encodes human ambition, fate, and natural forces into enduring archetypes—from Prometheus’s fire to Odysseus’s long voyage home.',
    accent: 'violet',
    visualMotif: 'pillars',
    readingMinutes: 6,
    tags: ['Olympus', 'The Odyssey', 'Tragedy'],
    connections: [
      { id: 'odyssey', title: 'The Odyssey', relation: 'Epic narrative' },
      { id: 'labyrinth', title: 'Labyrinth of Knossos', relation: 'Architectural myth' },
      { id: 'ancient-egypt', title: 'Ancient Egypt', relation: 'Cultural exchange' },
      { id: 'one-piece', title: 'One Piece', relation: 'Heroic archetypes' },
    ],
  },
];

export const INITIAL_RECENT_EXPLORATIONS: RecentExploration[] = [
  {
    topicId: 'black-holes',
    title: 'Black Holes',
    category: 'Astrophysics',
    mode: 'real-world',
    visitedAt: 'Earlier today',
  },
  {
    topicId: 'one-piece',
    title: 'One Piece',
    category: 'Manga & Worldbuilding',
    mode: 'fictional',
    visitedAt: 'Yesterday',
  },
  {
    topicId: 'ancient-egypt',
    title: 'Ancient Egypt',
    category: 'History & Civilization',
    mode: 'real-world',
    visitedAt: '2 days ago',
  },
];

export const SAMPLE_CHALLENGES: DiscoveryChallenge[] = [
  {
    id: 'pyramids-to-quasars',
    title: 'From Pyramids to Quasars',
    description:
      'Trace how ancient celestial alignments in the Nile Valley connect to modern relativistic astrophysics.',
    mode: 'real-world',
    category: 'History → Cosmology',
    estimatedHops: 4,
    difficulty: 'Gentle',
    startingTopicId: 'ancient-egypt',
  },
  {
    id: 'abyssal-frontiers',
    title: 'Abyssal Frontiers',
    description:
      'Follow deep-ocean hydrothermal vents to the origins of non-solar life and planetary oceanography.',
    mode: 'real-world',
    category: 'Marine Science',
    estimatedHops: 5,
    difficulty: 'Deep Dive',
    startingTopicId: 'the-ocean',
  },
  {
    id: 'mythic-voyages',
    title: 'Mythic Voyages Across Worlds',
    description:
      'Compare Homeric sea-trials with modern serialized maritime epics and lost-history narratives.',
    mode: 'fictional',
    category: 'Mythology & Lore',
    estimatedHops: 4,
    difficulty: 'Gentle',
    startingTopicId: 'greek-mythology',
  },
  {
    id: 'minds-and-machines',
    title: 'The Architecture of Thought',
    description:
      'Journey from early symbolic logic and Turing’s questions to modern neural attention mechanisms.',
    mode: 'real-world',
    category: 'Computer Science',
    estimatedHops: 6,
    difficulty: 'Labyrinth',
    startingTopicId: 'artificial-intelligence',
  },
];
