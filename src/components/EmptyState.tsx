import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  actionTo?: string;
  note?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel = 'Start exploring',
  actionTo = '/explore',
  note,
}: EmptyStateProps) {
  return (
    <div className="flex min-h-[380px] flex-col items-center justify-center rounded-2xl border border-white/[0.07] bg-[#15181E] px-6 py-14 text-center">
      <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 bg-[#1A1E26] text-[#8B7CF6]">
        <Icon className="h-5 w-5" strokeWidth={1.75} />
      </div>
      <h2 className="font-editorial text-2xl font-normal tracking-tight text-[#F2EFE9]">
        {title}
      </h2>
      <p className="mt-2.5 max-w-md text-sm leading-relaxed text-[#9CA3AF]">
        {description}
      </p>
      {note && (
        <p className="mt-3 rounded-full border border-white/[0.07] bg-[#1A1E26] px-3 py-1 text-xs text-[#6B7280]">
          {note}
        </p>
      )}
      <Link
        to={actionTo}
        className="mt-6 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#1A1E26] px-4 py-2 text-sm font-medium text-[#F2EFE9] transition-colors hover:border-[#8B7CF6]/40 hover:bg-[#212631]"
      >
        {actionLabel}
      </Link>
    </div>
  );
}
