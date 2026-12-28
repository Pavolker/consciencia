"""Lexicon-based dehyphenation for Portuguese/Conscienciologia book text."""

from __future__ import annotations

import re
from collections import Counter
from typing import Dict, List, Set

from xml_loader import PageData, group_spans_into_lines, line_text


_WORD_RE = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿ]+(?:-[A-Za-zÀ-ÖØ-öø-ÿ]+)*")


class DehyphenationLexicon:
    def __init__(self) -> None:
        self.plain_words: Counter[str] = Counter()
        self.hyphen_words: Counter[str] = Counter()

    @classmethod
    def from_pages(cls, pages: Dict[int, PageData], start_page: int = 1, end_page: int = 1089) -> "DehyphenationLexicon":
        lex = cls()
        for pnum in range(start_page, end_page + 1):
            page = pages.get(pnum)
            if not page:
                continue
            for line in group_spans_into_lines(page.spans):
                txt = line_text(line)
                # Ignore trailing hyphen at end of line when building lexicon
                if txt.endswith("-"):
                    txt = txt[:-1].rsplit(" ", 1)[0] if " " in txt else ""
                for w in _WORD_RE.findall(txt):
                    lw = w.lower()
                    if "-" in lw:
                        lex.hyphen_words[lw] += 1
                    else:
                        lex.plain_words[lw] += 1
        return lex

    def should_keep_hyphen(self, left_part: str, right_part: str) -> bool:
        """Decide whether `left_part-` + `right_part` should keep the hyphen."""
        combined_hyphen = f"{left_part}-{right_part}".lower()
        combined_plain = f"{left_part}{right_part}".lower()

        h_count = self.hyphen_words.get(combined_hyphen, 0)
        p_count = self.plain_words.get(combined_plain, 0)

        if h_count > 0 and p_count == 0:
            return True
        if p_count > 0 and h_count == 0:
            return False
        if h_count > 0 and p_count > 0:
            return h_count >= p_count

        # Heuristics for Portuguese enclitics/proclitics and compounds
        if right_part.lower() in {"se", "me", "te", "nos", "vos", "lhe", "lhes", "o", "a", "os", "as", "lo", "la", "los", "las", "no", "na", "nos", "nas"}:
            return True
        if left_part.lower() in {"ex", "pós", "pré", "pró", "vice", "sub", "super", "anti", "auto", "inter", "intra", "extra", "mega", "mini", "multi", "pluri", "poli", "pseudo", "semi", "ultra", "macro", "micro", "neo", "bio", "eco", "geo", "tele", "trans", "hiper", "hipo", "infra", "supra"}:
            # Check if plain exists; if not, many prefixes in pre-reform or compound Portuguese keep hyphen
            return False if combined_plain in self.plain_words else False
        return False

    def join_lines(self, lines: List[str]) -> str:
        """Join a list of text lines, dehyphenating line-break hyphens."""
        if not lines:
            return ""
        out_parts: List[str] = []
        i = 0
        while i < len(lines):
            cur = lines[i].rstrip()
            if cur.endswith("-") and not cur.endswith(" -") and not cur.endswith(" –") and i + 1 < len(lines):
                nxt = lines[i + 1].lstrip()
                # Extract trailing word fragment on cur and leading word fragment on nxt
                m_left = re.search(r"([A-Za-zÀ-ÖØ-öø-ÿ]+)-$", cur)
                m_right = re.match(r"^([A-Za-zÀ-ÖØ-öø-ÿ]+)(.*)$", nxt)
                if m_left and m_right:
                    left_frag = m_left.group(1)
                    right_frag = m_right.group(1)
                    rest_nxt = m_right.group(2)
                    prefix = cur[: m_left.start()]
                    keep = self.should_keep_hyphen(left_frag, right_frag)
                    joined_word = f"{left_frag}-{right_frag}" if keep else f"{left_frag}{right_frag}"
                    # Replace lines[i+1] with the merged line so chained hyphens also work
                    lines[i + 1] = f"{prefix}{joined_word}{rest_nxt}"
                    i += 1
                    continue
            out_parts.append(cur)
            i += 1
        return " ".join(p for p in out_parts if p)
