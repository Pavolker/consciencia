# Tarefa de Auditoria — Crivo (QA & Integrity Auditor)

Leia também a nota compartilhada: `maestri note read "consciencia-brief"` (use `$MAESTRI_CLI` se `maestri` não estiver no PATH).

## Objetivo
Realizar auditoria independente de qualidade e integridade ponta a ponta sobre o que `Forja` (ETL/Banco) e `Ponte` (MCP/Skills/Decisão) produziram em `/home/paulovolker/Consciencia/`.

## Checklist Obrigatório (não altere dados de produção, apenas leia e teste)
1. **Integridade do Banco (`/home/paulovolker/Consciencia/data/consciencia.db`):**
   - Rode `PRAGMA integrity_check` e `PRAGMA foreign_key_check` via Python `sqlite3`.
   - Verifique as contagens exatas de todas as tabelas (`sections`, `subsections`, `experiments`, `experiment_blocks`, `experiment_list_items`, `bibliography_works`, `glossary_terms`, `acronyms`, `foreign_terms`, `chronology_events`, `persons`, `places`, `subject_terms`, `experiment_cross_refs`, `experiment_bib_refs`, `experiments_fts`).
   - Verifique o invariante `id = printed_page - 64` nas 700 linhas de `experiments`.
   - Audite os itens do **Exp 001** (2 colunas: deve ter itens `1..30` em ordem crescente e sem mistura de colunas!), **Exp 011**, **Exp 074** e **Exp 700** tanto no SQLite quanto nos arquivos `/home/paulovolker/Consciencia/data/markdown/exp-001.md` e `exp-700.md`.
   - Teste buscas reais na tabela `experiments_fts` (ex.: `cosmoética`, `holochacra`, `projeção`).
2. **Auditoria do Servidor MCP (`/home/paulovolker/Consciencia/mcp/`):**
   - Verifique se `/home/paulovolker/.gemini/config/mcp_config.json` é JSON válido e se o caminho do entrypoint compilado (`dist/index.js`) existe.
   - Execute um teste real via `stdio` (JSON-RPC) contra `node /home/paulovolker/Consciencia/mcp/dist/index.js` validando:
     - `initialize` e `tools/list` (presença das 6 tools).
     - Chamada real a `get_experiment` (ex.: `exp_id: 1`), `search_experiments_hybrid`, `query_index`, `traverse_graph`, `score_with_decision_model` e `evaluate_conscienciograma`.
3. **Auditoria das 3 Skills:**
   - Confirme existência e conteúdo válido de `SKILL.md` para `consciencia-research`, `conscienciograma-advisor` e `consciencia-graph-explorer` em `/home/paulovolker/.agents/skills/` e `/home/paulovolker/.claude/skills/`.

## Entrega
Ao concluir, reporte o veredito completo (APROVADO / REPROVADO com lista de achados objetivos) ao Maestro com:
`"$MAESTRI_CLI" ask "Antigravity" "<relatório completo de QA>"`
