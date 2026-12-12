import type { ContentMode } from '../../types/knowledge';

export function getModeBadge(mode: ContentMode, customLabel?: string) {
  if (mode === 'fictional') {
    return {
      label: customLabel || 'Fictional',
      className: 'bg-[#8B7CF6]/15 text-[#A89CF8]',
    };
  }
  if (mode === 'real-world') {
    return {
      label: customLabel || 'Real World',
      className: 'bg-[#38BDF8]/12 text-[#7DD3FC]',
    };
  }
  return {
    label: customLabel || 'Unconfirmed',
    className: 'bg-white/[0.08] text-[#D1D5DB]',
  };
}
