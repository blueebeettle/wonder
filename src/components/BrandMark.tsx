interface BrandMarkProps {
  collapsed?: boolean;
  /** Compact mode hides the tagline (used in the narrow mobile header). */
  compact?: boolean;
}

export function BrandMark({
  collapsed = false,
  compact = false,
}: BrandMarkProps) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className={`relative flex shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#191B21] text-[#F0EFEA] ${
          compact ? 'h-8 w-8' : 'h-9 w-9'
        }`}
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="text-[#F0EFEA]"
        >
          <ellipse
            cx="12"
            cy="12"
            rx="9.5"
            ry="4.2"
            stroke="#A78BFA"
            strokeOpacity="0.65"
            strokeWidth="1.25"
            transform="rotate(-28 12 12)"
          />
          <ellipse
            cx="12"
            cy="12"
            rx="9.5"
            ry="4.2"
            stroke="#67D9E8"
            strokeOpacity="0.55"
            strokeWidth="1.25"
            transform="rotate(28 12 12)"
          />
          <path
            d="M12 4.5L13.7 10.3L19.5 12L13.7 13.7L12 19.5L10.3 13.7L4.5 12L10.3 10.3L12 4.5Z"
            fill="currentColor"
          />
        </svg>
      </div>

      {!collapsed && (
        <div className="flex flex-col leading-tight">
          <span className="text-[15px] font-semibold lowercase tracking-tight text-[#F0EFEA]">
            wonder
          </span>
          {!compact && (
            <span className="text-[11px] text-[#999BA5]">
              Follow your curiosity.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
