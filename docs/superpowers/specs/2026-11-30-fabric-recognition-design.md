# Fabric recognition and fabric profiles: design

Status: approach A chosen in conversation on 2026-11-30, pending review of this document.
Extends: `docs/superpowers/specs/2026-11-19-ai-circular-fashion-app-design.md` (the main spec). Builds on the split
knowledge base (`supabase/migrations/0013_kb_split.sql`, `content/kb/README.md`).

## 1. Intent and why

When someone scans a garment, REVIVO tells them what it is made of and what it could become. Today it can only
say one of 20 words, and it mixes two different things in that one word: a **fibre** (cotton, wool, silk) and a
**fabric** (denim, jersey, velvet). A chambray shirt comes back as "cotton"; a gabardine coat as "wool"; a bouclé
jacket as "tweed" or "knit". The fabric note under the garment is one sentence, and there is no fabric history at
all (history exists only for 11 patterns and styles such as tartan).

The owner wants the app to **recognise as many fabrics as possible** and to **give real information about each
one, including its history**. They asked whether an outside database could supply this. Research (2026-11-30):

- **CottonWorks** (Cotton Incorporated) is articles about cotton products, cotton only, copyrighted, and has no
  data feed. Not usable.
- No open database of fabric history exists. **Wikidata** (CC0) lists about 1,400 "textile" items, mixed with
  non-fabrics (airbag, mattress, sleeping bag) and with almost no history: useful only as a checklist of names.
- Fabric photo datasets (TextileNet, Imperial Fabrics, Roboflow sets) are for training image models, cover about
  27 types, some are non-commercial only, and a photo still cannot tell cotton from a polyester blend.

So the app does it itself (approach A, §4): a larger checked list, the care label for the fibre, and a sourced
profile for every fabric.

## 2. Goals, non-goals, anti-goals

### Goals
- **Two-part reading.** A scan names the **fabric** (from about 45 fabrics) and the **fibre** (from about 15
  fibres) separately: "Chambray · Cotton", "Gabardine · Wool", "Jersey · Polyester blend".
- **The care label settles the fibre.** On the result page the user can photograph the care label; the app
  reads the printed composition ("98% cotton, 2% elastane") and uses it as the fibre, marked as read from the
  label. The care-label reader already exists (`readCareLabel`) but nothing calls it.
- **Anything off the list still gets a name.** If the AI recognises a fabric that is not on the list (say
  "bouclé" before it is added), the result shows that name, labelled as the AI's reading, with the notes of the
  closest listed fabric. No history is shown for it.
- **A profile for every listed fabric and fibre**: what it is, how it is made, how to recognise it, care,
  cutting and sewing tips, and (when sourced) a short history.
- **History only from checked sources.** A profile's history is shown only when the row is reviewed and has at
  least two independent sources (the rule history rows already follow). Profiles without sourced history still
  ship, with the history section left out.

### Non-goals
- No runtime lookups to outside sites or databases. Wikidata is used once, offline, as a checklist when choosing
  the names.
- No new image model or training. The existing vision AI (OpenAI in prod, Gemini in dev) does the reading.
- No microscope-level fibre analysis: a photo gives a best guess; the label is the reliable source.
- No change to how recipes are matched beyond the new fabric and fibre names becoming tags (§5.5).

### Anti-goals (a failure even if it works)
- Showing any history the team has not reviewed, or that rests on fewer than two sources.
- Letting the AI write history or facts at scan time.
- A slower scan: the garment reading must stay under about 10 s (today about 3 s on prod).
- Breaking existing scans, corrections, closet tags or recipe matches that use today's 20 words.

## 3. Constraints

- The vision call returns strict JSON (OpenAI structured outputs, `lib/ai/schemas.ts`) checked again by zod
  (`lib/ai/visionSchema.ts`). Enumerated lists are part of the schema.
- Every place that uses `FABRICS` today must move together: the vision prompt and schemas, the care-label
  reader, `/api/correct` (fabric corrections), the result page's fabric choices and edit menu
  (`lib/ui/result.ts`, `components/EditGarment.tsx`), closet tags (`lib/db/closet.ts` `filterTags`), the KB
  import and review (`lib/kb/tables.ts`, `lib/kb/review.ts`), and recipe matching (scan tags include the fabric).
- Knowledge-base rules stay as they are: rows import as drafts; only `kb:review` publishes; history needs two
  independent sources; no shopping, prices or brands; original wording only.
- The free/Premium rules, the daily scan cap (20 a day, `DAILY_SCAN_CAP`) and "guests see nothing until they
  sign up" stay in force.

## 4. Approaches (decided)

| | Approach | Trade-off | Decision |
|---|---|---|---|
| **A** | A bigger checked list (fabric + fibre), the care label for the fibre, sourced profiles; off-list fabrics shown as the AI's reading | Covers the fabrics people actually own, reliably, and keeps every history claim checked. Fabrics beyond the list get a name but no history until added | **Chosen** |
| B | Let the AI name any fabric and write its information at scan time | Covers everything at once, but names do not line up with recipes or notes, the history would be unchecked AI text (breaks the sourced-history rule), and every scan costs more | Rejected |
| C | Train an image model on fabric photo datasets | Datasets cover about 27 types, some are non-commercial only, and a photo still cannot tell the fibre | Rejected |

The owner chose A ("go with A").

## 5. Design

### 5.1 Two lists instead of one

`lib/domain/vocabulary.ts` gets two lists. Today's 20 words are all kept, each in the list it belongs to, so
nothing stored becomes invalid.

- **`FIBRES`** (about 15): cotton, linen, silk, wool, cashmere, alpaca, mohair, hemp, polyester, polyester blend,
  nylon, acrylic, viscose, rayon, lyocell, modal, elastane, leather.
- **`FABRICS`** (about 45): today's fabric words (denim, chiffon, satin, knit, velvet, corduroy, fleece, jersey,
  tweed) plus common fabrics such as chambray, oxford, poplin, twill, gabardine, flannel, canvas, muslin, voile,
  organza, georgette, crepe, taffeta, tulle, lace, mesh, madras, terry, bouclé, cable knit, rib knit,
  French terry, sateen, broadcloth, herringbone, velour, suede, chenille, quilted, ripstop, jacquard, brocade,
  damask, eyelet, crochet, felt, scuba, sherpa.

The final names are the builder's call, picked with the Wikidata list as a checklist and limited to fabrics a
person is likely to own and scan. Two words are both a fibre and a pattern/fabric in everyday speech (wool, silk):
they live in `FIBRES`. A word must appear in exactly one of `FIBRES`, `FABRICS`, `NAMED_STYLES` and the pattern
tags: seersucker stays a Named Style, houndstooth and gingham-like checks stay pattern tags.

Both lists join `GENERIC_TAGS`, so closet tags and recipe tags can use them.

### 5.2 What a scan returns

The vision result keeps `fabric_guess` (same shape: value, confidence, alternatives) for the **fabric**, now chosen
from `FABRICS`, and adds:

- `fibre_guess`: value from `FIBRES`, confidence 0-1, alternatives.
- `fabric_seen_as`: a free-text name, filled only when the AI thinks the fabric is not on the list (for example
  "bouclé" if it were missing). Short, lowercase, no brand.

Old scans have no `fibre_guess`. When an old scan's fabric value (in `fabric_guess.value`, `scans.fabric_final`
or a past `fabric` correction) is a word that is now a fibre (cotton, wool, silk, linen, polyester, …), it is read
as the **fibre** at load time and the fabric is left empty; nothing is rewritten in the database. Old values that
are fabrics (denim, jersey, …) stay the fabric. *(Builder's call, made in review: read-time mapping, no backfill.)*
The vision prompt explains fabric versus fibre in plain words and lists both vocabularies.

### 5.3 The care label

On the result page, under the fabric, a **"Read the care label"** action asks for a photo of the label. The server
reads it (`readCareLabel`, extended to return the composition as a list of `{ fibre, percent }` from `FIBRES`, plus
the printed text) and stores it as a correction with source `label`:

- The main fibre (highest percent) becomes the scan's fibre, shown as "from the care label".
- The full composition is shown under the fabric ("98% cotton, 2% elastane").
- Fibres not on the list are kept as printed text only.

This counts against the same daily cap as scans (20 a day): the cap counts scans plus label reads in the last
day. Accounts only (guests already see no output). The label photo is not stored after reading; the reading is.

Which fibre is "the fibre": the highest-percent fibre **that is on the list**. Fibres not on the list (for example
"60% ramie, 40% cotton") are kept in the printed composition but never become the fibre; there the fibre is cotton,
marked "from the care label". If no fibre on the label is on the list, the scan keeps the AI's fibre guess and
shows the label's composition as printed text. *(My call, made in review.)*

A low-confidence fibre guess does not get its own confirm prompt (the existing fabric confirm prompt stays as
it is). Instead the fibre line shows "Read the care label to be sure" next to it. A label reading is final until
the user changes it with "Not right?". *(My call, made in review.)*

### 5.4 Profiles (knowledge base)

`kb_fabrics` holds a profile for every entry in `FABRICS` **and** `FIBRES`, distinguished by a new `material_kind`
column (`fabric` | `fibre`). Each profile has:

- what it is (one or two sentences), how it is made (weave or knit, or how the fibre is produced), how to
  recognise it, care, cutting tips, sewing tips (most of these columns exist today);
- `history` text and `history_sources` (JSON, same shape as `kb_history.sources`), both optional.

The `fabric` column (unique) holds the fabric or fibre name.

Rules:

- Import accepts a profile with or without history.
- `kb:review` refuses a profile whose history is filled in but has fewer than two sources from different sites,
  using the same check history rows use today (two different hostnames, ignoring "www."). *(My call.)*
- The app shows the history section only for reviewed rows that have it.

Content: the builder writes the profiles in original plain language (the same standard as the existing KB
content). History is written only where at least two independent sources were opened and checked. Every
new or changed row is a draft; the team reviews.

### 5.4a Storage (one migration) *(my call, made in review; the first draft wrongly said two columns)*

- `kb_fabrics`: add `material_kind` (`fabric` | `fibre`, default `fabric`), `made` (how it is made),
  `recognise` (how to recognise it), `history`, `history_sources` (jsonb). The CSV gains the matching columns.
- `scans`: add `fibre_final`, `fibre_source` (`vision` | `label` | `user`) and `label_composition` (jsonb: the
  label's `{ fibre, percent }` list and printed text).
- `corrections.field`: allow `fibre` as well, so "Not right?" can correct the fibre with the same audit trail.
- `ai_outputs.kind`: allow `care_label`, so the label reading is stored like every other AI result (provider,
  model) and can be counted for the daily cap.

Nothing is backfilled; old rows stay valid (§5.2).

### 5.5 Matching and tags

- **Scan tags** include the fabric and the fibre (today they include the one fabric word), so recipe and fabric
  note ranking can use both.
- **Existing recipes** tagged with today's words keep working, because those words still exist in one of the
  two lists.
- **Fabric notes** on the result page are the profiles: the fabric's profile first, then the fibre's.

### 5.6 What the user sees

On the result page:

```
DENIM JACKET
Denim · Cotton                          (fibre: from the care label ✓)
98% cotton, 2% elastane
[ Read the care label ]   [ Not right? ]

About denim
A sturdy twill woven with a dyed warp and a white weft …
How to recognise it · Care · Sewing tips
History (only when reviewed and sourced)  ·  Sources
```

An off-list fabric reads "Bouclé (AI reading) · Wool", followed by the notes of the closest listed fabric, with no
history. The user's fabric/fibre corrections ("Not right?") offer both lists.

## 6. Left to the builder

- The final fabric and fibre names (within §5.1's guidance), and which profiles get history first. Start with the
  most common fabrics people own: denim, jersey, chambray, corduroy, tweed, flannel, gabardine, canvas.
- How "closest listed fabric" is chosen for an off-list reading (the AI's first listed alternative is fine).
- Exact copy, and the layout of the profile section within the existing result page style.
- Tests: follow the repo's test-first pattern (schema and vocabulary, care-label parsing, correction validation,
  KB import and review rules for profile history, the result page's fibre line and history visibility, and that
  old scans without a fibre still render).

## 7. Out of scope (later)

- Reading the label automatically from the garment photo itself.
- Fabric-specific recipe content (new recipes per fabric).
- Any fabric search or browse page.
