import { useState } from 'react';
import { AVATAR_OPTIONS } from '@kidsplace/shared';
import { AvatarFace } from './AvatarFace';

/** Kurzer haptischer Bestätigungs-Chime (Web Audio API, keine Sounddateien). */
function playAvatarChime(): void {
  try {
    const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {
    /* Audio optional */
  }
}

/** Avatar-Auswahl nach Spec v1.4.2: Pop, Ripple-Glow, Check-Spring, Chime. */
export function AvatarSelect({ value, onSelect, ariaLabel }: { value: string | null | undefined; onSelect: (avatar: string) => void; ariaLabel?: string }) {
  const [justSelected, setJustSelected] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={ariaLabel ?? 'Avatar auswählen'}>
      {AVATAR_OPTIONS.map((avatar) => {
        const isSelected = (value || '🦊') === avatar;
        const isJust = justSelected === avatar;
        return (
          <button
            key={avatar}
            type="button"
            aria-label={`Avatar ${avatar} auswählen`}
            onClick={() => {
              setJustSelected(avatar);
              onSelect(avatar);
              playAvatarChime();
              window.setTimeout(() => setJustSelected((current) => (current === avatar ? null : current)), 700);
            }}
            className="group relative flex items-center outline-none transition-transform duration-200 active:scale-95"
          >
            <div
              className={`relative w-14 h-14 rounded-full p-1 transition-all duration-300 ${
                isSelected
                  ? 'ring-4 ring-primary-container shadow-[0_0_20px_rgba(0,180,162,0.55)]'
                  : 'ring-2 ring-transparent opacity-80 hover:opacity-100 hover:ring-surface-container-highest'
              } ${isJust ? 'animate-ripple-glow' : ''}`}
            >
              <span
                className={`w-full h-full grid place-items-center rounded-full bg-surface-container-lowest text-[24px] pointer-events-none select-none overflow-hidden ${
                  isJust ? 'animate-avatar-pop' : ''
                }`}
              >
                <AvatarFace value={avatar} />
              </span>
              {isSelected && (
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-primary-container text-on-primary flex items-center justify-center border-2 border-surface-container-lowest shadow-lg font-bold text-xs ${
                    isJust ? 'animate-check-spring' : ''
                  }`}
                >
                  ✓
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
