"""Parse 40 Sections, 100 Subsections, and Indice Geral (700 Experiments)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Dict, List, Tuple

from xml_loader import PageData, group_spans_into_lines, line_text


ROMAN_MAP = {
    "I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8,
    "IX": 9, "X": 10, "XI": 11, "XII": 12, "XIII": 13, "XIV": 14, "XV": 15,
    "XVI": 16, "XVII": 17, "XVIII": 18, "XIX": 19, "XX": 20, "XXI": 21,
    "XXII": 22, "XXIII": 23, "XXIV": 24, "XXV": 25, "XXVI": 26, "XXVII": 27,
    "XXVIII": 28, "XXIX": 29, "XXX": 30, "XXXI": 31, "XXXII": 32, "XXXIII": 33,
    "XXXIV": 34, "XXXV": 35, "XXXVI": 36, "XXXVII": 37, "XXXVIII": 38,
    "XXXIX": 39, "XL": 40,
}


@dataclass
class SectionInfo:
    id: int
    roman_numeral: str
    title: str
    start_printed_page: int


@dataclass
class SubsectionInfo:
    id: int
    section_id: int
    title: str
    start_printed_page: int


@dataclass
class ExperimentTocInfo:
    id: int
    subsection_id: int
    printed_page: int
    title: str


def _clean_toc_line(text: str) -> str:
    # Remove leader dots and trailing page number
    return re.sub(r"\s*\.{3,}\s*\d+\s*$", "", text).strip()


def parse_sections(pages: Dict[int, PageData]) -> List[SectionInfo]:
    """Parse PDF pages 8-9 for the 40 sections."""
    sections: List[SectionInfo] = []
    for pnum in (8, 9):
        page = pages[pnum]
        spans = [s for s in page.spans if s.top > 90]
        for line in group_spans_into_lines(spans):
            txt = line_text(line)
            m = re.match(r"^([IVXL]+)\s*[-–]\s*(.+?)\s*\.{3,}\s*(\d+)\s*$", txt)
            if m:
                roman = m.group(1).strip()
                title = m.group(2).strip()
                pg = int(m.group(3))
                sec_id = ROMAN_MAP[roman]
                sections.append(SectionInfo(id=sec_id, roman_numeral=roman, title=title, start_printed_page=pg))
    sections.sort(key=lambda s: s.id)
    return sections


def parse_subsections(pages: Dict[int, PageData], sections: List[SectionInfo]) -> List[SubsectionInfo]:
    """Parse PDF pages 10-13 for the 100 subsections."""
    raw_subs: List[Tuple[str, int]] = []
    for pnum in range(10, 14):
        page = pages[pnum]
        spans = [s for s in page.spans if s.top > 90]
        for line in group_spans_into_lines(spans):
            txt = line_text(line)
            if pnum == 10 and (txt.startswith("Í N D I C E") or txt.startswith("Observação.") or "variáveis" in txt or "conscienciograma" in txt):
                continue
            m = re.match(r"^(.+?)\s*\.{3,}\s*(\d+)\s*$", txt)
            if m:
                title = m.group(1).strip()
                pg = int(m.group(2))
                raw_subs.append((title, pg))

    # Map each subsection to its section using start_printed_page
    subsections: List[SubsectionInfo] = []
    for idx, (title, pg) in enumerate(raw_subs, start=1):
        sec_id = 1
        for sec in sections:
            if sec.start_printed_page <= pg:
                sec_id = sec.id
            else:
                break
        subsections.append(SubsectionInfo(id=idx, section_id=sec_id, title=title, start_printed_page=pg))
    return subsections


def parse_indice_geral(
    pages: Dict[int, PageData],
    sections: List[SectionInfo],
    subsections: List[SubsectionInfo],
) -> Dict[int, ExperimentTocInfo]:
    """Parse PDF pages 14-43 (Indice Geral) to get clean titles and subsection_id for all 700 experiments."""
    experiments: Dict[int, ExperimentTocInfo] = {}
    current_sub_idx = 0

    for pnum in range(14, 44):
        page = pages[pnum]
        spans = [s for s in page.spans if s.top > 90]
        for line in group_spans_into_lines(spans):
            txt = line_text(line)
            # Check if experiment line: e.g. "01. Técnica da leitura... .... 65" or "1. ..."
            m = re.match(r"^(\d{1,3})\.\s+(.+?)\s*\.{3,}\s*(\d+)\s*$", txt)
            if m:
                exp_id = int(m.group(1))
                title = m.group(2).strip()
                pg = int(m.group(3))
                # Determine subsection_id by printed_page
                sub_id = 1
                for sub in subsections:
                    if sub.start_printed_page <= pg:
                        sub_id = sub.id
                    else:
                        break
                experiments[exp_id] = ExperimentTocInfo(
                    id=exp_id,
                    subsection_id=sub_id,
                    printed_page=pg,
                    title=title,
                )
    return experiments


if __name__ == "__main__":
    from xml_loader import load_book_pages
    pages = load_book_pages()
    secs = parse_sections(pages)
    subs = parse_subsections(pages, secs)
    exps = parse_indice_geral(pages, secs, subs)
    print(f"Sections: {len(secs)}, Subsections: {len(subs)}, Experiments in TOC: {len(exps)}")
    missing = [i for i in range(1, 701) if i not in exps]
    print("Missing experiment IDs in TOC:", missing[:20], "total missing:", len(missing))
