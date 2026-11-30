# Knowledge-base content

This is the team's curated content. Every history claim in the app comes from here, and the app only ever shows rows a team member has marked `reviewed`.

It is split into four files, one per database table (`supabase/migrations/0013_kb_split.sql`):

| File | Table | One row per |
| --- | --- | --- |
| `recipes.csv` | `kb_recipes` | redesign recipe |
| `history.csv` | `kb_history` | Named Style (exactly one each) |
| `fabrics.csv` | `kb_fabrics` | fabric in `FABRICS` or fibre in `FIBRES` (exactly one each) |
| `garments.csv` | `kb_garments` | garment type in the vocabulary (exactly one each) |

All four share `kb_items` (id, slug, kind, title, tags, review status), so an `id` must be unique across all four files.

## Editing

1. Edit a file in a spreadsheet or text editor.
2. Run `npm run kb:import`. It reads all four files and validates every row first. If any row in any file is invalid, it writes nothing.
3. Re-importing matches rows by `id`, with these outcomes:
   - **New row:** inserted as `draft`.
   - **Changed row:** updated and reset to `draft` (reviewer cleared), so it needs review again.
   - **Unchanged row:** left alone, so reviewed rows stay reviewed.
   - **Recipe where only `result` changed:** keeps its review.
4. The import prints inserted / updated / unchanged counts for each table.

A row's position in its file is kept as `kb_items.position`. When two recipes match a scan equally well, the earlier one wins.

Rows titled `[DEV] ...` are development placeholders, not real content. Do not review them.

Lists inside a cell are `|`-separated. Tags are lowercase and must come from `lib/domain/vocabulary.ts`.

## recipes.csv

`id,title,body,tags,difficulty,time_estimate,tools,steps,result,garment_types,skills`

| Column | Format |
| --- | --- |
| `id` | Stable slug: lowercase words joined by hyphens. |
| `title`, `body` | Plain text. No shopping, prices or brands. |
| `tags` | Vocabulary tags. Matching ranks recipes by how many tags they share with the scan. |
| `difficulty` | `beginner`, `intermediate` or `advanced`. Required. The free recipe is the best-matching beginner one. |
| `time_estimate` | Plain text, e.g. `45 minutes`, `2-3 hours`. |
| `tools` | List. Leave empty for no-sew recipes that need nothing. |
| `steps` | List. Required. Each step should be one action a beginner can follow. |
| `result` | One or two sentences on the finished **shape only**; colour and print come from the user's photo. Briefs the Concept image and is never shown as a claim. Max 400 characters. |
| `garment_types` | List of vocabulary garment types the recipe applies to. |
| `skills` | List, plain words (e.g. `hemming`). |

## history.csv

`id,title,named_style,era,body,sources`

| Column | Format |
| --- | --- |
| `named_style` | One of `NAMED_STYLES`. Exactly one row per style. The row is tagged with it automatically. |
| `era` | Plain text, e.g. `1760s to 1843`. |
| `body` | Only claims the sources support. Original wording; quote nothing beyond a few words. |
| `sources` | JSON array of `{"citation","url","accessed"}`. In CSV, double every `"` inside the field. |

**Sources:**
- **To import a draft:** at least one valid source.
- **To publish (`kb:review`):** at least two independent sources, meaning two different sites (a museum, an encyclopedia or reputable fashion history), each with an `http(s)` url and an accessed date.

## fabrics.csv

`id,title,fabric,material_kind,tags,body,made,recognise,care,sewing_tips,cutting_tips,history,history_sources`

One profile per fabric (`FABRICS`: how cloth is made, such as denim or jersey) **and** per fibre (`FIBRES`: what it
is made of, such as cotton or wool). The result page shows the fabric's profile and the fibre's.

| Column | Meaning |
|---|---|
| `fabric` | The fabric or fibre word, exactly as in the vocabulary. One row per word, and it must be the first tag. |
| `material_kind` | `fabric` or `fibre`. Blank means "the list the word is in". |
| `body` | What it is, in one or two plain sentences. |
| `made` | How it is made: the weave or knit, or how the fibre is produced. |
| `recognise` | How to recognise it by eye and hand. |
| `care`, `sewing_tips`, `cutting_tips` | Practical notes. |
| `history` | Optional short history, original wording. Leave blank rather than guess. |
| `history_sources` | Required when `history` is filled in: a JSON list like `sources` in history.csv. |

- The other tags (usually garment types) help match the note to a scan.
- **To publish (`kb:review`):** a profile with history needs at least two independent sources (two different sites).
  A profile without history publishes without sources; the history section is simply not shown.

## garments.csv

`id,title,garment_type,tags,body,parts,construction,recognise,remakes_well,common_fabrics`

| Column | Format |
| --- | --- |
| `garment_type` | One of the vocabulary's garment types, with exactly one row per type, and the first tag. |
| `parts` | List, required (e.g. `collar|yoke|cuffs`). |
| `construction` | Required: how the garment is built. |
| `recognise` | Plain text. |
| `remakes_well` | Plain text. |
| `common_fabrics` | List of `FABRICS` or `FIBRES` values. |

Where garment knowledge is used:
- **The result page** shows a short "About this garment" note (parts and construction) for the scanned type.
- **The guide writer** may use the parts and construction notes alongside the recipe, and still adds no facts beyond the entries.

## Commands

```
npm run kb:import                                  # validate all four files, then upsert (drafts only)
npm run kb:import -- --out payload.json            # validate and write the payload to a file; no database
npm run kb:review -- <id> "<reviewer name>"        # mark one row reviewed (any kind)
```

`kb:import` and `kb:review` need the Supabase service credentials in the environment.

Before marking a row reviewed, `kb:review` re-checks the stored row and refuses:
- an unknown id;
- tags outside the vocabulary;
- a history row without its Named Style, or without two valid, independent sources;
- a recipe without steps or a difficulty;
- a fabric or garment row whose fabric or type is not in the vocabulary.

Open each source link yourself and check it supports the claim before you review a row.

## Rule: unverifiable sources

A history entry whose source cannot be verified is dropped, not softened. Do not hedge the wording or keep it with a weaker claim; delete the row.
