'use client';

import ui from '@/components/ui.module.css';
import l from '@/components/looks.module.css';
import { OCCASIONS } from '@/lib/domain/outfits';

type Occasion = (typeof OCCASIONS)[number];

const LABEL: Record<Occasion, string> = {
  everyday: 'Everyday',
  work: 'Work',
  weekend: 'Weekend',
  evening: 'Evening',
  event: 'Event',
};

type Props = {
  /** '' means any occasion. */
  value: Occasion | '';
  onChange: (value: Occasion | '') => void;
  disabled?: boolean;
};

/** The occasion for "Style me" as one row of pills: one tap each, Any first. */
export function OccasionPicker({ value, onChange, disabled }: Props) {
  const options: { value: Occasion | ''; label: string }[] = [
    { value: '', label: 'Any' },
    ...OCCASIONS.map((o) => ({ value: o, label: LABEL[o] })),
  ];
  return (
    <div className={`${ui.choices} ${l.occasions}`} role="group" aria-label="Occasion">
      {options.map((o) => (
        <button
          key={o.value || 'any'}
          type="button"
          className={ui.choice}
          aria-pressed={value === o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
