'use client';
import { useEffect, useState } from 'react';
import { humanize, safeUrl } from '@/lib/ui/result';
import { LoadingMark } from '@/components/LoadingMark';
import ui from './ui.module.css';
import s from './result.module.css';

export type KnowledgeAsk = { kind: 'garment' | 'fabric' | 'fibre'; word: string; historyOnly: boolean };
type Note = {
  kind: KnowledgeAsk['kind']; word: string; summary: string; made: string; recognise: string; care: string; history: string;
  sources: { citation: string; url: string }[];
};
type State = { loading: boolean; notes: { ask: KnowledgeAsk; note: Note }[] };

/**
 * What the knowledge base does not have yet, written by an AI from web sources (/api/knowledge, lib/ai/knowledge.ts)
 * and always labelled as not yet verified, apart from the reviewed history above it. `historyOnly`: the knowledge
 * base already describes the subject, so only the AI's history is shown.
 */
export function AiKnowledge({ subjects }: { subjects: KnowledgeAsk[] }) {
  const key = subjects.map((a) => `${a.kind}:${a.word}:${a.historyOnly}`).join('|');
  const [state, setState] = useState<State>({ loading: subjects.length > 0, notes: [] });

  useEffect(() => {
    if (!subjects.length) return;
    let live = true;
    setState({ loading: true, notes: [] });
    void Promise.all(subjects.map(async (ask) => {
      try {
        const res = await fetch(`/api/knowledge?kind=${encodeURIComponent(ask.kind)}&word=${encodeURIComponent(ask.word)}`);
        if (!res.ok) return null;
        const { note } = (await res.json()) as { note?: Note };
        return note ? { ask, note } : null;
      } catch {
        return null;
      }
    })).then((found) => {
      if (live) setState({ loading: false, notes: found.filter((x): x is { ask: KnowledgeAsk; note: Note } => x !== null) });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the subjects
  }, [key]);

  const shown = state.notes.filter(({ ask, note }) => (ask.historyOnly ? note.history : note.summary));
  if (state.loading && subjects.length) {
    return <div className={s.aiKnowledge}><LoadingMark label="Looking this up" size={32} /></div>;
  }
  if (!shown.length) return null;
  return (
    <div className={s.aiKnowledge}>
      <p className={ui.note}>AI-written from web sources, not yet verified. Check the sources before relying on it.</p>
      {shown.map(({ ask, note }) => {
        const sources = note.sources.flatMap((src) => { const url = safeUrl(src.url); return url ? [{ ...src, url }] : []; });
        const rows: [string, string][] = ask.historyOnly
          ? [['History', note.history]]
          : [['How it is made', note.made], ['How to recognise it', note.recognise], ['Care', note.care], ['History', note.history]];
        return (
          <article key={`${ask.kind}:${ask.word}`} className={s.profile}>
            <h3 className={ui.cardTitle}>About {humanize(note.word).toLowerCase()}</h3>
            {ask.historyOnly ? null : <p className={ui.cardBody}>{note.summary}</p>}
            <dl className={s.profileList}>
              {rows.filter(([, text]) => text).map(([label, text]) => (
                <div key={label}><dt>{label}</dt><dd>{text}</dd></div>
              ))}
            </dl>
            {sources.length ? (
              <ul className={ui.sources} aria-label="Sources">
                {sources.map((src) => (
                  <li key={src.url}>Source: <a href={src.url} target="_blank" rel="noopener noreferrer">{src.citation}</a></li>
                ))}
              </ul>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
