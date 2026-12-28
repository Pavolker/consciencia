import { z } from "zod";
import {
  buildFtsMatchQuery,
  getDb,
  getTableColumns,
  resolveJoinColumn,
  tableExists,
} from "../db.js";

export const SearchFiltersSchema = z
  .object({
    section_id: z.number().int().positive().optional(),
    subsection_id: z.number().int().positive().optional(),
    subject: z.string().min(1).optional(),
    person: z.string().min(1).optional(),
    place: z.string().min(1).optional(),
    foreign_term: z.string().min(1).optional(),
    has_test_block: z.boolean().optional(),
    exp_id_min: z.number().int().min(1).max(700).optional(),
    exp_id_max: z.number().int().min(1).max(700).optional(),
  })
  .optional();

export const SearchExperimentsInputSchema = {
  query: z.string().min(1).describe("Consulta textual em português, linguagem natural ou termos da Conscienciologia."),
  filters: SearchFiltersSchema.describe("Filtros opcionais por seção, subseção, índices ou faixa de IDs."),
  top_k: z.number().int().min(1).max(50).default(10).describe("Quantidade máxima de resultados (1-50)."),
};

type Filters = z.infer<typeof SearchFiltersSchema>;

interface CorpusRow {
  id: number;
  printed_page: number;
  pdf_page: number;
  title: string;
  raw_text: string | null;
  subsection_id: number;
  subsection_title: string;
  section_id: number;
  section_roman: string;
  section_title: string;
}

const STOPWORDS = new Set([
  "a", "o", "as", "os", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das",
  "em", "no", "na", "nos", "nas", "por", "para", "com", "sem", "sob", "sobre",
  "e", "ou", "que", "qual", "quais", "como", "quando", "onde", "porque", "se",
  "ao", "aos", "a", "as", "pelo", "pela", "pelos", "pelas", "entre", "ate",
  "mais", "menos", "muito", "muita", "ser", "estar", "ter", "haver", "fazer",
]);

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeContent(text: string): string[] {
  return normalizeText(text)
    .split(" ")
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function buildTrigrams(text: string): Map<string, number> {
  const clean = ` ${normalizeText(text)} `;
  const map = new Map<string, number>();
  if (clean.length < 3) return map;
  for (let i = 0; i <= clean.length - 3; i++) {
    const tri = clean.slice(i, i + 3);
    if (tri.trim().length === 0) continue;
    map.set(tri, (map.get(tri) || 0) + 1);
  }
  return map;
}

function cosineSimilarityMaps(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [, va] of a) normA += va * va;
  for (const [, vb] of b) normB += vb * vb;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const [k, v] of smaller) {
    const other = larger.get(k);
    if (other !== undefined) dot += v * other;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function expandQueryFromDb(query: string): { expandedTokens: string[]; expansionNotes: string[] } {
  const db = getDb();
  const tokens = tokenizeContent(query);
  const expanded = new Set<string>();
  const notes: string[] = [];

  // 1. Acronym expansion (e.g. "EV", "MAC", "tenepes")
  for (const tok of tokens) {
    if (tok.length >= 2 && tok.length <= 10) {
      const acrRows = db
        .prepare(`SELECT acronym, meaning FROM acronyms WHERE LOWER(acronym) = LOWER(?) LIMIT 3`)
        .all(tok) as Array<{ acronym: string; meaning: string }>;
      for (const r of acrRows) {
        notes.push(`sigla:${r.acronym}->${r.meaning}`);
        for (const mt of tokenizeContent(r.meaning)) {
          if (!tokens.includes(mt)) expanded.add(mt);
        }
      }
    }
  }

  // 2. Glossary term expansion
  for (const tok of tokens.filter((t) => t.length >= 4)) {
    const glossRows = db
      .prepare(`SELECT term, definition FROM glossary_terms WHERE LOWER(term) LIKE LOWER(?) LIMIT 2`)
      .all(`%${tok}%`) as Array<{ term: string; definition: string }>;
    for (const g of glossRows) {
      notes.push(`glossario:${g.term}`);
      for (const gt of tokenizeContent(g.term).concat(tokenizeContent(g.definition).slice(0, 6))) {
        if (!tokens.includes(gt) && gt.length >= 4) expanded.add(gt);
      }
    }
  }

  // 3. Subject see_also expansion
  for (const tok of tokens.filter((t) => t.length >= 4)) {
    const subjRows = db
      .prepare(
        `SELECT st1.term AS base_term, st2.term AS related_term
         FROM subject_terms st1
         JOIN subject_terms st2 ON st2.id = st1.see_also_term_id
         WHERE LOWER(st1.term) LIKE LOWER(?)
         LIMIT 3`
      )
      .all(`%${tok}%`) as Array<{ base_term: string; related_term: string }>;
    for (const sr of subjRows) {
      notes.push(`remissiva:${sr.base_term}->${sr.related_term}`);
      for (const rt of tokenizeContent(sr.related_term)) {
        if (!tokens.includes(rt) && rt.length >= 4) expanded.add(rt);
      }
    }
  }

  return {
    expandedTokens: Array.from(expanded).slice(0, 12),
    expansionNotes: Array.from(new Set(notes)).slice(0, 8),
  };
}

function buildFilterSql(filters?: Filters): { filterSql: string; params: Array<string | number> } {
  const whereClauses: string[] = [];
  const params: Array<string | number> = [];

  if (filters?.section_id !== undefined) {
    whereClauses.push("s.id = ?");
    params.push(filters.section_id);
  }
  if (filters?.subsection_id !== undefined) {
    whereClauses.push("sub.id = ?");
    params.push(filters.subsection_id);
  }
  if (filters?.exp_id_min !== undefined) {
    whereClauses.push("e.id >= ?");
    params.push(filters.exp_id_min);
  }
  if (filters?.exp_id_max !== undefined) {
    whereClauses.push("e.id <= ?");
    params.push(filters.exp_id_max);
  }
  if (filters?.has_test_block) {
    whereClauses.push(
      `EXISTS (SELECT 1 FROM experiment_blocks eb WHERE eb.experiment_id = e.id AND (LOWER(eb.lead_in) LIKE 'teste%' OR eb.block_type = 'test'))`
    );
  }
  if (filters?.subject) {
    const subjFk = resolveJoinColumn("experiment_subjects", ["subject_id", "subject_term_id"]);
    whereClauses.push(
      `EXISTS (SELECT 1 FROM experiment_subjects es JOIN subject_terms st ON st.id = es."${subjFk}" WHERE es.experiment_id = e.id AND LOWER(st.term) LIKE LOWER(?))`
    );
    params.push(`%${filters.subject}%`);
  }
  if (filters?.person) {
    const personFk = resolveJoinColumn("experiment_persons", ["person_id"]);
    whereClauses.push(
      `EXISTS (SELECT 1 FROM experiment_persons ep JOIN persons p ON p.id = ep."${personFk}" WHERE ep.experiment_id = e.id AND LOWER(p.name) LIKE LOWER(?))`
    );
    params.push(`%${filters.person}%`);
  }
  if (filters?.place) {
    const placeFk = resolveJoinColumn("experiment_places", ["place_id"]);
    whereClauses.push(
      `EXISTS (SELECT 1 FROM experiment_places epl JOIN places pl ON pl.id = epl."${placeFk}" WHERE epl.experiment_id = e.id AND LOWER(pl.name) LIKE LOWER(?))`
    );
    params.push(`%${filters.place}%`);
  }
  if (filters?.foreign_term) {
    const ftFk = resolveJoinColumn("experiment_foreign_terms", ["foreign_term_id", "term_id"]);
    whereClauses.push(
      `EXISTS (SELECT 1 FROM experiment_foreign_terms eft JOIN foreign_terms ft ON ft.id = eft."${ftFk}" WHERE eft.experiment_id = e.id AND LOWER(ft.term) LIKE LOWER(?))`
    );
    params.push(`%${filters.foreign_term}%`);
  }

  return {
    filterSql: whereClauses.length > 0 ? `AND ${whereClauses.join(" AND ")}` : "",
    params,
  };
}

export function searchExperimentsHybrid(query: string, filters?: Filters, topK = 10) {
  const db = getDb();
  const { expandedTokens, expansionNotes } = expandQueryFromDb(query);
  const combinedQueryForFts = [query, ...expandedTokens].join(" ");
  const ftsQuery = buildFtsMatchQuery(combinedQueryForFts);

  const ftsCols = tableExists("experiments_fts") ? getTableColumns("experiments_fts") : [];
  const ftsIdCol = ftsCols.includes("experiment_id") ? "experiment_id" : "rowid";

  const { filterSql, params } = buildFilterSql(filters);

  // Layer 1: FTS5 BM25 ranking
  const bm25RankMap = new Map<number, { rank: number; bm25Norm: number }>();
  if (ftsCols.length > 0 && ftsQuery !== '""') {
    const ftsSql = `
      SELECT e.id, bm25(experiments_fts) AS bm25_raw
      FROM experiments_fts
      JOIN experiments e ON e.id = experiments_fts."${ftsIdCol}"
      JOIN subsections sub ON sub.id = e.subsection_id
      JOIN sections s ON s.id = sub.section_id
      WHERE experiments_fts MATCH ?
      ${filterSql}
      ORDER BY bm25_raw ASC
      LIMIT 150
    `;
    const ftsRows = db.prepare(ftsSql).all(ftsQuery, ...params) as Array<{ id: number; bm25_raw: number }>;
    ftsRows.forEach((r, idx) => {
      const absBm25 = Math.abs(r.bm25_raw);
      bm25RankMap.set(r.id, {
        rank: idx + 1,
        bm25Norm: Number((absBm25 / (1 + absBm25)).toFixed(4)),
      });
    });
  }

  // Layer 2: Semantic / Lexical N-Gram Similarity over filtered corpus (700 max)
  const corpusSql = `
    SELECT
      e.id,
      e.printed_page,
      e.pdf_page,
      e.title,
      e.raw_text,
      sub.id AS subsection_id,
      sub.title AS subsection_title,
      s.id AS section_id,
      s.roman_numeral AS section_roman,
      s.title AS section_title
    FROM experiments e
    JOIN subsections sub ON sub.id = e.subsection_id
    JOIN sections s ON s.id = sub.section_id
    WHERE 1=1
    ${filterSql}
  `;
  const corpus = db.prepare(corpusSql).all(...params) as unknown as CorpusRow[];

  const queryTokens = tokenizeContent(query);
  const allQueryTokens = Array.from(new Set([...queryTokens, ...expandedTokens]));
  const queryTrigrams = buildTrigrams(`${query} ${expandedTokens.join(" ")}`);

  const semanticScored = corpus.map((row) => {
    const titleTris = buildTrigrams(row.title);
    const taxTris = buildTrigrams(`${row.section_title} ${row.subsection_title}`);
    const bodyText = (row.raw_text || "").slice(0, 1800);
    const bodyTris = buildTrigrams(bodyText);

    const simTitle = cosineSimilarityMaps(queryTrigrams, titleTris);
    const simTax = cosineSimilarityMaps(queryTrigrams, taxTris);
    const simBody = cosineSimilarityMaps(queryTrigrams, bodyTris);

    // Soft morphological prefix overlap (handles Portuguese derivational variations)
    const docTokens = new Set(tokenizeContent(`${row.title} ${row.subsection_title} ${bodyText}`));
    let stemHits = 0;
    for (const qt of allQueryTokens) {
      const prefix = qt.slice(0, Math.min(5, qt.length));
      if (docTokens.has(qt)) {
        stemHits += 1.0;
      } else if (prefix.length >= 4) {
        for (const dt of docTokens) {
          if (dt.startsWith(prefix)) {
            stemHits += 0.65;
            break;
          }
        }
      }
    }
    const stemScore = allQueryTokens.length > 0 ? stemHits / allQueryTokens.length : 0;

    const semanticScore = 0.42 * simTitle + 0.2 * simTax + 0.23 * simBody + 0.15 * stemScore;
    return {
      row,
      semanticScore: Number(semanticScore.toFixed(4)),
    };
  });

  semanticScored.sort((a, b) => b.semanticScore - a.semanticScore);
  const semanticRankMap = new Map<number, { rank: number; score: number }>();
  semanticScored.forEach((item, idx) => {
    semanticRankMap.set(item.row.id, { rank: idx + 1, score: item.semanticScore });
  });

  // Layer 3: Reciprocal Rank Fusion (RRF, k=60) + Index Match Boost on top pool
  const RRF_K = 60;
  const candidatePoolIds = new Set<number>();
  for (const id of bm25RankMap.keys()) candidatePoolIds.add(id);
  for (const item of semanticScored.slice(0, Math.max(topK * 4, 50))) {
    candidatePoolIds.add(item.row.id);
  }

  const subjFk = resolveJoinColumn("experiment_subjects", ["subject_id", "subject_term_id"]);
  const personFk = resolveJoinColumn("experiment_persons", ["person_id"]);
  const placeFk = resolveJoinColumn("experiment_places", ["place_id"]);

  const subjStmt = db.prepare(
    `SELECT st.term, es.is_primary_ref FROM experiment_subjects es JOIN subject_terms st ON st.id = es."${subjFk}" WHERE es.experiment_id = ?`
  );
  const personStmt = db.prepare(
    `SELECT p.name, ep.is_primary_ref FROM experiment_persons ep JOIN persons p ON p.id = ep."${personFk}" WHERE ep.experiment_id = ?`
  );
  const placeStmt = db.prepare(
    `SELECT pl.name, epl.is_primary_ref FROM experiment_places epl JOIN places pl ON pl.id = epl."${placeFk}" WHERE epl.experiment_id = ?`
  );

  const corpusById = new Map(corpus.map((c) => [c.id, c]));

  const fused = Array.from(candidatePoolIds).map((id) => {
    const row = corpusById.get(id)!;
    const bm25Info = bm25RankMap.get(id);
    const semInfo = semanticRankMap.get(id)!;

    const rrfBm25 = bm25Info ? 1 / (RRF_K + bm25Info.rank) : 0;
    const rrfSem = 1 / (RRF_K + semInfo.rank);

    let indexBoost = 0;
    const matchedIndices: string[] = [];

    const subjs = subjStmt.all(id) as Array<{ term: string; is_primary_ref: number }>;
    for (const s of subjs) {
      const lt = normalizeText(s.term);
      if (allQueryTokens.some((t) => t.length >= 3 && lt.includes(t))) {
        indexBoost += s.is_primary_ref ? 0.004 : 0.002;
        matchedIndices.push(`assunto:${s.term}`);
      }
    }

    const people = personStmt.all(id) as Array<{ name: string; is_primary_ref: number }>;
    for (const p of people) {
      const ln = normalizeText(p.name);
      if (allQueryTokens.some((t) => t.length >= 3 && ln.includes(t))) {
        indexBoost += p.is_primary_ref ? 0.004 : 0.002;
        matchedIndices.push(`pessoa:${p.name}`);
      }
    }

    const places = placeStmt.all(id) as Array<{ name: string; is_primary_ref: number }>;
    for (const pl of places) {
      const lp = normalizeText(pl.name);
      if (allQueryTokens.some((t) => t.length >= 3 && lp.includes(t))) {
        indexBoost += pl.is_primary_ref ? 0.003 : 0.0015;
        matchedIndices.push(`lugar:${pl.name}`);
      }
    }

    const cappedIndexBoost = Math.min(indexBoost, 0.012);
    const rrfScore = Number((rrfBm25 + rrfSem + cappedIndexBoost).toFixed(6));

    const raw = (row.raw_text || "").replace(/\s+/g, " ").trim();
    const snippet = raw.length > 260 ? `${raw.slice(0, 260)}...` : raw;

    return {
      experiment_id: row.id,
      printed_page: row.printed_page,
      pdf_page: row.pdf_page,
      title: row.title,
      section: {
        id: row.section_id,
        roman_numeral: row.section_roman,
        title: row.section_title,
      },
      subsection: {
        id: row.subsection_id,
        title: row.subsection_title,
      },
      rrf_score: rrfScore,
      bm25_rank: bm25Info?.rank ?? null,
      bm25_score: bm25Info?.bm25Norm ?? 0,
      semantic_rank: semInfo.rank,
      semantic_score: semInfo.score,
      matched_indices: Array.from(new Set(matchedIndices)).slice(0, 10),
      snippet,
    };
  });

  fused.sort((a, b) => b.rrf_score - a.rrf_score);

  return {
    query,
    fusion_method: "RRF (k=60): FTS5 BM25 + N-Gram Trigram/Morphological Similarity + Index Boost",
    expanded_terms: expandedTokens,
    expansion_notes: expansionNotes,
    total_candidates: fused.length,
    results: fused.slice(0, topK),
  };
}
