"""XML layout loader for 700 Experimentos da Conscienciologia.

Reads poppler `pdftohtml -xml` output (generating it if missing) and provides
structured access to text spans with coordinates and font flags (bold/italic).
"""

from __future__ import annotations

import os
import subprocess
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional


DEFAULT_PDF = Path("/home/paulovolker/Downloads/CONSCIENCIA/700-Experimentos-da-Conscienciologia.pdf")
DEFAULT_XML = Path("/home/paulovolker/Consciencia/etl/cache/book.xml")


@dataclass
class TextSpan:
    top: int
    left: int
    width: int
    height: int
    text: str
    is_bold: bool
    is_italic: bool
    font_size: int


@dataclass
class PageData:
    pdf_page: int
    width: int
    height: int
    spans: List[TextSpan]


def ensure_xml(pdf_path: Path = DEFAULT_PDF, xml_path: Path = DEFAULT_XML) -> Path:
    """Ensure the pdftohtml XML cache exists."""
    if not xml_path.exists():
        xml_path.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            ["pdftohtml", "-xml", "-i", str(pdf_path), str(xml_path)],
            check=True,
        )
    return xml_path


def load_book_pages(xml_path: Path = DEFAULT_XML) -> Dict[int, PageData]:
    """Parse book.xml into a dict mapping pdf_page (1..1089) -> PageData."""
    ensure_xml(xml_path=xml_path)
    tree = ET.parse(xml_path)
    root = tree.getroot()

    fonts: Dict[str, tuple[bool, bool, int]] = {}
    for fs in root.iter("fontspec"):
        fid = fs.attrib["id"]
        fam = fs.attrib.get("family", "")
        size = int(fs.attrib.get("size", "12"))
        is_bold = "Bold" in fam
        is_italic = "Italic" in fam
        fonts[fid] = (is_bold, is_italic, size)

    pages: Dict[int, PageData] = {}
    for p_el in root.findall("page"):
        pnum = int(p_el.attrib["number"])
        pw = int(p_el.attrib.get("width", "918"))
        ph = int(p_el.attrib.get("height", "1188"))
        spans: List[TextSpan] = []
        for t_el in p_el.findall("text"):
            raw = "".join(t_el.itertext())
            if not raw.strip():
                continue
            fid = t_el.attrib.get("font", "")
            is_bold, is_italic, fsize = fonts.get(fid, (False, False, 12))
            spans.append(
                TextSpan(
                    top=int(t_el.attrib["top"]),
                    left=int(t_el.attrib["left"]),
                    width=int(t_el.attrib.get("width", "0")),
                    height=int(t_el.attrib.get("height", "0")),
                    text=raw,
                    is_bold=is_bold,
                    is_italic=is_italic,
                    font_size=fsize,
                )
            )
        pages[pnum] = PageData(pdf_page=pnum, width=pw, height=ph, spans=spans)
    return pages


def group_spans_into_lines(spans: List[TextSpan], y_tol: int = 5) -> List[List[TextSpan]]:
    """Group spans on the same horizontal line (within y_tol) sorted by left."""
    if not spans:
        return []
    sorted_spans = sorted(spans, key=lambda s: (s.top, s.left))
    lines: List[List[TextSpan]] = []
    cur_line: List[TextSpan] = [sorted_spans[0]]
    cur_top = sorted_spans[0].top
    for sp in sorted_spans[1:]:
        if abs(sp.top - cur_top) <= y_tol:
            cur_line.append(sp)
        else:
            lines.append(sorted(cur_line, key=lambda s: s.left))
            cur_line = [sp]
            cur_top = sp.top
    if cur_line:
        lines.append(sorted(cur_line, key=lambda s: s.left))
    return lines


def line_text(line: List[TextSpan]) -> str:
    """Concatenate spans in a line, inserting a space when spans have a horizontal gap."""
    if not line:
        return ""
    parts: List[str] = [line[0].text]
    for prev, cur in zip(line, line[1:]):
        if not prev.text[-1:].isspace() and not cur.text[:1].isspace():
            gap = cur.left - (prev.left + prev.width)
            if gap >= 3 and cur.text[:1] not in ".,;:!?)”’":
                parts.append(" ")
        parts.append(cur.text)
    return " ".join("".join(parts).split())
