Noto Serif KR (SIL Open Font License 1.1)
=========================================

NotoSerifKR-400.woff2 / NotoSerifKR-700.woff2 are subsets (Regular and Bold instances) of the variable font
"Noto Serif KR" — Copyright 2017-2024 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'.
Source: https://github.com/google/fonts/tree/main/ofl/notoserifkr
License: OFL.txt in this folder (SIL Open Font License 1.1, https://openfontlicense.org).

They are used only by the exam paper of the challenge ch-copilot-exam (assets/player/exam.css), so the paper looks the same on every
computer instead of depending on the Korean serif that Windows or macOS happens to have. No CDN is involved.

Re-create them with tools/exam/subset-font.py (see its header): 2,350 KS X 1001 Hangul syllables + every character that the exam
files use, 343 KB and 353 KB — each far below the 1,000,000-byte limit for tracked files.
