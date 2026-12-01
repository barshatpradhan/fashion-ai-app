'use client';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { prepareImage, UnsupportedImageError, TooLargeImageError } from '@/lib/image/prepare';
import { preloadSam } from '@/lib/image/samModel';
import { canRunImageModels } from '@/lib/image/deviceSupport';
import { MESSAGES, messageForError } from '@/lib/ui/messages';
import type { PickedPhoto } from '@/lib/image/garmentUpload';
import { GarmentPicker } from './GarmentPicker';
import ui from './ui.module.css';

type Props = {
  id: string;
  label: string;
  className?: string;
  disabled?: boolean;
  /** The chosen photo (garment kept or whole photo), or null when there is none. */
  onChange: (photo: PickedPhoto | null) => void;
  /** True while a photo is being prepared or the picker is open: the form's Save should wait. */
  onPending: (pending: boolean) => void;
  onError: (message: string) => void;
};

/**
 * A form's photo input with the garment picker: picking a file opens "Keep just the garment?" straight away; the
 * choice is kept until the form is saved. Used by the closet's add form and "I made this".
 */
export function PhotoField({ id, label, className, disabled, onChange, onPending, onError }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<{ prepared: PickedPhoto['prepared']; url: string } | null>(null);
  const [chosen, setChosen] = useState<'garment' | 'whole' | null>(null);

  useEffect(() => { void preloadSam(); }, []);
  useEffect(() => () => { if (open) URL.revokeObjectURL(open.url); }, [open]);

  async function picked(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setChosen(null);
    onChange(null);
    if (!file) return;
    onPending(true);
    try {
      const prepared = await prepareImage(file);
      // A phone that cannot hold the picker's model takes the whole photo (the server cuts it out instead).
      if (!canRunImageModels()) {
        onPending(false);
        setChosen('whole');
        onChange({ prepared, pick: { kind: 'whole' } });
        return;
      }
      setOpen({ prepared, url: URL.createObjectURL(prepared.jpeg) });
    } catch (err) {
      onPending(false);
      if (input.current) input.current.value = '';
      onError(err instanceof UnsupportedImageError ? MESSAGES.unsupportedFormat
        : err instanceof TooLargeImageError ? MESSAGES.photoTooLarge : messageForError(null));
    }
  }

  return (
    <div>
      <label htmlFor={id} className={ui.visuallyHidden}>{label}</label>
      <input
        ref={input} id={id} className={className} type="file" accept="image/*"
        disabled={disabled || open !== null} onChange={(e) => void picked(e)}
      />
      {chosen ? <p className={ui.hint}>{chosen === 'garment' ? 'Garment kept' : 'Whole photo'}</p> : null}
      {open ? (
        <GarmentPicker
          jpeg={open.prepared.jpeg}
          previewUrl={open.url}
          size={{ width: open.prepared.width, height: open.prepared.height }}
          onDone={(r) => {
            const prepared = open.prepared;
            setOpen(null);
            onPending(false);
            if (r.kind === 'cancel') {
              if (input.current) input.current.value = '';
              onChange(null);
              return;
            }
            setChosen(r.kind);
            onChange({ prepared, pick: r });
          }}
        />
      ) : null}
    </div>
  );
}
