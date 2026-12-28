"""Main ETL pipeline for 700 Experimentos da Conscienciologia.

Generates:
  - /home/paulovolker/Consciencia/data/consciencia.db (SQLite + FTS5)
  - /home/paulovolker/Consciencia/data/markdown/exp-001.md .. exp-700.md
  - /home/paulovolker/Consciencia/data/jsonl/experiments.jsonl
  - /home/paulovolker/Consciencia/data/jsonl/indices.jsonl
"""

from __future__ import annotations

import json
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path
from typing import Dict, List

ETL_DIR = Path(__file__).resolve().parent
PROJECT_DIR = ETL_DIR.parent
DATA_DIR = PROJECT_DIR / "data"
SCHEMA_PATH = DATA_DIR / "schema.sql"
DB_PATH = DATA_DIR / "consciencia.db"
MD_DIR = DATA_DIR / "markdown"
JSONL_DIR = DATA_DIR / "jsonl"

sys.path.insert(0, str(ETL_DIR))

from dehyphenate import DehyphenationLexicon
from parse_experiments import ExperimentData, parse_experiment_page
from parse_indices import (
    parse_acronyms,
    parse_bibliography,
    parse_chronology,
    parse_foreign_terms,
    parse_glossary,
    parse_persons,
    parse_places,
    parse_subjects,
)
from parse_toc import parse_indice_geral, parse_sections, parse_subsections
from xml_loader import load_book_pages


def _yaml_escape(val: str) -> str:
    """Safely quote a string for YAML frontmatter."""
    escaped = val.replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def run_pipeline() -> None:
    print("1/6 Loading book.xml...")
    pages = load_book_pages()

    print("2/6 Building dehyphenation lexicon...")
    lex = DehyphenationLexicon.from_pages(pages, 1, 1060)

    print("3/6 Parsing TOC (40 sections, 100 subsections, 700 experiments)...")
    sections = parse_sections(pages)
    subsections = parse_subsections(pages, sections)
    toc_map = parse_indice_geral(pages, sections, subsections)

    sec_by_id = {s.id: s for s in sections}
    sub_by_id = {s.id: s for s in subsections}

    print("4/6 Parsing 700 experiment pages...")
    experiments: List[ExperimentData] = []
    for eid in range(1, 701):
        pdf_p = eid + 65
        experiments.append(parse_experiment_page(pages[pdf_p], toc_map[eid], lex))

    print("5/6 Parsing all 8 indices...")
    glossary = parse_glossary(pages, lex)
    acronyms = parse_acronyms(pages, lex)
    bib_works = parse_bibliography(pages, lex)
    foreign_terms = parse_foreign_terms(pages, lex)
    chronology = parse_chronology(pages, lex)
    persons = parse_persons(pages, lex)
    places = parse_places(pages, lex)
    subjects = parse_subjects(pages, lex)

    bib_ids = {b.id for b in bib_works}

    print("6/6 Writing SQLite database, Markdowns, and JSONL...")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    MD_DIR.mkdir(parents=True, exist_ok=True)
    JSONL_DIR.mkdir(parents=True, exist_ok=True)

    if DB_PATH.exists():
        DB_PATH.unlink()

    conn = sqlite3.connect(str(DB_PATH))
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))

    # Insert sections & subsections
    conn.executemany(
        "INSERT INTO sections (id, roman_numeral, title) VALUES (?, ?, ?)",
        [(s.id, s.roman_numeral, s.title) for s in sections],
    )
    conn.executemany(
        "INSERT INTO subsections (id, section_id, title) VALUES (?, ?, ?)",
        [(s.id, s.section_id, s.title) for s in subsections],
    )

    # Track metadata per experiment for Markdown frontmatter & JSONL
    exp_meta: Dict[int, dict] = {
        eid: {
            "foreign_terms": [],
            "chronology": [],
            "persons": [],
            "places": [],
            "subjects": [],
        }
        for eid in range(1, 701)
    }

    # Insert experiments, blocks, list items, cross_refs, bib_refs
    cur = conn.cursor()
    for ed in experiments:
        cur.execute(
            "INSERT INTO experiments (id, subsection_id, printed_page, pdf_page, title, raw_text) VALUES (?, ?, ?, ?, ?, ?)",
            (ed.id, ed.subsection_id, ed.printed_page, ed.pdf_page, ed.title, ed.raw_text),
        )
        block_id_map: Dict[int, int] = {}
        all_items_text: List[str] = []
        for blk in ed.blocks:
            cur.execute(
                "INSERT INTO experiment_blocks (experiment_id, block_order, block_type, lead_in, content) VALUES (?, ?, ?, ?, ?)",
                (ed.id, blk.block_order, blk.block_type, blk.lead_in, blk.content),
            )
            bid = cur.lastrowid
            block_id_map[blk.block_order] = bid
            if blk.items:
                cur.executemany(
                    "INSERT INTO experiment_list_items (block_id, item_number, content) VALUES (?, ?, ?)",
                    [(bid, it.item_number, it.content) for it in blk.items],
                )
                all_items_text.extend(f"{it.item_number:02d}. {it.content}" for it in blk.items)

        # Populate FTS5
        cur.execute(
            "INSERT INTO experiments_fts (experiment_id, title, clean_text, items_text) VALUES (?, ?, ?, ?)",
            (ed.id, ed.title, ed.clean_text, "\n".join(all_items_text)),
        )

    # Insert cross_refs after all 700 experiments exist (for FK on target_experiment_id)
    for ed in experiments:
        rows = cur.execute(
            "SELECT id, block_order FROM experiment_blocks WHERE experiment_id = ?", (ed.id,)
        ).fetchall()
        bmap = {bo: bid for bid, bo in rows}
        for xr in ed.cross_refs:
            cur.execute(
                "INSERT INTO experiment_cross_refs (source_experiment_id, target_experiment_id, source_block_id, raw_citation) VALUES (?, ?, ?, ?)",
                (ed.id, xr.target_experiment_id, bmap.get(xr.block_order), xr.raw_citation),
            )

    # Insert glossary, acronyms, bibliography
    cur.executemany(
        "INSERT INTO glossary_terms (term, etymology, definition) VALUES (?, ?, ?)",
        [(g.term, g.etymology, g.definition) for g in glossary],
    )
    cur.executemany(
        "INSERT INTO acronyms (acronym, meaning) VALUES (?, ?)",
        [(a.acronym, a.meaning) for a in acronyms],
    )
    cur.executemany(
        "INSERT INTO bibliography_works (id, raw_entry, author, title, year) VALUES (?, ?, ?, ?, ?)",
        [(b.id, b.raw_entry, b.author, b.title, b.year) for b in bib_works],
    )

    # Insert bib_refs (after bibliography_works is populated so FK holds)
    for ed in experiments:
        # Rebuild block_id_map from DB or query
        rows = cur.execute(
            "SELECT id, block_order FROM experiment_blocks WHERE experiment_id = ?", (ed.id,)
        ).fetchall()
        bmap = {bo: bid for bid, bo in rows}
        for br in ed.bib_refs:
            if br.bib_work_id in bib_ids:
                cur.execute(
                    "INSERT INTO experiment_bib_refs (experiment_id, bib_work_id, source_block_id) VALUES (?, ?, ?)",
                    (ed.id, br.bib_work_id, bmap.get(br.block_order)),
                )

    # Foreign terms + N:M
    for ft in foreign_terms:
        cur.execute(
            "INSERT INTO foreign_terms (term, language, translation, thematic_section) VALUES (?, ?, ?, ?)",
            (ft.term, ft.language, ft.translation, ft.thematic_section),
        )
        fid = cur.lastrowid
        for r in ft.refs:
            cur.execute(
                "INSERT OR IGNORE INTO experiment_foreign_terms (experiment_id, foreign_term_id, is_primary_ref) VALUES (?, ?, ?)",
                (r.experiment_id, fid, r.is_primary_ref),
            )
            exp_meta[r.experiment_id]["foreign_terms"].append(ft.term)

    # Chronology + N:M
    for ch in chronology:
        cur.execute(
            "INSERT INTO chronology_events (historical_date, description) VALUES (?, ?)",
            (ch.historical_date, ch.description),
        )
        cid = cur.lastrowid
        for r in ch.refs:
            cur.execute(
                "INSERT OR IGNORE INTO experiment_chronology (experiment_id, chronology_event_id, is_primary_ref) VALUES (?, ?, ?)",
                (r.experiment_id, cid, r.is_primary_ref),
            )
            exp_meta[r.experiment_id]["chronology"].append(ch.historical_date)

    # Persons + N:M
    for pr in persons:
        cur.execute(
            "INSERT INTO persons (name, life_dates) VALUES (?, ?)",
            (pr.name, pr.life_dates),
        )
        pid = cur.lastrowid
        for r in pr.refs:
            cur.execute(
                "INSERT OR IGNORE INTO experiment_persons (experiment_id, person_id, is_primary_ref) VALUES (?, ?, ?)",
                (r.experiment_id, pid, r.is_primary_ref),
            )
            exp_meta[r.experiment_id]["persons"].append(pr.name)

    # Places + N:M
    for pl in places:
        cur.execute("INSERT INTO places (name) VALUES (?)", (pl.name,))
        plid = cur.lastrowid
        for r in pl.refs:
            cur.execute(
                "INSERT OR IGNORE INTO experiment_places (experiment_id, place_id, is_primary_ref) VALUES (?, ?, ?)",
                (r.experiment_id, plid, r.is_primary_ref),
            )
            exp_meta[r.experiment_id]["places"].append(pl.name)

    # Subjects + N:M
    temp_to_db_id: Dict[int, int] = {}
    term_to_db_id: Dict[str, int] = {}
    for subj in subjects:
        parent_db_id = temp_to_db_id.get(subj.parent_temp_id) if subj.parent_temp_id else None
        cur.execute(
            "INSERT INTO subject_terms (parent_id, term, see_also_term_id) VALUES (?, ?, NULL)",
            (parent_db_id, subj.term),
        )
        sid = cur.lastrowid
        temp_to_db_id[subj.temp_id] = sid
        if subj.parent_temp_id is None:
            term_to_db_id[subj.term.lower()] = sid
        for r in subj.refs:
            cur.execute(
                "INSERT OR IGNORE INTO experiment_subjects (experiment_id, subject_term_id, is_primary_ref) VALUES (?, ?, ?)",
                (r.experiment_id, sid, r.is_primary_ref),
            )
            exp_meta[r.experiment_id]["subjects"].append(subj.term)

    # Resolve see_also_term_id
    for subj in subjects:
        if subj.see_also_text:
            target_id = term_to_db_id.get(subj.see_also_text.lower())
            if target_id:
                cur.execute(
                    "UPDATE subject_terms SET see_also_term_id = ? WHERE id = ?",
                    (target_id, temp_to_db_id[subj.temp_id]),
                )

    conn.commit()
    conn.close()

    # Export 700 Markdown files and JSONL
    exp_jsonl_path = JSONL_DIR / "experiments.jsonl"
    with exp_jsonl_path.open("w", encoding="utf-8") as jf:
        for ed in experiments:
            sub = sub_by_id[ed.subsection_id]
            sec = sec_by_id[sub.section_id]
            meta = exp_meta[ed.id]

            # Markdown with YAML frontmatter
            fm_lines = [
                "---",
                f"id: {ed.id}",
                f"title: {_yaml_escape(ed.title)}",
                f"printed_page: {ed.printed_page}",
                f"pdf_page: {ed.pdf_page}",
                f"section_id: {sec.id}",
                f"section_roman: {_yaml_escape(sec.roman_numeral)}",
                f"section_title: {_yaml_escape(sec.title)}",
                f"subsection_id: {sub.id}",
                f"subsection_title: {_yaml_escape(sub.title)}",
                f"cross_refs: {sorted({xr.target_experiment_id for xr in ed.cross_refs})}",
                f"bib_refs: {sorted({br.bib_work_id for br in ed.bib_refs if br.bib_work_id in bib_ids})}",
                f"subjects: {json.dumps(sorted(set(meta['subjects'])), ensure_ascii=False)}",
                f"persons: {json.dumps(sorted(set(meta['persons'])), ensure_ascii=False)}",
                f"places: {json.dumps(sorted(set(meta['places'])), ensure_ascii=False)}",
                f"foreign_terms: {json.dumps(sorted(set(meta['foreign_terms'])), ensure_ascii=False)}",
                f"chronology: {json.dumps(sorted(set(meta['chronology'])), ensure_ascii=False)}",
                "---",
                "",
                f"# {ed.id:03d}. {ed.title}",
                "",
                f"*{sec.roman_numeral} – {sec.title} | {sub.title} (p. {ed.printed_page})*",
                "",
            ]

            for blk in ed.blocks:
                if blk.block_type == "paragraph":
                    if blk.lead_in and blk.content.startswith(blk.lead_in):
                        rest = blk.content[len(blk.lead_in) :].lstrip(". ")
                        fm_lines.append(f"**{blk.lead_in}.** {rest}")
                    else:
                        fm_lines.append(blk.content)
                    fm_lines.append("")
                elif blk.block_type == "list":
                    for it in blk.items:
                        fm_lines.append(f"{it.item_number:02d}. {it.content}")
                    fm_lines.append("")

            md_path = MD_DIR / f"exp-{ed.id:03d}.md"
            md_path.write_text("\n".join(fm_lines), encoding="utf-8")

            # JSONL record
            rec = {
                "id": ed.id,
                "title": ed.title,
                "printed_page": ed.printed_page,
                "pdf_page": ed.pdf_page,
                "section": {"id": sec.id, "roman_numeral": sec.roman_numeral, "title": sec.title},
                "subsection": {"id": sub.id, "title": sub.title},
                "blocks": [
                    {
                        "block_order": b.block_order,
                        "block_type": b.block_type,
                        "lead_in": b.lead_in,
                        "content": b.content,
                        "items": [{"item_number": it.item_number, "content": it.content} for it in b.items],
                    }
                    for b in ed.blocks
                ],
                "cross_refs": [
                    {"target_experiment_id": xr.target_experiment_id, "raw_citation": xr.raw_citation}
                    for xr in ed.cross_refs
                ],
                "bib_refs": sorted({br.bib_work_id for br in ed.bib_refs if br.bib_work_id in bib_ids}),
                "indices": {k: sorted(set(v)) for k, v in meta.items()},
            }
            jf.write(json.dumps(rec, ensure_ascii=False) + "\n")

    # Export indices.jsonl
    idx_jsonl_path = JSONL_DIR / "indices.jsonl"
    with idx_jsonl_path.open("w", encoding="utf-8") as ijf:
        for g in glossary:
            ijf.write(json.dumps({"type": "glossary", "term": g.term, "etymology": g.etymology, "definition": g.definition}, ensure_ascii=False) + "\n")
        for a in acronyms:
            ijf.write(json.dumps({"type": "acronym", "acronym": a.acronym, "meaning": a.meaning}, ensure_ascii=False) + "\n")
        for b in bib_works:
            ijf.write(json.dumps({"type": "bibliography", "id": b.id, "author": b.author, "title": b.title, "year": b.year, "raw_entry": b.raw_entry}, ensure_ascii=False) + "\n")
        for ft in foreign_terms:
            ijf.write(json.dumps({"type": "foreign_term", "term": ft.term, "language": ft.language, "translation": ft.translation, "thematic_section": ft.thematic_section, "refs": [{"experiment_id": r.experiment_id, "is_primary_ref": r.is_primary_ref} for r in ft.refs]}, ensure_ascii=False) + "\n")
        for ch in chronology:
            ijf.write(json.dumps({"type": "chronology", "historical_date": ch.historical_date, "description": ch.description, "refs": [{"experiment_id": r.experiment_id, "is_primary_ref": r.is_primary_ref} for r in ch.refs]}, ensure_ascii=False) + "\n")
        for pr in persons:
            ijf.write(json.dumps({"type": "person", "name": pr.name, "life_dates": pr.life_dates, "refs": [{"experiment_id": r.experiment_id, "is_primary_ref": r.is_primary_ref} for r in pr.refs]}, ensure_ascii=False) + "\n")
        for pl in places:
            ijf.write(json.dumps({"type": "place", "name": pl.name, "refs": [{"experiment_id": r.experiment_id, "is_primary_ref": r.is_primary_ref} for r in pl.refs]}, ensure_ascii=False) + "\n")
        for s in subjects:
            ijf.write(json.dumps({"type": "subject", "temp_id": s.temp_id, "parent_temp_id": s.parent_temp_id, "term": s.term, "see_also": s.see_also_text, "refs": [{"experiment_id": r.experiment_id, "is_primary_ref": r.is_primary_ref} for r in s.refs]}, ensure_ascii=False) + "\n")

    print("ETL pipeline completed successfully!")


if __name__ == "__main__":
    run_pipeline()
