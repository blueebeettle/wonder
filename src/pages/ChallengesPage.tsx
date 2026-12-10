import { ArrowUpRight, Compass, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { SAMPLE_CHALLENGES } from '../data/topics';

export function ChallengesPage() {
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-5xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      <header className="mb-8 flex flex-col justify-between gap-4 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-editorial text-3xl font-normal tracking-tight text-[#F2EFE9]">
            Challenges
          </h1>
          <p className="mt-1.5 text-sm text-[#9CA3AF]">
            Guided curiosity prompts to bridge unexpected subjects.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 self-start rounded-full border border-white/[0.08] bg-[#15181E] px-3 py-1 text-xs text-[#9CA3AF] sm:self-auto">
          <Sparkles className="h-3.5 w-3.5 text-[#8B7CF6]" />
          Sample prompts
        </span>
      </header>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {SAMPLE_CHALLENGES.map((challenge) => {
          const isFictional = challenge.mode === 'fictional';
          return (
            <div
              key={challenge.id}
              className="flex flex-col justify-between rounded-xl border border-white/[0.07] bg-[#15181E] p-6 transition-colors hover:border-white/[0.14]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                    {challenge.category}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      isFictional
                        ? 'bg-[#8B7CF6]/12 text-[#A89CF8]'
                        : 'bg-[#38BDF8]/10 text-[#7DD3FC]'
                    }`}
                  >
                    {isFictional ? 'Fictional' : 'Real World'}
                  </span>
                </div>

                <h2 className="font-editorial mt-3 text-2xl font-normal text-[#F2EFE9]">
                  {challenge.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#9CA3AF]">
                  {challenge.description}
                </p>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-white/[0.06] pt-4">
                <div className="flex items-center gap-3 text-xs text-[#6B7280]">
                  <span>{challenge.estimatedHops} hops</span>
                  <span>·</span>
                  <span>{challenge.difficulty}</span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/explore?topic=${encodeURIComponent(challenge.startingTopicId)}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1A1E26] px-3 py-1.5 text-xs font-medium text-[#F2EFE9] transition-colors hover:border-[#8B7CF6]/40 hover:bg-[#212631]"
                >
                  <Compass className="h-3.5 w-3.5 text-[#8B7CF6]" />
                  Preview Start
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#6B7280]" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
