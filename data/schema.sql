-- Schema for 700 Experimentos da Conscienciologia (SQLite + FTS5)
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS sections (
    id INTEGER PRIMARY KEY,
    roman_numeral TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subsections (
    id INTEGER PRIMARY KEY,
    section_id INTEGER NOT NULL REFERENCES sections(id),
    title TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS experiments (
    id INTEGER PRIMARY KEY,
    subsection_id INTEGER REFERENCES subsections(id),
    printed_page INTEGER NOT NULL UNIQUE,
    pdf_page INTEGER NOT NULL UNIQUE,
    title TEXT NOT NULL,
    raw_text TEXT NOT NULL,
    CHECK (id = printed_page - 64)
);

CREATE TABLE IF NOT EXISTS experiment_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    block_order INTEGER NOT NULL,
    block_type TEXT NOT NULL, -- 'paragraph', 'list', 'callout', etc.
    lead_in TEXT,
    content TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS experiment_list_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    block_id INTEGER NOT NULL REFERENCES experiment_blocks(id),
    item_number INTEGER NOT NULL,
    content TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS glossary_terms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    term TEXT NOT NULL,
    etymology TEXT,
    definition TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS acronyms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    acronym TEXT NOT NULL,
    meaning TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bibliography_works (
    id INTEGER PRIMARY KEY,
    raw_entry TEXT NOT NULL,
    author TEXT,
    title TEXT,
    year TEXT
);

CREATE TABLE IF NOT EXISTS foreign_terms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    term TEXT NOT NULL,
    language TEXT,
    translation TEXT,
    thematic_section TEXT
);

CREATE TABLE IF NOT EXISTS chronology_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    historical_date TEXT NOT NULL,
    description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS persons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    life_dates TEXT
);

CREATE TABLE IF NOT EXISTS places (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subject_terms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_id INTEGER REFERENCES subject_terms(id),
    term TEXT NOT NULL,
    see_also_term_id INTEGER REFERENCES subject_terms(id)
);

-- N:M relation tables
CREATE TABLE IF NOT EXISTS experiment_foreign_terms (
    experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    foreign_term_id INTEGER NOT NULL REFERENCES foreign_terms(id),
    is_primary_ref INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (experiment_id, foreign_term_id)
);

CREATE TABLE IF NOT EXISTS experiment_chronology (
    experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    chronology_event_id INTEGER NOT NULL REFERENCES chronology_events(id),
    is_primary_ref INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (experiment_id, chronology_event_id)
);

CREATE TABLE IF NOT EXISTS experiment_persons (
    experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    person_id INTEGER NOT NULL REFERENCES persons(id),
    is_primary_ref INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (experiment_id, person_id)
);

CREATE TABLE IF NOT EXISTS experiment_places (
    experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    place_id INTEGER NOT NULL REFERENCES places(id),
    is_primary_ref INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (experiment_id, place_id)
);

CREATE TABLE IF NOT EXISTS experiment_subjects (
    experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    subject_term_id INTEGER NOT NULL REFERENCES subject_terms(id),
    is_primary_ref INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (experiment_id, subject_term_id)
);

CREATE TABLE IF NOT EXISTS experiment_cross_refs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    target_experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    source_block_id INTEGER REFERENCES experiment_blocks(id),
    raw_citation TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS experiment_bib_refs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    experiment_id INTEGER NOT NULL REFERENCES experiments(id),
    bib_work_id INTEGER NOT NULL REFERENCES bibliography_works(id),
    source_block_id INTEGER REFERENCES experiment_blocks(id)
);

-- Indexes for fast joins
CREATE INDEX IF NOT EXISTS idx_subsections_section ON subsections(section_id);
CREATE INDEX IF NOT EXISTS idx_experiments_subsection ON experiments(subsection_id);
CREATE INDEX IF NOT EXISTS idx_blocks_experiment ON experiment_blocks(experiment_id);
CREATE INDEX IF NOT EXISTS idx_list_items_block ON experiment_list_items(block_id);
CREATE INDEX IF NOT EXISTS idx_subject_parent ON subject_terms(parent_id);
CREATE INDEX IF NOT EXISTS idx_cross_refs_source ON experiment_cross_refs(source_experiment_id);
CREATE INDEX IF NOT EXISTS idx_cross_refs_target ON experiment_cross_refs(target_experiment_id);
CREATE INDEX IF NOT EXISTS idx_bib_refs_exp ON experiment_bib_refs(experiment_id);
CREATE INDEX IF NOT EXISTS idx_bib_refs_work ON experiment_bib_refs(bib_work_id);

-- FTS5 virtual table for full-text search
CREATE VIRTUAL TABLE IF NOT EXISTS experiments_fts USING fts5(
    experiment_id UNINDEXED,
    title,
    clean_text,
    items_text,
    tokenize = 'unicode61 remove_diacritics 1'
);
