'use client';
import { useState, type ChangeEvent } from 'react';
import { prepareImage } from '@/lib/image/prepare';
import { messageForError } from '@/lib/ui/messages';
import type { Material } from '@/lib/domain/material';
import type { PublicMatch } from '@/lib/domain/redact';
import ui from './ui.module.css';

export type CareLabelRead = { material: Material; match: PublicMatch };

/** Base64 of a Blob, without the data-URL prefix. */
function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * "Read the care label": the user photographs the label, the server reads the fibre composition and the result
 * updates in place. The photo is sent once and not kept.
 */
export function CareLabelButton({ scanId, disabled, onRead }: { scanId: string; disabled?: boolean; onRead: (r: CareLabelRead) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function read(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const prepared = await prepareImage(file);
      const res = await fetch('/api/care-label', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scanId, image: await toBase64(prepared.jpeg) }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<CareLabelRead> & { error?: string };
      if (!res.ok || !json.material || !json.match) throw new Error(json.error ?? 'server_error');
      onRead({ material: json.material, match: json.match });
    } catch (err) {
      setError(messageForError((err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <label className={ui.choice} aria-disabled={disabled || busy}>
        {busy ? 'Reading the label…' : 'Read the care label'}
        <input
          type="file"
          accept="image/*"
          aria-label="Care label photo"
          className={ui.visuallyHidden}
          disabled={disabled || busy}
          onChange={(e) => void read(e)}
        />
      </label>
      {busy ? <p className={ui.visuallyHidden} role="status">Reading the care label</p> : null}
      {error ? <p className={ui.note} role="alert">{error}</p> : null}
    </div>
  );
}
