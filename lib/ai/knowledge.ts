/**
 * AI fallback for knowledge the knowledge base does not have yet (owner, 2026-12-01). When a garment type, fabric or
 * fibre has no reviewed entry, an AI with web search writes a short profile and history. Its sources are the pages the
 * search actually cited (url_citation annotations), never links the model typed itself, and the history is kept only
 * when those span two different sites, the same bar as reviewed history. Each word is written once and stored
 * (kb_ai_notes), which is also the queue for a person to review it into content/kb. The app labels it "AI-written,
 * not yet verified".
 */
import type OpenAI from 'openai';
import { FABRICS, FIBRES, GARMENT_TYPES } from '@/lib/domain/vocabulary';
import { sourceSites } from '@/lib/kb/tables';

export type KnowledgeKind = 'garment' | 'fabric' | 'fibre';
export type KnowledgeSubject = { kind: KnowledgeKind; word: string };
export type KnowledgeNote = KnowledgeSubject & {
  summary: string; made: string; recognise: string; care: string; history: string;
  sources: { citation: string; url: string }[];
  model: string;
};
export type KnowledgeStore = {
  get(s: KnowledgeSubject): Promise<KnowledgeNote | null>;
  put(note: KnowledgeNote): Promise<void>;
};

/** Web search can take a while; the route allows 60 s. */
export const KNOWLEDGE_TIMEOUT_MS = 45_000;

const WORDS: Record<KnowledgeKind, readonly string[]> = { garment: GARMENT_TYPES, fabric: FABRICS, fibre: FIBRES };

/** Only vocabulary words: the word goes into a prompt, so nothing a visitor types ever does. */
export function isKnowledgeSubject(kind: string, word: string): kind is KnowledgeKind {
  return kind in WORDS && WORDS[kind as KnowledgeKind].includes(word);
}

const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['summary', 'made', 'recognise', 'care', 'history'],
  properties: {
    summary: { type: 'string' }, made: { type: 'string' }, recognise: { type: 'string' }, care: { type: 'string' },
    history: { type: 'string' },
  },
};

function prompt({ kind, word }: KnowledgeSubject): string {
  const what = kind === 'garment' ? `the garment type "${word}"` : kind === 'fabric' ? `the fabric "${word}" (how cloth is woven, knitted or finished)` : `the fibre "${word}" (what cloth is made of)`;
  return [
    `Search the web, then write about ${what} for a clothing upcycling app. Plain, friendly English for beginners.`,
    'Return JSON with:',
    '- summary: one short sentence (under 20 words) on what it is.',
    kind === 'garment' ? '- made: how it is usually constructed, one short sentence (under 20 words).' : '- made: how it is made, one short sentence (under 20 words).',
    '- recognise: how to recognise it by eye and hand, one short sentence (under 20 words).',
    kind === 'garment' ? '- care: empty string.' : '- care: how to wash and look after it, one short sentence (under 20 words).',
    '- history: at most two short sentences of history, ONLY facts stated by reputable sources you found (museums, encyclopedias, ' +
      'fashion history). Cite them. If you cannot find two independent reputable sources, return an empty string.',
    'Keep every field short: this is a quick note on a phone, not an explanation. No shopping advice, brands to buy, or prices.',
  ].join('\n');
}

type Annotation = { type?: string; url?: string; title?: string };
type Answer = { status?: string; output_text?: string; output?: { content?: { annotations?: Annotation[] }[] }[] };

/** The pages the search cited: http(s) only, each once. */
function citedSources(res: Answer): { citation: string; url: string }[] {
  const seen = new Set<string>();
  const out: { citation: string; url: string }[] = [];
  for (const o of res.output ?? []) {
    for (const c of o.content ?? []) {
      for (const a of c.annotations ?? []) {
        if (a.type !== 'url_citation' || !a.url) continue;
        let url: URL;
        try { url = new URL(a.url); } catch { continue; }
        if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
        url.searchParams.delete('utm_source'); // OpenAI tags cited links; the page is the same without it
        const href = url.toString();
        if (seen.has(href)) continue;
        seen.add(href);
        out.push({ citation: (a.title ?? url.hostname).trim() || url.hostname, url: href });
      }
    }
  }
  return out;
}

/** Plain text: the model pastes markdown citations ("([site](url))") into answers; sources are listed separately. */
const str = (v: unknown) => (typeof v !== 'string' ? '' : v
  .replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, '') // " ([site](url))"
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // "[text](url)" -> "text"
  .replace(/\s+([.,;:])/g, '$1')
  .replace(/\s{2,}/g, ' ')
  .trim());

/** The stored note for this word, or a new one from the AI (stored for next time); null when it cannot be written. */
export async function getKnowledge(
  subject: KnowledgeSubject,
  deps: { client: () => Pick<OpenAI, 'responses'>; model: string; store: KnowledgeStore; timeoutMs?: number },
): Promise<KnowledgeNote | null> {
  const cached = await deps.store.get(subject);
  // Notes stored before the brevity rule come back short too.
  if (cached) return shorten(cached);
  let res: Answer;
  try {
    res = (await deps.client().responses.create({
      model: deps.model,
      reasoning: { effort: 'low' },
      tools: [{ type: 'web_search' }],
      input: prompt(subject),
      text: { format: { type: 'json_schema', name: 'knowledge', schema: SCHEMA, strict: true } },
    } as unknown as Parameters<OpenAI['responses']['create']>[0], { timeout: deps.timeoutMs ?? KNOWLEDGE_TIMEOUT_MS })) as Answer;
  } catch (err) {
    console.warn(`knowledge: AI call failed for ${subject.kind} "${subject.word}"`, err);
    return null;
  }
  if (res.status && res.status !== 'completed') return null;
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(res.output_text ?? '');
  } catch {
    return null;
  }
  const sources = citedSources(res);
  const history = sources.length >= 2 && sourceSites(sources.map((s) => ({ ...s, accessed: '' }))) >= 2 ? str(json.history) : '';
  const note: KnowledgeNote = {
    ...subject, summary: str(json.summary), made: str(json.made), recognise: str(json.recognise), care: str(json.care),
    history, sources, model: deps.model,
  };
  Object.assign(note, shorten(note));
  if (!note.summary) return null;
  await deps.store.put(note);
  return note;
}

/** Most words a note's sentence keeps (owner, 2026-12-01: "short, not a long explanation"). */
export const BRIEF_WORDS = 20;

/** The first `sentences` sentences, each cut to BRIEF_WORDS words at a word boundary (marked with "…"). */
function brief(text: string, sentences: number): string {
  const parts = (text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? []).map((s) => s.trim()).filter(Boolean);
  return parts.slice(0, sentences).map((s) => {
    const words = s.split(/\s+/);
    return words.length <= BRIEF_WORDS ? s : `${words.slice(0, BRIEF_WORDS).join(' ').replace(/[,;:.!?]+$/, '')}…`;
  }).join(' ');
}

/** One short sentence per field and at most two for history, whatever the AI (or an older stored note) wrote. */
function shorten(n: KnowledgeNote): KnowledgeNote {
  return { ...n, summary: brief(n.summary, 1), made: brief(n.made, 1), recognise: brief(n.recognise, 1), care: brief(n.care, 1),
    history: brief(n.history, 2) };
}
