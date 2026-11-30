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
