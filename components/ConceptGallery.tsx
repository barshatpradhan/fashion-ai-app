import Link from 'next/link';
import { groupConcepts, type ConceptCard } from '@/lib/ui/concepts';
import { Badge } from './Badge';
import s from './concepts.module.css';

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * The closet's "AI concepts": every garment picture the AI made for this user, as square cards in three
 * sections (Tops, Bottoms, Accessories). Each card carries the Concept badge and opens the guide it came from.
 */
export function ConceptGallery({ concepts }: { concepts: ConceptCard[] }) {
  return (
    <div className={s.gallery}>
      {groupConcepts(concepts).map((g) => (
        <section key={g.key} className={s.section} aria-labelledby={`concepts-${g.key}`}>
          <h2 id={`concepts-${g.key}`} className={s.heading}>
            {g.title}
            <span className={s.count} aria-label={`, ${g.cards.length}`}>{g.cards.length}</span>
          </h2>
          {g.cards.length ? (
            <ul className={s.grid}>
              {g.cards.map((c) => (
                <li key={c.id} className={s.item}>
                  {c.guideHref ? (
                    <Link href={c.guideHref} className={s.card}><CardBody card={c} /></Link>
                  ) : (
                    <div className={s.card}><CardBody card={c} /></div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.empty}>{g.empty}</p>
          )}
        </section>
      ))}
    </div>
  );
}

function CardBody({ card }: { card: ConceptCard }) {
  return (
    <>
      <span className={s.frame}>
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed Storage URL */}
        <img src={card.imageUrl} alt={`AI concept: ${card.title}`} loading="lazy" decoding="async" />
        <Badge variant="concept" className={s.badge} />
      </span>
      <span className={s.title}>{card.title}</span>
      <span className={s.date}>{DATE.format(new Date(card.createdAt))}</span>
    </>
  );
}
