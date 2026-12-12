import { Globe, ShieldAlert, Sparkles, User } from 'lucide-react';
import { KnowledgeStorageSection } from '../components/KnowledgeStorageSection';
import { useLocalStorage } from '../hooks/useLocalStorage';
import {
  DEFAULT_SPOILER_POLICY,
  SPOILER_DISCLAIMER,
  SPOILER_POLICY_OPTIONS,
} from '../services/knowledge/spoilerPolicy';
import type { DiscoveryMode } from '../types/discovery';
import type { SpoilerPolicy } from '../types/knowledge';

export function ProfilePage() {
  const [defaultMode, setDefaultMode] = useLocalStorage<DiscoveryMode>(
    'rh.explorationMode',
    'real-world'
  );
  const [spoilerPolicy, setSpoilerPolicy] = useLocalStorage<SpoilerPolicy>(
    'rh.spoilerPolicy',
    DEFAULT_SPOILER_POLICY
  );

  return (
    <div className="mx-auto max-w-3xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      <header className="mb-8 border-b border-white/[0.07] pb-5">
        <h1 className="font-editorial text-3xl font-normal tracking-tight text-[#F0EFEA]">
          Profile
        </h1>
        <p className="mt-1.5 text-sm text-[#999BA5]">
          Local preferences for your Wonder session.
        </p>
      </header>

      <div className="space-y-6">
        <section className="rounded-xl border border-white/[0.07] bg-[#191B21] p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-[#15171C] text-[#A78BFA]">
              <User className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-medium text-[#F0EFEA]">
                Local Explorer
              </h2>
              <p className="text-xs text-[#999BA5]">
                No account required — preferences are stored only in this
                browser.
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-white/[0.07] bg-[#191B21] p-6">
          <h2 className="text-sm font-medium text-[#F0EFEA]">
            Default Exploration Mode
          </h2>
          <p className="mt-1 text-xs text-[#999BA5]">
            Choose which world mode starts selected on the Home screen.
          </p>

          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setDefaultMode('real-world')}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium transition-colors ${
                defaultMode === 'real-world'
                  ? 'border-[#67D9E8]/50 bg-[#1C222B] text-[#F0EFEA]'
                  : 'border-white/[0.08] bg-[#15171C] text-[#999BA5] hover:text-[#F0EFEA]'
              }`}
            >
              <Globe className="h-4 w-4 text-[#67D9E8]" />
              Real World
            </button>

            <button
              type="button"
              onClick={() => setDefaultMode('fictional')}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium transition-colors ${
                defaultMode === 'fictional'
                  ? 'border-[#A78BFA]/50 bg-[#1C222B] text-[#F0EFEA]'
                  : 'border-white/[0.08] bg-[#15171C] text-[#999BA5] hover:text-[#F0EFEA]'
              }`}
            >
              <Sparkles className="h-4 w-4 text-[#A78BFA]" />
              Fictional Worlds
            </button>
          </div>
        </section>

        <section className="rounded-xl border border-white/[0.07] bg-[#191B21] p-6">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[#A78BFA]" />
            <h2 className="text-sm font-medium text-[#F0EFEA]">
              Fictional Spoiler Policy
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#999BA5]">{SPOILER_DISCLAIMER}</p>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {SPOILER_POLICY_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setSpoilerPolicy(option.id)}
                className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors ${
                  spoilerPolicy === option.id
                    ? 'border-[#A78BFA]/55 bg-[#21242C] text-[#F0EFEA]'
                    : 'border-white/[0.08] bg-[#15171C] text-[#999BA5] hover:text-[#F0EFEA]'
                }`}
              >
                <span className="text-xs font-medium text-[#F0EFEA]">
                  {option.label}
                </span>
                <span className="mt-1 text-[11px] leading-relaxed text-[#999BA5]">
                  {option.description}
                </span>
              </button>
            ))}
          </div>
        </section>

        <KnowledgeStorageSection />
      </div>
    </div>
  );
}
