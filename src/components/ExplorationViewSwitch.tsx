import { Network, Route } from 'lucide-react';
import type { ExplorationView } from '../utils/explorationView';

const OPTIONS: Array<{
  id: ExplorationView;
  label: string;
  icon: typeof Network;
  description: string;
}> = [
  {
    id: 'journey',
    label: 'Journey',
    icon: Route,
    description: 'Follow one topic at a time through related topics',
  },
  {
    id: 'graph',
    label: 'Graph',
    icon: Network,
    description: 'See every discovered topic on an interactive graph',
  },
];

/**
 * Graph / Journey switch. Both buttons are always reachable and report their state with `aria-pressed`; touch
 * targets are at least 44px on narrow screens.
 */
export function ExplorationViewSwitch({
  view,
  onChange,
}: {
  view: ExplorationView;
  onChange: (view: ExplorationView) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Exploration view"
      className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#15171C] p-0.5"
    >
      {OPTIONS.map(({ id, label, icon: Icon, description }) => (
        <button
          key={id}
          type="button"
          aria-pressed={view === id}
          title={description}
          onClick={() => onChange(id)}
          className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#8B7CF6] md:min-h-8 md:min-w-0 md:px-2.5 ${
            view === id
              ? 'bg-[#21242C] text-[#F0EFEA]'
              : 'text-[#999BA5] hover:text-[#F0EFEA]'
          }`}
        >
          <Icon
            className={`h-4 w-4 shrink-0 ${view === id ? 'text-[#A78BFA]' : ''}`}
            aria-hidden="true"
          />
          <span className="max-[400px]:sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
