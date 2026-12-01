'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { VisionResult } from '@/lib/ai/visionSchema';
import type { KbEntry } from '@/lib/domain/types';
import { isLockedRecipe, type PublicMatch } from '@/lib/domain/redact';
import { messageForError } from '@/lib/ui/messages';
import {
  fabricChoices, featureLabels, firstSentence, humanize, safeUrl, splitRecipes, verifiedHistory,
  legacyMaterial, materialLine, compositionText, materialNotes, profileHistory, garmentHistoryTitle, FIBRE_SURE_THRESHOLD,
} from '@/lib/ui/result';
import type { Material } from '@/lib/domain/material';
import { CareLabelButton } from './CareLabelButton';
import { MaterialProfile } from './MaterialProfile';
import { AiKnowledge, type KnowledgeAsk } from './AiKnowledge';
import { FABRICS, FIBRES, GARMENT_TYPES } from '@/lib/domain/vocabulary';
import { HeroGarment } from './HeroGarment';
import { Swatches } from './Swatches';
import { FabricConfirm } from './FabricConfirm';
import { StyleQuestion } from './StyleQuestion';
import { UpgradeButton } from './UpgradeButton';
import { LockedRecipeCard } from './LockedRecipeCard';
import { AddToCloset } from './AddToCloset';
import { EditGarment, type EditField } from './EditGarment';
import ui from './ui.module.css';
import s from './result.module.css';

export type AnalyzeResponse = {
  scanId: string;
  vision: VisionResult;
  /** Server-redacted: Recipes the user cannot open arrive as LockedRecipe (no body or steps). */
  match: PublicMatch;
  needsFabricConfirm: boolean;
  /** Effective fabric (latest correction, else the vision guess). Older responses may omit it. */
  fabric?: string;
  /** Fabric and fibre as the server worked them out. Responses from before 2026-11-30 omit it. */
  material?: Material;
  /** The scan's cut-out: the server's garment cut-out (SAM 3) when it made one. Older responses omit it. */
  cutoutPath?: string;
};

/** The uploaded images behind this result: re-POSTing them to /api/analyze is a free hash-cache hit. */
export type ScanSource = { imagePath: string; cutoutPath: string; imageHash: string };

type Props = { result: AnalyzeResponse; heroSrc: string; isCutout: boolean; source?: ScanSource };

type CorrectBody = { scanId: string; field: 'fabric' | 'fibre' | 'garment_type' | 'named_style'; value: string; accept?: boolean };

async function postCorrect(body: CorrectBody): Promise<{ match: PublicMatch; needsFabricConfirm: boolean; material?: Material }> {
  const res = await fetch('/api/correct', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; match?: PublicMatch; needsFabricConfirm?: boolean; material?: Material };
  if (!res.ok || !json.match) throw new Error(json.error ?? 'server_error');
  return { match: json.match, needsFabricConfirm: json.needsFabricConfirm === true, material: json.material };
}

export function ResultView({ result, heroSrc, isCutout, source }: Props) {
  const { scanId, vision } = result;
  const [match, setMatch] = useState(result.match);
  const [needsConfirm, setNeedsConfirm] = useState(result.needsFabricConfirm);
  const [material, setMaterial] = useState<Material>(result.material ?? legacyMaterial(result.fabric ?? vision.fabric_guess.value));
  const [garmentType, setGarmentType] = useState(vision.garment_type);
  const [busy, setBusy] = useState(false);
  const [fabricError, setFabricError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [styleError, setStyleError] = useState<{ style: string; message: string } | null>(null);

  /** After an upgrade: re-read this same scan (hash-cache hit, no AI call or cap) so the result stays on screen. */
  async function refreshAfterUpgrade() {
    if (!source) return window.location.reload();
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(source),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<AnalyzeResponse>;
      if (!res.ok || !json.match) throw new Error('refresh failed');
      setMatch(json.match);
      if (typeof json.needsFabricConfirm === 'boolean') setNeedsConfirm(json.needsFabricConfirm);
    } catch (err) {
      console.error('result refresh after upgrade failed', err);
      window.location.reload();
    }
  }

  async function editGarment(field: EditField, value: string): Promise<boolean> {
    setBusy(true);
    setEditError(null);
    try {
      const r = await postCorrect({ scanId, field, value });
      setMatch(r.match);
      setNeedsConfirm(r.needsFabricConfirm);
      if (r.material) setMaterial(r.material);
      else if (field === 'fabric') setMaterial((m) => ({ ...m, fabric: value, seenAs: null }));
      if (field === 'garment_type') setGarmentType(value);
      return true;
    } catch (err) {
      setEditError(messageForError((err as Error).message));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function confirmFabric(value: string) {
    setBusy(true);
    setFabricError(null);
    try {
      const r = await postCorrect({ scanId, field: 'fabric', value });
      setMatch(r.match);
      setNeedsConfirm(r.needsFabricConfirm);
      setMaterial((m) => r.material ?? { ...m, fabric: value, seenAs: null });
    } catch (err) {
      setFabricError(messageForError((err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  async function answerStyle(style: string, accept: boolean) {
    setBusy(true);
    setStyleError(null);
    try {
      const r = await postCorrect({ scanId, field: 'named_style', value: style, accept });
      setMatch(r.match);
      setNeedsConfirm(r.needsFabricConfirm);
    } catch (err) {
      setStyleError({ style, message: messageForError((err as Error).message) });
    } finally {
      setBusy(false);
    }
  }

  const history = verifiedHistory(match.history);
  // The garment type's own sourced history, and whether a fabric or fibre profile below shows one: either fills the
  // History section, so a plain piece with no Named Style no longer reads "no verified history" (owner, 2026-12-01).
  const garmentHistory = match.garmentNote ? profileHistory(match.garmentNote) : null;
  const { free, others } = splitRecipes(match.recipes, match.freeRecipeId);
  const profiles = materialNotes(match.fabricNotes, material);
  // What the knowledge base lacks, asked of the AI fallback (owner, 2026-12-01): the whole profile when there is no
  // reviewed entry, only the history when the entry has none. Vocabulary words only.
  const asks: KnowledgeAsk[] = [];
  // The main type, as matching reads it: "puffer jacket" is a jacket.
  const fullType = garmentType.trim().toLowerCase().replace(/[\s_]+/g, '-');
  const typeWord = (GARMENT_TYPES as readonly string[]).includes(fullType) ? fullType : fullType.split('-').pop() ?? '';
  if ((GARMENT_TYPES as readonly string[]).includes(typeWord) && !garmentHistory) {
    asks.push({ kind: 'garment', word: typeWord, historyOnly: Boolean(match.garmentNote) });
  }
  for (const [kind, word, profile, list] of [
    ['fabric', material.seenAs ? null : material.fabric, profiles.fabric, FABRICS],
    ['fibre', material.fibre, profiles.fibre, FIBRES],
  ] as const) {
    const w = word?.trim().toLowerCase();
    if (!w || !(list as readonly string[]).includes(w)) continue;
    if (!profile) asks.push({ kind, word: w, historyOnly: false });
    else if (!profileHistory(profile)) asks.push({ kind, word: w, historyOnly: true });
  }
  const materialHistory = Boolean(
    (profiles.fabric && material.fabric && !material.seenAs && profileHistory(profiles.fabric)) ||
    (profiles.fibre && material.fibre && profileHistory(profiles.fibre)),
  );
  const garmentName = humanize(garmentType);
  const fibreConfidence = vision.fibre_guess?.confidence ?? vision.fabric_guess.confidence;
  // Not after a label read: the label was the check, even when it named no fibre on the list.
  const fibreUnsure = material.fibreSource === 'vision' && fibreConfidence < FIBRE_SURE_THRESHOLD && !material.composition?.length;

  return (
    <div>
      <div className={ui.cols}>
      <div className={ui.colSide}>
        <HeroGarment
          src={heroSrc}
          alt={`Your ${garmentType}`}
          fabric={material.fabric ?? material.fibre ?? ''}
          features={featureLabels(vision, 6, garmentType)}
          isCutout={isCutout}
        />
      </div>

      <div className={ui.colWide}>
      <div className={s.heading}>
        <div>
          <p className={ui.eyebrow} data-testid="material-line">{materialLine(material)}</p>
          {material.fibreSource === 'label' || material.composition?.length || fibreUnsure ? (
            <p className={s.materialNote}>
              {material.fibreSource === 'label' ? <span>from the care label</span> : null}
              {material.composition?.length ? <span>{compositionText(material.composition)}</span> : null}
              {fibreUnsure ? <span>Read the care label to be sure</span> : null}
            </p>
          ) : null}
          <h1 className={s.garmentName}>{garmentName}</h1>
        </div>
        <Swatches colors={vision.colors} />
      </div>

      <AddToCloset scanId={scanId} />

      <CareLabelButton
        scanId={scanId}
        disabled={busy}
        onRead={(r) => { setMaterial(r.material); setMatch(r.match); }}
      />

      <EditGarment
        fabric={material.fabric ?? ''}
        fibre={material.fibre}
        garmentType={garmentType}
        busy={busy}
        error={editError}
        onSave={editGarment}
      />

      {needsConfirm ? (
        <FabricConfirm
          choices={fabricChoices(vision.fabric_guess.value, vision.fabric_guess.alternatives)}
          busy={busy}
          error={fabricError}
          onConfirm={confirmFabric}
        />
      ) : null}

      {match.styleQuestions.map((q) => (
        <StyleQuestion
          key={q.style}
          style={q.style}
          busy={busy}
          error={styleError?.style === q.style ? styleError.message : null}
          onAnswer={answerStyle}
        />
      ))}

      <section aria-labelledby="history-title">
        <h2 id="history-title" className={ui.sectionTitle}>History</h2>
        {history.length || garmentHistory ? (
          <div className={ui.grid}>
            {history.map((h) => <HistoryCard key={h.id} entry={h} />)}
            {garmentHistory && match.garmentNote ? (
              <HistoryCard entry={{ title: garmentHistoryTitle(match.garmentNote), body: garmentHistory.text, sources: garmentHistory.sources }} />
            ) : null}
          </div>
        ) : materialHistory ? null : (
          <p className={ui.empty}>No verified history for this piece yet.</p>
        )}
        {match.garmentNote?.construction ? (
          <p className={s.fabricNote}>
            <strong>About this garment.</strong>{' '}
            {match.garmentNote.parts?.length ? `Its main parts: ${match.garmentNote.parts.join(', ')}. ` : ''}
            {firstSentence(match.garmentNote.construction)}
          </p>
        ) : null}
        {profiles.fabric && material.fabric ? <MaterialProfile entry={profiles.fabric} name={material.fabric} hideHistory={!!material.seenAs} /> : null}
        {profiles.fibre && material.fibre ? <MaterialProfile entry={profiles.fibre} name={material.fibre} /> : null}
        <AiKnowledge subjects={asks} />
      </section>
      </div>
      </div>

      {match.recipes.length ? (
        <section className={ui.section} aria-labelledby="recipes-title">
          <h2 id="recipes-title" className={ui.sectionTitle}>Give it a second life</h2>
          <div className={ui.grid4}>
            {free && !isLockedRecipe(free) ? <RecipeCard entry={free} scanId={scanId} free /> : null}
            {others.map((r) =>
              isLockedRecipe(r) ? (
                <LockedRecipeCard key={r.id} title={r.title} difficulty={r.difficulty} teaser={r.teaser} />
              ) : (
                <RecipeCard key={r.id} entry={r} scanId={scanId} />
              ),
            )}
          </div>
          {others.some(isLockedRecipe) ? (
            <p className={s.upgradeRow}><UpgradeButton label="Unlock every Recipe · $7.99/month" onUpgraded={() => void refreshAfterUpgrade()} /></p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

/** A history card: a Named Style row, or a garment type's own history (title, text and the sources it shows). */
function HistoryCard({ entry }: { entry: { title: string; body: string; sources?: { citation: string; url: string }[] } }) {
  const sources = (entry.sources ?? []).flatMap((src) => {
    const url = safeUrl(src.url);
    return url ? [{ ...src, url }] : [];
  });
  return (
    <article className={ui.card}>
      <h3 className={ui.cardTitle}>{entry.title}</h3>
      <p className={ui.cardBody}>{entry.body}</p>
      <ul className={ui.sources} aria-label="Sources">
        {sources.map((src) => (
          <li key={src.url}>
            Source:{' '}
            <a href={src.url} target="_blank" rel="noopener noreferrer">{src.citation}</a>
          </li>
        ))}
      </ul>
    </article>
  );
}

function RecipeCard({ entry, scanId, free = false }: { entry: KbEntry; scanId: string; free?: boolean }) {
  return (
    <article className={free ? s.cardFree : ui.card}>
      {entry.difficulty ? <span className={ui.chip}>{humanize(entry.difficulty)}</span> : null}
      <h3 className={ui.cardTitle}>{entry.title}</h3>
      <p className={ui.cardBody}>{entry.body}</p>
      {entry.tools?.length ? <p className={ui.cardBody}>Tools: {entry.tools.join(', ')}</p> : null}
      <Link className={s.cardLink} href={`/guide/${encodeURIComponent(scanId)}/${encodeURIComponent(entry.id)}`}>
        {free ? 'Open the free guide' : 'Open guide'} →
      </Link>
    </article>
  );
}
