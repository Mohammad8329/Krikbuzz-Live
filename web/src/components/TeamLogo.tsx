interface TeamLogoProps {
  teamName: string;
  size?: number;
  className?: string;
}

export function getTeamCode(teamName: string): string {
  const lower = teamName.toLowerCase();
  if (lower.includes('mumbai')) return 'MUM';
  if (lower.includes('bengaluru') || lower.includes('bangalore')) return 'BLR';
  if (lower.includes('chennai')) return 'CHE';
  if (lower.includes('kolkata')) return 'KOL';
  if (lower.includes('delhi')) return 'DEL';
  if (lower.includes('hyderabad')) return 'HYD';
  if (lower.includes('rajasthan')) return 'RAJ';
  if (lower.includes('punjab')) return 'PUN';
  if (lower.includes('gujarat')) return 'GUJ';
  if (lower.includes('lucknow')) return 'LKN';

  const letters = teamName.replace(/[^A-Za-z]/g, '').toUpperCase();
  return (letters.slice(0, 3) || 'TM').padEnd(2, 'X');
}

export function TeamLogo({ teamName, size = 44, className }: TeamLogoProps) {
  const lower = teamName.toLowerCase();

  // Custom circular crest: Mumbai Mavericks (Royal Blue & Gold wave/shield emblem)
  if (lower.includes('mumbai')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        className={className}
        role="img"
        aria-label={`${teamName} logo`}
      >
        <defs>
          <linearGradient id="mum-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#1d4ed8" />
            <stop offset="100%" stopColor="#0f2966" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="30" fill="url(#mum-bg)" stroke="#f59e0b" strokeWidth="3" />
        <path
          d="M12 40 Q22 33 32 40 T52 40 L52 49 Q32 58 12 49 Z"
          fill="#60a5fa"
          opacity="0.35"
        />
        <path
          d="M17 44 L22 20 L32 34 L42 20 L47 44 L40 44 L38 32 L32 41 L26 32 L24 44 Z"
          fill="#fbbf24"
        />
        <circle cx="32" cy="16" r="3" fill="#ffffff" />
      </svg>
    );
  }

  // Custom circular crest: Bengaluru Strikers (Crimson & Gold lightning emblem)
  if (lower.includes('bengaluru') || lower.includes('bangalore')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        className={className}
        role="img"
        aria-label={`${teamName} logo`}
      >
        <defs>
          <linearGradient id="blr-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#dc2626" />
            <stop offset="100%" stopColor="#7f1d1d" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="30" fill="url(#blr-bg)" stroke="#fde047" strokeWidth="3" />
        <circle cx="32" cy="32" r="22" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
        <path
          d="M36 12 L20 35 H31 L27 52 L44 29 H33 Z"
          fill="#fde047"
          stroke="#78350f"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Fallback circular badge for any other team
  const code = getTeamCode(teamName);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label={`${teamName} logo`}
    >
      <circle cx="32" cy="32" r="30" fill="#334155" stroke="#94a3b8" strokeWidth="3" />
      <text
        x="32"
        y="37"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="16"
        fontWeight="800"
        fontFamily="system-ui, sans-serif"
      >
        {code}
      </text>
    </svg>
  );
}
