'use client';
import { useEffect, useRef, useState } from 'react';
import { dollLayout, resolveDots, separateDots, type Box, type Slot } from '@/lib/domain/slots';
import { PAIR_SLOTS, pairBoxes, toeSide } from '@/lib/domain/pairs';
import { Badge } from './Badge';
import m from './modelFigure.module.css';

/** `frontUrl`: shoes drawn as a front-facing pair (owner, 2026-12-01), shown once instead of a mirrored pair. */
export type FigurePiece = { id: string; slot: Slot; name: string; imageUrl: string | null; frontUrl?: string | null; concept: boolean };

type Props = {
  pieces: FigurePiece[];
  showDots: boolean;
  activeId?: string | null;
  onDot?: (id: string) => void;
  /** Changing this spins the figure once (the outfit change). */
  spinKey?: string | number;
};

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

/**
 * Which end of a side-view shoe photo is the toe (lib/domain/pairs.ts), read from a small copy of the image; null
 * until known, or when the image cannot be read (then the photo is shown as it is on the right, mirrored on the left).
 */
function useToeSide(url: string | null, enabled: boolean): 'left' | 'right' | null {
  const [side, setSide] = useState<'left' | 'right' | null>(null);
  useEffect(() => {
    setSide(null);
    if (!enabled || !url || typeof Image === 'undefined') return;
    let live = true;
    const img = new Image();
    img.crossOrigin = 'anonymous'; // signed Storage URLs allow it; without it the canvas would be unreadable
    img.onload = () => {
      try {
        const scale = Math.min(1, 128 / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const rgba = ctx.getImageData(0, 0, w, h).data;
        const alpha = new Uint8ClampedArray(w * h);
        for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
        if (live) setSide(toeSide(alpha, w, h));
      } catch {
        // A canvas the browser will not read: keep the default orientation.
      }
    };
    img.src = url;
    return () => { live = false; };
  }, [url, enabled]);
  return side;
}

/** One piece's picture in its box; `mirrored` flips it left to right (the other half of a pair). */
function PieceLayer({ piece, box, mirrored }: { piece: FigurePiece; box: Box; mirrored?: boolean }) {
  return (
    <span
      className={m.layer}
      data-piece={piece.id}
      data-mirrored={mirrored ? 'true' : undefined}
      style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h) }}
    >
      {piece.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Storage URL
        <img src={piece.imageUrl} alt="" draggable={false} />
      ) : (
        <span className={m.placeholder} />
      )}
      {piece.concept && !mirrored ? <Badge variant="concept" className={m.badge} /> : null}
    </span>
  );
}

/**
 * A pair from one uploaded shoe or earring (owner, 2026-12-01): shown left and right, one of them mirrored. A shoe is
 * turned so each toe points outward; an earring's left copy is the mirror image.
 */
function PairLayers({ piece, box }: { piece: FigurePiece; box: Box }) {
  const toe = useToeSide(piece.imageUrl, piece.slot === 'shoes');
  const [left, right] = pairBoxes(box);
  // The right shoe's toe points right: mirror it when the photo's toe is on the left. The left one is the other way.
  const mirrorRight = piece.slot === 'shoes' && toe === 'left';
  return (
    <>
      <PieceLayer piece={piece} box={left} mirrored={!mirrorRight} />
      <PieceLayer piece={piece} box={right} mirrored={mirrorRight} />
    </>
  );
}

/** The pieces' cut-outs in their slots, front-facing; a drawn model stands in only while there are no pieces. */
export function ModelFigure({ pieces, showDots, activeId, onDot, spinKey }: Props) {
  const [spin, setSpin] = useState(false);
  const prev = useRef(spinKey);
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (prev.current === spinKey) return;
    prev.current = spinKey;
    if (spinKey === undefined) return; // not the front figure
    // Reduced motion: the outfit swaps instantly, no spin.
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    setSpin(true);
  }, [spinKey]);
  // Native listener: clears the spin when the keyframe ends.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const end = () => setSpin(false);
    el.addEventListener('animationend', end);
    return () => el.removeEventListener('animationend', end);
  }, []);

  const layout = dollLayout(pieces);
  const dots = separateDots(pieces.map((p) => p.id), resolveDots(pieces, null));

  return (
    <div ref={root} className={m.figure} data-spin={spin ? 'true' : undefined}>
      <div className={m.shadow} aria-hidden="true" />
      {/* The drawn model only holds the empty stage; once a look is made its pieces stand alone (owner, 2026-12-01). */}
      {pieces.length ? null : (
      <svg className={m.model} data-model viewBox="0 0 200 400" aria-hidden="true" focusable="false">
        <ellipse className={m.skin} cx="100" cy="38" rx="21" ry="26" />
        <rect className={m.skin} x="91" y="60" width="18" height="22" rx="6" />
        <path className={m.body} d="M66 84 Q100 74 134 84 L140 200 Q100 212 60 200 Z" />
        <path className={m.limb} d="M66 86 L44 190 L54 194 L74 100 Z" />
        <path className={m.limb} d="M134 86 L156 190 L146 194 L126 100 Z" />
        <path className={m.limb} d="M62 196 L78 372 L96 372 L100 214 Z" />
        <path className={m.limb} d="M138 196 L122 372 L104 372 L100 214 Z" />
      </svg>
      )}
      {pieces.map((p) => (p.slot === 'shoes' && p.frontUrl
        ? <PieceLayer key={p.id} piece={{ ...p, imageUrl: p.frontUrl }} box={layout[p.id]} />
        : PAIR_SLOTS.has(p.slot)
        ? <PairLayers key={p.id} piece={p} box={layout[p.id]} />
        : <PieceLayer key={p.id} piece={p} box={layout[p.id]} />))}
      {showDots
        ? pieces.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={m.dot}
              data-active={activeId === p.id ? 'true' : undefined}
              style={{ left: pct(dots[p.id].x), top: pct(dots[p.id].y) }}
              aria-label={`${i + 1}, ${p.name}`}
              onClick={() => onDot?.(p.id)}
            >
              <span aria-hidden="true">{i + 1}</span>
            </button>
          ))
        : null}
    </div>
  );
}
