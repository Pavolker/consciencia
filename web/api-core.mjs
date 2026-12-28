import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const _moduleDir = path.dirname(fileURLToPath(import.meta.url));
const CANDIDATE_DB_PATHS = [
  process.env.CONSCIENCIA_DB_PATH,
  path.join(_moduleDir, '../data/consciencia.db'),
  path.join(process.cwd(), 'data/consciencia.db'),
  '/home/paulovolker/Consciencia/data/consciencia.db',
].filter(Boolean);

const DB_PATH = CANDIDATE_DB_PATHS.find((p) => fs.existsSync(p));
if (!DB_PATH) {
  throw new Error('consciencia.db não encontrado. Caminhos testados: ' + CANDIDATE_DB_PATHS.join(', '));
}

const db = new DatabaseSync(DB_PATH, { readOnly: true });


function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function buildFtsQuery(raw) {
  const tokens = normalizeText(raw)
    .replace(/[^\p{L}\p{N}_]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"*`).join(' OR ');
}

function getStats() {
  const counts = {
    sections: db.prepare('SELECT COUNT(*) AS c FROM sections').get().c,
    subsections: db.prepare('SELECT COUNT(*) AS c FROM subsections').get().c,
    experiments: db.prepare('SELECT COUNT(*) AS c FROM experiments').get().c,
    blocks: db.prepare('SELECT COUNT(*) AS c FROM experiment_blocks').get().c,
    list_items: db.prepare('SELECT COUNT(*) AS c FROM experiment_list_items').get().c,
    test_blocks: db.prepare("SELECT COUNT(*) AS c FROM experiment_blocks WHERE LOWER(COALESCE(lead_in, '')) LIKE 'teste%' OR block_type = 'test'").get().c,
    cross_refs: db.prepare('SELECT COUNT(*) AS c FROM experiment_cross_refs').get().c,
    bib_refs: db.prepare('SELECT COUNT(*) AS c FROM experiment_bib_refs').get().c,
    indices: {
      sections: db.prepare('SELECT COUNT(*) AS c FROM sections').get().c,
      subsections: db.prepare('SELECT COUNT(*) AS c FROM subsections').get().c,
      general_index: db.prepare('SELECT COUNT(*) AS c FROM experiments').get().c,
      glossary_terms: db.prepare('SELECT COUNT(*) AS c FROM glossary_terms').get().c,
      acronyms: db.prepare('SELECT COUNT(*) AS c FROM acronyms').get().c,
      bibliography_works: db.prepare('SELECT COUNT(*) AS c FROM bibliography_works').get().c,
      foreign_terms: db.prepare('SELECT COUNT(*) AS c FROM foreign_terms').get().c,
      chronology_events: db.prepare('SELECT COUNT(*) AS c FROM chronology_events').get().c,
      persons: db.prepare('SELECT COUNT(*) AS c FROM persons').get().c,
      places: db.prepare('SELECT COUNT(*) AS c FROM places').get().c,
      subject_terms: db.prepare('SELECT COUNT(*) AS c FROM subject_terms').get().c,
    },
    indices_total: 11,
  };
  return counts;
}

function searchExperiments(params) {
  const q = (params.get('q') || '').trim();
  const sectionId = params.get('section_id') ? Number(params.get('section_id')) : null;
  const subsectionId = params.get('subsection_id') ? Number(params.get('subsection_id')) : null;
  const indexType = (params.get('index_type') || '').trim();
  const indexId = params.get('index_id') ? Number(params.get('index_id')) : null;
  const limit = Math.min(100, Math.max(1, Number(params.get('limit') || 30)));
  const sort = (params.get('sort') || params.get('order') || 'id').toLowerCase();
  const isRelevance = sort === 'relevance' || sort === 'rank';

  const where = [];
  const bindings = [];

  if (sectionId && Number.isInteger(sectionId)) {
    where.push('s.id = ?');
    bindings.push(sectionId);
  }
  if (subsectionId && Number.isInteger(subsectionId)) {
    where.push('sub.id = ?');
    bindings.push(subsectionId);
  }

  // Optional filter by index linkage
  if (indexType && indexId && Number.isInteger(indexId)) {
    const linkMap = {
      subject_terms: 'EXISTS (SELECT 1 FROM experiment_subjects es WHERE es.experiment_id = e.id AND es.subject_term_id = ?)',
      persons: 'EXISTS (SELECT 1 FROM experiment_persons ep WHERE ep.experiment_id = e.id AND ep.person_id = ?)',
      places: 'EXISTS (SELECT 1 FROM experiment_places epl WHERE epl.experiment_id = e.id AND epl.place_id = ?)',
      chronology_events: 'EXISTS (SELECT 1 FROM experiment_chronology ec WHERE ec.experiment_id = e.id AND ec.chronology_event_id = ?)',
      foreign_terms: 'EXISTS (SELECT 1 FROM experiment_foreign_terms eft WHERE eft.experiment_id = e.id AND eft.foreign_term_id = ?)',
      bibliography_works: 'EXISTS (SELECT 1 FROM experiment_bib_refs ebr WHERE ebr.experiment_id = e.id AND ebr.bib_work_id = ?)',
    };
    if (linkMap[indexType]) {
      where.push(linkMap[indexType]);
      bindings.push(indexId);
    }
  } else if (indexType) {
    const existsMap = {
      subject_terms: 'EXISTS (SELECT 1 FROM experiment_subjects es WHERE es.experiment_id = e.id)',
      persons: 'EXISTS (SELECT 1 FROM experiment_persons ep WHERE ep.experiment_id = e.id)',
      places: 'EXISTS (SELECT 1 FROM experiment_places epl WHERE epl.experiment_id = e.id)',
      chronology_events: 'EXISTS (SELECT 1 FROM experiment_chronology ec WHERE ec.experiment_id = e.id)',
      foreign_terms: 'EXISTS (SELECT 1 FROM experiment_foreign_terms eft WHERE eft.experiment_id = e.id)',
      bibliography_works: 'EXISTS (SELECT 1 FROM experiment_bib_refs ebr WHERE ebr.experiment_id = e.id)',
      test_blocks: "EXISTS (SELECT 1 FROM experiment_blocks eb WHERE eb.experiment_id = e.id AND (LOWER(COALESCE(eb.lead_in, '')) LIKE 'teste%' OR eb.block_type = 'test'))",
    };
    if (existsMap[indexType]) {
      where.push(existsMap[indexType]);
    }
  }

  // Direct numeric ID search
  if (q && /^\d{1,3}$/.test(q)) {
    const expId = Number(q);
    if (expId >= 1 && expId <= 700) {
      where.push('e.id = ?');
      bindings.push(expId);
    }
  }

  const ftsQuery = q && !/^\d{1,3}$/.test(q) ? buildFtsQuery(q) : '';

  if (ftsQuery) {
    const whereSql = where.length ? `AND ${where.join(' AND ')}` : '';
    const sql = `
      SELECT
        e.id,
        e.title,
        e.printed_page,
        e.pdf_page,
        s.id AS section_id,
        s.roman_numeral AS section_roman,
        s.title AS section_title,
        sub.id AS subsection_id,
        sub.title AS subsection_title,
        bm25(experiments_fts, 4.0, 1.5, 1.0) AS rank_score,
        snippet(experiments_fts, 2, '<mark>', '</mark>', '...', 24) AS snippet,
        EXISTS (
          SELECT 1 FROM experiment_blocks eb
          WHERE eb.experiment_id = e.id AND (LOWER(COALESCE(eb.lead_in, '')) LIKE 'teste%' OR eb.block_type = 'test')
        ) AS has_test_block
      FROM experiments_fts
      JOIN experiments e ON e.id = CAST(experiments_fts.experiment_id AS INTEGER)
      JOIN subsections sub ON sub.id = e.subsection_id
      JOIN sections s ON s.id = sub.section_id
      WHERE experiments_fts MATCH ?
      ${whereSql}
      ORDER BY ${isRelevance ? 'rank_score ASC, e.id ASC' : 'e.id ASC'}
      LIMIT ?
    `;
    try {
      const rows = db.prepare(sql).all(ftsQuery, ...bindings, limit);
      if (rows.length > 0) {
        return { query: q, mode: 'fts5_bm25', sort: isRelevance ? 'relevance' : 'id', count: rows.length, results: rows };
      }
    } catch {
      // Fallback to LIKE below
    }
  }

  if (q && !/^\d{1,3}$/.test(q)) {
    where.push('(LOWER(e.title) LIKE ? OR LOWER(e.raw_text) LIKE ?)');
    const like = `%${q.toLowerCase()}%`;
    bindings.push(like, like);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sql = `
    SELECT
      e.id,
      e.title,
      e.printed_page,
      e.pdf_page,
      s.id AS section_id,
      s.roman_numeral AS section_roman,
      s.title AS section_title,
      sub.id AS subsection_id,
      sub.title AS subsection_title,
      0 AS rank_score,
      substr(replace(e.raw_text, char(10), ' '), 1, 220) AS snippet,
      EXISTS (
        SELECT 1 FROM experiment_blocks eb
        WHERE eb.experiment_id = e.id AND (LOWER(COALESCE(eb.lead_in, '')) LIKE 'teste%' OR eb.block_type = 'test')
      ) AS has_test_block
    FROM experiments e
    JOIN subsections sub ON sub.id = e.subsection_id
    JOIN sections s ON s.id = sub.section_id
    ${whereSql}
    ORDER BY e.id ASC
    LIMIT ?
  `;
  const rows = db.prepare(sql).all(...bindings, limit);
  return { query: q, mode: q ? 'like_fallback' : 'browse', sort: isRelevance ? 'relevance' : 'id', count: rows.length, results: rows };
}

function getExperiment(id) {
  const exp = db.prepare(`
    SELECT
      e.id,
      e.title,
      e.printed_page,
      e.pdf_page,
      e.raw_text,
      s.id AS section_id,
      s.roman_numeral AS section_roman,
      s.title AS section_title,
      sub.id AS subsection_id,
      sub.title AS subsection_title
    FROM experiments e
    JOIN subsections sub ON sub.id = e.subsection_id
    JOIN sections s ON s.id = sub.section_id
    WHERE e.id = ?
  `).get(id);

  if (!exp) return null;

  const blocks = db.prepare(`
    SELECT id, block_order, block_type, lead_in, content
    FROM experiment_blocks
    WHERE experiment_id = ?
    ORDER BY block_order ASC
  `).all(id);

  const listItemsStmt = db.prepare(`
    SELECT id, item_number, content
    FROM experiment_list_items
    WHERE block_id = ?
    ORDER BY item_number ASC
  `);

  const enrichedBlocks = blocks.map((b) => ({
    ...b,
    items: b.block_type === 'list' ? listItemsStmt.all(b.id) : [],
  }));

  const crossRefsOutgoing = db.prepare(`
    SELECT ecr.id, ecr.target_experiment_id, ecr.source_block_id, ecr.raw_citation,
           t.title AS target_title, t.printed_page AS target_printed_page
    FROM experiment_cross_refs ecr
    JOIN experiments t ON t.id = ecr.target_experiment_id
    WHERE ecr.source_experiment_id = ?
    ORDER BY ecr.target_experiment_id ASC
  `).all(id);

  const crossRefsIncoming = db.prepare(`
    SELECT ecr.id, ecr.source_experiment_id, ecr.raw_citation,
           s.title AS source_title, s.printed_page AS source_printed_page
    FROM experiment_cross_refs ecr
    JOIN experiments s ON s.id = ecr.source_experiment_id
    WHERE ecr.target_experiment_id = ?
    ORDER BY ecr.source_experiment_id ASC
  `).all(id);

  const bibRefs = db.prepare(`
    SELECT ebr.id, ebr.bib_work_id, ebr.source_block_id,
           bw.raw_entry, bw.author, bw.title, bw.year
    FROM experiment_bib_refs ebr
    JOIN bibliography_works bw ON bw.id = ebr.bib_work_id
    WHERE ebr.experiment_id = ?
    ORDER BY bw.id ASC
  `).all(id);

  const subjects = db.prepare(`
    SELECT st.id, st.term, st.parent_id, es.is_primary_ref
    FROM experiment_subjects es
    JOIN subject_terms st ON st.id = es.subject_term_id
    WHERE es.experiment_id = ?
    ORDER BY es.is_primary_ref DESC, st.term ASC
  `).all(id);

  const persons = db.prepare(`
    SELECT p.id, p.name, p.life_dates, ep.is_primary_ref
    FROM experiment_persons ep
    JOIN persons p ON p.id = ep.person_id
    WHERE ep.experiment_id = ?
    ORDER BY ep.is_primary_ref DESC, p.name ASC
  `).all(id);

  const places = db.prepare(`
    SELECT pl.id, pl.name, epl.is_primary_ref
    FROM experiment_places epl
    JOIN places pl ON pl.id = epl.place_id
    WHERE epl.experiment_id = ?
    ORDER BY epl.is_primary_ref DESC, pl.name ASC
  `).all(id);

  const chronology = db.prepare(`
    SELECT ce.id, ce.historical_date, ce.description, ec.is_primary_ref
    FROM experiment_chronology ec
    JOIN chronology_events ce ON ce.id = ec.chronology_event_id
    WHERE ec.experiment_id = ?
    ORDER BY ce.historical_date ASC
  `).all(id);

  const foreignTerms = db.prepare(`
    SELECT ft.id, ft.term, ft.language, ft.translation, ft.thematic_section, eft.is_primary_ref
    FROM experiment_foreign_terms eft
    JOIN foreign_terms ft ON ft.id = eft.foreign_term_id
    WHERE eft.experiment_id = ?
    ORDER BY ft.term ASC
  `).all(id);

  return {
    ...exp,
    blocks: enrichedBlocks,
    cross_refs_outgoing: crossRefsOutgoing,
    cross_refs_incoming: crossRefsIncoming,
    bib_refs: bibRefs,
    indices: {
      subjects,
      persons,
      places,
      chronology,
      foreign_terms: foreignTerms,
    },
  };
}

function getGraph(centerId, hops = 2) {
  const centerExp = db.prepare(`
    SELECT e.id, e.title, e.printed_page, s.roman_numeral AS section_roman, s.title AS section_title
    FROM experiments e
    JOIN subsections sub ON sub.id = e.subsection_id
    JOIN sections s ON s.id = sub.section_id
    WHERE e.id = ?
  `).get(centerId);

  if (!centerExp) return null;

  const nodesMap = new Map();
  const edges = [];
  const edgeKeys = new Set();

  function addNode(node) {
    if (!nodesMap.has(node.key)) {
      nodesMap.set(node.key, node);
    }
  }

  function addEdge(source, target, type, label) {
    const k = `${source}->${target}:${type}:${label}`;
    if (!edgeKeys.has(k)) {
      edgeKeys.add(k);
      edges.push({ source, target, type, label });
    }
  }

  const centerKey = `exp:${centerExp.id}`;
  addNode({
    key: centerKey,
    id: centerExp.id,
    type: 'experiment',
    label: `#${String(centerExp.id).padStart(2, '0')} ${centerExp.title}`,
    subtitle: `${centerExp.section_roman} • Pág. ${centerExp.printed_page}`,
    center: true,
    hop: 0,
  });

  // Attach entities directly linked to center experiment
  const subjects = db.prepare(`
    SELECT st.id, st.term FROM experiment_subjects es
    JOIN subject_terms st ON st.id = es.subject_term_id
    WHERE es.experiment_id = ? LIMIT 8
  `).all(centerId);
  for (const s of subjects) {
    const key = `subj:${s.id}`;
    addNode({ key, id: s.id, type: 'subject', label: s.term, subtitle: 'Assunto', hop: 1 });
    addEdge(centerKey, key, 'subject', 'Assunto');
  }

  const persons = db.prepare(`
    SELECT p.id, p.name, p.life_dates FROM experiment_persons ep
    JOIN persons p ON p.id = ep.person_id
    WHERE ep.experiment_id = ? LIMIT 6
  `).all(centerId);
  for (const p of persons) {
    const key = `person:${p.id}`;
    addNode({ key, id: p.id, type: 'person', label: p.name, subtitle: p.life_dates || 'Personalidade', hop: 1 });
    addEdge(centerKey, key, 'person', 'Pessoa');
  }

  const places = db.prepare(`
    SELECT pl.id, pl.name FROM experiment_places epl
    JOIN places pl ON pl.id = epl.place_id
    WHERE epl.experiment_id = ? LIMIT 6
  `).all(centerId);
  for (const pl of places) {
    const key = `place:${pl.id}`;
    addNode({ key, id: pl.id, type: 'place', label: pl.name, subtitle: 'Lugar', hop: 1 });
    addEdge(centerKey, key, 'place', 'Lugar');
  }

  const chrono = db.prepare(`
    SELECT ce.id, ce.historical_date, ce.description FROM experiment_chronology ec
    JOIN chronology_events ce ON ce.id = ec.chronology_event_id
    WHERE ec.experiment_id = ? LIMIT 5
  `).all(centerId);
  for (const c of chrono) {
    const key = `chrono:${c.id}`;
    addNode({ key, id: c.id, type: 'chronology', label: c.historical_date, subtitle: c.description.slice(0, 60), hop: 1 });
    addEdge(centerKey, key, 'chronology', 'Data');
  }

  const foreigns = db.prepare(`
    SELECT ft.id, ft.term, ft.language FROM experiment_foreign_terms eft
    JOIN foreign_terms ft ON ft.id = eft.foreign_term_id
    WHERE eft.experiment_id = ? LIMIT 5
  `).all(centerId);
  for (const f of foreigns) {
    const key = `foreign:${f.id}`;
    addNode({ key, id: f.id, type: 'foreign', label: f.term, subtitle: f.language || 'Estrangeirismo', hop: 1 });
    addEdge(centerKey, key, 'foreign', 'Estrangeirismo');
  }

  const bibs = db.prepare(`
    SELECT bw.id, bw.author, bw.title, bw.year FROM experiment_bib_refs ebr
    JOIN bibliography_works bw ON bw.id = ebr.bib_work_id
    WHERE ebr.experiment_id = ? LIMIT 5
  `).all(centerId);
  for (const b of bibs) {
    const key = `bib:${b.id}`;
    addNode({
      key,
      id: b.id,
      type: 'bibliography',
      label: b.author ? `${b.author} (${b.year || 's/d'})` : (b.title || `Obra #${b.id}`).slice(0, 36),
      subtitle: (b.title || '').slice(0, 70),
      hop: 1,
    });
    addEdge(centerKey, key, 'bibliography', 'V. Bib.');
  }

  // BFS for neighbor experiments via cross-refs (and shared subjects if few cross-refs)
  const visitedExp = new Set([centerId]);
  let frontier = [centerId];
  const maxHops = Math.min(3, Math.max(1, hops));

  const outStmt = db.prepare(`
    SELECT t.id, t.title, t.printed_page, s.roman_numeral AS section_roman, ecr.raw_citation
    FROM experiment_cross_refs ecr
    JOIN experiments t ON t.id = ecr.target_experiment_id
    JOIN subsections sub ON sub.id = t.subsection_id
    JOIN sections s ON s.id = sub.section_id
    WHERE ecr.source_experiment_id = ?
    LIMIT 10
  `);
  const inStmt = db.prepare(`
    SELECT src.id, src.title, src.printed_page, s.roman_numeral AS section_roman, ecr.raw_citation
    FROM experiment_cross_refs ecr
    JOIN experiments src ON src.id = ecr.source_experiment_id
    JOIN subsections sub ON sub.id = src.subsection_id
    JOIN sections s ON s.id = sub.section_id
    WHERE ecr.target_experiment_id = ?
    LIMIT 10
  `);

  for (let h = 1; h <= maxHops; h++) {
    const nextFrontier = [];
    for (const expId of frontier) {
      const fromKey = `exp:${expId}`;
      for (const row of outStmt.all(expId)) {
        const toKey = `exp:${row.id}`;
        addNode({
          key: toKey,
          id: row.id,
          type: 'experiment',
          label: `#${String(row.id).padStart(2, '0')} ${row.title}`,
          subtitle: `${row.section_roman} • Pág. ${row.printed_page}`,
          hop: h,
        });
        addEdge(fromKey, toKey, 'cross_ref', row.raw_citation || `V. Pág. ${row.printed_page}`);
        if (!visitedExp.has(row.id) && nodesMap.size < 45) {
          visitedExp.add(row.id);
          nextFrontier.push(row.id);
        }
      }
      for (const row of inStmt.all(expId)) {
        const toKey = `exp:${row.id}`;
        addNode({
          key: toKey,
          id: row.id,
          type: 'experiment',
          label: `#${String(row.id).padStart(2, '0')} ${row.title}`,
          subtitle: `${row.section_roman} • Pág. ${row.printed_page}`,
          hop: h,
        });
        addEdge(toKey, fromKey, 'cross_ref', row.raw_citation || 'Remissão');
        if (!visitedExp.has(row.id) && nodesMap.size < 45) {
          visitedExp.add(row.id);
          nextFrontier.push(row.id);
        }
      }
    }
    frontier = nextFrontier;
    if (frontier.length === 0) break;
  }

  // If sparse cross-refs, add related experiments sharing primary subjects
  if (visitedExp.size < 4 && subjects.length > 0) {
    const sharedExps = db.prepare(`
      SELECT DISTINCT e.id, e.title, e.printed_page, s.roman_numeral AS section_roman, st.id AS subj_id
      FROM experiment_subjects es
      JOIN experiments e ON e.id = es.experiment_id
      JOIN subsections sub ON sub.id = e.subsection_id
      JOIN sections s ON s.id = sub.section_id
      JOIN subject_terms st ON st.id = es.subject_term_id
      WHERE es.subject_term_id = ? AND e.id != ?
      LIMIT 5
    `).all(subjects[0].id, centerId);
    for (const r of sharedExps) {
      const eKey = `exp:${r.id}`;
      addNode({
        key: eKey,
        id: r.id,
        type: 'experiment',
        label: `#${String(r.id).padStart(2, '0')} ${r.title}`,
        subtitle: `${r.section_roman} • Pág. ${r.printed_page}`,
        hop: 2,
      });
      addEdge(`subj:${r.subj_id}`, eKey, 'subject', 'Compartilha');
    }
  }

  return {
    center_experiment_id: centerId,
    hops: maxHops,
    nodes: Array.from(nodesMap.values()),
    edges,
  };
}

function queryIndex(type, q, limit, offset) {
  const safeLimit = Math.min(200, Math.max(1, limit || 50));
  const safeOffset = Math.max(0, offset || 0);
  const like = q ? `%${q.toLowerCase()}%` : null;

  const queries = {
    sections: {
      count: 'SELECT COUNT(*) AS c FROM sections',
      list: `
        SELECT s.id, s.roman_numeral, s.title,
               COUNT(DISTINCT sub.id) AS subsection_count,
               COUNT(DISTINCT e.id) AS experiment_count
        FROM sections s
        LEFT JOIN subsections sub ON sub.section_id = s.id
        LEFT JOIN experiments e ON e.subsection_id = sub.id
        ${like ? 'WHERE LOWER(s.title) LIKE ? OR LOWER(s.roman_numeral) LIKE ?' : ''}
        GROUP BY s.id
        ORDER BY s.id ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like, like] : [],
    },
    subsections: {
      count: 'SELECT COUNT(*) AS c FROM subsections',
      list: `
        SELECT sub.id, sub.section_id, s.roman_numeral AS section_roman, s.title AS section_title,
               sub.title, COUNT(e.id) AS experiment_count
        FROM subsections sub
        JOIN sections s ON s.id = sub.section_id
        LEFT JOIN experiments e ON e.subsection_id = sub.id
        ${like ? 'WHERE LOWER(sub.title) LIKE ? OR LOWER(s.title) LIKE ?' : ''}
        GROUP BY sub.id
        ORDER BY sub.id ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like, like] : [],
    },
    general_index: {
      count: 'SELECT COUNT(*) AS c FROM experiments',
      list: `
        SELECT e.id, e.title, e.printed_page, e.pdf_page,
               s.roman_numeral AS section_roman, s.title AS section_title, sub.title AS subsection_title
        FROM experiments e
        JOIN subsections sub ON sub.id = e.subsection_id
        JOIN sections s ON s.id = sub.section_id
        ${like ? 'WHERE LOWER(e.title) LIKE ?' : ''}
        ORDER BY e.id ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like] : [],
    },
    glossary_terms: {
      count: 'SELECT COUNT(*) AS c FROM glossary_terms',
      list: `
        SELECT id, term, etymology, definition
        FROM glossary_terms
        ${like ? 'WHERE LOWER(term) LIKE ? OR LOWER(definition) LIKE ?' : ''}
        ORDER BY term ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like, like] : [],
    },
    acronyms: {
      count: 'SELECT COUNT(*) AS c FROM acronyms',
      list: `
        SELECT id, acronym, meaning
        FROM acronyms
        ${like ? 'WHERE LOWER(acronym) LIKE ? OR LOWER(meaning) LIKE ?' : ''}
        ORDER BY acronym ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like, like] : [],
    },
    bibliography_works: {
      count: 'SELECT COUNT(*) AS c FROM bibliography_works',
      list: `
        SELECT id, raw_entry, author, title, year
        FROM bibliography_works
        ${like ? 'WHERE LOWER(raw_entry) LIKE ? OR LOWER(COALESCE(author, "")) LIKE ? OR LOWER(COALESCE(title, "")) LIKE ?' : ''}
        ORDER BY id ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like, like, like] : [],
    },
    foreign_terms: {
      count: 'SELECT COUNT(*) AS c FROM foreign_terms',
      list: `
        SELECT ft.id, ft.term, ft.language, ft.translation, ft.thematic_section,
               COUNT(eft.experiment_id) AS experiment_count
        FROM foreign_terms ft
        LEFT JOIN experiment_foreign_terms eft ON eft.foreign_term_id = ft.id
        ${like ? 'WHERE LOWER(ft.term) LIKE ? OR LOWER(COALESCE(ft.translation, "")) LIKE ? OR LOWER(COALESCE(ft.language, "")) LIKE ?' : ''}
        GROUP BY ft.id
        ORDER BY ft.term ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like, like, like] : [],
    },
    chronology_events: {
      count: 'SELECT COUNT(*) AS c FROM chronology_events',
      list: `
        SELECT ce.id, ce.historical_date, ce.description,
               COUNT(ec.experiment_id) AS experiment_count
        FROM chronology_events ce
        LEFT JOIN experiment_chronology ec ON ec.chronology_event_id = ce.id
        ${like ? 'WHERE LOWER(ce.historical_date) LIKE ? OR LOWER(ce.description) LIKE ?' : ''}
        GROUP BY ce.id
        ORDER BY ce.id ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like, like] : [],
    },
    persons: {
      count: 'SELECT COUNT(*) AS c FROM persons',
      list: `
        SELECT p.id, p.name, p.life_dates, COUNT(ep.experiment_id) AS experiment_count
        FROM persons p
        LEFT JOIN experiment_persons ep ON ep.person_id = p.id
        ${like ? 'WHERE LOWER(p.name) LIKE ?' : ''}
        GROUP BY p.id
        ORDER BY p.name ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like] : [],
    },
    places: {
      count: 'SELECT COUNT(*) AS c FROM places',
      list: `
        SELECT pl.id, pl.name, COUNT(epl.experiment_id) AS experiment_count
        FROM places pl
        LEFT JOIN experiment_places epl ON epl.place_id = pl.id
        ${like ? 'WHERE LOWER(pl.name) LIKE ?' : ''}
        GROUP BY pl.id
        ORDER BY pl.name ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like] : [],
    },
    subject_terms: {
      count: 'SELECT COUNT(*) AS c FROM subject_terms',
      list: `
        SELECT st.id, st.parent_id, st.term, COUNT(es.experiment_id) AS experiment_count
        FROM subject_terms st
        LEFT JOIN experiment_subjects es ON es.subject_term_id = st.id
        ${like ? 'WHERE LOWER(st.term) LIKE ?' : ''}
        GROUP BY st.id
        ORDER BY experiment_count DESC, st.term ASC
        LIMIT ? OFFSET ?
      `,
      params: like ? [like] : [],
    },
  };

  const aliases = {
    experiments: 'general_index',
    glossary: 'glossary_terms',
    bibliography: 'bibliography_works',
    chronology: 'chronology_events',
    subjects: 'subject_terms',
    foreign: 'foreign_terms',
  };

  const resolvedType = aliases[type] || type;
  const spec = queries[resolvedType];
  if (!spec) return null;

  const total = db.prepare(spec.count).get().c;
  const items = db.prepare(spec.list).all(...spec.params, safeLimit, safeOffset);

  return {
    type: resolvedType,
    query: q || '',
    total,
    limit: safeLimit,
    offset: safeOffset,
    items,
  };
}

function normalizeScore(val) {
  const n = Number(val);
  if (Number.isNaN(n)) return 0.5;
  if (n <= 1) return Math.max(0, n);
  if (n <= 5) return n / 5;
  return Math.min(1, n / 10);
}

function evaluateDecision(payload = {}) {
  const text = String(payload.text || '').trim();
  const answeredRaw = payload.answered_experiments || {};
  const currentScoresRaw = payload.current_scores || {};
  const knownSections = Array.isArray(payload.known_sections) ? payload.known_sections.map(Number) : [];
  const focusAreas = Array.isArray(payload.focus_areas) ? payload.focus_areas.map((f) => String(f).toLowerCase().trim()).filter(Boolean) : [];
  const maxRecs = Math.min(30, Math.max(1, Number(payload.max_recommendations || 12)));

  const answeredMap = new Map();
  for (const [k, v] of Object.entries(answeredRaw)) {
    const id = Number(k);
    if (Number.isInteger(id) && id >= 1 && id <= 700) {
      answeredMap.set(id, normalizeScore(v));
    }
  }

  const sectionScoreOverride = new Map();
  for (const [k, v] of Object.entries(currentScoresRaw)) {
    const id = Number(k);
    if (Number.isInteger(id) && id >= 1) {
      sectionScoreOverride.set(id, normalizeScore(v));
    }
  }

  // If free-text narrative is provided, classify top sections & subsections via FTS5 BM25
  const textMatchedSections = new Map();
  const textMatchedSubsections = [];
  if (text) {
    const ftsQuery = buildFtsQuery(text);
    if (ftsQuery) {
      try {
        const hits = db.prepare(`
          SELECT e.id AS experiment_id, sub.id AS subsection_id, sub.title AS subsection_title,
                 s.id AS section_id, s.roman_numeral, s.title AS section_title,
                 bm25(experiments_fts, 4.0, 1.5, 1.0) AS rank_score
          FROM experiments_fts
          JOIN experiments e ON e.id = CAST(experiments_fts.experiment_id AS INTEGER)
          JOIN subsections sub ON sub.id = e.subsection_id
          JOIN sections s ON s.id = sub.section_id
          WHERE experiments_fts MATCH ?
          ORDER BY rank_score ASC
          LIMIT 25
        `).all(ftsQuery);

        const subAgg = new Map();
        for (const h of hits) {
          const relevance = Math.max(0.1, 1 / (1 + Math.abs(h.rank_score || 1)));
          textMatchedSections.set(h.section_id, (textMatchedSections.get(h.section_id) || 0) + relevance);
          const prev = subAgg.get(h.subsection_id) || {
            subsection_id: h.subsection_id,
            subsection_title: h.subsection_title,
            section_id: h.section_id,
            section_roman: h.roman_numeral,
            section_title: h.section_title,
            score: 0,
            matched_experiments: [],
          };
          prev.score += relevance;
          if (prev.matched_experiments.length < 4) prev.matched_experiments.push(h.experiment_id);
          subAgg.set(h.subsection_id, prev);
        }
        textMatchedSubsections.push(
          ...Array.from(subAgg.values())
            .sort((a, b) => b.score - a.score)
            .slice(0, 6)
            .map((x) => ({ ...x, score: Number(x.score.toFixed(3)) }))
        );
      } catch {
        // Ignore FTS edge errors
      }
    }
  }

  const sectionRows = db.prepare(`
    SELECT
      s.id AS section_id,
      s.roman_numeral,
      s.title AS section_title,
      COUNT(DISTINCT sub.id) AS subsection_count,
      COUNT(DISTINCT e.id) AS experiment_count,
      COUNT(DISTINCT CASE
        WHEN LOWER(COALESCE(eb.lead_in, '')) LIKE 'teste%' OR eb.block_type = 'test'
        THEN eb.id
      END) AS test_block_count
    FROM sections s
    LEFT JOIN subsections sub ON sub.section_id = s.id
    LEFT JOIN experiments e ON e.subsection_id = sub.id
    LEFT JOIN experiment_blocks eb ON eb.experiment_id = e.id
    GROUP BY s.id
    ORDER BY s.id ASC
  `).all();

  const expSectionRows = db.prepare(`
    SELECT e.id AS experiment_id, sub.section_id
    FROM experiments e
    JOIN subsections sub ON sub.id = e.subsection_id
  `).all();

  const answeredBySection = new Map();
  for (const row of expSectionRows) {
    const score = answeredMap.get(row.experiment_id);
    if (score !== undefined) {
      const list = answeredBySection.get(row.section_id) || [];
      list.push(score);
      answeredBySection.set(row.section_id, list);
    }
  }

  const totalExperiments = sectionRows.reduce((acc, s) => acc + s.experiment_count, 0) || 700;
  const totalTests = sectionRows.reduce((acc, s) => acc + s.test_block_count, 0) || 227;

  const sectionProfiles = sectionRows.map((s) => {
    const scores = answeredBySection.get(s.section_id) || [];
    const coverage = s.experiment_count > 0 ? scores.length / s.experiment_count : 0;
    const isFocus =
      (focusAreas.length > 0 && focusAreas.some((ft) => s.section_title.toLowerCase().includes(ft))) ||
      textMatchedSections.has(s.section_id);

    const textBoost = textMatchedSections.get(s.section_id) || 0;
    const estimatedScore =
      scores.length > 0
        ? scores.reduce((a, b) => a + b, 0) / scores.length
        : sectionScoreOverride.get(s.section_id) ??
          (knownSections.includes(s.section_id) ? 0.65 : 0.5);

    const densityNorm = (s.experiment_count / totalExperiments) * 40;
    const testNorm = (s.test_block_count / Math.max(1, totalTests)) * 40;
    const focusWeight = isFocus ? 1.5 + Math.min(1.0, textBoost * 0.25) : 1.0;
    const mcdaWeight = Number(((0.35 * densityNorm + 0.35 * testNorm + 0.3) * focusWeight).toFixed(4));
    const uncertainty = Number((1 - coverage).toFixed(4));

    return {
      section_id: s.section_id,
      roman_numeral: s.roman_numeral,
      title: s.section_title,
      subsection_count: s.subsection_count,
      experiment_count: s.experiment_count,
      test_block_count: s.test_block_count,
      answered_count: scores.length,
      coverage: Number(coverage.toFixed(4)),
      estimated_score: Number(estimatedScore.toFixed(4)),
      mcda_weight: mcdaWeight,
      epistemic_uncertainty: uncertainty,
      focus_match: isFocus,
      text_relevance: Number(textBoost.toFixed(3)),
    };
  });

  const weightSum = sectionProfiles.reduce((acc, s) => acc + s.mcda_weight, 0) || 1;
  const mcdaGlobalIndex = Number(
    (
      (sectionProfiles.reduce((acc, s) => acc + s.estimated_score * s.mcda_weight, 0) / weightSum) *
      100
    ).toFixed(2)
  );
  const globalCoverage = Number((answeredMap.size / Math.max(1, totalExperiments)).toFixed(4));

  const sectionProfileMap = new Map(sectionProfiles.map((sp) => [sp.section_id, sp]));

  const expCandidates = db.prepare(`
    SELECT
      e.id AS experiment_id,
      e.title,
      e.printed_page,
      s.id AS section_id,
      s.roman_numeral AS section_roman,
      s.title AS section_title,
      sub.id AS subsection_id,
      sub.title AS subsection_title,
      MAX(CASE
        WHEN LOWER(COALESCE(eb.lead_in, '')) LIKE 'teste%' OR eb.block_type = 'test'
        THEN 1 ELSE 0
      END) AS has_test_block,
      MAX(CASE
        WHEN LOWER(COALESCE(eb.lead_in, '')) LIKE 'teste%' OR eb.block_type = 'test'
        THEN eb.content ELSE NULL
      END) AS test_prompt,
      (
        SELECT COUNT(*) FROM experiment_cross_refs ecr
        WHERE ecr.source_experiment_id = e.id OR ecr.target_experiment_id = e.id
      ) AS cross_ref_degree
    FROM experiments e
    JOIN subsections sub ON sub.id = e.subsection_id
    JOIN sections s ON s.id = sub.section_id
    LEFT JOIN experiment_blocks eb ON eb.experiment_id = e.id
    GROUP BY e.id
  `).all();

  const textTokens = text
    ? normalizeText(text).split(/\s+/).filter((t) => t.length >= 3)
    : [];

  const voiCandidates = expCandidates
    .filter((c) => !answeredMap.has(c.experiment_id))
    .map((c) => {
      const sp = sectionProfileMap.get(c.section_id);
      const sectionWeight = sp ? sp.mcda_weight : 1.0;
      const uncertainty = sp ? sp.epistemic_uncertainty : 1.0;
      const testMultiplier = c.has_test_block ? 1.65 : 1.0;
      const centrality = 1 + Math.log1p(c.cross_ref_degree) * 0.25;
      const normTitle = normalizeText(`${c.title} ${c.subsection_title} ${c.section_title}`);
      const focusHit =
        (focusAreas.length > 0 && focusAreas.some((ft) => normTitle.includes(ft))) ||
        (textTokens.length > 0 && textTokens.some((tt) => normTitle.includes(tt)));
      const focusMultiplier = focusHit ? 1.5 : 1.0;

      const voiScore = Number(
        (sectionWeight * (0.4 + 0.6 * uncertainty) * testMultiplier * centrality * focusMultiplier).toFixed(4)
      );

      const promptSnippet = c.test_prompt
        ? c.test_prompt.replace(/\s+/g, ' ').trim().slice(0, 320)
        : null;

      return {
        experiment_id: c.experiment_id,
        printed_page: c.printed_page,
        title: c.title,
        section_id: c.section_id,
        section: `${c.section_roman} — ${c.section_title}`,
        subsection: c.subsection_title,
        voi_score: voiScore,
        has_test_block: Boolean(c.has_test_block),
        cross_ref_degree: c.cross_ref_degree,
        focus_match: focusHit,
        test_prompt: promptSnippet,
      };
    });

  voiCandidates.sort((a, b) => b.voi_score - a.voi_score);

  return {
    mcda_summary: {
      sections_total: sectionProfiles.length,
      subsections_total: sectionRows.reduce((acc, s) => acc + s.subsection_count, 0),
      experiments_total: totalExperiments,
      test_blocks_total: totalTests,
      answered_experiments_count: answeredMap.size,
      global_coverage: globalCoverage,
      mcda_conscienciometric_index: mcdaGlobalIndex,
    },
    classified_sections: sectionProfiles
      .filter((s) => s.text_relevance > 0 || s.focus_match)
      .sort((a, b) => b.text_relevance - a.text_relevance || b.mcda_weight - a.mcda_weight)
      .slice(0, 8),
    classified_subsections: textMatchedSubsections,
    top_voi_recommendations: voiCandidates.slice(0, maxRecs),
    section_profiles: sectionProfiles,
  };
}

export {
  getStats,
  searchExperiments,
  getExperiment,
  getGraph,
  queryIndex,
  evaluateDecision,
};
