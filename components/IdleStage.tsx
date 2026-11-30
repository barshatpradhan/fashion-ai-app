import { ModelFigure } from '@/components/ModelFigure';
import l from '@/components/looks.module.css';

/** Before "Style me": the runway stage with the drawn model standing ready, so the page has its visual. */
export function IdleStage() {
  return (
    <div className={`${l.stage} ${l.idle}`}>
      <div className={l.floor} aria-hidden="true" />
      <div className={l.idleFigure} aria-hidden="true">
        <ModelFigure pieces={[]} showDots={false} />
      </div>
      <p className={l.idleLine}>Your three looks will stand here</p>
    </div>
  );
}
