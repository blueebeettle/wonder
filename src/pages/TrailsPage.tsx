import { GitBranch } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';

export function TrailsPage() {
  return (
    <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      <header className="mb-8 border-b border-white/[0.07] pb-5">
        <h1 className="font-editorial text-3xl font-normal tracking-tight text-[#F2EFE9]">
          My Trails
        </h1>
        <p className="mt-1.5 text-sm text-[#9CA3AF]">
          Your step-by-step journeys across interconnected ideas.
        </p>
      </header>

      <EmptyState
        icon={GitBranch}
        title="Your exploration journeys will appear here"
        description="As you follow connections from one topic to another in the Explore workspace, Rabbit Hole will weave your path into a visual trail you can revisit anytime."
        actionLabel="Open Explore Workspace"
        actionTo="/explore"
        note="Trail recording will activate with the knowledge graph engine"
      />
    </div>
  );
}
