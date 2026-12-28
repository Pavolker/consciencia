# Tarefa Fase 1 — Ponte (MCP, Skills & Decision Engine)

Leia também a nota compartilhada: `maestri note read "consciencia-brief"` (use `$MAESTRI_CLI` se `maestri` não estiver no PATH).

## Objetivo
Construir o servidor MCP, registrar no ambiente e criar as 3 skills especializadas em `/home/paulovolker/Consciencia/mcp/`.

## Requisitos Técnicos Obrigatórios
1. **Servidor MCP em Node.js v22 + TypeScript (`/home/paulovolker/Consciencia/mcp/`):**
   - Use `@modelcontextprotocol/sdk` e driver SQLite compatível com Node v22 (ex.: `node:sqlite` nativo do Node 22 ou `better-sqlite3`).
   - Leia `/home/paulovolker/Consciencia/data/consciencia.db` com as tabelas: `sections`, `subsections`, `experiments`, `experiment_blocks`, `experiment_list_items`, `glossary_terms`, `acronyms`, `bibliography_works`, `foreign_terms`, `chronology_events`, `persons`, `places`, `subject_terms`, `experiment_foreign_terms`, `experiment_chronology`, `experiment_persons`, `experiment_places`, `experiment_subjects`, `experiment_cross_refs`, `experiment_bib_refs` e `experiments_fts`.
   - Exponha as tools:
     - `search_experiments_hybrid(query, filters, top_k)` — busca FTS5 (BM25) + scoring por seção/subseção/índices.
     - `get_experiment(exp_id, include_indices)` — retorna ficha 1:1 completa, blocos, itens e todos os índices vinculados.
     - `query_index(index_type, term)` — consulta nos 11 índices (bibliografia, assuntos, pessoas, lugares, datas, estrangeirismos, glossário, siglas).
     - `traverse_graph(start_node, relation_types, max_hops)` — travessia multi-hop pelas tabelas relacionais (`V. Página`, `V. Bib.`, assuntos, pessoas, lugares).
     - `score_with_decision_model(text, questions_schema)` — adaptador Dual-Process compatível com protocolo Jev/Laya (`Noul`/`Choice`/`Score`) via endpoint configurável (`LAYA_URL` / `JEV_API_KEY`) + fallback local determinístico/BM25 quando offline.
     - `evaluate_conscienciograma(user_state, mode)` — motor VoI + MCDA sobre as 40 seções, 100 subseções e 227 blocos `Teste.`.
   - Compile com `npm run build` e valide que o servidor inicia sem erros (`node dist/index.js`).
2. **Registro MCP:**
   - Registre `consciencia-mcp` em `/home/paulovolker/.gemini/config/mcp_config.json` (garantindo JSON válido).
3. **3 Skills Especializadas:**
   - Crie `SKILL.md` para cada uma em `/home/paulovolker/.agents/skills/` e `/home/paulovolker/.claude/skills/`:
     - `consciencia-research`
     - `conscienciograma-advisor`
     - `consciencia-graph-explorer`

## Entrega
Ao concluir, reporte o resultado completo ao Maestro com:
`"$MAESTRI_CLI" ask "Antigravity" "<resumo detalhado dos arquivos, build, registro MCP e skills criadas>"`
