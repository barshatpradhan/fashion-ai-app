'use client';
import ui from './ui.module.css';

/** What an accessory is (owner, 2026-12-01): it places it on the figure and names it for the server cut-out. */
export const ACCESSORY_KINDS = [
  { value: 'shoes', label: 'Shoes' }, { value: 'bag', label: 'Bag' }, { value: 'scarf', label: 'Scarf' },
  { value: 'hat', label: 'Hat' }, { value: 'belt', label: 'Belt' }, { value: 'earrings', label: 'Earrings' },
  { value: 'necklace', label: 'Necklace' }, { value: 'bracelet', label: 'Bracelet' }, { value: 'watch', label: 'Watch' },
  { value: 'sunglasses', label: 'Sunglasses' }, { value: '', label: 'Other' },
] as const;

/** The chosen kind first, then the typed tags without it; "Other" (empty) adds nothing. */
export function withKindTag(kind: string, tags: string[]): string[] {
  return kind ? [kind, ...tags.filter((t) => t.trim().toLowerCase() !== kind)] : tags;
}

/** `value` is null until a kind is chosen ("Other" is the empty string). */
export function AccessoryKindPicker({ value, onChange, disabled = false }: {
  value: string | null; onChange: (kind: string) => void; disabled?: boolean;
}) {
  return (
    <div className={ui.choices} role="group" aria-label="What is it?">
      {ACCESSORY_KINDS.map((k) => (
        <button key={k.label} type="button" className={ui.choice} aria-pressed={value === k.value} disabled={disabled}
          onClick={() => onChange(k.value)}>
          {k.label}
        </button>
      ))}
    </div>
  );
}
