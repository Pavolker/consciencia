"""Validation script for Consciencia ETL artifacts."""

from __future__ import annotations

import sqlite3
from pathlib import Path

DATA_DIR = Path("/home/paulovolker/Consciencia/data")
DB_PATH = DATA_DIR / "consciencia.db"
MD_DIR = DATA_DIR / "markdown"
JSONL_DIR = DATA_DIR / "jsonl"


def validate() -> None:
    assert DB_PATH.exists(), f"Missing DB: {DB_PATH}"
    conn = sqlite3.connect(str(DB_PATH))
    cur = conn.cursor()

    checks = [
        ("sections", 40),
        ("subsections", 100),
        ("experiments", 700),
        ("bibliography_works", 5116),
        ("persons", 491),
        ("places", 196),
        ("chronology_events", 100),
        ("foreign_terms", 275),
        ("glossary_terms", 280),
    ]

    print("=== SQLite Table Counts ===")
    all_ok = True
    for table, expected in checks:
        actual = cur.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
        status = "OK" if actual == expected else "DIFF"
        if actual != expected:
            all_ok = False
        print(f"  {table:<24} {actual:>6} (expected {expected:>6}) [{status}]")

    # Additional structural counts
    exps_with_list = cur.execute(
        "SELECT COUNT(DISTINCT experiment_id) FROM experiment_blocks WHERE block_type = 'list'"
    ).fetchone()[0]
    total_items = cur.execute("SELECT COUNT(*) FROM experiment_list_items").fetchone()[0]
    total_subjects = cur.execute("SELECT COUNT(*) FROM subject_terms").fetchone()[0]
    total_cross_refs = cur.execute("SELECT COUNT(*) FROM experiment_cross_refs").fetchone()[0]
    total_bib_refs = cur.execute("SELECT COUNT(*) FROM experiment_bib_refs").fetchone()[0]
    fts_count = cur.execute("SELECT COUNT(*) FROM experiments_fts").fetchone()[0]
    fts_sample = cur.execute(
        "SELECT COUNT(*) FROM experiments_fts WHERE experiments_fts MATCH 'projeciologia'"
    ).fetchone()[0]

    # Check 1:1 invariant
    bad_inv = cur.execute(
        "SELECT COUNT(*) FROM experiments WHERE id != printed_page - 64 OR pdf_page != printed_page + 1"
    ).fetchone()[0]

    total_acronyms = cur.execute("SELECT COUNT(*) FROM acronyms").fetchone()[0]
    print(f"  {'acronyms':<24} {total_acronyms:>6} (brief ~    146)")
    print(f"  {'exps_with_list':<24} {exps_with_list:>6} (expected    698)")
    print(f"  {'experiment_list_items':<24} {total_items:>6} (brief ~  10615)")
    print(f"  {'subject_terms':<24} {total_subjects:>6} (brief ~   4458)")
    print(f"  {'experiment_cross_refs':<24} {total_cross_refs:>6}")
    print(f"  {'experiment_bib_refs':<24} {total_bib_refs:>6}")
    print(f"  {'experiments_fts':<24} {fts_count:>6} (FTS match 'projeciologia': {fts_sample})")
    print(f"  {'invariant_violations':<24} {bad_inv:>6} (expected      0)")

    # Check Markdown & JSONL files
    md_files = list(MD_DIR.glob("exp-*.md"))
    exp_jsonl = JSONL_DIR / "experiments.jsonl"
    idx_jsonl = JSONL_DIR / "indices.jsonl"
    exp_jsonl_lines = sum(1 for _ in exp_jsonl.open("r", encoding="utf-8")) if exp_jsonl.exists() else 0
    idx_jsonl_lines = sum(1 for _ in idx_jsonl.open("r", encoding="utf-8")) if idx_jsonl.exists() else 0

    print("\n=== File Exports ===")
    print(f"  Markdown files: {len(md_files)} (expected 700)")
    print(f"  experiments.jsonl lines: {exp_jsonl_lines} (expected 700)")
    print(f"  indices.jsonl lines: {idx_jsonl_lines}")

    conn.close()
    assert all_ok, "One or more exact table count checks failed!"
    assert total_acronyms >= 146, f"Expected >= 146 acronyms, got {total_acronyms}"
    assert total_items >= 10615, f"Expected >= 10615 list items, got {total_items}"
    assert total_subjects >= 4458, f"Expected >= 4458 subject terms, got {total_subjects}"
    assert exps_with_list == 698, f"Expected 698 experiments with list, got {exps_with_list}"
    assert bad_inv == 0, f"Invariant violations: {bad_inv}"
    assert len(md_files) == 700, f"Expected 700 markdown files, got {len(md_files)}"
    assert exp_jsonl_lines == 700, f"Expected 700 JSONL lines, got {exp_jsonl_lines}"
    print("\nALL VALIDATION CHECKS PASSED!")


if __name__ == "__main__":
    validate()
