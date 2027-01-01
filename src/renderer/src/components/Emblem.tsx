import { useId } from 'react';

// One (left) wing: feathers hang from an arm raised from shoulder S to wrist W.
// Each feather: [x, y, angle deg (0 = pointing left, negative = raised), length, width].
const S = [95, 98], W = [58, 50];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
type F = [number, number, number, number, number];
const PRIMARIES: F[] = [
  ...Array.from({ length: 9 }, (_, i): F => {
    const t = i / 8;
    return [lerp(S[0], W[0], t), lerp(S[1], W[1], t), lerp(62, -12, t), lerp(30, 60, t), lerp(6, 8.5, t)];
  }),
  [W[0], W[1], -30, 58, 8.5],
  [W[0], W[1], -50, 50, 8],
  [W[0] + 2, W[1] + 2, -70, 38, 7],
];
const COVERTS: F[] = Array.from({ length: 6 }, (_, i): F => {
  const t = i / 5;
  return [lerp(S[0], W[0], t), lerp(S[1], W[1], t), lerp(48, -28, t), lerp(18, 30, t), lerp(5.5, 7, t)];
});

const feather = (len: number, w: number) =>
  `M0 0 C${-len * 0.3} ${-w} ${-len * 0.8} ${-w * 0.9} ${-len} 0 C${-len * 0.8} ${w * 0.45} ${-len * 0.3} ${w * 0.5} 0 0Z`;

/**
 * Original Archangel emblem: a raised pair of wings behind a downward sword,
 * a four-point star at the hilt and a halo above. Self-contained (no CSS vars) so it
 * can also be rendered standalone for the app icon.
 */
export function Emblem({ size = 64, className, title }: { size?: number; className?: string; title?: string }) {
  const id = useId().replace(/:/g, '');
  const g = `ae-gold-${id}`, f = `ae-feather-${id}`, glow = `ae-glow-${id}`;
  const wing = (
    <g className="ae-wing">
      {PRIMARIES.map(([x, y, a, l, w], i) => (
        <path key={`p${i}`} d={feather(l, w)} transform={`translate(${x} ${y}) rotate(${-a})`} fill={`url(#${f})`} stroke={`url(#${g})`} strokeWidth="1.1" />
      ))}
      {COVERTS.map(([x, y, a, l, w], i) => (
        <path key={`c${i}`} d={feather(l, w)} transform={`translate(${x} ${y}) rotate(${-a})`} fill={`url(#${f})`} stroke={`url(#${g})`} strokeWidth="1" />
      ))}
      <path d={`M${S[0]} ${S[1]} Q${S[0] - 14} ${W[1] + 14} ${W[0]} ${W[1]}`} fill="none" stroke={`url(#${g})`} strokeWidth="2.6" strokeLinecap="round" />
    </g>
  );
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 200 200"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F7E3A6" />
          <stop offset="0.55" stopColor="#E2BE6A" />
          <stop offset="1" stopColor="#A9792A" />
        </linearGradient>
        <linearGradient id={f} x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#E9C97A" stopOpacity="0.55" />
          <stop offset="1" stopColor="#3A3470" stopOpacity="0.35" />
        </linearGradient>
        <radialGradient id={glow} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#F7E3A6" stopOpacity="0.55" />
          <stop offset="1" stopColor="#F7E3A6" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="ae-glow" cx="100" cy="86" r="34" fill={`url(#${glow})`} />
      {wing}
      <g transform="translate(200 0) scale(-1 1)">{wing}</g>
      {/* halo */}
      <ellipse className="ae-halo" cx="100" cy="36" rx="24" ry="7.5" fill="none" stroke={`url(#${g})`} strokeWidth="3.2" />
      {/* sword: blade, fuller, guard, grip */}
      <path d="M100 96 L106 104 L104.5 176 L100 190 L95.5 176 L94 104 Z" fill={`url(#${g})`} />
      <path d="M100 106 L100 174" stroke="#7A5616" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M78 96 Q100 88 122 96 L122 100 Q100 93 78 100 Z" fill={`url(#${g})`} />
      <rect x="97.2" y="66" width="5.6" height="25" rx="2" fill={`url(#${g})`} />
      {/* four-point star pommel */}
      <path className="ae-star" d="M100 44 L103.5 56.5 L116 60 L103.5 63.5 L100 76 L96.5 63.5 L84 60 L96.5 56.5 Z" fill="#FBEFC6" stroke={`url(#${g})`} strokeWidth="1" />
    </svg>
  );
}

/** Large, flat silhouette of one wing (left; mirror with `mirrored`) for faint background decoration. */
export function WingSilhouette({ className, mirrored }: { className?: string; mirrored?: boolean }) {
  return (
    <svg className={className} viewBox="0 0 105 135" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <g transform={mirrored ? 'translate(105 0) scale(-1 1)' : undefined} fill="currentColor">
        {[...PRIMARIES, ...COVERTS].map(([x, y, a, l, w], i) => (
          <path key={i} d={feather(l, w)} transform={`translate(${x} ${y}) rotate(${-a})`} opacity={i < PRIMARIES.length ? 0.55 : 0.9} />
        ))}
      </g>
    </svg>
  );
}
