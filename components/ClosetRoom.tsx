'use client';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { ClosetGarment } from '@/lib/db/closet';
import { humanize } from '@/lib/ui/result';
import { roomSections, sectionFor, type RoomGroup, type RoomSection } from '@/lib/ui/closetRoom';
import { realSize } from '@/lib/ui/garmentSize';
import { CompleteError } from '@/lib/ui/closet';
import { Badge } from './Badge';
import { ClothImage } from './ClothImage';
import ui from './ui.module.css';
import r from './closetRoom.module.css';

type View = 'all' | RoomSection;
type Props = { garments: ClosetGarment[]; onDelete?: (id: string) => Promise<void>; onComplete?: (id: string) => Promise<void> };

/**
 * The user's own pieces as a small virtual room: a rail for clothes, cubbies for accessories and a low shelf
 * for shoes, on the walls of a light room in soft perspective. The pill menu moves a camera (one transform)
 * between the sections; "All" pulls back to see the whole wall. Choosing a piece zooms in on it beside its
 * details. Nothing about shopping: no prices, sizes or bags.
 */
export function ClosetRoom({ garments, onDelete, onComplete }: Props) {
  const sections = useMemo(() => roomSections(garments), [garments]);
  /** Room order: every piece, section by section; the zoomed view's previous/next follow it. */
  const order = useMemo(() => sections.flatMap((s) => s.pieces), [sections]);
  const [view, setView] = useState<View>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [hover, setHover] = useState<Partial<Record<RoomSection, string>>>({});
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const closeRef = useRef<HTMLButtonElement>(null);

  // A filter can empty the section being looked at: fall back to the overview.
  const current: View = view !== 'all' && !sections.some((s) => s.key === view) ? 'all' : view;
  const index = current === 'all' ? 0 : sections.findIndex((s) => s.key === current);
  const open = order.find((g) => g.id === openId) ?? null;

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  function openPiece(g: ClosetGarment) {
    setOpenId(g.id);
    setView(sectionFor(g));
  }

  function close() {
    const id = openId;
    setOpenId(null);
    if (id) requestAnimationFrame(() => refs.current.get(id)?.focus());
    // jsdom has no layout: also focus straight away so the return is immediate.
    if (id) refs.current.get(id)?.focus();
  }

  function step(by: number) {
    if (!open) return;
    const i = order.indexOf(open);
    const next = order[(i + by + order.length) % order.length];
    setOpenId(next.id);
    setView(sectionFor(next));
  }

  function onPieceKey(e: KeyboardEvent<HTMLButtonElement>, group: RoomGroup, i: number) {
    const go = (to: number) => {
      e.preventDefault();
      const n = group.pieces.length;
      refs.current.get(group.pieces[(to + n) % n].id)?.focus();
    };
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(group.pieces.length - 1);
  }

  const camera = { '--n': String(Math.max(1, sections.length)), '--i': String(Math.max(0, index)) } as CSSProperties;
  const name = (g: ClosetGarment) =>
    `${g.name}${g.category === 'accessory' ? ', accessory' : ''}${g.isUpcycled ? ', reworked' : ''}${g.imageKind === 'concept' ? ', concept image' : ''}`;

  return (
    <div className={r.view}>
      <div className={r.room} data-testid="closet-room" data-view={current} data-open={open ? 'true' : undefined} style={camera}>
        <div className={r.walls} aria-hidden="true">
          <span className={r.wallLeft} />
          <span className={r.wallRight} />
          <span className={r.floor} />
        </div>
        <div className={r.world}>
          {sections.map((s) => (
            <section key={s.key} className={r.section} data-section={s.key} data-active={current === s.key ? 'true' : undefined} aria-label={s.label}>
              <ul className={`${r.fixture} ${r[s.key]}`} aria-label={`${s.label} pieces`}>
                {s.pieces.map((g, i) => (
                  <li key={g.id} className={r.spot}>
                    <button
                      ref={(el) => { if (el) refs.current.set(g.id, el); else refs.current.delete(g.id); }}
                      type="button"
                      className={r.piece}
                      aria-label={name(g)}
                      aria-haspopup="dialog"
                      onClick={() => openPiece(g)}
                      onKeyDown={(e) => onPieceKey(e, s, i)}
                      onMouseEnter={() => setHover((h) => ({ ...h, [s.key]: g.id }))}
                      onMouseLeave={() => setHover((h) => ({ ...h, [s.key]: h[s.key] === g.id ? undefined : h[s.key] }))}
                      onFocus={() => setHover((h) => ({ ...h, [s.key]: g.id }))}
                      onBlur={() => setHover((h) => ({ ...h, [s.key]: h[s.key] === g.id ? undefined : h[s.key] }))}
                    >
                      <span className={r.figure} data-testid="piece-figure" style={sizeVars(g)}>
                        {g.completeUrl ?? g.imageUrl ? <ClothImage src={(g.completeUrl ?? g.imageUrl)!} loading="lazy" /> : <span className={r.placeholder} />}
                      </span>
                      <span className={r.shadow} aria-hidden="true" />
                      {g.imageKind === 'concept' ? <Badge variant="concept" className={r.flag} /> : null}
                    </button>
                  </li>
                ))}
              </ul>
              <p className={r.caption} data-testid="section-caption" aria-hidden="true">
                {(() => {
                  const h = s.pieces.find((p) => p.id === hover[s.key]);
                  return h ? h.name : `${s.pieces.length} ${s.pieces.length === 1 ? 'piece' : 'pieces'}`;
                })()}
              </p>
            </section>
          ))}
        </div>
      </div>

      {open ? (
        <ZoomedPiece
          key={open.id}
          piece={open}
          place={order.indexOf(open) + 1}
          total={order.length}
          closeRef={closeRef}
          onClose={close}
          onStep={step}
          onDelete={onDelete ? async (id) => { await onDelete(id); setOpenId(null); } : undefined}
          onComplete={onComplete}
        />
      ) : null}

      <div className={r.menuDock}>
        <div className={r.menu} role="group" aria-label="Closet sections">
          {(['all', ...sections.map((s) => s.key)] as View[]).map((v) => (
            <button key={v} type="button" className={r.menuItem} aria-pressed={current === v}
              onClick={() => { setOpenId(null); setView(v); }}>
              {v === 'all' ? 'All' : sections.find((s) => s.key === v)!.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The piece's typical real size in cm (--w, --h): the CSS draws every piece at one shared px-per-cm scale. */
function sizeVars(g: ClosetGarment): CSSProperties {
  const { w, h } = realSize(g.category, [g.name, ...g.tags].join(' '));
  return { '--w': String(w), '--h': String(h) } as CSSProperties;
}

type ZoomProps = {
  piece: ClosetGarment; place: number; total: number;
  closeRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void; onStep: (by: number) => void; onDelete?: (id: string) => Promise<void>;
  onComplete?: (id: string) => Promise<void>;
};

/** Only clothing photo pieces that hang on the rail (not shoes, accessories or concept pictures) can be completed. */
const completable = (p: ClosetGarment) => p.category === 'clothing' && p.imageKind === 'photo' && sectionFor(p) === 'rail';

/** The chosen piece, large, with previous/next beside it and a detail card; the room fades behind. */
function ZoomedPiece({ piece, place, total, closeRef, onClose, onStep, onDelete, onComplete }: ZoomProps) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const pad = (n: number) => String(n).padStart(2, '0');

  const [showPhoto, setShowPhoto] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);

  useEffect(() => { setConfirming(false); setDeleteError(null); setShowPhoto(false); setCompleteError(null); }, [piece.id]);

  const shown = showPhoto ? piece.imageUrl : piece.completeUrl ?? piece.imageUrl;

  async function complete() {
    if (!onComplete) return;
    setCompleting(true);
    setCompleteError(null);
    try {
      await onComplete(piece.id);
      setShowPhoto(false);
    } catch (err) {
      setCompleteError(err instanceof CompleteError ? err.message : 'We could not complete this piece. Please try again.');
    } finally {
      setCompleting(false);
    }
  }

  async function confirmDelete() {
    if (!onDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(piece.id);
    } catch {
      setDeleteError('We could not delete this piece. Please try again.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      className={r.zoom}
      role="dialog"
      aria-label={piece.name}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.preventDefault(); onClose(); }
        else if (e.key === 'ArrowRight' && e.target === e.currentTarget) onStep(1);
        else if (e.key === 'ArrowLeft' && e.target === e.currentTarget) onStep(-1);
      }}
    >
      <div className={r.zoomStage}>
        <button type="button" className={r.arrow} onClick={() => onStep(-1)} aria-label="Previous piece" disabled={total < 2}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>
        </button>
        <div className={r.zoomFigure}>
          {shown ? <ClothImage src={shown} /> : <span className={r.placeholder} />}
          {piece.imageKind === 'concept' ? <Badge variant="concept" className={r.zoomFlag} /> : null}
        </div>
        <button type="button" className={r.arrow} onClick={() => onStep(1)} aria-label="Next piece" disabled={total < 2}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>
        </button>
      </div>

      <div className={r.card}>
        <button ref={closeRef} type="button" className={r.close} onClick={onClose} aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12" /></svg>
        </button>
        <p className={r.place}>{pad(place)} / {pad(total)}</p>
        <h3 className={r.cardName}>{piece.name}</h3>
        <p className={r.meta}>
          {piece.category === 'accessory' ? 'Accessory' : 'Clothing'}
          {piece.isUpcycled ? ' · made by you' : ''}
        </p>
        {piece.imageKind === 'concept' ? (
          <p className={r.meta}>Shown with its AI concept picture, not a photo of the finished piece.</p>
        ) : null}
        {piece.completeUrl ? (
          <div className={r.completed}>
            <p className={r.meta}>{showPhoto ? 'Showing your photo.' : 'Completed by AI from your photo'}</p>
            <button type="button" className={ui.choice} onClick={() => setShowPhoto((v) => !v)}>
              {showPhoto ? 'Show completed' : 'Show my photo'}
            </button>
          </div>
        ) : null}
        {onComplete && completable(piece) ? (
          <div className={r.actions}>
            <button type="button" className={ui.choice} onClick={() => void complete()} disabled={completing}>
              {completing ? 'Completing…' : piece.completeUrl ? 'Redo' : 'Complete this piece'}
            </button>
            <span className={ui.hint}>Uses 1 upload.</span>
          </div>
        ) : null}
        {completeError ? <p className={ui.note} role="alert">{completeError}</p> : null}
        {piece.tags.length ? (
          <ul className={r.tags} aria-label="Tags">
            {piece.tags.map((t) => <li key={t} className={ui.chip}>{humanize(t)}</li>)}
          </ul>
        ) : null}

        {onDelete ? (
          confirming ? (
            <div className={r.confirm} role="group" aria-label="Confirm delete">
              <p>Delete {piece.name}? Its photos are removed for good. The upload it used is not returned.</p>
              <div className={r.actions}>
                <button type="button" className={r.dangerSolid} onClick={() => void confirmDelete()} disabled={deleting}>
                  {deleting ? 'Deleting…' : 'Delete'}
                </button>
                <button type="button" className={ui.choice} onClick={() => setConfirming(false)} disabled={deleting}>
                  Keep it
                </button>
              </div>
              {deleteError ? <p className={ui.note} role="alert">{deleteError}</p> : null}
            </div>
          ) : (
            <div className={r.actions}>
              <button type="button" className={r.danger} onClick={() => setConfirming(true)}>Delete piece</button>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
