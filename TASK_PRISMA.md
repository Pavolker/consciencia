# Tarefa Fase 2 — Prisma (UI & Portal Architect)

Leia também `maestri note read "consciencia-brief"`.

## Objetivo
Construir a **Interface Web Interativa + API REST** do projeto Consciencia em `/home/paulovolker/Consciencia/web/`, iniciar o servidor local na porta `3456` e abri-lo em um **Maestri Portal** (`"Consciencia Portal"`) no canvas.

## Arquitetura Técnica
1. **Backend API (`/home/paulovolker/Consciencia/web/server.mjs`):**
   - Use **Node.js v22 + `node:sqlite` (`DatabaseSync`)** lendo `/home/paulovolker/Consciencia/data/consciencia.db` em modo read-only (zero dependências pesadas necessárias; pode usar HTTP nativo do Node ou Express se preferir).
   - Endpoints REST:
     - `GET /api/stats` — contagens gerais (40 seções, 100 subseções, 700 experimentos, 11 índices).
     - `GET /api/search?q=...&section_id=...&index_type=...&limit=30` — busca híbrida FTS5 (BM25) + filtro por seção/índice.
     - `GET /api/experiments/:id` — ficha completa (seção, subseção, blocos com `lead_in`, itens numerados, `V. Bib.`, `V. Página`, e todos os índices vinculados).
     - `GET /api/graph/:id?hops=2` — retorna nós e arestas (experimentos vizinhos, assuntos, pessoas, lugares, datas, obras, estrangeirismos) para renderização visual.
     - `GET /api/indices/:type?q=...&limit=50` — consulta paginada nos 11 índices (`bibliography_works`, `subject_terms`, `persons`, `places`, `chronology_events`, `foreign_terms`, `glossary_terms`, `acronyms`, `sections`, `subsections`).
     - `POST /api/decision/evaluate` — recebe relato livre ou respostas do Conscienciograma e retorna classificação nas 40 seções / 100 subseções + próximos blocos `Teste.` recomendados (VoI + MCDA).
2. **Frontend Interativo (`/home/paulovolker/Consciencia/web/public/`):**
   - Design limpo, moderno, escuro/confortável para pesquisa, 100% em português, com 4 abas principais:
     1. **Busca Híbrida & Índices:** barra de busca instantânea + seletores das 40 seções e dos 11 índices (Glossário, Siglas, Bibliografia, Assuntos, Pessoas, Lugares, Datas, Estrangeirismos).
     2. **Ficha 1:1:** visualização estruturada do experimento (01–700) com destaque de *lead-ins*, lista numerada, links clicáveis em `(V. Página ...)` e `(V. Bib. ...)` e painel lateral de metadados.
     3. **Grafo de Conhecimento:** visualização interativa em SVG/Canvas dos nós e conexões em torno de um experimento (clicável para navegar entre nós).
     4. **Conscienciograma & Decisão (VoI + MCDA):** painel com mapa das 40 seções, caixa de relato livre para triagem automática e checklist adaptativo dos blocos `Teste.`.
3. **Execução & Maestri Portal:**
   - Inicie o servidor na porta `3456` em background (`nohup node /home/paulovolker/Consciencia/web/server.mjs > /tmp/consciencia-web.log 2>&1 &`) e valide `curl -s http://localhost:3456/api/stats`.
   - Crie o portal no canvas com: `"$MAESTRI_CLI" portal create http://localhost:3456 "Consciencia Portal"`
   - Verifique a renderização com `"$MAESTRI_CLI" portal snapshot "Consciencia Portal"`.

## Entrega
Ao concluir, reporte ao Maestro com:
`"$MAESTRI_CLI" ask "Antigravity" "<resumo dos arquivos, endpoints testados, URL e resultado do snapshot do Portal>"`
