'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { browserClient, ensureSession } from '@/lib/db/browser';
import { prepareImage, removeBackground, preloadBackgroundRemoval, UnsupportedImageError, TooLargeImageError, type PreparedImage } from '@/lib/image/prepare';
import { uploadPicked } from '@/lib/image/garmentUpload';
import { preloadSam } from '@/lib/image/samModel';
import { canRunImageModels } from '@/lib/image/deviceSupport';
import { GarmentPicker, type PickResult } from '@/components/GarmentPicker';
import { cropToContent } from '@/lib/image/crop';
import { MESSAGES, messageForError, isExpectedOutcome } from '@/lib/ui/messages';
import { ResultView, type AnalyzeResponse, type ScanSource } from '@/components/ResultView';
import { ScanCapture } from '@/components/ScanCapture';
import { loadRecentScans, removeRecentScan, supabaseRecentScans, type RecentScan } from '@/lib/ui/recentScans';
import { postCloset } from '@/lib/ui/closetClient';
import { savePendingScan, takePendingScan } from '@/lib/ui/pendingScan';
import ui from '@/components/ui.module.css';
import s from '@/components/result.module.css';
import sc from '@/components/scan.module.css';

const BUCKET = 'garments';

/** The server's garment cut-out (SAM 3) when the analyze response carries a new one, as a signed URL; else null. */
async function serverCutout(result: AnalyzeResponse, source: ScanSource): Promise<{ heroSrc: string; source: ScanSource } | null> {
  if (!result.cutoutPath || result.cutoutPath === source.cutoutPath) return null;
  const signed = await browserClient().storage.from(BUCKET).createSignedUrl(result.cutoutPath, 60 * 60);
  if (signed.error || !signed.data) return null;
  return { heroSrc: signed.data.signedUrl, source: { ...source, cutoutPath: result.cutoutPath } };
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'working'; step: string }
  | { kind: 'picking'; prepared: PreparedImage; url: string }
  | { kind: 'done'; result: AnalyzeResponse; heroSrc: string; isCutout: boolean; source: ScanSource }
  | { kind: 'locked'; heroSrc: string; isCutout: boolean };

/** A guest's upload: the photo is stored, but /api/analyze runs nothing until they have an account. */
type Locked = { locked: true };

class ApiError extends Error {}

export default function ScanPage() {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentScan[]>([]);
  const objectUrl = useRef<string | null>(null);
  const previewUrl = useRef<string | null>(null);

  const refreshRecent = useCallback(async () => {
    try {
      await ensureSession();
      setRecent(await loadRecentScans(supabaseRecentScans(browserClient()), 5));
    } catch {
      setRecent([]);
    }
  }, []);

  // Anonymous start: guests may upload a photo, but it is analysed only once they have an account.
  // Back here after signing up, the photo they uploaded as a guest is scanned by itself (it is already theirs).
  useEffect(() => {
    (async () => {
      await ensureSession();
      const { data } = await browserClient().auth.getUser();
      if (!data.user || data.user.is_anonymous) return;
      const source = takePendingScan();
      if (!source) return;
      const signed = await browserClient().storage.from(BUCKET).createSignedUrl(source.cutoutPath, 60 * 60);
      if (signed.error || !signed.data) return;
      setPhase({ kind: 'working', step: 'Reading the garment' });
      const result = await analyze(source);
      if ('locked' in result) return setPhase({ kind: 'idle' });
      setPhase({ kind: 'done', result, heroSrc: signed.data.signedUrl, isCutout: source.cutoutPath !== source.imagePath, source });
    })().catch((err) => {
      // A photo from another session (for example, logged in to a different account) is simply not scanned.
      console.warn('opening the guest scan failed', err);
      setPhase({ kind: 'idle' });
    });
  }, []);

  // Fetch the background-removal model while the user picks a photo (skipped when the browser asks to save data).
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (!conn?.saveData) void preloadBackgroundRemoval().then(() => preloadSam());
  }, []);

  useEffect(() => {
    if (phase.kind === 'idle') void refreshRecent();
  }, [phase.kind, refreshRecent]);

  useEffect(() => () => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
  }, []);

  function showPreview(blob: Blob | null) {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = blob ? URL.createObjectURL(blob) : null;
    setPreview(previewUrl.current);
  }

  function fail(err: unknown) {
    const expected =
      err instanceof UnsupportedImageError || err instanceof TooLargeImageError ||
      (err instanceof ApiError && isExpectedOutcome(err.message));
    (expected ? console.warn : console.error)('scan failed', err);
    setError(
      err instanceof UnsupportedImageError
        ? MESSAGES.unsupportedFormat
        : err instanceof TooLargeImageError
          ? MESSAGES.photoTooLarge
          : messageForError(err instanceof ApiError ? err.message : null),
    );
    showPreview(null);
    setPhase({ kind: 'idle' });
  }

  async function analyze(source: ScanSource): Promise<AnalyzeResponse | Locked> {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(source),
    });
    const json = (await res.json().catch(() => ({}))) as Partial<AnalyzeResponse> & { error?: string; accountRequired?: boolean };
    if (res.status === 403 && json.error === 'account_required') return { locked: true };
    if (!res.ok || !json.scanId || !json.vision || !json.match) throw new ApiError(json.error ?? 'server_error');
    return json as AnalyzeResponse;
  }

  /** A recent scan answers from the server's hash cache: no AI call and no daily-cap spend. */
  async function onOpenRecent(r: RecentScan) {
    setError(null);
    showPreview(null);
    setPreview(r.thumb);
    try {
      setPhase({ kind: 'working', step: 'Opening your scan' });
      const result = await analyze(r.source);
      if ('locked' in result) {
        savePendingScan(r.source);
        setPhase({ kind: 'locked', heroSrc: r.thumb, isCutout: r.isCutout });
        return;
      }
      setPhase({ kind: 'done', result, heroSrc: r.thumb, isCutout: r.isCutout, source: r.source });
      setPreview(null);
      window.scrollTo({ top: 0 });
    } catch (err) {
      fail(err);
    }
  }

  function setHero(blob: Blob): string {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = URL.createObjectURL(blob);
    return objectUrl.current;
  }

  async function onFile(file: File) {
    setError(null);
    try {
      setPhase({ kind: 'working', step: 'Preparing your photo' });
      const prepared = await prepareImage(file);
      // A phone that cannot hold the picker's model scans the whole photo (the server cuts it out instead).
      if (!canRunImageModels()) return void (await onPicked(prepared, { kind: 'whole' }));
      showPreview(null);
      setPhase({ kind: 'picking', prepared, url: URL.createObjectURL(prepared.jpeg) });
    } catch (err) {
      fail(err);
    }
  }

  /** After "Keep just the garment?": upload the kept garment only, or the whole photo as before, then read it. */
  async function onPicked(prepared: PreparedImage, pick: PickResult) {
    if (pick.kind === 'cancel') return setPhase({ kind: 'idle' });
    // Leave the picker at once: nothing on it can be pressed again while the garment uploads.
    setPhase({ kind: 'working', step: 'Uploading' });
    try {
      const userId = await ensureSession();
      showPreview(pick.kind === 'garment' ? pick.cutout : prepared.jpeg);
      const storage = browserClient().storage.from(BUCKET);
      const up = await uploadPicked(userId, prepared, pick, {
        upload: async (path, blob, contentType) => !(await storage.upload(path, blob, { contentType, upsert: false })).error,
      }, {
        onStep: (step) => setPhase({ kind: 'working', step: step === 'Lifting it from the background' ? 'Lifting the garment from the background' : step }),
        lift: async (jpeg) => { const raw = await removeBackground(jpeg); return raw ? cropToContent(raw) : null; }, // trimmed to the garment
      }).catch(() => { throw new ApiError('image_not_found'); });

      setPhase({ kind: 'working', step: 'Reading the garment' });
      const source = { imagePath: up.imagePath, cutoutPath: up.cutoutPath, imageHash: up.imageHash };
      const result = await analyze(source);

      const heroSrc = setHero(up.hero);
      if ('locked' in result) {
        savePendingScan(source);
        setPhase({ kind: 'locked', heroSrc, isCutout: up.isCutout });
      } else {
        // The server cut the garment out by name (a worn photo loses the person): show that instead.
        const own = await serverCutout(result, source);
        setPhase(own
          ? { kind: 'done', result, heroSrc: own.heroSrc, isCutout: true, source: own.source }
          : { kind: 'done', result, heroSrc, isCutout: up.isCutout, source });
      }
      showPreview(null);
      window.scrollTo({ top: 0 });
    } catch (err) {
      fail(err);
    }
  }

  const working = phase.kind === 'working';

  return (
    <main className={ui.page}>
      {phase.kind === 'locked' ? (
        <section className={ui.cols} aria-labelledby="locked-title">
          <div className={ui.colSide}>
            <div className={ui.head}>
              <p className={ui.eyebrow}>Photo saved</p>
              <h1 id="locked-title" className={ui.title}>Create an account to scan it</h1>
              <p className={ui.lede}>
                Sign up free and we read this garment straight away: what it is, its fabric and story, and what
                it could become. Your photo is saved and is scanned as soon as you sign up.
              </p>
            </div>
            <p>
              <Link className={ui.button} href="/signup?next=/scan">Create a free account</Link>
            </p>
            <p className={ui.hint}>
              Already have an account? <Link href="/login?next=/scan">Log in</Link>, then upload the photo again.
            </p>
          </div>
          <div className={ui.colWide}>
            <div className={ui.panel}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a local blob or signed URL */}
              <img
                src={phase.heroSrc}
                alt="Your garment"
                style={{ display: 'block', width: '100%', maxHeight: '60vh', objectFit: 'contain' }}
              />
            </div>
            <div className={s.again}>
              <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => { setPhase({ kind: 'idle' }); window.scrollTo({ top: 0 }); }}>
                Scan another garment
              </button>
            </div>
          </div>
        </section>
      ) : phase.kind === 'done' ? (
        <>
          <ResultView
            key={phase.result.scanId}
            result={phase.result}
            heroSrc={phase.heroSrc}
            isCutout={phase.isCutout}
            source={phase.source}
          />
          <div className={s.again}>
            <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => { setPhase({ kind: 'idle' }); window.scrollTo({ top: 0 }); }}>
              Scan another garment
            </button>
          </div>
        </>
      ) : (
        <section className={ui.cols} aria-labelledby="scan-title">
          <div className={`${ui.colSide} ${sc.intro}`}>
            <div className={ui.head}>
              <h1 id="scan-title" className={ui.title}>Scan a garment</h1>
              <p className={ui.lede}>
                Take a photo or upload one. We read its fabric and its story, then show what it could become.
              </p>
            </div>
          </div>
          <div className={ui.colWide}>
            {phase.kind === 'picking' ? (
              <GarmentPicker
                jpeg={phase.prepared.jpeg}
                previewUrl={phase.url}
                size={{ width: phase.prepared.width, height: phase.prepared.height }}
                onDone={(r) => { URL.revokeObjectURL(phase.url); void onPicked(phase.prepared, r); }}
              />
            ) : (
            <ScanCapture
              working={working}
              step={phase.kind === 'working' ? phase.step : null}
              preview={preview}
              recent={recent}
              onFile={onFile}
              onOpenRecent={onOpenRecent}
              onRemoveRecent={async (r) => {
                const result = await removeRecentScan(r.id, postCloset);
                if (result === 'ok') await refreshRecent();
                return result;
              }}
            />
            )}
          </div>
        </section>
      )}

      {error ? (
        <p className={ui.error} role="alert">
          {error}
        </p>
      ) : null}
    </main>
  );
}
