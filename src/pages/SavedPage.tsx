import { Bookmark } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';

export function SavedPage() {
  return (
    <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      <header className="mb-8 border-b border-white/[0.07] pb-5">
        <h1 className="font-editorial text-3xl font-normal tracking-tight text-[#F2EFE9]">
          Saved
        </h1>
        <p className="mt-1.5 text-sm text-[#9CA3AF]">
          Topics, worlds, and quiet reference points you want to keep close.
        </p>
      </header>

      <EmptyState
        icon={Bookmark}
        title="No saved discoveries yet"
        description="When you bookmark topics or intriguing rabbit holes, they will gather here for calm, distraction-free reading later."
        actionLabel="Browse Curated Topics"
        actionTo="/"
        note="Bookmarking is not yet enabled in this foundation release"
      />
    </div>
  );
}
