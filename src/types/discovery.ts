export type DiscoveryMode = 'real-world' | 'fictional';

export type TopicAccent = 'violet' | 'cyan';

export interface TopicConnection {
  id: string;
  title: string;
  relation: string;
}

export interface Topic {
  id: string;
  slug: string;
  title: string;
  category: string;
  mode: DiscoveryMode;
  shortDescription: string;
  summary: string;
  accent: TopicAccent;
  visualMotif: 'orbit' | 'pyramid' | 'neural' | 'waves' | 'compass' | 'pillars';
  readingMinutes: number;
  connections: TopicConnection[];
  tags: string[];
}

export interface RecentExploration {
  topicId: string;
  title: string;
  category: string;
  mode: DiscoveryMode;
  visitedAt: string;
}

export interface DiscoveryChallenge {
  id: string;
  title: string;
  description: string;
  mode: DiscoveryMode;
  category: string;
  estimatedHops: number;
  difficulty: 'Gentle' | 'Deep Dive' | 'Labyrinth';
  startingTopicId: string;
}
