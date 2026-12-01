import { useState } from 'react';
import { AVATARS } from '@kidsplace/shared';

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

export function AvatarSelect({ value, onSelect, ariaLabel }: { value: string | null | undefined; onSelect: (avatar: string) => void; ariaLabel?: string }) {
  const [justSelected, setJustSelected] = useState<string | null>(null);
  return (
    <div className="avatar-picker" role="radiogroup" aria-label={ariaLabel ?? 'Avatar auswählen'}>
      {AVATARS.map((avatar) => {
        const isSelected = (value || '🦊') === avatar;
        const isJust = justSelected === avatar;
        return (
          <button
            key={avatar}
            type="button"
            aria-label={`Avatar ${avatar} auswählen`}
            className={`avatar-option ${isSelected ? 'active' : ''} ${isJust ? 'animate-ripple-glow' : ''}`}
            onClick={() => {
              setJustSelected(avatar);
              onSelect(avatar);
              playAvatarChime();
              window.setTimeout(() => setJustSelected((current) => (current === avatar ? null : current)), 700);
            }}
          >
            <span className={`avatar-face ${isJust ? 'animate-avatar-pop' : ''}`}>{avatar}</span>
            {isSelected && <span className={`avatar-check ${isJust ? 'animate-check-spring' : ''}`}>✓</span>}
          </button>
        );
      })}
    </div>
  );
}
