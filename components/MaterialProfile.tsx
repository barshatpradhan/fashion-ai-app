import { useId } from 'react';
import { profileHistory } from '@/lib/ui/result';
import type { KbEntry } from '@/lib/domain/types';
import ui from './ui.module.css';
import s from './result.module.css';

/**
 * A reviewed fabric or fibre profile. History appears only with two sources from different sites, and never for
 * the closest listed fabric of an off-list reading (`hideHistory`: it is not this garment's history); sections
 * the profile does not have are left out.
 */
export function MaterialProfile({ entry, name, hideHistory = false }: { entry: KbEntry; name: string; hideHistory?: boolean }) {
  const id = useId();
  const history = hideHistory ? null : profileHistory(entry);
  const sections: [string, string | undefined][] = [
    ['How it is made', entry.made],
    ['How to recognise it', entry.recognise],
    ['Care', entry.care],
    ['Sewing tips', entry.sewingTips],
    ['Cutting tips', entry.cuttingTips],
  ];
  return (
    <article className={s.profile} aria-labelledby={id}>
      <h3 id={id} className={ui.cardTitle}>About {name}</h3>
      {entry.body ? <p className={ui.cardBody}>{entry.body}</p> : null}
      <dl className={s.profileList}>
        {sections.filter(([, text]) => text).map(([label, text]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{text}</dd>
          </div>
        ))}
        {history ? (
          <div>
            <dt>History</dt>
            <dd>
              {history.text}
              <ul className={ui.sources} aria-label="Sources">
                {history.sources.map((src) => (
                  <li key={src.url}>
                    Source: <a href={src.url} target="_blank" rel="noopener noreferrer">{src.citation}</a>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ) : null}
      </dl>
    </article>
  );
}
