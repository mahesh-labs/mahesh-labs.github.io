/**
 * Polygot Premium — Course-Scoped AI Tutor Chatbot.
 * Dedicated per-course interactive tutor supporting:
 *  - Chat & Writing practice (strictly scoped to the active course)
 *  - Course Quiz (pulls tasks from the learner's current unlocked lesson, awards XP & completes lesson steps!)
 *  - Mini-Puzzles (word scrambles, fill-in-the-blank, multiple-choice)
 *  - Talk Practice (device Speech-to-Text mic + TTS playback at $0)
 */

(function initPremiumAiTutor() {
  if (typeof window === 'undefined' || window.__POLYGOT_PREMIUM_AI_TUTOR_INIT) return;
  window.__POLYGOT_PREMIUM_AI_TUTOR_INIT = true;

  const STORAGE_PREFIX = 'polygot_premium_tutor_v1:';
  const STEP_GOAL = 3;

  let snapshot = window.POLYGOT_COURSE_SNAPSHOT || null;
  let open = false;
  let mode = 'chat'; // 'chat' | 'quiz' | 'puzzle' | 'talk'
  let loading = false;
  let errorMsg = '';
  let draft = '';
  let listening = false;
  let recognition = null;
  let expandedHintIds = new Set();

  // Per-course memory cache: { [courseId]: { messages: [], lessonKey: '', correctForLesson: 0, stepCompleted: false } }
  const storeCache = new Map();

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getApiEndpoint() {
    const base = String(window.POLYGOT_API_BASE || 'https://polygot-api.mahesh-makes-it.workers.dev').replace(/\/+$/, '');
    return `${base}/api/ai/tutor`;
  }

  function getCourseStore(courseId) {
    if (!courseId) return { messages: [], lessonKey: '', correctForLesson: 0, stepCompleted: false };
    if (storeCache.has(courseId)) return storeCache.get(courseId);
    let data = { messages: [], lessonKey: '', correctForLesson: 0, stepCompleted: false };
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_PREFIX + courseId) || 'null');
      if (raw && typeof raw === 'object') {
        data = {
          messages: Array.isArray(raw.messages) ? raw.messages.slice(-24) : [],
          lessonKey: String(raw.lessonKey || ''),
          correctForLesson: Math.max(0, Number(raw.correctForLesson) || 0),
          stepCompleted: Boolean(raw.stepCompleted)
        };
      }
    } catch {}
    storeCache.set(courseId, data);
    return data;
  }

  function saveCourseStore(courseId, data) {
    if (!courseId) return;
    const trimmed = {
      ...data,
      messages: (data.messages || []).slice(-24)
    };
    storeCache.set(courseId, trimmed);
    try {
      localStorage.setItem(STORAGE_PREFIX + courseId, JSON.stringify(trimmed));
    } catch {}
  }

  function syncStoreLesson(store) {
    if (!snapshot) return store;
    if (store.lessonKey !== snapshot.activeLessonKey) {
      store.lessonKey = snapshot.activeLessonKey || '';
      store.correctForLesson = 0;
      store.stepCompleted = Boolean(snapshot.activeLessonCompleted);
      saveCourseStore(snapshot.courseId, store);
    }
    return store;
  }

  function ensureRoot() {
    let root = document.getElementById('premium-ai-tutor-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'premium-ai-tutor-root';
      document.body.appendChild(root);
    }
    return root;
  }

  function injectNavTriggers() {
    if (!snapshot) return;

    // 1. Desktop sidebar nav button (right after Flashcards)
    const navList = document.querySelector('.sidebar .nav-list');
    if (navList && !navList.querySelector('#premium-sidebar-tutor-btn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'premium-sidebar-tutor-btn';
      btn.className = 'nav-btn premium-tutor-nav-btn';
      btn.innerHTML = `<span class="premium-tutor-spark" aria-hidden="true">✦</span><span>AI Tutor</span><span class="premium-tutor-pill">PRO</span>`;
      btn.addEventListener('click', () => openTutor());
      const flashcardsBtn = navList.querySelector('[data-nav="flashcards"]');
      if (flashcardsBtn && flashcardsBtn.nextSibling) {
        navList.insertBefore(btn, flashcardsBtn.nextSibling);
      } else {
        navList.appendChild(btn);
      }
    }

    // 2. Mobile bottom nav button
    const mobileNav = document.querySelector('.mobile-nav');
    if (mobileNav && !mobileNav.querySelector('#premium-mobile-tutor-btn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'premium-mobile-tutor-btn';
      btn.className = 'mobile-nav-btn premium-tutor-mobile-btn';
      btn.innerHTML = `<span class="premium-tutor-spark" aria-hidden="true">✦</span><span>Tutor</span>`;
      btn.addEventListener('click', () => openTutor());
      const profileBtn = mobileNav.querySelector('[data-nav="profile"]');
      if (profileBtn) {
        mobileNav.insertBefore(btn, profileBtn);
      } else {
        mobileNav.appendChild(btn);
      }
    }
  }

  function stopListening() {
    if (recognition) {
      try {
        recognition.stop();
      } catch {}
      recognition = null;
    }
    listening = false;
  }

  function toggleSpeechInput() {
    if (listening) {
      stopListening();
      renderModal();
      return;
    }
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      errorMsg = 'Voice microphone input is not supported in this browser — you can type your answer below!';
      renderModal();
      return;
    }
    try {
      errorMsg = '';
      const rec = new SpeechRec();
      rec.lang = snapshot?.speechLocale || 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      recognition = rec;
      listening = true;
      renderModal();

      rec.onresult = (event) => {
        const transcript = event?.results?.[0]?.[0]?.transcript || '';
        stopListening();
        if (transcript.trim()) {
          draft = transcript.trim();
          sendTurn({ userMessage: draft });
        } else {
          renderModal();
        }
      };
      rec.onerror = () => {
        stopListening();
        errorMsg = 'Could not capture audio. Check microphone permission or type your reply below.';
        renderModal();
      };
      rec.onend = () => {
        if (listening) {
          stopListening();
          renderModal();
        }
      };
      rec.start();
    } catch {
      stopListening();
      errorMsg = 'Could not start microphone right now. Please type your reply below.';
      renderModal();
    }
  }

  async function sendTurn({ userMessage = '', action = '' } = {}) {
    if (!snapshot || loading) return;
    const text = String(userMessage || '').trim();
    if (!text && !action) return;

    const store = syncStoreLesson(getCourseStore(snapshot.courseId));
    if (text) {
      store.messages.push({
        id: `u-${Date.now()}`,
        role: 'user',
        text,
        mode
      });
      saveCourseStore(snapshot.courseId, store);
      draft = '';
    }

    loading = true;
    errorMsg = '';
    renderModal();
    scrollMessagesToBottom();

    try {
      const historyPayload = store.messages.slice(-8).map((m) => ({
        role: m.role,
        text: m.role === 'assistant' ? [m.reply, m.targetPhrase, m.puzzle?.prompt].filter(Boolean).join(' ') : m.text
      }));

      const res = await fetch(getApiEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          courseId: snapshot.courseId,
          sourceLang: snapshot.sourceLang,
          targetLang: snapshot.targetLang,
          mode,
          action,
          unitTitle: snapshot.activeUnitTitle || '',
          lessonTitle: snapshot.activeLessonTitle || '',
          progressSummary: `${snapshot.completedLessons}/${snapshot.totalLessons} lessons complete`,
          lessonItems: snapshot.lessonItems || [],
          reviewItems: snapshot.reviewItems || [],
          history: historyPayload,
          userMessage: text
        })
      });

      const data = await res.json().catch(() => ({}));
      loading = false;

      if (res.ok && data.ok && data.turn) {
        const turn = data.turn;
        const msgId = `a-${Date.now()}`;
        store.messages.push({
          id: msgId,
          role: 'assistant',
          mode,
          reply: turn.reply,
          targetPhrase: turn.targetPhrase || '',
          reading: turn.reading || '',
          translation: turn.translation || '',
          feedback: turn.feedback || { status: 'none', note: '' },
          puzzle: turn.puzzle || null,
          quickReplies: Array.isArray(turn.quickReplies) ? turn.quickReplies : [],
          xpAward: Number(turn.xpAward) || 0,
          model: turn.model || data.model || ''
        });

        // Award real course XP & track lesson-step progress when learner answers correctly!
        if (turn.xpAward > 0 && window.POLYGOT_COURSE_TUTOR_BRIDGE?.awardTutorXp) {
          window.POLYGOT_COURSE_TUTOR_BRIDGE.awardTutorXp(turn.xpAward, `${snapshot.targetLang} AI Tutor`);
        }
        if (turn.feedback?.status === 'correct' && !store.stepCompleted) {
          store.correctForLesson = Math.min(STEP_GOAL, (store.correctForLesson || 0) + 1);
        }

        saveCourseStore(snapshot.courseId, store);

        // In Talk mode, gently pronounce the tutor's target phrase automatically
        if (mode === 'talk' && turn.targetPhrase && typeof window.POLYGOT_SPEAK === 'function') {
          try {
            window.POLYGOT_SPEAK(turn.targetPhrase, snapshot.speechLocale);
          } catch {}
        }
      } else {
        errorMsg = data.error || 'Polygot AI Tutor could not respond right now. Please try again.';
      }
    } catch {
      loading = false;
      errorMsg = 'Could not reach Polygot AI Tutor. Check your connection and try again.';
    }

    renderModal();
    scrollMessagesToBottom();
  }

  function openTutor(initialMode = null) {
    snapshot = window.POLYGOT_COURSE_TUTOR_BRIDGE?.getSnapshot?.() || window.POLYGOT_COURSE_SNAPSHOT || snapshot;
    if (!snapshot) return;
    if (initialMode && ['chat', 'quiz', 'puzzle', 'talk'].includes(initialMode)) {
      mode = initialMode;
    }
    open = true;
    errorMsg = '';
    renderModal();
    scrollMessagesToBottom();

    const store = syncStoreLesson(getCourseStore(snapshot.courseId));
    if (store.messages.length === 0 && !loading) {
      sendTurn({ action: 'start' });
    }
  }

  function closeTutor() {
    stopListening();
    open = false;
    renderModal();
  }

  function switchMode(nextMode) {
    if (!['chat', 'quiz', 'puzzle', 'talk'].includes(nextMode)) return;
    mode = nextMode;
    errorMsg = '';
    renderModal();
    if (!loading) {
      const actionMap = {
        chat: 'start_chat',
        quiz: 'next_quiz',
        puzzle: 'next_puzzle',
        talk: 'talk_prompt'
      };
      sendTurn({ action: actionMap[nextMode] || 'start' });
    }
  }

  function completeLessonStep() {
    if (!snapshot?.activeLessonKey) return;
    const ok = window.POLYGOT_COURSE_TUTOR_BRIDGE?.completeActiveLesson?.(snapshot.activeLessonKey);
    if (ok) {
      const store = getCourseStore(snapshot.courseId);
      store.stepCompleted = true;
      store.messages.push({
        id: `sys-${Date.now()}`,
        role: 'assistant',
        mode,
        reply: `Awesome work! You completed "${snapshot.activeLessonTitle}" via AI Tutor (+25 XP) and unlocked your next course step!`,
        targetPhrase: '',
        reading: '',
        translation: '',
        feedback: { status: 'correct', note: 'Lesson Step Completed ★' },
        puzzle: null,
        quickReplies: ['Practice next lesson!', 'Give me a puzzle', 'Let’s chat'],
        xpAward: 25,
        model: 'polygot'
      });
      saveCourseStore(snapshot.courseId, store);
      snapshot = window.POLYGOT_COURSE_TUTOR_BRIDGE?.getSnapshot?.() || snapshot;
      renderModal();
      scrollMessagesToBottom();
    }
  }

  function scrollMessagesToBottom() {
    requestAnimationFrame(() => {
      const box = document.getElementById('premium-tutor-messages');
      if (box) box.scrollTop = box.scrollHeight;
    });
  }

  function renderModal() {
    const root = ensureRoot();
    if (!open || !snapshot) {
      root.innerHTML = '';
      return;
    }

    const store = syncStoreLesson(getCourseStore(snapshot.courseId));
    const stepDoneCount = Math.min(STEP_GOAL, store.correctForLesson || 0);
    const stepReady = stepDoneCount >= STEP_GOAL && !store.stepCompleted && !snapshot.activeLessonCompleted;

    const modes = [
      { id: 'chat', icon: '💬', label: 'Chat & Write' },
      { id: 'quiz', icon: '🎯', label: 'Course Quiz' },
      { id: 'puzzle', icon: '🧩', label: 'Mini-Puzzle' },
      { id: 'talk', icon: '🎙️', label: 'Talk Practice' }
    ];

    const lastMsg = store.messages[store.messages.length - 1];

    root.innerHTML = `
      <div id="premium-ai-tutor-backdrop" class="ol-select-overlay premium-tutor-overlay" role="dialog" aria-modal="true" aria-label="Polygot AI Tutor">
        <div class="ol-select-modal premium-tutor-modal">
          <div class="premium-tutor-header">
            <div style="min-width:0;flex:1;">
              <div class="premium-tutor-title-row">
                <span class="premium-ai-title-badge">✦ AI Tutor</span>
                <span class="pill accent" style="font-size:10.5px;padding:2px 8px;">${esc(snapshot.sourceLang)} → ${esc(snapshot.targetLang)}</span>
                <span class="pill" style="font-size:10.5px;padding:2px 8px;">${snapshot.completedLessons}/${snapshot.totalLessons} lessons</span>
              </div>
              <div class="premium-tutor-step-row">
                <span class="premium-tutor-step-name">
                  Current step: <strong>${esc(snapshot.activeLessonTitle || snapshot.activeUnitTitle || snapshot.targetLang)}</strong>
                </span>
                <span class="premium-tutor-step-meter ${stepReady ? 'is-ready' : ''}">
                  ${store.stepCompleted || snapshot.activeLessonCompleted ? '★ Step Done' : `${stepDoneCount}/${STEP_GOAL} tasks`}
                </span>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
              <button type="button" class="btn btn-sm premium-tutor-clear-btn" id="premium-tutor-clear-btn" title="Reset conversation for this course">Reset</button>
              <button type="button" class="ol-select-close" id="premium-tutor-close-btn" aria-label="Close AI Tutor">✕</button>
            </div>
          </div>

          <div class="premium-tutor-modes" role="tablist" aria-label="AI Tutor practice modes">
            ${modes
              .map(
                (m) => `
                  <button
                    type="button"
                    role="tab"
                    aria-selected="${mode === m.id}"
                    class="premium-tutor-mode-btn ${mode === m.id ? 'active' : ''}"
                    data-tutor-mode="${m.id}"
                    ${loading ? 'disabled' : ''}
                  >
                    <span>${m.icon}</span>
                    <span>${m.label}</span>
                  </button>
                `
              )
              .join('')}
          </div>

          <div class="premium-tutor-messages" id="premium-tutor-messages">
            ${
              store.messages.length === 0 && !loading
                ? `
                  <div class="premium-tutor-welcome">
                    <div style="font-weight:800;font-size:15px;">Your Personal ${esc(snapshot.targetLang)} Coach</div>
                    <p style="margin:6px 0 0;font-size:12.5px;color:var(--text-muted);">
                      Pick a mode above or write/speak below. I know your exact lesson vocabulary (<strong>${esc(snapshot.activeLessonTitle)}</strong>) and can quiz, chat, or run puzzles to level up your course!
                    </p>
                  </div>
                `
                : store.messages
                    .map((msg, idx) => {
                      const isLatest = idx === store.messages.length - 1;
                      if (msg.role === 'user') {
                        return `
                          <div class="premium-tutor-row is-user">
                            <div class="premium-tutor-bubble is-user">${esc(msg.text)}</div>
                          </div>
                        `;
                      }
                      const fbStatus = msg.feedback?.status || 'none';
                      const showHint = expandedHintIds.has(msg.id);
                      return `
                        <div class="premium-tutor-row is-ai">
                          <div class="premium-tutor-bubble is-ai">
                            ${
                              fbStatus !== 'none'
                                ? `
                                  <div class="premium-tutor-feedback is-${esc(fbStatus)}">
                                    <span>${fbStatus === 'correct' ? '✓ Correct' : fbStatus === 'almost' ? '≈ Almost there' : '✦ Coach Tip'}</span>
                                    ${msg.xpAward > 0 ? `<span class="premium-tutor-xp-chip">+${msg.xpAward} XP</span>` : ''}
                                    ${msg.feedback?.note ? `<div class="premium-tutor-fb-note">${esc(msg.feedback.note)}</div>` : ''}
                                  </div>
                                `
                                : ''
                            }

                            <div class="premium-tutor-reply-text">${esc(msg.reply)}</div>

                            ${
                              msg.targetPhrase && !msg.puzzle
                                ? `
                                  <div class="premium-tutor-phrase">
                                    <div style="min-width:0;flex:1;">
                                      <div class="premium-tutor-phrase-main">${esc(msg.targetPhrase)}</div>
                                      ${msg.reading ? `<div class="premium-tutor-phrase-reading">${esc(msg.reading)}</div>` : ''}
                                      ${msg.translation ? `<div class="premium-tutor-phrase-trans">${esc(msg.translation)}</div>` : ''}
                                    </div>
                                    <button type="button" class="btn btn-sm premium-ai-speak-btn" data-tutor-speak="${esc(msg.targetPhrase)}" title="Listen">🔊</button>
                                  </div>
                                `
                                : ''
                            }

                            ${
                              msg.puzzle && msg.puzzle.prompt
                                ? `
                                  <div class="premium-tutor-puzzle">
                                    <div class="premium-tutor-puzzle-top">
                                      <span class="premium-tutor-puzzle-tag">${msg.puzzle.kind === 'scramble' ? '🧩 Scramble' : msg.puzzle.kind === 'fill' ? '🧩 Fill in the Blank' : '🎯 Course Task'}</span>
                                      ${
                                        msg.puzzle.hint
                                          ? `<button type="button" class="premium-tutor-hint-btn" data-tutor-hint="${esc(msg.id)}">${showHint ? 'Hide Hint' : '💡 Hint'}</button>`
                                          : ''
                                      }
                                    </div>
                                    <div class="premium-tutor-puzzle-prompt">${esc(msg.puzzle.prompt)}</div>
                                    ${showHint && msg.puzzle.hint ? `<div class="premium-tutor-hint-box">💡 ${esc(msg.puzzle.hint)}</div>` : ''}
                                    ${
                                      Array.isArray(msg.puzzle.options) && msg.puzzle.options.length
                                        ? `
                                          <div class="premium-tutor-options">
                                            ${msg.puzzle.options
                                              .map(
                                                (opt) => `
                                                  <button
                                                    type="button"
                                                    class="premium-tutor-opt-btn"
                                                    data-tutor-quick="${esc(opt)}"
                                                    ${loading || !isLatest ? 'disabled' : ''}
                                                  >${esc(opt)}</button>
                                                `
                                              )
                                              .join('')}
                                          </div>
                                        `
                                        : ''
                                    }
                                  </div>
                                `
                                : ''
                            }

                            ${
                              isLatest && Array.isArray(msg.quickReplies) && msg.quickReplies.length
                                ? `
                                  <div class="premium-tutor-quick-row">
                                    ${msg.quickReplies
                                      .map(
                                        (q) => `
                                          <button type="button" class="premium-tutor-quick-chip" data-tutor-quick="${esc(q)}" ${loading ? 'disabled' : ''}>${esc(q)}</button>
                                        `
                                      )
                                      .join('')}
                                  </div>
                                `
                                : ''
                            }
                          </div>
                        </div>
                      `;
                    })
                    .join('')
            }

            ${
              loading
                ? `
                  <div class="premium-tutor-row is-ai">
                    <div class="premium-tutor-bubble is-ai is-typing">
                      <div class="premium-ai-spinner" aria-hidden="true"></div>
                      <span>Your ${esc(snapshot.targetLang)} tutor is preparing the next step...</span>
                    </div>
                  </div>
                `
                : ''
            }
          </div>

          ${
            stepReady
              ? `
                <div class="premium-tutor-step-cta">
                  <div>
                    <strong>★ ${STEP_GOAL}/${STEP_GOAL} Course Tasks Passed!</strong>
                    <span>Ready to complete "${esc(snapshot.activeLessonTitle)}" on your Learning Path</span>
                  </div>
                  <button type="button" class="btn btn-primary btn-sm" id="premium-tutor-complete-step-btn">Complete Step (+25 XP)</button>
                </div>
              `
              : ''
          }

          ${errorMsg ? `<div class="premium-tutor-err">${esc(errorMsg)}</div>` : ''}

          <form id="premium-tutor-form" class="premium-tutor-composer">
            <button
              type="button"
              class="btn btn-sm premium-tutor-mic-btn ${listening ? 'is-listening' : ''}"
              id="premium-tutor-mic-btn"
              title="Speak in ${esc(snapshot.targetLang)} (${esc(snapshot.speechLocale)})"
              ${loading ? 'disabled' : ''}
            >${listening ? '⏹' : '🎙️'}</button>
            <input
              type="text"
              class="input"
              id="premium-tutor-input"
              value="${esc(draft)}"
              placeholder="${listening ? `Listening in ${esc(snapshot.targetLang)}...` : `Write in ${esc(snapshot.targetLang)} or ${esc(snapshot.sourceLang)}...`}"
              maxlength="500"
              ${loading ? 'disabled' : ''}
            />
            <button type="submit" class="btn btn-primary btn-sm" ${loading ? 'disabled' : ''}>Send ✦</button>
          </form>
        </div>
      </div>
    `;

    // Wire events
    document.getElementById('premium-tutor-close-btn')?.addEventListener('click', closeTutor);
    document.getElementById('premium-ai-tutor-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'premium-ai-tutor-backdrop') closeTutor();
    });
    document.getElementById('premium-tutor-clear-btn')?.addEventListener('click', () => {
      if (!snapshot) return;
      saveCourseStore(snapshot.courseId, {
        messages: [],
        lessonKey: snapshot.activeLessonKey || '',
        correctForLesson: 0,
        stepCompleted: Boolean(snapshot.activeLessonCompleted)
      });
      expandedHintIds.clear();
      errorMsg = '';
      renderModal();
      sendTurn({ action: 'start' });
    });

    document.querySelectorAll('[data-tutor-mode]').forEach((btn) => {
      btn.addEventListener('click', () => switchMode(btn.dataset.tutorMode));
    });

    document.querySelectorAll('[data-tutor-speak]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof window.POLYGOT_SPEAK === 'function') {
          window.POLYGOT_SPEAK(btn.dataset.tutorSpeak, snapshot?.speechLocale);
        }
      });
    });

    document.querySelectorAll('[data-tutor-hint]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.tutorHint;
        if (expandedHintIds.has(id)) expandedHintIds.delete(id);
        else expandedHintIds.add(id);
        renderModal();
      });
    });

    document.querySelectorAll('[data-tutor-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.tutorQuick;
        if (val && !loading) sendTurn({ userMessage: val });
      });
    });

    document.getElementById('premium-tutor-complete-step-btn')?.addEventListener('click', completeLessonStep);
    document.getElementById('premium-tutor-mic-btn')?.addEventListener('click', toggleSpeechInput);

    const inputEl = document.getElementById('premium-tutor-input');
    if (inputEl) {
      inputEl.addEventListener('input', () => {
        draft = inputEl.value;
      });
    }

    document.getElementById('premium-tutor-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = String(draft || '').trim();
      if (!val || loading) return;
      sendTurn({ userMessage: val });
    });

    // Keep lastMsg referenced cleanly (no unused warning)
    void lastMsg;
  }

  window.POLYGOT_OPEN_AI_TUTOR = openTutor;

  window.addEventListener('polygot:course-change', (e) => {
    snapshot = e.detail || null;
    injectNavTriggers();
    if (open) {
      if (!snapshot) closeTutor();
      else renderModal();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) closeTutor();
  });

  const appRoot = document.getElementById('app');
  if (appRoot) {
    const observer = new MutationObserver(() => injectNavTriggers());
    observer.observe(appRoot, { childList: true, subtree: true });
  }
  injectNavTriggers();
})();
