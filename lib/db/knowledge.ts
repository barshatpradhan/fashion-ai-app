import 'server-only';
import { adminClient } from '@/lib/db/admin';
import type { KnowledgeNote, KnowledgeStore } from '@/lib/ai/knowledge';

type Row = { subject_kind: KnowledgeNote['kind']; subject: string; note: Record<string, string>; sources: KnowledgeNote['sources']; model: string };

/** kb_ai_notes (0017): one AI-written note per garment type, fabric or fibre, written once and reused. */
export const supabaseKnowledgeStore: KnowledgeStore = {
  async get({ kind, word }) {
    const { data, error } = await adminClient().from('kb_ai_notes').select('subject_kind, subject, note, sources, model')
      .eq('subject_kind', kind).eq('subject', word).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    const r = data as Row;
    const s = (k: string) => (typeof r.note[k] === 'string' ? r.note[k] : '');
    return { kind: r.subject_kind, word: r.subject, summary: s('summary'), made: s('made'), recognise: s('recognise'), care: s('care'),
      history: s('history'), sources: r.sources ?? [], model: r.model };
  },
  async put(n) {
    // Two scans at once may both write the same word: the first one stays.
    const { error } = await adminClient().from('kb_ai_notes').upsert({
      subject_kind: n.kind, subject: n.word, model: n.model, sources: n.sources,
      note: { summary: n.summary, made: n.made, recognise: n.recognise, care: n.care, history: n.history },
    }, { onConflict: 'subject_kind,subject', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  },
};
