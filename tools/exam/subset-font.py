"""Subsets Noto Serif KR (SIL OFL 1.1) for the exam paper of ch-copilot-exam.

  python tools/exam/subset-font.py --src <NotoSerifKR[wght].ttf> [--out assets/fonts/noto-serif-kr]

Needs fontTools + brotli (pip install fonttools brotli). Writes one static woff2 per weight (400, 700) with
  - the 2,350 Hangul syllables of KS X 1001 (everyday Korean) and every other character that the exam files use
    (labs/ch-copilot-exam/exam/questions.json, api/src/game-keys/ch-copilot-exam.json, assets/player/exam-*.js|css),
  - ASCII, Latin-1, general punctuation, circled numbers/letters, compatibility jamo, CJK brackets.
Every output file stays far below 1 MB (the repository forbids tracked files above 1,000,000 bytes).
"""
import argparse
import os
import re

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEIGHTS = (400, 700)


def ksx1001_hangul():
    out = []
    for hi in range(0xB0, 0xC9):
        for lo in range(0xA1, 0xFF):
            try:
                ch = bytes([hi, lo]).decode("cp949")
            except UnicodeDecodeError:
                continue
            out.append(ch)
    return out


def used_chars():
    files = [
        os.path.join(ROOT, "labs", "ch-copilot-exam", "exam", "questions.json"),
        os.path.join(ROOT, "api", "src", "game-keys", "ch-copilot-exam.json"),
    ]
    player = os.path.join(ROOT, "assets", "player")
    if os.path.isdir(player):
        files += [os.path.join(player, f) for f in os.listdir(player) if re.match(r"exam.*\.(js|css)$", f)]
    chars = set()
    for f in files:
        if os.path.exists(f):
            with open(f, encoding="utf-8") as fh:
                chars.update(fh.read())
    return chars


def wanted():
    chars = set(ksx1001_hangul())
    chars.update(chr(c) for c in range(0x20, 0x7F))
    chars.update(chr(c) for c in range(0xA0, 0x100))
    chars.update(chr(c) for c in range(0x2010, 0x2040))
    chars.update(chr(c) for c in range(0x2460, 0x2474))  # circled 1-20
    chars.update(chr(c) for c in range(0x24D0, 0x24EA))  # circled a-z
    chars.update(chr(c) for c in range(0x3260, 0x3280))  # circled Hangul
    chars.update(chr(c) for c in range(0x3131, 0x318F))  # compatibility jamo
    chars.update(chr(c) for c in range(0x3000, 0x3040))  # CJK punctuation
    chars.update("～〜…※○●◎■□▲△▼▽◆◇★☆→←↑↓↔·ㆍ×÷±√°℃㎡㎏㎝㎜㎖")
    chars.update(used_chars())
    for c in "\n\r\t":
        chars.discard(c)
    return "".join(sorted(chars))


def sans_wanted():
    """Noto Sans KR Bold is used only for the page numbers, the round badge and a few headings of the paper: ASCII + whatever the exam player's own files say."""
    chars = set(chr(c) for c in range(0x20, 0x7F))
    chars.update(chr(c) for c in range(0x2010, 0x2040))
    chars.update("■□○●※～·×")
    player = os.path.join(ROOT, "assets", "player")
    for f in os.listdir(player) if os.path.isdir(player) else []:
        if re.match(r"exam.*\.(js|css)$", f):
            with open(os.path.join(player, f), encoding="utf-8") as fh:
                chars.update(fh.read())
    for c in "\n\r\t":
        chars.discard(c)
    return "".join(sorted(chars))


def make(src, dest, text, weight):
    font = TTFont(src)
    static = instancer.instantiateVariableFont(font, {"wght": weight}, inplace=False)
    opts = subset.Options()
    opts.flavor = "woff2"
    # no layout features: the original paper is set without kerning, ligatures or localized forms, and a feature of the font that changes the width of the
    # space (Chrome applies the Korean `locl`/`calt` forms) would break the lines in other places than the paper does
    opts.layout_features = []
    opts.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    opts.notdef_outline = True
    opts.hinting = False
    sub = subset.Subsetter(opts)
    sub.populate(text=text)
    sub.subset(static)
    static.flavor = "woff2"
    static.save(dest)
    print(dest, os.path.getsize(dest))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, help="NotoSerifKR[wght].ttf")
    ap.add_argument("--sans-src", help="NotoSansKR[wght].ttf (page numbers and headings of the paper)")
    ap.add_argument("--out", default=os.path.join(ROOT, "assets", "fonts", "noto-serif-kr"))
    ap.add_argument("--sans-out", default=os.path.join(ROOT, "assets", "fonts", "noto-sans-kr"))
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    text = wanted()
    print(f"{len(text)} characters (serif)")
    for weight in WEIGHTS:
        make(args.src, os.path.join(args.out, f"NotoSerifKR-{weight}.woff2"), text, weight)
    if args.sans_src:
        os.makedirs(args.sans_out, exist_ok=True)
        sans = sans_wanted()
        print(f"{len(sans)} characters (sans)")
        make(args.sans_src, os.path.join(args.sans_out, "NotoSansKR-700.woff2"), sans, 700)


if __name__ == "__main__":
    main()
