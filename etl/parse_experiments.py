"""Parse the 700 experiments (PDF pages 66-765, printed pages 65-764)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

from dehyphenate import DehyphenationLexicon
from parse_toc import ExperimentTocInfo
from xml_loader import PageData, TextSpan, group_spans_into_lines, line_text


@dataclass
class ListItemData:
    item_number: int
    content: str


@dataclass
class BlockData:
    block_order: int
    block_type: str  # 'paragraph' | 'list'
    lead_in: Optional[str]
    content: str
    items: List[ListItemData] = field(default_factory=list)


@dataclass
class CrossRefData:
    target_experiment_id: int
    block_order: int
    raw_citation: str


@dataclass
class BibRefData:
    bib_work_id: int
    block_order: int


@dataclass
class ExperimentData:
    id: int
    subsection_id: int
    printed_page: int
    pdf_page: int
    title: str
    raw_text: str
    clean_text: str
    blocks: List[BlockData]
    cross_refs: List[CrossRefData]
    bib_refs: List[BibRefData]


_ITEM_START_RE = re.compile(r"^(\d{1,3})\.(?:\s+(.*)|$)")
_INLINE_SPLIT_RE = re.compile(r"\s{2,}(?=\d{2,3}\.\s)")
_BIB_REF_RE = re.compile(r"\(V\.\s*Bib\.?\s*([0-9,\s]+)\)", re.IGNORECASE)
_PAGE_REF_RE = re.compile(r"\(V\.\s*P[áa]ginas?\s*([0-9,\s\-–e]+)\)", re.IGNORECASE)


def _split_merged_multicolumn_spans(spans: List[TextSpan]) -> List[TextSpan]:
    """Split spans where poppler merged two columns on the same line (e.g. '02. Foo  27. Bar')."""
    out: List[TextSpan] = []
    for sp in spans:
        if _INLINE_SPLIT_RE.search(sp.text):
            parts = _INLINE_SPLIT_RE.split(sp.text)
            if len(parts) > 1:
                cur_left = sp.left
                total_len = max(len(sp.text), 1)
                for part in parts:
                    part_s = part.strip()
                    if not part_s:
                        continue
                    est_w = int(sp.width * (len(part) / total_len))
                    out.append(
                        TextSpan(
                            top=sp.top,
                            left=cur_left,
                            width=max(est_w, 20),
                            height=sp.height,
                            text=part_s,
                            is_bold=sp.is_bold,
                            is_italic=sp.is_italic,
                            font_size=sp.font_size,
                        )
                    )
                    cur_left += max(est_w, 120)
                continue
        out.append(sp)
    return out


def _detect_columns(list_spans: List[TextSpan]) -> Optional[List[int]]:
    """Detect column x0 boundaries if multiple numbered items appear on the same y."""
    lines = group_spans_into_lines(list_spans, y_tol=5)
    multi_item_xs: List[int] = []
    has_same_row_multi = False
    for line in lines:
        num_starts = []
        for sp in line:
            txt = sp.text.strip()
            if re.match(r"^\d{2,3}\.", txt) and sp.left > 100:
                num_starts.append(sp.left)
        if len(num_starts) >= 2:
            has_same_row_multi = True
            multi_item_xs.extend(num_starts)
    if not has_same_row_multi:
        return None
    # Cluster x positions (tolerance 35px)
    xs = sorted(multi_item_xs)
    clusters: List[int] = [xs[0]]
    for x in xs[1:]:
        if x - clusters[-1] > 50:
            clusters.append(x)
    return clusters if len(clusters) >= 2 else None


def _assign_column(left: int, col_starts: List[int]) -> int:
    """Assign a span to the nearest column start <= left + 15."""
    best_idx = 0
    for idx, cx in enumerate(col_starts):
        if left >= cx - 25:
            best_idx = idx
    return best_idx


def _parse_list_region(list_spans: List[TextSpan], lex: DehyphenationLexicon) -> List[ListItemData]:
    """Parse numbered list items from spans, handling 1, 2, 3, or 4 columns."""
    list_spans = _split_merged_multicolumn_spans(list_spans)
    col_starts = _detect_columns(list_spans)

    if col_starts:
        # Process column by column (left to right)
        cols: List[List[TextSpan]] = [[] for _ in col_starts]
        for sp in list_spans:
            cidx = _assign_column(sp.left, col_starts)
            cols[cidx].append(sp)
        ordered_lines: List[List[TextSpan]] = []
        for col_spans in cols:
            ordered_lines.extend(group_spans_into_lines(col_spans, y_tol=5))
    else:
        ordered_lines = group_spans_into_lines(list_spans, y_tol=5)

    items_raw: List[Tuple[int, List[str]]] = []
    cur_num: Optional[int] = None
    cur_lines: List[str] = []

    for line in ordered_lines:
        txt = line_text(line)
        if not txt:
            continue
        m = _ITEM_START_RE.match(txt)
        if m:
            num = int(m.group(1))
            # Sanity check: list items start at 1 (or increment)
            if cur_num is None or num > cur_num or (num == 1 and not items_raw):
                if cur_num is not None:
                    items_raw.append((cur_num, cur_lines))
                cur_num = num
                cur_lines = [m.group(2).strip()] if (m.group(2) and m.group(2).strip()) else []
                continue
        if cur_num is not None:
            cur_lines.append(txt)

    if cur_num is not None:
        items_raw.append((cur_num, cur_lines))

    items: List[ListItemData] = []
    for num, lines in items_raw:
        content = lex.join_lines(lines).strip()
        items.append(ListItemData(item_number=num, content=content))
    items.sort(key=lambda it: it.item_number)
    return items


def _find_title_bottom(spans: List[TextSpan]) -> int:
    """Find the y-coordinate bottom of the experiment title block."""
    # Running header is at top < 90. Title starts around top=92..130.
    title_bottom = 135
    for sp in spans:
        if 90 <= sp.top <= 148:
            txt = sp.text.strip()
            # Stop immediately if we hit list item 01. or a mixed-case paragraph lead-in
            if re.match(r"^0?1\.\s*$", txt) and sp.top >= 135:
                break
            if sp.left >= 150 and txt and not txt.isupper() and not re.match(r"^\d{1,3}\.", txt):
                break
            if sp.is_bold or (sp.font_size >= 18 and sp.top <= 135):
                title_bottom = max(title_bottom, sp.top + sp.height + 5)
    return title_bottom


def parse_experiment_page(
    page: PageData,
    toc_info: ExperimentTocInfo,
    lex: DehyphenationLexicon,
) -> ExperimentData:
    """Parse a single experiment page (PDF 66-765)."""
    exp_id = toc_info.id
    printed_page = toc_info.printed_page
    pdf_page = page.pdf_page

    # Remove running header (top < 90)
    body_spans = [s for s in page.spans if s.top >= 90 and s.text.strip()]
    title_bottom = _find_title_bottom(body_spans)

    content_spans = [s for s in body_spans if s.top >= title_bottom]
    raw_lines = [line_text(ln) for ln in group_spans_into_lines(content_spans, y_tol=5)]
    raw_text = "\n".join(raw_lines)

    # Separate into paragraphs and numbered list region.
    # A numbered list starts at a line matching `^0?1\.\s` (or `^01\.`) at top > title_bottom.
    # Note: some experiments have paragraphs BEFORE the list and sometimes paragraphs AFTER the list!
    # Let's group lines outside multi-column list first, or detect list span range.
    lines_y = group_spans_into_lines(content_spans, y_tol=5)
    list_start_idx: Optional[int] = None
    list_end_idx: Optional[int] = None

    for idx, ln in enumerate(lines_y):
        txt = line_text(ln)
        if list_start_idx is None:
            if re.match(r"^0?1\.\s", txt) or re.match(r"^01\.$", txt):
                list_start_idx = idx
        else:
            # Check if we exited the list (e.g. a paragraph with bold lead-in after list, not starting with digits)
            # Wait: multi-line list items don't start with digits either, so check if line has bold lead-in at left>=155 ending with '.'
            first_sp = ln[0]
            has_period = "." in first_sp.text or (
                len(ln) > 1 and ln[1].text.lstrip().startswith(".")
            )
            if (
                first_sp.is_bold
                and 150 <= first_sp.left <= 180
                and not re.match(r"^\d{1,3}\.", txt)
                and has_period
            ):
                list_end_idx = idx
                break

    if list_start_idx is not None and list_end_idx is None:
        list_end_idx = len(lines_y)

    blocks: List[BlockData] = []
    block_order = 1

    def _add_paragraph_lines(p_lines: List[List[TextSpan]]) -> None:
        nonlocal block_order
        if not p_lines:
            return
        # Split into paragraphs by indent (first span left >= 150) or bold lead-in
        para_groups: List[List[List[TextSpan]]] = []
        cur_para: List[List[TextSpan]] = []
        for ln in p_lines:
            first = ln[0]
            is_new_para = first.left >= 150 and (first.is_bold or not cur_para)
            if is_new_para and cur_para:
                para_groups.append(cur_para)
                cur_para = [ln]
            else:
                cur_para.append(ln)
        if cur_para:
            para_groups.append(cur_para)

        for pg in para_groups:
            first_sp = pg[0][0]
            lead_in: Optional[str] = None
            if first_sp.is_bold and first_sp.left >= 150:
                lead_in = first_sp.text.strip().rstrip(".")
            joined = lex.join_lines([line_text(ln) for ln in pg])
            blocks.append(
                BlockData(
                    block_order=block_order,
                    block_type="paragraph",
                    lead_in=lead_in,
                    content=joined,
                )
            )
            block_order += 1

    if list_start_idx is None:
        _add_paragraph_lines(lines_y)
    else:
        _add_paragraph_lines(lines_y[:list_start_idx])
        list_spans = [sp for ln in lines_y[list_start_idx:list_end_idx] for sp in ln]
        items = _parse_list_region(list_spans, lex)
        list_summary = "\n".join(f"{it.item_number:02d}. {it.content}" for it in items)
        blocks.append(
            BlockData(
                block_order=block_order,
                block_type="list",
                lead_in=None,
                content=list_summary,
                items=items,
            )
        )
        block_order += 1
        if list_end_idx < len(lines_y):
            _add_paragraph_lines(lines_y[list_end_idx:])

    # Extract cross-refs and bib-refs from blocks
    cross_refs: List[CrossRefData] = []
    bib_refs: List[BibRefData] = []
    for blk in blocks:
        texts_to_scan = [blk.content] if blk.block_type == "paragraph" else [it.content for it in blk.items]
        for txt in texts_to_scan:
            for m in _BIB_REF_RE.finditer(txt):
                for num_str in re.findall(r"\d+", m.group(1)):
                    bib_refs.append(BibRefData(bib_work_id=int(num_str), block_order=blk.block_order))
            for m in _PAGE_REF_RE.finditer(txt):
                raw_cit = m.group(0)
                for num_str in re.findall(r"\d+", m.group(1)):
                    pg_num = int(num_str)
                    if 65 <= pg_num <= 764:
                        cross_refs.append(
                            CrossRefData(
                                target_experiment_id=pg_num - 64,
                                block_order=blk.block_order,
                                raw_citation=raw_cit,
                            )
                        )

    clean_parts = [b.content for b in blocks if b.block_type == "paragraph"]
    clean_text = "\n\n".join(clean_parts)

    return ExperimentData(
        id=exp_id,
        subsection_id=toc_info.subsection_id,
        printed_page=printed_page,
        pdf_page=pdf_page,
        title=toc_info.title,
        raw_text=raw_text,
        clean_text=clean_text,
        blocks=blocks,
        cross_refs=cross_refs,
        bib_refs=bib_refs,
    )


if __name__ == "__main__":
    from xml_loader import load_book_pages
    from parse_toc import parse_sections, parse_subsections, parse_indice_geral

    pages = load_book_pages()
    secs = parse_sections(pages)
    subs = parse_subsections(pages, secs)
    toc = parse_indice_geral(pages, secs, subs)
    lex = DehyphenationLexicon.from_pages(pages, 66, 765)

    exps = []
    with_list = 0
    total_items = 0
    total_bib = 0
    total_xref = 0
    no_list_ids = []
    for eid in range(1, 701):
        pdf_p = eid + 65
        ed = parse_experiment_page(pages[pdf_p], toc[eid], lex)
        exps.append(ed)
        list_blks = [b for b in ed.blocks if b.block_type == "list"]
        if list_blks:
            with_list += 1
            total_items += sum(len(b.items) for b in list_blks)
        else:
            no_list_ids.append(eid)
        total_bib += len(ed.bib_refs)
        total_xref += len(ed.cross_refs)

    print(f"Experiments: {len(exps)}, With list: {with_list}, No list: {no_list_ids}")
    print(f"Total list items: {total_items} (target: 10615)")
    print(f"Total bib refs: {total_bib}, Total cross refs: {total_xref}")
