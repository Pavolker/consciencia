"""Parse all 8 remaining indices: Glossario, Siglas, Bibliografia, Estrangeirismos,
Cronologico, Onomastico, Geografico, and Remissivo.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

from dehyphenate import DehyphenationLexicon
from xml_loader import PageData, TextSpan, group_spans_into_lines, line_text


@dataclass
class GlossaryEntry:
    term: str
    etymology: Optional[str]
    definition: str


@dataclass
class AcronymEntry:
    acronym: str
    meaning: str


@dataclass
class BibliographyEntry:
    id: int
    raw_entry: str
    author: Optional[str]
    title: Optional[str]
    year: Optional[str]


@dataclass
class PageRef:
    experiment_id: int
    is_primary_ref: int


@dataclass
class ForeignTermEntry:
    term: str
    language: Optional[str]
    translation: str
    thematic_section: Optional[str]
    refs: List[PageRef] = field(default_factory=list)


@dataclass
class ChronologyEntry:
    historical_date: str
    description: str
    refs: List[PageRef] = field(default_factory=list)


@dataclass
class PersonEntry:
    name: str
    life_dates: Optional[str]
    refs: List[PageRef] = field(default_factory=list)


@dataclass
class PlaceEntry:
    name: str
    refs: List[PageRef] = field(default_factory=list)


@dataclass
class SubjectEntry:
    temp_id: int
    parent_temp_id: Optional[int]
    term: str
    see_also_text: Optional[str]
    refs: List[PageRef] = field(default_factory=list)


def _is_intro_page_skip(pnum: int, first_page: int, line_txt: str) -> bool:
    """Skip title/Observacoes lines on the first page of an index."""
    if pnum != first_page:
        return False
    if line_txt.startswith("Observaç"):
        return True
    return False


def _filter_index_lines(
    pages: Dict[int, PageData], start_p: int, end_p: int, intro_bottom: int = 365
) -> List[Tuple[int, List[TextSpan]]]:
    """Return all content lines (top >= 95) for an index page range, skipping title/Observacoes on start_p."""
    out: List[Tuple[int, List[TextSpan]]] = []
    for pnum in range(start_p, end_p + 1):
        page = pages[pnum]
        spans = [s for s in page.spans if s.top >= 95 and s.text.strip()]
        lines = group_spans_into_lines(spans, y_tol=5)
        skip_intro = (pnum == start_p)
        for ln in lines:
            txt = line_text(ln)
            if not txt:
                continue
            if skip_intro:
                if ln[0].top < intro_bottom:
                    continue
                skip_intro = False
            out.append((pnum, ln))
    return out


def _expand_page_refs(spans: List[TextSpan]) -> List[PageRef]:
    """Extract printed page numbers and ranges (P1-P2) with italic -> is_primary_ref=1."""
    refs_map: Dict[int, int] = {}
    # Build tokens with italic flag
    for sp in spans:
        is_prim = 1 if sp.is_italic else 0
        txt = sp.text
        # Find ranges like 266-269 or single numbers
        for m in re.finditer(r"(\d{2,3})\s*[-–]\s*(\d{2,3})|(\d{2,3})", txt):
            if m.group(1) and m.group(2):
                p1, p2 = int(m.group(1)), int(m.group(2))
                if 65 <= p1 <= p2 <= 764 and (p2 - p1) <= 50:
                    for pg in range(p1, p2 + 1):
                        eid = pg - 64
                        refs_map[eid] = max(refs_map.get(eid, 0), is_prim)
            elif m.group(3):
                pg = int(m.group(3))
                if 65 <= pg <= 764:
                    eid = pg - 64
                    refs_map[eid] = max(refs_map.get(eid, 0), is_prim)
    return [PageRef(experiment_id=eid, is_primary_ref=prim) for eid, prim in sorted(refs_map.items())]


def parse_glossary(pages: Dict[int, PageData], lex: DehyphenationLexicon) -> List[GlossaryEntry]:
    """Parse Glossario (PDF pages 44-61)."""
    lines = _filter_index_lines(pages, 44, 61)
    entries_raw: List[List[str]] = []
    for _, ln in lines:
        first = ln[0]
        if first.is_bold and 150 <= first.left <= 175:
            entries_raw.append([line_text(ln)])
        elif entries_raw:
            entries_raw[-1].append(line_text(ln))

    results: List[GlossaryEntry] = []
    for raw_lines in entries_raw:
        full = lex.join_lines(raw_lines)
        # Format: "Term (etymology) - definition" or "Term - definition"
        m = re.match(r"^(.+?)\s*(?:\(([^)]+)\))?\s*[-–]\s+(.+)$", full)
        if m:
            term = m.group(1).strip()
            etym = m.group(2).strip() if m.group(2) else None
            defn = m.group(3).strip()
        else:
            term = full.split(" ", 1)[0]
            etym = None
            defn = full
        results.append(GlossaryEntry(term=term, etymology=etym, definition=defn))
    return results


def parse_acronyms(pages: Dict[int, PageData], lex: DehyphenationLexicon) -> List[AcronymEntry]:
    """Parse Siglas e Abreviaturas (PDF pages 62-65)."""
    lines = _filter_index_lines(pages, 62, 65, intro_bottom=290)
    entries_raw: List[List[str]] = []
    for _, ln in lines:
        first = ln[0]
        txt = line_text(ln)
        if 260 <= first.left <= 290 and "=" in txt and (first.is_bold or any(s.is_bold for s in ln[:2]) or "CD-ROM" in txt):
            entries_raw.append([txt])
        elif entries_raw:
            entries_raw[-1].append(txt)

    results: List[AcronymEntry] = []
    for raw_lines in entries_raw:
        full = lex.join_lines(raw_lines)
        if "=" in full:
            acr, meaning = full.split("=", 1)
            results.append(AcronymEntry(acronym=acr.strip(), meaning=meaning.strip()))
    return results


def parse_bibliography(pages: Dict[int, PageData], lex: DehyphenationLexicon) -> List[BibliographyEntry]:
    """Parse Bibliografia Internacional (PDF pages 766-943)."""
    entries_spans: List[Tuple[int, List[List[TextSpan]]]] = []
    for pnum in range(766, 944):
        page = pages[pnum]
        spans = [s for s in page.spans if s.top >= 95 and s.text.strip()]
        lines = group_spans_into_lines(spans, y_tol=5)
        skip_intro = (pnum == 766)
        for ln in lines:
            txt = line_text(ln)
            if not txt:
                continue
            if skip_intro:
                if ln[0].top < 365:
                    continue
                skip_intro = False
            m = re.match(r"^(\d{1,4})\.\s+", txt)
            if m and ln[0].is_bold and ln[0].left <= 145:
                bib_id = int(m.group(1))
                entries_spans.append((bib_id, [ln]))
            elif entries_spans:
                entries_spans[-1][1].append(ln)

    results: List[BibliographyEntry] = []
    for bib_id, ln_list in entries_spans:
        raw_lines = [line_text(ln) for ln in ln_list]
        full = lex.join_lines(raw_lines)
        # Strip leading "1234. "
        body = re.sub(r"^\d{1,4}\.\s*", "", full).strip()
        # Author is usually before first semicolon, title in italic spans
        author = body.split(";", 1)[0].strip() if ";" in body else None
        italic_parts = [sp.text.strip() for ln in ln_list for sp in ln if sp.is_italic]
        title = " ".join(italic_parts).rstrip(";").strip() if italic_parts else None
        # Year: 4-digit year (1500..2025)
        ym = re.findall(r"\b(1[5-9]\d{2}|20[0-2]\d)\b", body)
        year = ym[-1] if ym else None
        results.append(BibliographyEntry(id=bib_id, raw_entry=body, author=author, title=title, year=year))
    return results


def parse_foreign_terms(pages: Dict[int, PageData], lex: DehyphenationLexicon) -> List[ForeignTermEntry]:
    """Parse Indice de Estrangeirismos (PDF pages 944-957)."""
    lines = _filter_index_lines(pages, 944, 957)
    entries_spans: List[List[List[TextSpan]]] = []
    for _, ln in lines:
        first = ln[0]
        if first.is_bold and 180 <= first.left <= 205:
            entries_spans.append([ln])
        elif entries_spans:
            entries_spans[-1].append(ln)

    results: List[ForeignTermEntry] = []
    for ln_list in entries_spans:
        full = lex.join_lines([line_text(ln) for ln in ln_list])
        all_spans = [sp for ln in ln_list for sp in ln]
        # Extract page refs from "Página(s) ..."
        refs: List[PageRef] = []
        pg_idx = None
        for idx, sp in enumerate(all_spans):
            if "Página" in sp.text:
                pg_idx = idx
                break
        if pg_idx is not None:
            refs = _expand_page_refs(all_spans[pg_idx:])

        # Parse: "Term (Lang.) - translation (Thematic). Página ..."
        body = re.sub(r"\s*Páginas?\s+.*$", "", full).strip()
        m = re.match(r"^(.+?)\s*\(([^)]+)\)\s*[-–]\s*(.+)$", body)
        if m:
            term = m.group(1).strip()
            lang = m.group(2).strip()
            rest = m.group(3).strip()
        else:
            term = body.split(" ", 1)[0]
            lang = None
            rest = body

        thematic = None
        tm = re.search(r"\(([^()]+)\)\.?\s*$", rest)
        if tm:
            thematic = tm.group(1).strip()
            translation = rest[: tm.start()].strip()
        else:
            translation = rest.rstrip(".")

        results.append(
            ForeignTermEntry(
                term=term,
                language=lang,
                translation=translation,
                thematic_section=thematic,
                refs=refs,
            )
        )
    return results


def parse_chronology(pages: Dict[int, PageData], lex: DehyphenationLexicon) -> List[ChronologyEntry]:
    """Parse Indice Cronologico ou de Datas (PDF pages 958-963)."""
    lines = _filter_index_lines(pages, 958, 963)
    entries_spans: List[List[List[TextSpan]]] = []
    for _, ln in lines:
        first = ln[0]
        if first.is_bold and 180 <= first.left <= 205:
            entries_spans.append([ln])
        elif entries_spans:
            entries_spans[-1].append(ln)

    results: List[ChronologyEntry] = []
    for ln_list in entries_spans:
        full = lex.join_lines([line_text(ln) for ln in ln_list])
        all_spans = [sp for ln in ln_list for sp in ln]
        pg_idx = next((i for i, sp in enumerate(all_spans) if "Página" in sp.text), None)
        refs = _expand_page_refs(all_spans[pg_idx:]) if pg_idx is not None else []
        body = re.sub(r"\s*Páginas?\s+.*$", "", full).strip()
        m = re.match(r"^(.+?)\s*[-–]\s+(.+)$", body)
        if m:
            hdate = m.group(1).strip()
            desc = m.group(2).strip()
        else:
            hdate = body.split(" ", 1)[0]
            desc = body
        results.append(ChronologyEntry(historical_date=hdate, description=desc, refs=refs))
    return results


def parse_persons(pages: Dict[int, PageData], lex: DehyphenationLexicon) -> List[PersonEntry]:
    """Parse Indice Onomastico ou de Nomes (PDF pages 964-977)."""
    lines = _filter_index_lines(pages, 964, 977)
    entries_spans: List[List[List[TextSpan]]] = []
    for _, ln in lines:
        first = ln[0]
        if first.is_bold and 180 <= first.left <= 205:
            entries_spans.append([ln])
        elif entries_spans:
            entries_spans[-1].append(ln)

    results: List[PersonEntry] = []
    for ln_list in entries_spans:
        full = lex.join_lines([line_text(ln) for ln in ln_list])
        all_spans = [sp for ln in ln_list for sp in ln]
        # Name + optional (life_dates) before the trailing page numbers
        # Find where page numbers start (digits at end)
        m = re.match(r"^(.+?)(?:,\s*)?(\d{2,3}(?:\s*[-–,]\s*\d{2,3})*)\s*\.?\s*$", full)
        head = m.group(1).strip() if m else full
        life_dates = None
        dm = re.search(r"\(([^)]*\d[^)]*)\)\s*$", head)
        if dm:
            life_dates = dm.group(1).strip()
            name = head[: dm.start()].strip().rstrip(",")
        else:
            name = head.rstrip(",")
        # Only parse refs from spans that are NOT inside life_dates parentheses
        ref_spans = [sp for sp in all_spans if not sp.is_bold]
        refs = _expand_page_refs(ref_spans)
        results.append(PersonEntry(name=name, life_dates=life_dates, refs=refs))
    return results


def parse_places(pages: Dict[int, PageData], lex: DehyphenationLexicon) -> List[PlaceEntry]:
    """Parse Indice Geografico ou de Lugares (PDF pages 978-983)."""
    lines = _filter_index_lines(pages, 978, 983)
    entries_spans: List[List[List[TextSpan]]] = []
    for _, ln in lines:
        first = ln[0]
        if first.is_bold and 180 <= first.left <= 205:
            entries_spans.append([ln])
        elif entries_spans:
            entries_spans[-1].append(ln)

    results: List[PlaceEntry] = []
    for ln_list in entries_spans:
        full = lex.join_lines([line_text(ln) for ln in ln_list])
        all_spans = [sp for ln in ln_list for sp in ln]
        m = re.match(r"^(.+?)(?:,\s*|\s+)(\d{2,3}(?:\s*[-–,]\s*\d{2,3})*)\s*\.?\s*$", full)
        name = m.group(1).strip().rstrip(",") if m else full
        ref_spans = [sp for sp in all_spans if not sp.is_bold]
        refs = _expand_page_refs(ref_spans)
        results.append(PlaceEntry(name=name, refs=refs))
    return results


def parse_subjects(pages: Dict[int, PageData], lex: DehyphenationLexicon) -> List[SubjectEntry]:
    """Parse Indice Remissivo ou de Assuntos (PDF pages 984-1059)."""
    lines = _filter_index_lines(pages, 984, 1059)
    entries_raw: List[Tuple[bool, List[List[TextSpan]]]] = []  # (is_parent, lines)

    for _, ln in lines:
        first = ln[0]
        txt = line_text(ln)
        # Parent entry: bold at left ~192
        if first.is_bold and 180 <= first.left <= 205:
            entries_raw.append((True, [ln]))
        # Sub-entry: indented around left ~234 (225..250) and starts with a letter (not digits!)
        elif 220 <= first.left <= 255 and not re.match(r"^\d", txt):
            entries_raw.append((False, [ln]))
        elif entries_raw:
            entries_raw[-1][1].append(ln)

    results: List[SubjectEntry] = []
    cur_parent_id: Optional[int] = None
    for idx, (is_parent, ln_list) in enumerate(entries_raw, start=1):
        full = lex.join_lines([line_text(ln) for ln in ln_list])
        all_spans = [sp for ln in ln_list for sp in ln]
        # Check for "V." / "Ver também" cross-ref
        see_also = None
        vm = re.search(r"\b(?:V\.|Ver\s+tamb[ée]m)\s+(.+)$", full)
        if vm:
            see_also = vm.group(1).strip().rstrip(".")
        # Term is before first page number or before V.
        term_part = re.split(r"(?:,\s*\d{2,3}|\bV\.|\bVer\s+tamb[ée]m)", full, maxsplit=1)[0].strip().rstrip(",")
        ref_spans = [sp for sp in all_spans if not sp.is_bold]
        refs = _expand_page_refs(ref_spans)

        parent_id = None if is_parent else cur_parent_id
        if is_parent:
            cur_parent_id = idx

        results.append(
            SubjectEntry(
                temp_id=idx,
                parent_temp_id=parent_id,
                term=term_part if term_part else full,
                see_also_text=see_also,
                refs=refs,
            )
        )
    return results


if __name__ == "__main__":
    from xml_loader import load_book_pages
    pages = load_book_pages()
    lex = DehyphenationLexicon.from_pages(pages, 1, 1060)

    g = parse_glossary(pages, lex)
    a = parse_acronyms(pages, lex)
    b = parse_bibliography(pages, lex)
    f = parse_foreign_terms(pages, lex)
    c = parse_chronology(pages, lex)
    p = parse_persons(pages, lex)
    pl = parse_places(pages, lex)
    s = parse_subjects(pages, lex)

    parents = sum(1 for x in s if x.parent_temp_id is None)
    subs = sum(1 for x in s if x.parent_temp_id is not None)
    print(f"Glossario: {len(g)} (target: 280)")
    print(f"Siglas: {len(a)} (target: 146)")
    print(f"Bibliografia: {len(b)} (target: 5116)")
    print(f"Estrangeirismos: {len(f)} (target: 275)")
    print(f"Cronologico: {len(c)} (target: 100)")
    print(f"Onomastico: {len(p)} (target: 491)")
    print(f"Geografico: {len(pl)} (target: 196)")
    print(f"Remissivo: {len(s)} (parents={parents}, subs={subs}; target: 4458 = 2498 + 1960)")
