# On-device models: licence checks

## segformer_b2_clothes (clothing segmentation) — NOT usable commercially

Checked 2026-11-30 for the worn-photo feature
(`docs/superpowers/specs/2026-11-30-worn-photo-garment-design.md`, licence gate).

| What | Where | Finding |
|---|---|---|
| Model card | https://huggingface.co/mattmdjaga/segformer_b2_clothes | Licence tag "other"; links to the NVIDIA SegFormer licence as the model's licence |
| Linked licence | https://github.com/NVlabs/SegFormer/blob/master/LICENSE | NVIDIA Source Code License, §3.3: may be used "non-commercially", defined as "for research or evaluation purposes only" |
| ONNX conversion | https://huggingface.co/Xenova/segformer_b2_clothes | No licence of its own; a conversion of the weights above, so the same terms apply |
| Training data | https://huggingface.co/datasets/mattmdjaga/human_parsing_dataset | "Licensing Information: [More Information Needed]"; a copy of the ATR dataset |
| ATR source | https://github.com/lemondan/HumanParsing-Dataset | No licence; only a request to cite the papers |

Verdict: REVIVO charges for Premium, so it is commercial; this model may not be shipped. The feature is on
hold until the owner picks another route (see the conversation of 2026-11-30).

For reference, the model's labels (`config.json` `id2label`): 0 Background, 1 Hat, 2 Hair, 3 Sunglasses,
4 Upper-clothes, 5 Skirt, 6 Pants, 7 Dress, 8 Belt, 9 Left-shoe, 10 Right-shoe, 11 Face, 12 Left-leg, 13 Right-leg,
14 Left-arm, 15 Right-arm, 16 Bag, 17 Scarf.

## Segment Anything, ViT-B (tap the garment) — chosen

Checked 2026-11-30.

| What | Where | Finding |
|---|---|---|
| Model (Meta) | https://github.com/facebookresearch/segment-anything | README: "The model is licensed under the Apache 2.0 license." Code: Apache-2.0 |
| Hugging Face weights | https://huggingface.co/facebook/sam-vit-base | `license: apache-2.0` |
| ONNX for the browser | https://huggingface.co/Xenova/sam-vit-base | `license: apache-2.0`; conversion of Meta's weights |
| Training data (SA-1B) | https://ai.meta.com/datasets/segment-anything/ | "Research purposes only"; governs the dataset. The released model is Apache 2.0 from Meta itself |

Not used: SlimSAM (`Xenova/slimsam-77-uniform`) and MobileSAM. Tagged Apache-2.0, but their weights were trained by
third parties on the research-only SA-1B dataset.

Download size (Hugging Face, commit e9ff25bc), fetched once and cached: on WebGPU the fp16 files (180.2 + 8.6 MB,
about 190 MB); on wasm the quantized files (101.1 + 4.9 MB, about 106 MB). The full-precision files (376 MB) are not
used. The ONNX Runtime wasm files also load once from cdn.jsdelivr.net (transformers.js default).

Libraries: transformers.js (Apache-2.0), onnxruntime-web (MIT).

Measured 2026-12-01 (desktop Chrome, Intel integrated GPU): first run ~47 s (shader compile, done as a warm-up while
getting ready), then 11-21 s per photo on fp16/WebGPU; the quantized files on WebGPU took over 90 s.
