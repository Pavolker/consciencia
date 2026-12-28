const state = {
  currentExpId: 1,
  answeredExperiments: {},
  lastGraphData: null,
};

const NODE_COLORS = {
  center: '#f59e0b',
  experiment: '#38bdf8',
  subject: '#818cf8',
  person: '#a855f7',
  place: '#10b981',
  chronology: '#fbbf24',
  foreign: '#f43f5e',
  bibliography: '#06b6d4',
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function api(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Erro na requisição');
  }
  return res.json();
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    switchTab(tab);
    if (tab === 'graph' && !state.lastGraphData) {
      loadGraph(state.currentExpId);
    }
  });
});

// ========================
// INIT & STATS
// ========================
async function init() {
  try {
    const stats = await api('/api/stats');
    document.getElementById('stat-sections').textContent = stats.sections;
    document.getElementById('stat-subsections').textContent = stats.subsections;
    document.getElementById('stat-experiments').textContent = stats.experiments;
    document.getElementById('stat-indices').textContent = stats.indices_total;
    document.getElementById('kpi-test-blocks').textContent = stats.test_blocks;

    const secData = await api('/api/indices/sections?limit=50');
    const secSelect = document.getElementById('section-filter');
    for (const s of secData.items) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = `${s.roman_numeral}. ${s.title}`;
      secSelect.appendChild(opt);
    }

    await Promise.all([
      runSearch(),
      loadIndexBrowser(),
      loadExperiment(1),
      evaluateConscienciograma(),
    ]);
  } catch (err) {
    console.error('Init error:', err);
  }
}

// ========================
// TAB 1: BUSCA HÍBRIDA & ÍNDICES
// ========================
async function runSearch(extraParams = {}) {
  const q = document.getElementById('search-input').value.trim();
  const sectionId = document.getElementById('section-filter').value;
  const indexType = extraParams.index_type ?? document.getElementById('search-index-filter').value;
  const indexId = extraParams.index_id ?? '';

  const qs = new URLSearchParams();
  if (q) qs.set('q', q);
  if (sectionId) qs.set('section_id', sectionId);
  if (indexType) qs.set('index_type', indexType);
  if (indexId) qs.set('index_id', String(indexId));
  const sort = document.getElementById('search-order-select')?.value || 'id';
  if (sort) qs.set('sort', sort);
  qs.set('limit', '35');

  const data = await api(`/api/search?${qs.toString()}`);
  document.getElementById('results-count').textContent = data.count;
  const sortLabel = data.sort === 'relevance' ? 'Relevância (BM25)' : 'Ordem Numérica (#01–#700)';
  document.getElementById('search-meta').textContent =
    `Ordenação: ${sortLabel} • Modo: ${data.mode} • ${data.count} resultado(s) exibido(s)` +
    (extraParams.label ? ` • Filtro de índice: ${extraParams.label}` : '');

  const container = document.getElementById('search-results');
  if (!data.results.length) {
    container.innerHTML = '<div class="muted">Nenhum experimento encontrado para este critério.</div>';
    return;
  }

  container.innerHTML = data.results
    .map(
      (r) => `
      <div class="result-item" data-exp-id="${r.id}">
        <div class="result-top">
          <div class="result-title"><span class="result-id">#${String(r.id).padStart(2, '0')}</span>${escapeHtml(r.title)}</div>
          ${r.has_test_block ? '<span class="tag-test">Teste.</span>' : ''}
        </div>
        <div class="result-sub">${escapeHtml(r.section_roman)}. ${escapeHtml(r.section_title)} › ${escapeHtml(r.subsection_title)} • Pág. ${r.printed_page}</div>
        <div class="result-snippet">${r.snippet || ''}</div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('.result-item').forEach((el) => {
    el.addEventListener('click', () => {
      const id = Number(el.dataset.expId);
      loadExperiment(id);
      switchTab('experiment');
    });
  });
}

document.getElementById('search-btn').addEventListener('click', () => runSearch());
document.getElementById('search-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runSearch();
});
document.getElementById('section-filter').addEventListener('change', () => runSearch());
document.getElementById('search-index-filter').addEventListener('change', () => runSearch());
document.getElementById('search-order-select')?.addEventListener('change', () => runSearch());
document.querySelectorAll('.quick-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    document.getElementById('search-input').value = chip.dataset.query || '';
    runSearch();
  });
});

let indexDebounce = null;
async function loadIndexBrowser() {
  const type = document.getElementById('index-type-select').value;
  const q = document.getElementById('index-filter-input').value.trim();
  const qs = new URLSearchParams({ limit: '60' });
  if (q) qs.set('q', q);

  const data = await api(`/api/indices/${encodeURIComponent(type)}?${qs.toString()}`);
  document.getElementById('index-total-pill').textContent = `${data.items.length} / ${data.total}`;
  const list = document.getElementById('index-items-list');

  if (!data.items.length) {
    list.innerHTML = '<div class="muted">Nenhum item encontrado neste índice.</div>';
    return;
  }

  list.innerHTML = data.items
    .map((item) => {
      if (type === 'sections') {
        return `<div class="index-row" data-action="section" data-id="${item.id}">
          <strong>${escapeHtml(item.roman_numeral)}. ${escapeHtml(item.title)}</strong>
          <div class="meta-line">${item.subsection_count} subseções • ${item.experiment_count} experimentos</div>
        </div>`;
      }
      if (type === 'subsections') {
        return `<div class="index-row" data-action="section" data-id="${item.section_id}">
          <strong>${escapeHtml(item.title)}</strong>
          <div class="meta-line">${escapeHtml(item.section_roman)}. ${escapeHtml(item.section_title)} • ${item.experiment_count} exp.</div>
        </div>`;
      }
      if (type === 'general_index') {
        return `<div class="index-row" data-action="exp" data-id="${item.id}">
          <strong>#${String(item.id).padStart(2, '0')} ${escapeHtml(item.title)}</strong>
          <div class="meta-line">${escapeHtml(item.section_roman)}. ${escapeHtml(item.section_title)} • Pág. ${item.printed_page}</div>
        </div>`;
      }
      if (type === 'glossary_terms') {
        return `<div class="index-row" data-action="search" data-term="${escapeHtml(item.term)}">
          <strong>${escapeHtml(item.term)}</strong> ${item.etymology ? `<span class="muted">(${escapeHtml(item.etymology)})</span>` : ''}
          <div class="meta-line">${escapeHtml(item.definition)}</div>
        </div>`;
      }
      if (type === 'acronyms') {
        return `<div class="index-row" data-action="search" data-term="${escapeHtml(item.acronym)}">
          <strong>${escapeHtml(item.acronym)}</strong>
          <div class="meta-line">${escapeHtml(item.meaning)}</div>
        </div>`;
      }
      if (type === 'bibliography_works') {
        return `<div class="index-row" data-action="filter-index" data-index-type="bibliography_works" data-id="${item.id}" data-label="${escapeHtml(item.author || item.title || 'Obra')}">
          <strong>${escapeHtml(item.author || 'Obra')} ${item.year ? `(${escapeHtml(item.year)})` : ''}</strong>
          <div class="meta-line">${escapeHtml(item.raw_entry)}</div>
        </div>`;
      }
      if (type === 'foreign_terms') {
        return `<div class="index-row" data-action="filter-index" data-index-type="foreign_terms" data-id="${item.id}" data-label="${escapeHtml(item.term)}">
          <strong>${escapeHtml(item.term)}</strong> <span class="muted">[${escapeHtml(item.language || '—')}]</span>
          <div class="meta-line">${escapeHtml(item.translation || '')} • ${item.experiment_count} exp.</div>
        </div>`;
      }
      if (type === 'chronology_events') {
        return `<div class="index-row" data-action="filter-index" data-index-type="chronology_events" data-id="${item.id}" data-label="${escapeHtml(item.historical_date)}">
          <strong>${escapeHtml(item.historical_date)}</strong>
          <div class="meta-line">${escapeHtml(item.description)} • ${item.experiment_count} exp.</div>
        </div>`;
      }
      if (type === 'persons') {
        return `<div class="index-row" data-action="filter-index" data-index-type="persons" data-id="${item.id}" data-label="${escapeHtml(item.name)}">
          <strong>${escapeHtml(item.name)}</strong> ${item.life_dates ? `<span class="muted">(${escapeHtml(item.life_dates)})</span>` : ''}
          <div class="meta-line">${item.experiment_count} experimento(s)</div>
        </div>`;
      }
      if (type === 'places') {
        return `<div class="index-row" data-action="filter-index" data-index-type="places" data-id="${item.id}" data-label="${escapeHtml(item.name)}">
          <strong>${escapeHtml(item.name)}</strong>
          <div class="meta-line">${item.experiment_count} experimento(s)</div>
        </div>`;
      }
      return `<div class="index-row" data-action="filter-index" data-index-type="subject_terms" data-id="${item.id}" data-label="${escapeHtml(item.term)}">
        <strong>${escapeHtml(item.term)}</strong>
        <div class="meta-line">${item.experiment_count} experimento(s)</div>
      </div>`;
    })
    .join('');

  list.querySelectorAll('.index-row').forEach((row) => {
    row.addEventListener('click', () => {
      const action = row.dataset.action;
      if (action === 'exp') {
        loadExperiment(Number(row.dataset.id));
        switchTab('experiment');
      } else if (action === 'section') {
        document.getElementById('section-filter').value = row.dataset.id;
        runSearch();
      } else if (action === 'search') {
        document.getElementById('search-input').value = row.dataset.term;
        runSearch();
      } else if (action === 'filter-index') {
        runSearch({
          index_type: row.dataset.indexType,
          index_id: row.dataset.id,
          label: row.dataset.label,
        });
      }
    });
  });
}

document.getElementById('index-type-select').addEventListener('change', loadIndexBrowser);
document.getElementById('index-filter-input').addEventListener('input', () => {
  clearTimeout(indexDebounce);
  indexDebounce = setTimeout(loadIndexBrowser, 220);
});

// ========================
// TAB 2: FICHA 1:1
// ========================
function decorateInlineCitations(htmlText) {
  let out = escapeHtml(htmlText);
  // Linkify (V. Página XXX) -> exp_id = page - 64
  out = out.replace(/\(V\.\s*P[áa]gina\s+(\d{2,3})([^)]*)\)/gi, (match, pageStr) => {
    const page = Number(pageStr);
    const expId = page - 64;
    if (expId >= 1 && expId <= 700) {
      return `<button type="button" class="inline-ref" data-goto-exp="${expId}" title="Abrir Experimento #${expId}">${match}</button>`;
    }
    return match;
  });
  // Highlight (V. Bib. ...)
  out = out.replace(/\(V\.\s*Bib\.[^)]*\)/gi, (match) => {
    return `<span class="inline-bib" title="Referência bibliográfica">${match}</span>`;
  });
  return out;
}

async function loadExperiment(id) {
  const safeId = Math.min(700, Math.max(1, Number(id) || 1));
  state.currentExpId = safeId;
  document.getElementById('current-exp-badge').textContent = `#${String(safeId).padStart(2, '0')}`;
  document.getElementById('exp-jump-input').value = safeId;
  document.getElementById('graph-exp-input').value = safeId;

  const exp = await api(`/api/experiments/${safeId}`);
  const sheet = document.getElementById('exp-sheet');

  const blocksHtml = exp.blocks
    .map((b) => {
      if (b.block_type === 'list' && b.items.length > 0) {
        return `<ol class="exp-list">
          ${b.items
            .map(
              (it) => `<li>
                <span class="exp-list-num">${String(it.item_number).padStart(2, '0')}.</span>
                <span>${decorateInlineCitations(it.content)}</span>
              </li>`
            )
            .join('')}
        </ol>`;
      }

      const isTest = b.lead_in && b.lead_in.toLowerCase().startsWith('teste');
      let bodyHtml = decorateInlineCitations(b.content);
      if (b.lead_in) {
        const prefixRegex = new RegExp(`^${b.lead_in.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.?\\s*`, 'i');
        const stripped = b.content.replace(prefixRegex, '');
        bodyHtml = `<span class="lead-in">${escapeHtml(b.lead_in)}.</span> ${decorateInlineCitations(stripped)}`;
      }
      return `<p class="exp-block ${isTest ? 'is-test' : ''}">${bodyHtml}</p>`;
    })
    .join('');

  sheet.innerHTML = `
    <div class="exp-sheet-header">
      <div class="exp-taxonomy">${escapeHtml(exp.section_roman)}. ${escapeHtml(exp.section_title)} › ${escapeHtml(exp.subsection_title)}</div>
      <h2 class="exp-title">#${String(exp.id).padStart(2, '0')} — ${escapeHtml(exp.title)}</h2>
      <div class="exp-pages">Página Impressa: <strong>${exp.printed_page}</strong> • Página PDF: <strong>${exp.pdf_page}</strong> • Invariante 1:1 (<code>${exp.printed_page} - 64 = ${exp.id}</code>)</div>
    </div>
    <div class="exp-blocks">${blocksHtml}</div>
  `;

  sheet.querySelectorAll('[data-goto-exp]').forEach((btn) => {
    btn.addEventListener('click', () => loadExperiment(Number(btn.dataset.gotoExp)));
  });

  // Sidebar Metadata
  document.getElementById('exp-meta-body').innerHTML = `
    <div class="muted"><strong>Seção:</strong> ${escapeHtml(exp.section_roman)}. ${escapeHtml(exp.section_title)}</div>
    <div class="muted"><strong>Subseção:</strong> ${escapeHtml(exp.subsection_title)}</div>
    <div class="muted"><strong>Blocos:</strong> ${exp.blocks.length}</div>
  `;

  // Sidebar Cross-refs & Bib
  const outRefs = exp.cross_refs_outgoing
    .map(
      (r) => `<button type="button" class="chip" data-goto-exp="${r.target_experiment_id}">→ #${r.target_experiment_id} ${escapeHtml(r.target_title)}</button>`
    )
    .join('');
  const inRefs = exp.cross_refs_incoming
    .map(
      (r) => `<button type="button" class="chip" data-goto-exp="${r.source_experiment_id}">← #${r.source_experiment_id} ${escapeHtml(r.source_title)}</button>`
    )
    .join('');
  const bibHtml = exp.bib_refs
    .map((b) => `<div class="muted" style="margin-bottom:6px;">📚 ${escapeHtml(b.raw_entry)}</div>`)
    .join('');

  document.getElementById('exp-refs-body').innerHTML = `
    ${outRefs ? `<div class="muted" style="margin-bottom:4px;">Remissões (V. Página):</div><div class="chip-group">${outRefs}</div>` : ''}
    ${inRefs ? `<div class="muted" style="margin-bottom:4px;">Citado por:</div><div class="chip-group">${inRefs}</div>` : ''}
    ${bibHtml || '<div class="muted">Sem referências bibliográficas diretas.</div>'}
  `;

  document.getElementById('exp-refs-body').querySelectorAll('[data-goto-exp]').forEach((btn) => {
    btn.addEventListener('click', () => loadExperiment(Number(btn.dataset.gotoExp)));
  });

  // Sidebar Linked Indices
  const idx = exp.indices;
  document.getElementById('exp-indices-body').innerHTML = `
    ${idx.subjects.length ? `<div class="muted">Assuntos:</div><div class="chip-group">${idx.subjects.map((s) => `<span class="chip chip-subj">${escapeHtml(s.term)}</span>`).join('')}</div>` : ''}
    ${idx.persons.length ? `<div class="muted">Pessoas:</div><div class="chip-group">${idx.persons.map((p) => `<span class="chip chip-person">${escapeHtml(p.name)}</span>`).join('')}</div>` : ''}
    ${idx.places.length ? `<div class="muted">Lugares:</div><div class="chip-group">${idx.places.map((p) => `<span class="chip chip-place">${escapeHtml(p.name)}</span>`).join('')}</div>` : ''}
    ${idx.chronology.length ? `<div class="muted">Cronologia:</div><div class="chip-group">${idx.chronology.map((c) => `<span class="chip chip-chrono">${escapeHtml(c.historical_date)}</span>`).join('')}</div>` : ''}
    ${idx.foreign_terms.length ? `<div class="muted">Estrangeirismos:</div><div class="chip-group">${idx.foreign_terms.map((f) => `<span class="chip chip-foreign">${escapeHtml(f.term)}</span>`).join('')}</div>` : ''}
    ${!idx.subjects.length && !idx.persons.length && !idx.places.length && !idx.chronology.length && !idx.foreign_terms.length ? '<div class="muted">Sem vínculos adicionais.</div>' : ''}
  `;
}

document.getElementById('exp-prev-btn').addEventListener('click', () => {
  if (state.currentExpId > 1) loadExperiment(state.currentExpId - 1);
});
document.getElementById('exp-next-btn').addEventListener('click', () => {
  if (state.currentExpId < 700) loadExperiment(state.currentExpId + 1);
});
document.getElementById('exp-jump-btn').addEventListener('click', () => {
  loadExperiment(Number(document.getElementById('exp-jump-input').value));
});
document.getElementById('exp-open-graph-btn').addEventListener('click', () => {
  switchTab('graph');
  loadGraph(state.currentExpId);
});

// ========================
// TAB 3: GRAFO DE CONHECIMENTO (SVG INTERATIVO)
// ========================
async function loadGraph(expId) {
  const id = Math.min(700, Math.max(1, Number(expId) || 1));
  const hops = Number(document.getElementById('graph-hops-select').value || 2);
  document.getElementById('graph-exp-input').value = id;

  const data = await api(`/api/graph/${id}?hops=${hops}`);
  state.lastGraphData = data;
  renderGraphSvg(data);
}

function renderGraphSvg(data) {
  const svg = document.getElementById('graph-svg');
  const W = 1100;
  const H = 640;
  const cx = W / 2;
  const cy = H / 2;

  const nodes = data.nodes.map((n) => ({ ...n }));
  const hop1 = nodes.filter((n) => !n.center && n.hop === 1);
  const hop2 = nodes.filter((n) => !n.center && n.hop >= 2);

  for (const n of nodes) {
    if (n.center) {
      n.x = cx;
      n.y = cy;
    }
  }

  hop1.forEach((n, idx) => {
    const angle = (idx / Math.max(1, hop1.length)) * Math.PI * 2 - Math.PI / 2;
    const r = 175;
    n.x = cx + Math.cos(angle) * r;
    n.y = cy + Math.sin(angle) * r;
  });

  hop2.forEach((n, idx) => {
    const angle = (idx / Math.max(1, hop2.length)) * Math.PI * 2 - Math.PI / 3;
    const r = 290;
    n.x = cx + Math.cos(angle) * r;
    n.y = cy + Math.sin(angle) * r;
  });

  const posMap = new Map(nodes.map((n) => [n.key, n]));

  const edgesSvg = data.edges
    .map((e) => {
      const s = posMap.get(e.source);
      const t = posMap.get(e.target);
      if (!s || !t) return '';
      const stroke = e.type === 'cross_ref' ? '#38bdf8' : '#334155';
      const dash = e.type === 'cross_ref' ? '' : 'stroke-dasharray="4 3"';
      return `<line x1="${s.x}" y1="${s.y}" x2="${t.x}" y2="${t.y}" stroke="${stroke}" stroke-opacity="0.55" stroke-width="${e.type === 'cross_ref' ? 2 : 1.3}" ${dash} />`;
    })
    .join('');

  const nodesSvg = nodes
    .map((n) => {
      const color = n.center ? NODE_COLORS.center : NODE_COLORS[n.type] || '#94a3b8';
      const r = n.center ? 22 : n.type === 'experiment' ? 14 : 10;
      const shortLabel = n.label.length > 26 ? `${n.label.slice(0, 24)}…` : n.label;
      return `
        <g class="graph-node" data-key="${escapeHtml(n.key)}" style="cursor:pointer;">
          <circle cx="${n.x}" cy="${n.y}" r="${r}" fill="${color}" fill-opacity="0.9" stroke="#0b0f17" stroke-width="2.5" />
          <text x="${n.x}" y="${n.y + r + 14}" text-anchor="middle" fill="#e2e8f0" font-size="${n.center ? 13 : 11}" font-weight="${n.center ? 700 : 500}">
            ${escapeHtml(shortLabel)}
          </text>
        </g>
      `;
    })
    .join('');

  svg.innerHTML = `<g>${edgesSvg}</g><g>${nodesSvg}</g>`;

  const inspector = document.getElementById('graph-node-inspector');
  inspector.innerHTML = `<span>Exibindo <strong>${nodes.length}</strong> nós e <strong>${data.edges.length}</strong> conexões em torno do Experimento <strong>#${data.center_experiment_id}</strong>. Clique em qualquer nó.</span>`;

  svg.querySelectorAll('.graph-node').forEach((g) => {
    g.addEventListener('click', () => {
      const n = posMap.get(g.dataset.key);
      if (!n) return;
      if (n.type === 'experiment') {
        inspector.innerHTML = `
          <span><strong>${escapeHtml(n.label)}</strong> — ${escapeHtml(n.subtitle)}</span>
          <div style="display:flex;gap:8px;">
            <button class="btn-secondary" id="graph-recenter-btn">Centralizar Grafo</button>
            <button class="btn-primary" id="graph-open-exp-btn">Abrir Ficha 1:1</button>
          </div>
        `;
        document.getElementById('graph-recenter-btn').addEventListener('click', () => loadGraph(n.id));
        document.getElementById('graph-open-exp-btn').addEventListener('click', () => {
          loadExperiment(n.id);
          switchTab('experiment');
        });
      } else {
        inspector.innerHTML = `<span><strong>${escapeHtml(n.label)}</strong> (${escapeHtml(n.subtitle)})</span>`;
      }
    });
  });
}

document.getElementById('graph-load-btn').addEventListener('click', () => {
  loadGraph(Number(document.getElementById('graph-exp-input').value));
});

// ========================
// TAB 4: CONSCIENCIOGRAMA & DECISÃO (VoI + MCDA)
// ========================
async function evaluateConscienciograma() {
  const text = document.getElementById('consc-narrative').value.trim();
  const focusRaw = document.getElementById('consc-focus-input').value.trim();
  const focusAreas = focusRaw ? focusRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];

  const data = await api('/api/decision/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      focus_areas: focusAreas,
      answered_experiments: state.answeredExperiments,
      max_recommendations: 12,
    }),
  });

  const s = data.mcda_summary;
  document.getElementById('kpi-mcda-index').textContent = s.mcda_conscienciometric_index.toFixed(1);
  document.getElementById('kpi-coverage').textContent = `${(s.global_coverage * 100).toFixed(1)}%`;
  document.getElementById('kpi-answered').textContent = s.answered_experiments_count;

  // Classification result
  const classBox = document.getElementById('consc-classification-result');
  if (data.classified_subsections && data.classified_subsections.length > 0) {
    classBox.innerHTML = `
      <div style="margin-bottom:6px;"><strong>Subseções mais aderentes ao relato:</strong></div>
      <div class="chip-group">
        ${data.classified_subsections
          .map(
            (sub) => `<span class="chip chip-subj">${escapeHtml(sub.section_roman)}. ${escapeHtml(sub.subsection_title)} (score ${sub.score})</span>`
          )
          .join('')}
      </div>
    `;
  } else {
    classBox.innerHTML = text
      ? '<span class="muted">Nenhuma correspondência direta no índice; usando pesos MCDA padrão.</span>'
      : '';
  }

  // 40-section heatmap
  const heatmap = document.getElementById('sections-heatmap');
  heatmap.innerHTML = data.section_profiles
    .map((sec) => {
      const pct = Math.round(sec.estimated_score * 100);
      return `
        <div class="sec-tile ${sec.focus_match ? 'is-focus' : ''}" data-section-id="${sec.section_id}">
          <div class="sec-tile-top">
            <span>${escapeHtml(sec.roman_numeral)}. ${escapeHtml(sec.title)}</span>
            <span>${pct}%</span>
          </div>
          <div class="meta-line muted">${sec.experiment_count} exp • ${sec.test_block_count} testes • Incerteza ${(sec.epistemic_uncertainty * 100).toFixed(0)}%</div>
          <div class="sec-bar"><div class="sec-bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join('');

  // Adaptive VoI checklist
  const checklist = document.getElementById('voi-checklist');
  checklist.innerHTML = data.top_voi_recommendations
    .map(
      (rec) => `
      <div class="voi-card">
        <div class="voi-card-top">
          <strong>#${String(rec.experiment_id).padStart(2, '0')} — ${escapeHtml(rec.title)}</strong>
          <span class="voi-score-badge">VoI ${rec.voi_score.toFixed(2)}</span>
        </div>
        <div class="muted" style="font-size:0.78rem;">${escapeHtml(rec.section)} › ${escapeHtml(rec.subsection)}</div>
        ${rec.test_prompt ? `<div class="voi-prompt">${escapeHtml(rec.test_prompt)}</div>` : ''}
        <div class="voi-rating-row">
          <button class="btn-secondary" data-open-exp="${rec.experiment_id}" style="padding:4px 10px;font-size:0.78rem;">Ler Ficha</button>
          <div class="rating-btns">
            <span class="muted" style="font-size:0.76rem;margin-right:4px;">Nota (1–5):</span>
            ${[1, 2, 3, 4, 5]
              .map((n) => `<button class="rate-btn" data-rate-exp="${rec.experiment_id}" data-score="${n}">${n}</button>`)
              .join('')}
          </div>
        </div>
      </div>
    `
    )
    .join('');

  checklist.querySelectorAll('[data-open-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      loadExperiment(Number(btn.dataset.openExp));
      switchTab('experiment');
    });
  });

  checklist.querySelectorAll('[data-rate-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.answeredExperiments[btn.dataset.rateExp] = Number(btn.dataset.score);
      evaluateConscienciograma();
    });
  });
}

document.getElementById('consc-evaluate-btn').addEventListener('click', evaluateConscienciograma);
document.getElementById('consc-reset-btn').addEventListener('click', () => {
  state.answeredExperiments = {};
  document.getElementById('consc-narrative').value = '';
  document.getElementById('consc-focus-input').value = '';
  evaluateConscienciograma();
});

init();
