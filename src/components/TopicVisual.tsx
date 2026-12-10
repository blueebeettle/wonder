import type { TopicAccent, Topic } from '../types/discovery';

interface TopicVisualProps {
  motif: Topic['visualMotif'];
  accent: TopicAccent;
}

export function TopicVisual({ motif, accent }: TopicVisualProps) {
  const strokeColor = accent === 'violet' ? '#8B7CF6' : '#38BDF8';
  const secondaryStroke = accent === 'violet' ? '#38BDF8' : '#8B7CF6';

  return (
    <div className="relative h-28 w-full overflow-hidden rounded-t-xl border-b border-white/[0.06] bg-[#13161C]">
      <div
        className="absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)',
          backgroundSize: '16px 16px',
        }}
      />
      <div className="relative flex h-full w-full items-center justify-center">
        {motif === 'orbit' && (
          <svg width="120" height="80" viewBox="0 0 120 80" fill="none" aria-hidden="true">
            <ellipse cx="60" cy="40" rx="44" ry="18" stroke={strokeColor} strokeOpacity="0.45" strokeWidth="1.25" transform="rotate(-14 60 40)" />
            <ellipse cx="60" cy="40" rx="28" ry="12" stroke={secondaryStroke} strokeOpacity="0.35" strokeWidth="1.25" transform="rotate(18 60 40)" />
            <circle cx="60" cy="40" r="10" fill="#0F1115" stroke={strokeColor} strokeWidth="1.5" />
            <circle cx="96" cy="31" r="2.5" fill={secondaryStroke} />
          </svg>
        )}
        {motif === 'pyramid' && (
          <svg width="120" height="80" viewBox="0 0 120 80" fill="none" aria-hidden="true">
            <path d="M60 14L96 62H24L60 14Z" stroke={strokeColor} strokeOpacity="0.6" strokeWidth="1.4" />
            <path d="M60 14L72 62" stroke={strokeColor} strokeOpacity="0.28" strokeWidth="1.2" />
            <path d="M84 30L106 62H72" stroke={secondaryStroke} strokeOpacity="0.35" strokeWidth="1.2" />
            <circle cx="92" cy="20" r="3" stroke={secondaryStroke} strokeOpacity="0.6" strokeWidth="1.2" />
          </svg>
        )}
        {motif === 'neural' && (
          <svg width="120" height="80" viewBox="0 0 120 80" fill="none" aria-hidden="true">
            <line x1="28" y1="24" x2="60" y2="40" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1.2" />
            <line x1="28" y1="56" x2="60" y2="40" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1.2" />
            <line x1="60" y1="40" x2="92" y2="24" stroke={secondaryStroke} strokeOpacity="0.45" strokeWidth="1.2" />
            <line x1="60" y1="40" x2="92" y2="56" stroke={secondaryStroke} strokeOpacity="0.45" strokeWidth="1.2" />
            <circle cx="28" cy="24" r="4" fill="#0F1115" stroke={strokeColor} strokeWidth="1.4" />
            <circle cx="28" cy="56" r="4" fill="#0F1115" stroke={strokeColor} strokeWidth="1.4" />
            <circle cx="60" cy="40" r="5.5" fill="#0F1115" stroke={secondaryStroke} strokeWidth="1.5" />
            <circle cx="92" cy="24" r="4" fill="#0F1115" stroke={strokeColor} strokeWidth="1.4" />
            <circle cx="92" cy="56" r="4" fill="#0F1115" stroke={strokeColor} strokeWidth="1.4" />
          </svg>
        )}
        {motif === 'waves' && (
          <svg width="120" height="80" viewBox="0 0 120 80" fill="none" aria-hidden="true">
            <path d="M16 32C28 24 40 40 52 32C64 24 76 40 88 32C96 27 102 29 106 32" stroke={strokeColor} strokeOpacity="0.65" strokeWidth="1.4" strokeLinecap="round" />
            <path d="M16 44C28 36 40 52 52 44C64 36 76 52 88 44C96 39 102 41 106 44" stroke={secondaryStroke} strokeOpacity="0.4" strokeWidth="1.3" strokeLinecap="round" />
            <path d="M24 56C36 48 48 64 60 56C72 48 84 64 96 56" stroke={strokeColor} strokeOpacity="0.25" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        )}
        {motif === 'compass' && (
          <svg width="120" height="80" viewBox="0 0 120 80" fill="none" aria-hidden="true">
            <circle cx="60" cy="40" r="24" stroke={strokeColor} strokeOpacity="0.4" strokeWidth="1.25" />
            <circle cx="60" cy="40" r="16" stroke={strokeColor} strokeOpacity="0.2" strokeDasharray="3 3" strokeWidth="1.2" />
            <path d="M60 18L65 35L82 40L65 45L60 62L55 45L38 40L55 35L60 18Z" stroke={secondaryStroke} strokeOpacity="0.7" strokeWidth="1.3" />
            <circle cx="60" cy="40" r="2.5" fill={strokeColor} />
          </svg>
        )}
        {motif === 'pillars' && (
          <svg width="120" height="80" viewBox="0 0 120 80" fill="none" aria-hidden="true">
            <path d="M26 24H94" stroke={strokeColor} strokeOpacity="0.6" strokeWidth="1.4" />
            <path d="M30 20L60 12L90 20" stroke={secondaryStroke} strokeOpacity="0.45" strokeWidth="1.3" />
            <line x1="36" y1="24" x2="36" y2="58" stroke={strokeColor} strokeOpacity="0.5" strokeWidth="2" />
            <line x1="52" y1="24" x2="52" y2="58" stroke={strokeColor} strokeOpacity="0.5" strokeWidth="2" />
            <line x1="68" y1="24" x2="68" y2="58" stroke={strokeColor} strokeOpacity="0.5" strokeWidth="2" />
            <line x1="84" y1="24" x2="84" y2="58" stroke={strokeColor} strokeOpacity="0.5" strokeWidth="2" />
            <path d="M24 58H96" stroke={strokeColor} strokeOpacity="0.6" strokeWidth="1.4" />
          </svg>
        )}
      </div>
    </div>
  );
}
