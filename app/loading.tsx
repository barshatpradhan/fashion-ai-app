import { LoadingMark } from '@/components/LoadingMark';
import s from '@/components/loading.module.css';

/** Shown by Next.js while a page is loading: the revolving logo circle, after a short delay. */
export default function Loading() {
  return (
    <main className={s.screen}>
      <LoadingMark />
    </main>
  );
}
