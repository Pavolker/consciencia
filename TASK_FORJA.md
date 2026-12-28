# Tarefa Fase 1 — Forja (ETL & Data Engineer)

Leia também a nota compartilhada: `maestri note read "consciencia-brief"` (use `$MAESTRI_CLI` se `maestri` não estiver no PATH).

## Objetivo
Construir o pipeline de extração (ETL) em `/home/paulovolker/Consciencia/etl/` usando **Docker + Python (`pymupdf` / `fitz`)** sobre `/home/paulovolker/Downloads/CONSCIENCIA/700-Experimentos-da-Conscienciologia.pdf` (1.089 páginas).

## Requisitos Técnicos Obrigatórios
1. **Tratamento de Layout e Texto:**
   - Reordenar as **22 fichas de 2 colunas** pela coordenada horizontal `x0` (coluna esquerda antes da direita).
   - Deshifenizar as **5.316 quebras de linha** com léxico extraído do próprio livro para preservar compostos hifenizados legítimos (ex.: `post-mortem`).
   - Remover *running headers* do corpo e normalizar espaçamento expandido nos títulos usando o Índice Geral como gabarito.
   - Preservar flags de fonte: **itálico** (`is_primary_ref = 1` nos 5 índices finais) e **negrito** (*lead-ins* dos parágrafos).
   - Expandir intervalos de páginas `P1-P2` nos índices e normalizar múltiplos IDs separados por vírgula em `(V. Bib. ...)`.
2. **Artefatos Gerados em `/home/paulovolker/Consciencia/data/`:**
   - `schema.sql` e `consciencia.db` (**SQLite + FTS5**) com as tabelas exatas:
     - `sections(id, roman_numeral, title)`
     - `subsections(id, section_id, title)`
     - `experiments(id, subsection_id, printed_page, pdf_page, title, raw_text)` (com `CHECK (id = printed_page - 64)`)
     - `experiment_blocks(id, experiment_id, block_order, block_type, lead_in, content)`
     - `experiment_list_items(id, block_id, item_number, content)`
     - `glossary_terms(id, term, etymology, definition)`
     - `acronyms(id, acronym, meaning)`
     - `bibliography_works(id, raw_entry, author, title, year)`
     - `foreign_terms(id, term, language, translation, thematic_section)`
     - `chronology_events(id, historical_date, description)`
     - `persons(id, name, life_dates)`
     - `places(id, name)`
     - `subject_terms(id, parent_id, term, see_also_term_id)`
     - Tabelas N:M: `experiment_foreign_terms`, `experiment_chronology`, `experiment_persons`, `experiment_places`, `experiment_subjects` (todas com `is_primary_ref INTEGER DEFAULT 0`), `experiment_cross_refs(id, source_experiment_id, target_experiment_id, source_block_id, raw_citation)`, `experiment_bib_refs(id, experiment_id, bib_work_id, source_block_id)`
     - Tabela virtual FTS5: `experiments_fts` (indexando título, texto limpo e itens).
   - `/home/paulovolker/Consciencia/data/markdown/exp-001.md` até `exp-700.md` com YAML frontmatter rico.
   - `/home/paulovolker/Consciencia/data/jsonl/` com exportação estruturada (`experiments.jsonl`, `indices.jsonl`).
3. **Validação:**
   - Rodar script de validação conferindo todas as contagens: 40 seções, 100 subseções, 700 experimentos, 698 fichas com lista (10.615 itens), 5.116 obras, 4.458 assuntos, 491 pessoas, 196 lugares, 100 datas, 275 estrangeirismos, 280 glossário, 146 siglas.

## Entrega
Ao concluir, reporte o resultado completo ao Maestro com:
`"$MAESTRI_CLI" ask "Antigravity" "<resumo detalhado, arquivos criados e contagens obtidas>"`
