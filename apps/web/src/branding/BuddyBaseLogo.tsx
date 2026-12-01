import React from 'react';

interface BuddyBaseLogoProps {
  variant?: 'full' | 'icon' | 'badge';
  theme?: 'dark' | 'light';
  showDomain?: boolean;
  className?: string;
  size?: number;
}

export const BuddyBaseIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 40,
  className = '',
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id="bb-bg" x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00b4a2" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
        <linearGradient id="bb-shield" x1="20" y1="20" x2="80" y2="80" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e2e8f0" />
        </linearGradient>
        <filter id="bb-shadow" x="-10%" y="-10%" width="130%" height="130%">
          <feDropShadow dx="0" dy="2" stdDeviation="3" floodOpacity="0.25" />
        </filter>
      </defs>

      <rect x="2" y="2" width="96" height="96" rx="24" fill="url(#bb-bg)" filter="url(#bb-shadow)" />
      <path d="M50 16 L76 26 C76 48 64 68 50 78 C36 68 24 48 24 26 Z" fill="url(#bb-shield)" stroke="#ffffff" strokeWidth="2" />
      <path d="M32 46 C32 34 40 26 50 26 C60 26 68 34 68 46" stroke="#00b4a2" strokeWidth="5" strokeLinecap="round" fill="none" />
      <rect x="28" y="42" width="7" height="15" rx="3.5" fill="#00b4a2" />
      <rect x="65" y="42" width="7" height="15" rx="3.5" fill="#00b4a2" />
      <path d="M32 54 C32 64 42 66 48 65" stroke="#00b4a2" strokeWidth="3.5" strokeLinecap="round" fill="none" />
      <circle cx="50" cy="65" r="3.5" fill="#f59e0b" />
      <circle cx="43" cy="46" r="2.2" fill="#0f172a" />
      <circle cx="57" cy="46" r="2.2" fill="#0f172a" />
      <path d="M45 52 C47 55 53 55 55 52" stroke="#0f172a" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      <path d="M72 20 L73.5 24 L78 24.5 L74.5 27.5 L75.5 32 L72 29.5 L68.5 32 L69.5 27.5 L66 24.5 L70.5 24 Z" fill="#f59e0b" />
    </svg>
  );
};

export const BuddyBaseLogo: React.FC<BuddyBaseLogoProps> = ({
  variant = 'full',
  theme = 'dark',
  showDomain = true,
  className = '',
  size = 36,
}) => {
  const isDark = theme === 'dark';
  const textColorPrimary = isDark ? 'text-white' : 'text-slate-900';
  const domainBg = isDark ? 'bg-teal-950/70 border-teal-800/60 text-teal-300' : 'bg-slate-100 border-slate-200 text-slate-700';

  if (variant === 'icon') {
    return <BuddyBaseIcon size={size} className={className} />;
  }

  return (
    <div className={`flex items-center gap-3 select-none ${className}`}>
      <BuddyBaseIcon size={size} />

      <div className="flex flex-col">
        <div className="flex items-center gap-2">
          <span className={`font-black tracking-tight text-xl leading-none ${textColorPrimary}`}>
            Buddy<span className="text-[#00b4a2]">Base</span>
          </span>
          {showDomain && (
            <span className={`inline-flex items-center gap-1.5 text-[11px] font-mono font-medium px-2 py-0.5 rounded-full border ${domainBg}`}>
              <span className="w-1.5 h-1.5 rounded-full bg-[#00b4a2] animate-pulse"></span>
              buddy-base.de
            </span>
          )}
        </div>
        {variant === 'badge' && (
          <span className="text-[10px] font-bold text-[#00b4a2] tracking-wider uppercase mt-0.5">
            Eltern-Portal
          </span>
        )}
      </div>
    </div>
  );
};
