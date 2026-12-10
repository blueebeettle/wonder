interface BrandMarkProps {
  collapsed?: boolean;
}

export function BrandMark({ collapsed = false }: BrandMarkProps) {
  return (
    <div className="flex items-center gap-3 select-none">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#1A1E26] text-[#F2EFE9]">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="text-[#F2EFE9]"
        >
          <circle
            cx="12"
            cy="12"
            r="9"
            stroke="currentColor"
            strokeOpacity="0.35"
            strokeWidth="1.5"
          />
          <circle
            cx="12"
            cy="12"
            r="5.5"
            stroke="#8B7CF6"
            strokeWidth="1.5"
          />
          <circle cx="12" cy="12" r="2" fill="#38BDF8" />
        </svg>
      </div>

      {!collapsed && (
        <div className="flex flex-col leading-tight">
          <span className="text-[15px] font-semibold tracking-tight text-[#F2EFE9]">
            Rabbit Hole
          </span>
          <span className="text-[11px] text-[#6B7280]">
            Follow your curiosity
          </span>
        </div>
      )}
    </div>
  );
}
