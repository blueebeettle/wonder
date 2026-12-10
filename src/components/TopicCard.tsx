import { ArrowUpRight, Clock } from 'lucide-react';
import type { Topic } from '../types/discovery';
import { TopicVisual } from './TopicVisual';

interface TopicCardProps {
  topic: Topic;
  onSelect: (topic: Topic) => void;
}

export function TopicCard({ topic, onSelect }: TopicCardProps) {
  const isFictional = topic.mode === 'fictional';

  return (
    <button
      type="button"
      onClick={() => onSelect(topic)}
      className="group flex flex-col overflow-hidden rounded-xl border border-white/[0.07] bg-[#15181E] text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-white/[0.15] hover:bg-[#1A1E26] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8B7CF6]"
    >
      <TopicVisual motif={topic.visualMotif} accent={topic.accent} />

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
            {topic.category}
          </span>
          <span
            className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${
              isFictional
                ? 'bg-[#8B7CF6]/12 text-[#A89CF8]'
                : 'bg-[#38BDF8]/10 text-[#7DD3FC]'
            }`}
          >
            {isFictional ? 'Fictional' : 'Real World'}
          </span>
        </div>

        <div className="mt-2.5 flex items-start justify-between gap-2">
          <h3 className="font-editorial text-xl font-normal tracking-tight text-[#F2EFE9] transition-colors group-hover:text-white">
            {topic.title}
          </h3>
          <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-[#6B7280] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#F2EFE9]" />
        </div>

        <p className="mt-2 line-clamp-2 flex-1 text-sm leading-relaxed text-[#9CA3AF]">
          {topic.shortDescription}
        </p>

        <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 text-xs text-[#6B7280]">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            {topic.readingMinutes} min read
          </span>
          <span>{topic.connections.length} connections</span>
        </div>
      </div>
    </button>
  );
}
