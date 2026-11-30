# AI models: which model does what, and why

One setting in `.env` chooses who answers every AI job:

| `AI_PROFILE` | Provider | Key it needs |
|---|---|---|
| `prod` (default) | OpenAI, for every job | `OPENAI_API_KEY` |
| `dev` | Gemini, for every job | `GEMINI_API_KEY` |

The models are set in `lib/ai/models.ts`. Any single model can be overridden on its own `.env` line: `OPENAI_VISION_MODEL`, `OPENAI_LABEL_MODEL`, `OPENAI_GUIDE_MODEL`, `OPENAI_STYLIST_MODEL`, `OPENAI_IMAGE_EDIT_MODEL`, `OPENAI_IMAGE_TEXT_MODEL`, `OPENAI_REASONING_EFFORT` (all text jobs), `GEMINI_VISION_MODEL`, `GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL` and `IMAGE_QUALITY`. `IMAGE_PROVIDER` is retired and the app ignores it.

Every AI result is stored in `ai_outputs` with the provider and model that made it.

## Chosen for prod (measured 2026-11-29)

| Job | Model | Effort | Median latency | Cost per call | Why |
|---|---|---|---|---|---|
| Garment reading (`analyzeImage`) | `gpt-6-luna` | none | 2.6 s | ~$0.0003 | It passed every check on 4 garments × 3 runs, the same as models costing 10× more. |
| Care label (`readCareLabel`) | `gpt-6-luna` | none | 1.3–1.8 s | ~$0.0002 | It read every printed line exactly, every time, for the lowest cost. |
| Guide (`writeGuide`) | `gpt-5.4-mini` | medium | 2.4 s | ~$0.003 | It is the only cheap model that followed the KB recipe in every run. `gpt-6-luna` ignored the recipe. |
| Style me (`styleLooks`) | `gpt-6-luna` | none | 1.7 s | ~$0.0001 | It used only closet ids and put the upcycled piece in every Look, every time. |
| Concept from photo (edit) | `gpt-image-2.6-flare` | n/a | 6.5 s | ~$0.05 | It kept fabric, colour, print and lettering as well as `gpt-image-1.5`, in half the time and at about half the cost. |
| Concept from text | `gpt-image-2.6-flare` | n/a | 5.8 s | ~$0.044 | It is the fastest, it fits the render limit (`gpt-image-2` took 91 s), and it invented the least lettering. |

**Rough cost per action (prod):** scan ~$0.0003, guide ~$0.003, Style me ~$0.0001 and Concept ~$0.05. A full scan → guide → Concept → Style me costs about **$0.055**, and the Concept image is about 95% of that. Costs come from the token usage OpenAI reported, multiplied by the prices on [OpenAI's pricing page](https://developers.openai.com/api/docs/pricing) (read 2026-11-29).

**Time limits.** Every chosen model fits the existing limits with room to spare, so the limits are unchanged:

| Kind of call | Limit | Slowest measured |
|---|---|---|
| Text (`AI_TIMEOUT_MS`) | 30 s | 6.6 s (one guide) |
| Image (`RENDER_TIMEOUT_MS`) | 50 s | 8.2 s |

## How it was measured

- **Scripts:** `npm run ai:compare` (the comparison) and `npm run ai:smoke` (a pass/fail run of every job). Both go through the same provider code the app runs: strict JSON schemas, the photo sent as base64 data, and our zod checks on every answer.
- **Inputs:** the photos in `tests/fixtures/ai/` (git-ignored, no people) are a raw denim jacket with a printed leather patch, a plain white tee, a Breton-stripe top on a mannequin, a light-blue cowl-neck dress and a printed care label. Each garment has an expected reading in `scripts/aiFixtures.ts`.
- **Recipes:** guide and Concept inputs use hand-checked readings, so every candidate gets the same input. Recipes are the ones the app's own matcher picks from `content/kb/entries.csv`.
- **Checks:**
  - **Reading:** garment type, category, fabric, colour with hex, pattern, parts, and Named Style (Breton stripe).
  - **Label:** fabric = cotton, plus 5 printed lines read exactly.
  - **Guide:** covers the recipe's steps, uses at least 40% of the recipe's own words, lists tools when the recipe has some, has no links, shopping or brands, uses only history refs from the KB, and invents no history.
  - **Style me:** 3 Looks, only closet ids, and every Look passes `validateLooks` (including the upcycled rule).
- **Images:** checked by eye on contact sheets, comparing the original with each model's output.
- **Latency:** the median of 3 or more runs per input. Text jobs ran 3 times per input. Image jobs ran 3 times on the striped top and once on the jacket.

### Garment reading: 4 garments × 3 runs, 33 checks per run

| Candidate | Median | Max | Checks | Cost/call |
|---|---|---|---|---|
| **gpt-6-luna @ none** | **2.6 s** | 3.7 s | 99/99 | **$0.0003** |
| gpt-6-luna @ low | 3.2 s | 4.7 s | 99/99 | $0.0004 |
| gpt-5.4-mini @ low | 2.5 s | 4.1 s | 99/99 | $0.0029 |
| gpt-6.1-terra @ low | 4.5 s | 6.1 s | 99/99 | $0.0033 |

- **The detail was close across models.** Every model named the denim jacket's parts, its contrast topstitching and dark-indigo hex colours.
- **`gpt-6.1-terra` noticed one more thing,** the small red tab.
- **Breton stripe recognition:** in a separate 10-run test, all three settings found it 10/10. In total `gpt-6-luna @ none` found it in 22 of 23 runs; the one miss was during a smoke run. The user can still confirm a style on the result screen.

### Care label: 3 runs, 6 checks per run

| Candidate | Median | Checks | Cost/call |
|---|---|---|---|
| **gpt-6-luna @ none** | 1.8 s | 18/18 | **$0.0002** |
| gpt-6-luna @ low | 1.3 s | 18/18 | $0.0002 |
| gpt-5.4-nano @ low | 1.8 s | 18/18 | $0.0004 |

The two `gpt-6-luna` settings are within run-to-run noise of each other. I kept effort `none`, the lowest that keeps quality.

### Guide: 2 garments × 3 runs, recipe-fidelity checks

| Candidate | Median | Checks | Cost/call | Notes |
|---|---|---|---|---|
| gpt-6-luna @ low | 2.7 s | 37/39 | $0.0002 | On the no-sew knotted-hem recipe, it wrote 2 lines about the stripes instead of the recipe's steps. |
| gpt-6-luna @ medium | 3.2 s | 35/39 | $0.0002 | It made the same failure, and added a line about the stripe's history. |
| gpt-5.4-mini @ low | 2.2 s | 38/39 | $0.0016 | It followed the recipe. Its one flag is a plain-language rewording of the denim recipe, and it softened "1.5 cm" to "a little extra". |
| **gpt-5.4-mini @ medium** | **2.4 s** | **39/39** | $0.0027 | It also passed 33/33 in an earlier run. |
| gpt-6.1-terra @ low | 3.1 s | 38/39 | $0.0012 | It wrote too few steps once. |
| gpt-6.1-sol @ low | 4.9 s | 39/39 | $0.0026 | It was the slowest. |

### Style me: 3 runs (work occasion, 6-piece closet with 1 upcycled piece)

| Candidate | Median | Checks | Cost/call |
|---|---|---|---|
| **gpt-6-luna @ none** | 1.7 s | 9/9 | **$0.0001** |
| gpt-6-luna @ low | 1.9 s | 9/9 | $0.0001 |
| gpt-5.4-nano @ low | 1.6 s | 6/9 | $0.0003 |

`gpt-5.4-nano` failed because it left the upcycled piece out of 2 of 3 Looks in every run. The strict schema only allows closet ids (an `enum`), and `validateLooks` still rejects anything else.

### Concept from photo (edit): striped top × 3 runs, denim jacket × 1 run

| Candidate | Median | Max | Cost/call | Quality by eye |
|---|---|---|---|---|
| gpt-image-1.5 (previous choice) | 14.6 s | 15.8 s | $0.093 | It kept the stripes, colours, denim and leather patch, and left a faint box behind printed lettering. |
| **gpt-image-2.6-flare** | **6.5 s** | 8.0 s | $0.050 | It kept the stripes, colours, denim, patch and red tab. The lettering stayed clean. |
| gpt-image-2.5-flare | 10.6 s | 12.8 s | $0.020 | It kept the stripes, colours and denim. Lettering was not tested. |

- **Lettering test:** two extra inputs with printed text, a "SUNDAY" top and an "AUTHENTIC DENIM GOODS" patch. Both `gpt-image-1.5` (15.7 s and 16.4 s) and `gpt-image-2.6-flare` (7.5 s and 8.2 s) kept the text exactly.
- **Why 2.6-flare:** same fidelity, about 2.3× faster on stage, and about half the cost.
- **Cheaper option:** `gpt-image-2.5-flare` costs less but is slower, and its lettering wasn't tested. Use it with `OPENAI_IMAGE_EDIT_MODEL` if cost matters more than speed.
- **`input_fidelity` is no longer sent:** `gpt-image-2` and later reject the parameter, so it only goes to `gpt-image-1` and 1.5.
- **Seen in all three models:** the matched recipe was the knotted-hem recipe written for button shirts, so every model added buttons to the boat-neck top. The prompt follows the recipe as written.

### Concept from text: same inputs, no photo

| Candidate | Median | Cost/call | Quality by eye |
|---|---|---|---|
| gpt-image-1-mini | 10.1 s | $0.009 | It invented large lettering ("SUNDAY") and a made-up patch word. |
| gpt-image-1.5 | 9.5 s | $0.046 | It invented large lettering ("PACIFIC DREAM CALIFORNIA", "AUTHENTIC DENIM GOODS"). |
| **gpt-image-2.6-flare** | **5.8 s** | $0.044 | It added one small invented word ("BONJOUR") on the striped top. The jacket was faithful. |

**Open issue:** every model drew from text adds some lettering that the prompt forbids. This path only runs when a scan's photos were deleted. A stricter "no lettering" line in `lib/ai/conceptPrompt.ts` would be the fix. It isn't changed here, because it is a prompt change, not a model choice.

## dev (Gemini)

| Job | Model | Smoke-run latency |
|---|---|---|
| Garment reading, care label | `gemini-3.5-flash-lite` | 2.0 s, 1.4 s |
| Guide, Style me | `gemini-3.5-flash-lite` | 0.6 s, 1.0 s |
| Concept (edit and text) | `gemini-2.5-flash-image` | not run: see below |

- **Concept images on dev don't work with the current Gemini key.** Its project is on the free tier, and Google gives that tier **0** image-generation quota ("limit: 0") for every Gemini image model. `gemini-2.5-flash-image`, `gemini-3.1-flash-image` and `gemini-3.1-flash-lite-image` all return 429 at once.
- **What the app shows:** "busy, try again".
- **The fix:** turn on billing for that Google project. The code path is covered by unit tests but has not run live.
- **Cost:** not measured for Gemini.

### Thinking settings

`thinkingBudget: 0` is sent only to models that accept it. `flash-lite` rejects it.

## Errors

| What happens | What the app does |
|---|---|
| Rate limit, or the provider is overloaded (429, or 500–504) | Shows "busy, try again" |
| The SDK times out | Treats it as a timeout, like `withGuard` |
| Invalid JSON, a refusal, a cut-off answer, or an answer that fails our zod check | Treats it as bad output |
| The edit endpoint rejects the photo (400) | Draws the Concept from text once instead |

Demo-cache keys start with the provider (`openai:` / `gemini:`), so dev and prod answers never mix.

**After switching profile, run `npm run prescan` again.** Cache entries made before this change have no prefix, so they aren't found.
