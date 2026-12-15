# -*- coding: utf-8 -*-
"""Rebuild Flipside Display from Noto Serif Display (SIL OFL 1.1).

The previous Flipside Display was an original procedural display face whose
glyphs were assembled from offset ovals, bevel cuts and per-point jitter.
Its outlines are structurally asymmetric (the lowercase e/c/s apertures are
diagonal, the S is top-heavy), so it reads as slanted even with no transform.
This script replaces it with a subset of Noto Serif Display, keeping only the
Latin/figures/punctuation the UI actually uses, and regenerates the three
weights the stylesheet asks for.

Usage:
    python scripts/font/build_display_ofl.py [source_dir] [output_dir]
"""
from __future__ import annotations

import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.abspath(os.path.join(HERE, "..", ".."))
DEFAULT_SRC = os.path.join(PROJECT, "..", "_workspace", "scratch", "fontsrc")
DEFAULT_OUT = os.path.join(PROJECT, "src", "renderer", "assets", "fonts")

# Medium -> Label (500), SemiBold -> Regular (600), ExtraBold -> Heavy (800)
WEIGHTS = [
    ("Medium", "Label", 500),
    ("SemiBold", "Regular", 600),
    ("ExtraBold", "Heavy", 800),
]

# Latin + figures + punctuation used by the display layer. CJK falls back to
# Flipside Text SC through the font stack, so no CJK glyphs are needed here.
EXTRA = (
    "".join(chr(c) for c in range(0x20, 0x7F))
    + "".join(chr(c) for c in range(0xA0, 0x100))
    + "".join(
        "‘’“”„…–—‑‒−·•°±×÷→←↑↓↔‰′″€£¥©®™§¶†‡"
        + "、。，．；：？！（）【】《》「」『』〈〉〔〕"
    )
)


def rename(font: TTFont, style: str, weight: int) -> None:
    family = "Flipside Display"
    psname = f"FlipsideDisplay-{style}"
    name = font["name"]
    name.setName(family, 1, 3, 1, 0x409)
    name.setName(style, 2, 3, 1, 0x409)
    name.setName(f"{family} {style} 1.000; 2026; DMGM", 3, 3, 1, 0x409)
    name.setName(f"{family} {style}", 4, 3, 1, 0x409)
    name.setName("Version 1.000", 5, 3, 1, 0x409)
    name.setName(psname, 6, 3, 1, 0x409)
    name.setName("DMGAME / Google", 8, 3, 1, 0x409)
    name.setName("Google", 9, 3, 1, 0x409)
    name.setName("https://openfontlicense.org", 11, 3, 1, 0x409)
    name.setName(
        "SIL Open Font License 1.1. This file is a modified subset of Noto Serif "
        "Display (Copyright 2022 The Noto Project Authors, https://notofonts.github.io), "
        "renamed Flipside Display for the Flipside project. The subset remains under "
        "OFL-1.1; see OFL-NotoSerifDisplay.txt for the full license text.",
        13,
        3,
        1,
        0x409,
    )
    name.setName("https://openfontlicense.org", 14, 3, 1, 0x409)
    name.setName(family, 16, 3, 1, 0x409)
    name.setName(style, 17, 3, 1, 0x409)
    font["OS/2"].usWeightClass = weight
    font["OS/2"].fsSelection = (font["OS/2"].fsSelection & ~0x21) | 0x40
    font["head"].macStyle &= ~0x1
    font["post"].formatType = 3.0


def build(src_dir: str, out_dir: str) -> None:
    for src_weight, style, weight in WEIGHTS:
        src = os.path.join(src_dir, f"NotoSerifDisplay-{src_weight}.ttf")
        font = TTFont(src)
        cmap = font.getBestCmap()
        text = "".join(ch for ch in EXTRA if ord(ch) in cmap)
        opts = subset.Options()
        opts.hinting = True
        opts.glyph_names = False
        opts.layout_features = ["kern", "liga", "onum", "pnum", "tnum"]
        opts.name_IDs = ["*"]
        opts.name_legacy = True
        opts.name_languages = ["*"]
        opts.notdef_outline = True
        opts.recalc_bounds = True
        subsetter = subset.Subsetter(options=opts)
        subsetter.populate(text=text)
        subsetter.subset(font)
        rename(font, style, weight)
        base = os.path.join(out_dir, f"FlipsideDisplay-{style}")
        font.flavor = None
        font.save(base + ".ttf")
        font.flavor = "woff2"
        font.save(base + ".woff2")
        print(
            style,
            "weight", weight,
            "glyphs", font["maxp"].numGlyphs,
            "ttf", os.path.getsize(base + ".ttf"),
            "woff2", os.path.getsize(base + ".woff2"),
        )


if __name__ == "__main__":
    src = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_SRC
    out = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_OUT
    build(src, out)
