'use client';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { cleanMask, cutGarment, selectionShare, MIN_SELECTION_SHARE, type Mask } from '@/lib/image/garmentMask';
import { GarmentSession, type Point } from '@/lib/image/samModel';
import ui from './ui.module.css';
import s from './garmentPicker.module.css';

export type PickResult =
  | { kind: 'garment'; cutout: Blob; garmentJpeg: Blob; hash: string }
  | { kind: 'whole' }
  | { kind: 'cancel' };

/** What the picker needs from the model (GarmentSession; a fake in tests). */
export type PickerSession = Pick<GarmentSession, 'open' | 'select' | 'close'>;

type Props = {
  jpeg: Blob;
  previewUrl: string;
  /** The photo's size in pixels (from prepareImage): taps are converted to it. */
  size: { width: number; height: number };
  session?: PickerSession;
  onDone: (r: PickResult) => void;
};

type Phase = 'loading' | 'waiting' | 'ready' | 'failed';

const COPY = {
  title: 'Keep just the garment?',
  help: 'Wearing it in the photo? Tap the piece you want to keep.',
  photo: 'Your photo. Tap the garment to select it.',
  waiting: 'Getting ready…',
  failed: "We can't cut out a garment on this phone right now.",
  tooSmall: 'Tap closer to the middle of the garment.',
  reading: 'Reading your photo – this can take up to a minute on a phone.',
} as const;

/**
 * "Keep just the garment?": the person taps the piece they want; Segment Anything outlines it; "Keep this" cuts it
 * out (transparent PNG + white-backed JPEG). "Use the whole photo" keeps today's flow.
 */
export function GarmentPicker({ jpeg, previewUrl, size, session, onDone }: Props) {
  const own = useRef<PickerSession | null>(null);
  const sam = session ?? (own.current ??= new GarmentSession());
  const [phase, setPhase] = useState<Phase>('loading');
  const [points, setPoints] = useState<Point[]>([]);
  // The model's candidates for the taps (smallest first) and the one shown; the middle one is usually the garment.
  const [candidates, setCandidates] = useState<Mask[]>([]);
  const [pickIdx, setPickIdx] = useState(0);
  const [tooSmall, setTooSmall] = useState(false);
  const [busy, setBusy] = useState(false);
  const candidate = candidates[pickIdx] ?? null;
  const mask = candidate && selectionShare(candidate) >= MIN_SELECTION_SHARE ? candidate : null;
  const canvas = useRef<HTMLCanvasElement>(null);
  // One result only: once a choice is made (or Keep this is cutting), every other button does nothing.
  const settled = useRef(false);
  const finish = (r: PickResult) => { if (settled.current) return; settled.current = true; onDone(r); };

  useEffect(() => {
    let live = true;
    void sam.open(jpeg, () => { if (live) setPhase('waiting'); }).then((r) => { if (live) setPhase(r); });
    return () => { live = false; sam.close(); };
  }, [sam, jpeg]);

  async function update(next: Point[]) {
    setPoints(next);
    setTooSmall(false);
    if (!next.length) { setCandidates([]); return; }
    setBusy(true);
    try {
      const list = await sam.select(next);
      if (!list || !list.length) { setPhase('failed'); setCandidates([]); return; }
      show(list, Math.min(1, list.length - 1));
    } finally {
      setBusy(false);
    }
  }

  function onTap(e: MouseEvent<HTMLButtonElement>) {
    if (busy || phase !== 'ready') return;
    const r = e.currentTarget.getBoundingClientRect();
    // A keyboard press has no position: use the middle of the photo.
    const fx = e.detail === 0 || !r.width ? 0.5 : (e.clientX - r.left) / r.width;
    const fy = e.detail === 0 || !r.height ? 0.5 : (e.clientY - r.top) / r.height;
    const p = { x: Math.round(Math.min(1, Math.max(0, fx)) * size.width), y: Math.round(Math.min(1, Math.max(0, fy)) * size.height) };
    void update([...points, p]);
  }

  function show(list: Mask[], idx: number) {
    setCandidates(list);
    setPickIdx(idx);
    setTooSmall(selectionShare(list[idx]) < MIN_SELECTION_SHARE);
  }

  async function keep() {
    if (!mask || settled.current) return;
    settled.current = true;
    setBusy(true);
    try {
      const out = await cutGarment(jpeg, cleanMask(mask));
      onDone({ kind: 'garment', ...out });
    } catch (err) {
      console.warn('could not cut the garment', err);
      settled.current = false;
      setPhase('failed');
    } finally {
      setBusy(false);
    }
  }

  // Draw the selection over the photo: a soft slate tint (the canvas is scaled by CSS to the photo).
  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext?.('2d');
    if (!c || !ctx) return;
    c.width = mask?.width ?? 1;
    c.height = mask?.height ?? 1;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!mask) return;
    const img = ctx.createImageData(mask.width, mask.height);
    for (let i = 0; i < mask.alpha.length; i++) {
      const on = mask.alpha[i] >= 128;
      img.data.set(on ? [38, 54, 69, 110] : [255, 255, 255, 140], i * 4);
    }
    ctx.putImageData(img, 0, 0);
  }, [mask]);

  return (
    <section className={s.picker} aria-labelledby="garment-picker-title">
      <h2 id="garment-picker-title" className={ui.title}>{COPY.title}</h2>
      <p className={ui.lede}>{COPY.help}</p>

      {phase === 'failed' ? (
        <p className={ui.note} role="alert">{COPY.failed}</p>
      ) : (
        <button type="button" className={s.photo} aria-label={COPY.photo} aria-busy={busy || phase !== 'ready'} onClick={onTap}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob */}
          <img src={previewUrl} alt="" className={s.image} />
          <canvas ref={canvas} className={s.overlay} aria-hidden="true" />
          {phase !== 'ready' ? (
            <span className={s.status} role="status">{phase === 'waiting' ? COPY.waiting : COPY.reading}</span>
          ) : null}
        </button>
      )}

      {tooSmall ? <p className={ui.hint} role="status">{COPY.tooSmall}</p> : null}

      <div className={ui.choices}>
        {phase !== 'failed' ? (
          <>
            <button type="button" className={`${ui.choice} ${ui.choicePrimary}`} disabled={!mask || busy} onClick={() => void keep()}>
              Keep this
            </button>
            <button type="button" className={ui.choice} disabled={!candidates.length || pickIdx === 0 || busy} onClick={() => show(candidates, pickIdx - 1)}>
              Smaller
            </button>
            <button type="button" className={ui.choice} disabled={!candidates.length || pickIdx >= candidates.length - 1 || busy} onClick={() => show(candidates, pickIdx + 1)}>
              Bigger
            </button>
            <button type="button" className={ui.choice} disabled={!points.length || busy} onClick={() => void update(points.slice(0, -1))}>
              Undo
            </button>
          </>
        ) : null}
        <button type="button" className={ui.choice} onClick={() => finish({ kind: 'whole' })}>Use the whole photo</button>
        <button type="button" className={ui.choice} onClick={() => finish({ kind: 'cancel' })}>Choose another photo</button>
      </div>
    </section>
  );
}
