import { Globe, Sparkles, User } from 'lucide-react';
import { useLocalStorage } from '../hooks/useLocalStorage';
import type { DiscoveryMode } from '../types/discovery';

export function ProfilePage() {
  const [defaultMode, setDefaultMode] = useLocalStorage<DiscoveryMode>(
    'rh.explorationMode',
    'real-world'
  );

  return (
    <div className="mx-auto max-w-3xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      <header className="mb-8 border-b border-white/[0.07] pb-5">
        <h1 className="font-editorial text-3xl font-normal tracking-tight text-[#F2EFE9]">
          Profile
        </h1>
        <p className="mt-1.5 text-sm text-[#9CA3AF]">
          Local preferences for your Rabbit Hole session.
        </p>
      </header>

      <div className="space-y-6">
        <section className="rounded-xl border border-white/[0.07] bg-[#15181E] p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-[#1A1E26] text-[#8B7CF6]">
              <User className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-medium text-[#F2EFE9]">
                Local Explorer
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                No account required — preferences are stored only in this
                browser.
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-white/[0.07] bg-[#15181E] p-6">
          <h2 className="text-sm font-medium text-[#F2EFE9]">
            Default Exploration Mode
          </h2>
          <p className="mt-1 text-xs text-[#9CA3AF]">
            Choose which world mode starts selected on the Home screen.
          </p>

          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setDefaultMode('real-world')}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium transition-colors ${
                defaultMode === 'real-world'
                  ? 'border-[#38BDF8]/50 bg-[#1C222B] text-[#F2EFE9]'
                  : 'border-white/[0.08] bg-[#1A1E26] text-[#9CA3AF] hover:text-[#F2EFE9]'
              }`}
            >
              <Globe className="h-4 w-4 text-[#38BDF8]" />
              Real World
            </button>

            <button
              type="button"
              onClick={() => setDefaultMode('fictional')}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium transition-colors ${
                defaultMode === 'fictional'
                  ? 'border-[#8B7CF6]/50 bg-[#1C222B] text-[#F2EFE9]'
                  : 'border-white/[0.08] bg-[#1A1E26] text-[#9CA3AF] hover:text-[#F2EFE9]'
              }`}
            >
              <Sparkles className="h-4 w-4 text-[#8B7CF6]" />
              Fictional Worlds
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
