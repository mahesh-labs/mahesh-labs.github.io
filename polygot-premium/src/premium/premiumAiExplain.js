/**
 * Polygot Premium — AI-Assisted Learning ("Explain This" Assistant).
 * Automatically displays a Royal Gold `✦ AI Explain` button on every learning screen
 * (Lessons, Script Writing, Flashcards, Guidebook, Placement) and opens a structured
 * Gemini-powered explanation sheet with breakdown, grammar tip, pronunciation,
 * memory trick, TTS examples, and follow-up Q&A.
 */

(function initPremiumAiExplain() {
  if (typeof window === 'undefined' || window.__POLYGOT_PREMIUM_AI_EXPLAIN_INIT) return;
  window.__POLYGOT_PREMIUM_AI_EXPLAIN_INIT = true;

  let currentCtx = window.POLYGOT_LEARNING_CONTEXT || null;
  let sheetOpen = false;
  let loading = false;
  let resultData = null; // { cached, model, remainingToday, explanation }
  let errorMsg = '';
  let lastExplainedKey = '';
  let followUpText = '';

  const localCache = new Map();

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function ctxKey(ctx, followUp = '') {
    if (!ctx) return '';
    return [
      ctx.courseId || '',
      ctx.screenType || '',
      ctx.term || '',
      ctx.prompt || '',
      ctx.userAnswer || '',
      followUp || ''
    ].join('|');
  }

  function getApiEndpoint() {
    const base = String(window.POLYGOT_API_BASE || 'https://polygot-api.mahesh-makes-it.workers.dev').replace(/\/+$/, '');
    return `${base}/api/ai/explain`;
  }

  function ensureElements() {
    let fab = document.getElementById('premium-ai-explain-fab');
    if (!fab) {
      fab = document.createElement('button');
      fab.id = 'premium-ai-explain-fab';
      fab.type = 'button';
      fab.className = 'premium-ai-fab';
      fab.setAttribute('aria-label', 'Ask Polygot AI to explain this');
      fab.innerHTML = `<span class="premium-ai-spark" aria-hidden="true">✦</span><span>AI Explain</span>`;
      fab.addEventListener('click', () => openExplainSheet());
      document.body.appendChild(fab);
    }

    let root = document.getElementById('premium-ai-sheet-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'premium-ai-sheet-root';
      document.body.appendChild(root);
    }
    return { fab, root };
  }

  function updateFabVisibility() {
    const { fab } = ensureElements();
    const shouldShow = !sheetOpen && Boolean(currentCtx && (currentCtx.term || currentCtx.prompt || currentCtx.notes));
    fab.style.display = shouldShow ? 'inline-flex' : 'none';
    if (shouldShow) {
      const inDrill = Boolean(document.querySelector('.main.in-drill'));
      fab.classList.toggle('in-drill', inDrill);
    }
  }

  async function requestExplanation(followUp = '') {
    if (!currentCtx) return;
    const key = ctxKey(currentCtx, followUp);
    if (!followUp && localCache.has(key)) {
      loading = false;
      errorMsg = '';
      resultData = localCache.get(key);
      lastExplainedKey = key;
      renderSheet();
      return;
    }

    loading = true;
    errorMsg = '';
    renderSheet();

    try {
      const res = await fetch(getApiEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          courseId: currentCtx.courseId,
          sourceLang: currentCtx.sourceLang,
          targetLang: currentCtx.targetLang,
          screenType: currentCtx.screenType,
          unitTitle: currentCtx.unitTitle || '',
          prompt: currentCtx.prompt || '',
          term: currentCtx.term || '',
          transliteration: currentCtx.transliteration || '',
          translation: currentCtx.translation || '',
          correctAnswer: currentCtx.correctAnswer || '',
          userAnswer: currentCtx.userAnswer || '',
          notes: currentCtx.notes || '',
          followUpQuestion: followUp
        })
      });

      const data = await res.json().catch(() => ({}));
      loading = false;
      if (res.ok && data.ok && data.explanation) {
        resultData = data;
        lastExplainedKey = key;
        if (!followUp) localCache.set(key, data);
      } else {
        errorMsg = data.error || 'Could not load AI explanation right now.';
      }
      renderSheet();
    } catch {
      loading = false;
      errorMsg = 'Could not reach Polygot AI (check your internet connection and tap Retry).';
      renderSheet();
    }
  }

  function openExplainSheet() {
    if (!currentCtx) return;
    sheetOpen = true;
    followUpText = '';
    updateFabVisibility();
    const key = ctxKey(currentCtx, '');
    if (lastExplainedKey !== key || (!resultData && !loading)) {
      resultData = null;
      errorMsg = '';
      renderSheet();
      requestExplanation('');
    } else {
      renderSheet();
    }
  }

  function closeExplainSheet() {
    sheetOpen = false;
    updateFabVisibility();
    renderSheet();
  }

  function renderSheet() {
    const { root } = ensureElements();
    if (!sheetOpen || !currentCtx) {
      root.innerHTML = '';
      return;
    }

    const exp = resultData?.explanation || null;
    const modelStr = String(resultData?.model || '').toLowerCase();
    const badgeLabel = resultData?.cached
      ? '⚡ Instant Cache'
      : modelStr.includes('gemma')
        ? '✦ Gemma 4'
        : modelStr.includes('gemini')
          ? '✦ Gemini'
          : modelStr.includes('llama')
            ? '✦ Llama 3.3'
            : '★ Premium';

    const screenBadgeMap = {
      lesson: 'Lesson Exercise',
      'lesson-intro': 'Lesson Vocab',
      'script-writing': 'Script Writing',
      'script-drill': 'Script Drill',
      'script-chart': 'Script Guide',
      flashcards: 'Flashcard',
      guidebook: 'Unit Guidebook',
      placement: 'Placement'
    };
    const screenLabel = screenBadgeMap[currentCtx.screenType] || 'Learning';

    root.innerHTML = `
      <div id="premium-ai-sheet-backdrop" class="ol-select-overlay premium-ai-overlay" role="dialog" aria-modal="true" aria-label="Polygot AI Explanation">
        <div class="ol-select-modal premium-ai-sheet">
          <div class="ol-select-modal-header premium-ai-sheet-header">
            <div style="min-width:0;flex:1;">
              <div class="ol-select-modal-title" style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                <span class="premium-ai-title-badge">✦ Polygot AI</span>
                <span class="pill" style="font-size:10px;padding:2px 7px;">${esc(screenLabel)}</span>
                <span class="pill accent" style="font-size:10px;padding:2px 7px;">${esc(badgeLabel)}</span>
              </div>
              <div class="premium-ai-context-line">
                ${currentCtx.term ? `<strong>${esc(currentCtx.term)}</strong>` : esc(currentCtx.prompt || currentCtx.targetLang)}
                ${currentCtx.transliteration ? ` <span>(${esc(currentCtx.transliteration)})</span>` : ''}
                ${currentCtx.translation ? ` · <span>${esc(currentCtx.translation)}</span>` : ''}
              </div>
            </div>
            <button type="button" class="ol-select-close" id="premium-ai-close-btn" aria-label="Close">✕</button>
          </div>

          <div class="premium-ai-sheet-body">
            ${
              loading
                ? `
                  <div class="premium-ai-loading">
                    <div class="premium-ai-spinner" aria-hidden="true"></div>
                    <div>
                      <div style="font-weight:800;font-size:14px;">Thinking like your ${esc(currentCtx.targetLang)} tutor...</div>
                      <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">Breaking down meaning, grammar &amp; pronunciation</div>
                    </div>
                  </div>
                `
                : errorMsg
                  ? `
                    <div class="premium-ai-error">
                      <div style="font-weight:800;margin-bottom:4px;">AI Assistant Notice</div>
                      <div>${esc(errorMsg)}</div>
                      <div style="margin-top:10px;">
                        <button type="button" class="btn btn-primary btn-sm" id="premium-ai-retry-btn">Try Again</button>
                      </div>
                    </div>
                  `
                  : exp
                    ? `
                      ${
                        exp.summary
                          ? `
                            <div class="premium-ai-block is-summary">
                              <div class="premium-ai-block-label">Simple Explanation</div>
                              <div class="premium-ai-summary">${esc(exp.summary)}</div>
                            </div>
                          `
                          : ''
                      }

                      ${
                        Array.isArray(exp.breakdown) && exp.breakdown.length
                          ? `
                            <div class="premium-ai-block">
                              <div class="premium-ai-block-label">Breakdown</div>
                              <div class="premium-ai-breakdown-grid">
                                ${exp.breakdown
                                  .map(
                                    (b) => `
                                      <div class="premium-ai-part">
                                        <div class="premium-ai-part-main">${esc(b.part || '')}</div>
                                        ${b.reading ? `<div class="premium-ai-part-reading">${esc(b.reading)}</div>` : ''}
                                        <div class="premium-ai-part-meaning">${esc(b.meaning || '')}</div>
                                      </div>
                                    `
                                  )
                                  .join('')}
                              </div>
                            </div>
                          `
                          : ''
                      }

                      ${
                        exp.grammarTip
                          ? `
                            <div class="premium-ai-block">
                              <div class="premium-ai-block-label">Grammar &amp; Script Rule</div>
                              <div class="premium-ai-text">${esc(exp.grammarTip)}</div>
                            </div>
                          `
                          : ''
                      }

                      ${
                        exp.pronunciationTip
                          ? `
                            <div class="premium-ai-block">
                              <div class="premium-ai-block-label">Pronunciation Tip</div>
                              <div class="premium-ai-text">${esc(exp.pronunciationTip)}</div>
                            </div>
                          `
                          : ''
                      }

                      ${
                        exp.memoryTrick
                          ? `
                            <div class="premium-ai-block is-trick">
                              <div class="premium-ai-block-label">Memory Trick</div>
                              <div class="premium-ai-text">${esc(exp.memoryTrick)}</div>
                            </div>
                          `
                          : ''
                      }

                      ${
                        Array.isArray(exp.examples) && exp.examples.length
                          ? `
                            <div class="premium-ai-block">
                              <div class="premium-ai-block-label">Examples</div>
                              <div class="premium-ai-examples">
                                ${exp.examples
                                  .map(
                                    (ex) => `
                                      <div class="premium-ai-example-row">
                                        <div style="min-width:0;flex:1;">
                                          <div class="premium-ai-example-target">${esc(ex.target || '')}</div>
                                          ${ex.reading ? `<div class="premium-ai-example-reading">${esc(ex.reading)}</div>` : ''}
                                          <div class="premium-ai-example-trans">${esc(ex.translation || '')}</div>
                                        </div>
                                        ${
                                          ex.target
                                            ? `<button type="button" class="btn btn-sm premium-ai-speak-btn" data-ai-speak="${esc(ex.target)}" title="Listen">🔊</button>`
                                            : ''
                                        }
                                      </div>
                                    `
                                  )
                                  .join('')}
                              </div>
                            </div>
                          `
                          : ''
                      }
                    `
                    : ''
            }

            <form id="premium-ai-followup-form" class="premium-ai-followup">
              <input
                type="text"
                class="input"
                id="premium-ai-followup-input"
                value="${esc(followUpText)}"
                placeholder="Ask a follow-up about this (e.g. formal vs casual?)..."
                maxlength="300"
                ${loading ? 'disabled' : ''}
              />
              <button type="submit" class="btn btn-primary btn-sm" ${loading ? 'disabled' : ''}>Ask ✦</button>
            </form>
          </div>
        </div>
      </div>
    `;

    document.getElementById('premium-ai-close-btn')?.addEventListener('click', closeExplainSheet);
    document.getElementById('premium-ai-sheet-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'premium-ai-sheet-backdrop') closeExplainSheet();
    });
    document.getElementById('premium-ai-retry-btn')?.addEventListener('click', () => requestExplanation(followUpText));
    document.querySelectorAll('[data-ai-speak]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof window.POLYGOT_SPEAK === 'function') {
          window.POLYGOT_SPEAK(btn.dataset.aiSpeak, currentCtx?.speechLocale);
        }
      });
    });

    const fInput = document.getElementById('premium-ai-followup-input');
    if (fInput) {
      fInput.addEventListener('input', () => {
        followUpText = fInput.value;
      });
    }
    document.getElementById('premium-ai-followup-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = String(followUpText || '').trim();
      if (!q || loading) return;
      requestExplanation(q);
      followUpText = '';
    });
  }

  window.addEventListener('polygot:context-change', (e) => {
    currentCtx = e.detail || null;
    if (!currentCtx && sheetOpen) {
      sheetOpen = false;
      renderSheet();
    }
    updateFabVisibility();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sheetOpen) {
      closeExplainSheet();
    }
  });

  updateFabVisibility();
})();
