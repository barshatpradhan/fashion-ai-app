'use client';
import { useState, type FormEvent } from 'react';
import { FABRICS, FIBRES } from '@/lib/domain/vocabulary';
import ui from './ui.module.css';
import s from './result.module.css';

export type EditField = 'fabric' | 'fibre' | 'garment_type';

type Props = {
  fabric: string;
  /** The current fibre; null when unknown. */
  fibre?: string | null;
  garmentType: string;
  busy: boolean;
  error?: string | null;
  onSave: (field: EditField, value: string) => Promise<boolean>;
};

const cap = (w: string) => w[0].toUpperCase() + w.slice(1);

/** Always-available correction of the fabric and the fibre (each from its fixed list) or the garment type (free text). */
export function EditGarment({ fabric, fibre = null, garmentType, busy, error, onSave }: Props) {
  const [open, setOpen] = useState(false);
  const [fabricValue, setFabricValue] = useState((FABRICS as readonly string[]).includes(fabric) ? fabric : '');
  const [fibreValue, setFibreValue] = useState(fibre && (FIBRES as readonly string[]).includes(fibre) ? fibre : '');
  const [typeValue, setTypeValue] = useState(garmentType);

  async function save(e: FormEvent, field: EditField, value: string) {
    e.preventDefault();
    if (!value.trim()) return;
    if (await onSave(field, value.trim())) setOpen(false);
  }

  return (
    <div>
      <p className={s.editToggle}>
        <button type="button" className={ui.choice} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          Not right? Edit fabric, fibre or type
        </button>
      </p>
      {open ? (
        <div className={s.prompt} role="group" aria-label="Edit fabric, fibre or garment type">
          <form className={ui.choices} onSubmit={(e) => void save(e, 'fabric', fabricValue)}>
            <label htmlFor="edit-fabric" className={ui.visuallyHidden}>Fabric</label>
            <select
              id="edit-fabric"
              className={ui.choice}
              value={fabricValue}
              onChange={(e) => setFabricValue(e.target.value)}
              disabled={busy}
            >
              <option value="" disabled>Choose a fabric</option>
              {FABRICS.map((f) => <option key={f} value={f}>{cap(f)}</option>)}
            </select>
            <button type="submit" className={`${ui.choice} ${ui.choicePrimary}`} disabled={busy || !fabricValue}>Save fabric</button>
          </form>
          <form className={`${ui.choices} ${s.editRow}`} onSubmit={(e) => void save(e, 'fibre', fibreValue)}>
            <label htmlFor="edit-fibre" className={ui.visuallyHidden}>Fibre</label>
            <select
              id="edit-fibre"
              className={ui.choice}
              value={fibreValue}
              onChange={(e) => setFibreValue(e.target.value)}
              disabled={busy}
            >
              <option value="" disabled>Choose a fibre</option>
              {FIBRES.map((f) => <option key={f} value={f}>{cap(f)}</option>)}
            </select>
            <button type="submit" className={`${ui.choice} ${ui.choicePrimary}`} disabled={busy || !fibreValue}>Save fibre</button>
          </form>
          <form className={`${ui.choices} ${s.editRow}`} onSubmit={(e) => void save(e, 'garment_type', typeValue)}>
            <label htmlFor="edit-type" className={ui.visuallyHidden}>Garment type</label>
            <input
              id="edit-type"
              className={ui.choice}
              value={typeValue}
              maxLength={60}
              onChange={(e) => setTypeValue(e.target.value)}
              disabled={busy}
            />
            <button type="submit" className={`${ui.choice} ${ui.choicePrimary}`} disabled={busy || !typeValue.trim()}>Save type</button>
          </form>
          {error ? <p className={ui.note} role="alert">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
