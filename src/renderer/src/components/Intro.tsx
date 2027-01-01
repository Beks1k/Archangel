import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { Emblem, WingSilhouette } from './Emblem';
import { useT } from '../i18n';

const HOLD_MS = 2000;
const FLY_MS = 1100;

/**
 * Full-window intro: emblem + title centered, then both fly (FLIP) onto the header logo
 * slots given by targetEmblem / targetTitle. Click or any key skips to the final state.
 */
export function Intro({ targetEmblem, targetTitle, onDone }: {
  targetEmblem: RefObject<HTMLElement | null>;
  targetTitle: RefObject<HTMLElement | null>;
  onDone: () => void;
}) {
  const { t } = useT();
  const emblem = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const finish = useMemo(() => () => {
    if (!done.current) { done.current = true; onDone(); }
  }, [onDone]);

  useEffect(() => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fly = (el: HTMLElement | null, target: HTMLElement | null) => {
      if (!el || !target) return null;
      const a = el.getBoundingClientRect(), b = target.getBoundingClientRect();
      const dx = b.left + b.width / 2 - (a.left + a.width / 2);
      const dy = b.top + b.height / 2 - (a.top + a.height / 2);
      const s = b.height / a.height;
      return el.animate(
        [{ transform: 'translate(0,0) scale(1)' }, { transform: `translate(${dx}px, ${dy}px) scale(${s})` }],
        { duration: FLY_MS, easing: 'cubic-bezier(.65,0,.2,1)', fill: 'forwards' },
      );
    };
    const timer = setTimeout(() => {
      if (reduce) {
        backdrop.current?.parentElement?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).addEventListener('finish', finish);
        return;
      }
      const a = fly(emblem.current, targetEmblem.current);
      fly(title.current, targetTitle.current);
      backdrop.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FLY_MS, easing: 'ease-in', fill: 'forwards' });
      if (a) a.addEventListener('finish', finish);
      else finish();
    }, HOLD_MS);
    const key = () => finish();
    window.addEventListener('keydown', key);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', key); };
  }, [finish, targetEmblem, targetTitle]);

  return (
    <div className="intro" onClick={finish} aria-label={t('skipIntroHint')} role="presentation">
      <div className="intro-backdrop" ref={backdrop}>
        <div className="intro-burst" />
        <span className="intro-hint">{t('skipIntroHint')}</span>
      </div>
      <div className="intro-stack">
        <div className="intro-emblem" ref={emblem}>
          <Emblem size={220} title="Archangel" />
        </div>
        <div className="intro-title brand-title" ref={title}>Archangel</div>
      </div>
    </div>
  );
}

/**
 * Fixed decorative layer behind the app: nebula + god-rays (CSS), twinkling starfield in three
 * groups (one animation per group, not per star) and two faint wing silhouettes.
 */
export function Backdrop() {
  const groups = useMemo(() => {
    let x = 7;
    const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
    const stars = Array.from({ length: 170 }, () => ({ cx: rnd() * 1600, cy: rnd() * 1000, r: 0.4 + rnd() * rnd() * 1.8, o: 0.3 + rnd() * 0.7 }));
    return [0, 1, 2].map((g) => stars.filter((_, i) => i % 3 === g));
  }, []);
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="nebula" />
      <div className="rays" />
      <svg className="starfield" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
        {groups.map((g, gi) => (
          <g key={gi} className={`tw tw${gi}`}>
            {g.map((s, i) => <circle key={i} cx={s.cx} cy={s.cy} r={s.r} opacity={s.o} />)}
          </g>
        ))}
      </svg>
      <WingSilhouette className="wing-bg left" />
      <WingSilhouette className="wing-bg right" mirrored />
    </div>
  );
}
