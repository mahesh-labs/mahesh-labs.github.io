/**
 * Polygot Premium — Community Learning, Friends Leaderboard & Head-to-Head Quiz Duels.
 * Strictly isolated under src/premium/ so base Polygot stays clean & conflict-free.
 * Powered by Cloudflare Worker `polygot-api` (/api/social/*) + KV `POLYGOT_SOCIAL`.
 */

(function initPremiumSocial() {
  if (typeof window === 'undefined' || window.__POLYGOT_PREMIUM_SOCIAL_INIT) return;
  window.__POLYGOT_PREMIUM_SOCIAL_INIT = true;

  const CLAIMS_KEY = 'polygot_premium_social_claims_v1';

  let open = false;
  let activeTab = 'friends'; // 'friends' | 'duels' | 'challenges'
  let loading = false;
  let busyMsg = '';
  let notice = '';
  let errorMsg = '';

  let myUserId = '';
  let myProfile = null;
  let friends = [];
  let duels = [];
  let friendCodeInput = '';
  let selectedOpponentId = ''; // '' = Open link challenge

  // Live 5-question timed quiz duel state
  // { mode: 'create'|'accept', duelId?, opponentId, opponentName, courseId, courseTitle, speechLocale, questions, index, score, startedAt, answered, chosen, finished, resultDuel, elapsedMs }
  let activeQuiz = null;
  let quizTimerHandle = null;
  let deepLinkHandled = false;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getApiBase() {
    return String(window.POLYGOT_API_BASE || 'https://polygot-api.mahesh-makes-it.workers.dev').replace(/\/+$/, '');
  }

  function formatSec(ms) {
    const s = Math.max(0.1, (Number(ms) || 0) / 1000);
    return `${s.toFixed(1)}s`;
  }

  async function hashUserId(rawKey) {
    const seed = String(rawKey || '').trim().toLowerCase();
    if (!seed) return '';
    const bytes = new TextEncoder().encode(`polygot-social-uid-v1:${seed}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return (
      'u_' +
      Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 28)
    );
  }

  function loadClaims() {
    try {
      return JSON.parse(localStorage.getItem(CLAIMS_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  function saveClaims(obj) {
    try {
      localStorage.setItem(CLAIMS_KEY, JSON.stringify(obj || {}));
    } catch {}
  }

  function getIncomingPendingCount() {
    if (!myUserId) return 0;
    return duels.filter((d) => d.status === 'pending' && d.creatorId !== myUserId).length;
  }

  function ensureRoot() {
    let root = document.getElementById('premium-social-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'premium-social-root';
      document.body.appendChild(root);
    }
    return root;
  }

  function injectNavTriggers() {
    if (!window.POLYGOT_SOCIAL_BRIDGE) return;
    const pendingCount = getIncomingPendingCount();

    // 1. Desktop sidebar button (right under AI Tutor)
    const navList = document.querySelector('.sidebar .nav-list');
    if (navList) {
      let btn = navList.querySelector('#premium-sidebar-social-btn');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'premium-sidebar-social-btn';
        btn.className = 'nav-btn premium-social-nav-btn';
        btn.addEventListener('click', () => openSocialHub());
        const tutorBtn = navList.querySelector('#premium-sidebar-tutor-btn');
        const flashBtn = navList.querySelector('[data-nav="flashcards"]');
        const anchor = tutorBtn || flashBtn;
        if (anchor && anchor.nextSibling) navList.insertBefore(btn, anchor.nextSibling);
        else navList.appendChild(btn);
      }
      const countKey = String(pendingCount);
      if (btn.dataset.renderedCount !== countKey) {
        btn.dataset.renderedCount = countKey;
        btn.innerHTML = `<span style="font-size:16px;line-height:1;" aria-hidden="true">⚔️</span><span>Friends &amp; Duels</span>${
          pendingCount > 0 ? `<span class="premium-social-count">${pendingCount}</span>` : ''
        }`;
      }
    }

    // 2. Mobile topbar quick pill
    const mobileTopbar = document.querySelector('.mobile-topbar');
    if (mobileTopbar) {
      let mBtn = mobileTopbar.querySelector('#premium-mobile-social-btn');
      if (!mBtn) {
        mBtn = document.createElement('button');
        mBtn.type = 'button';
        mBtn.id = 'premium-mobile-social-btn';
        mBtn.className = 'icon-btn premium-social-mobile-btn';
        mBtn.title = 'Friends & Quiz Duels';
        mBtn.setAttribute('aria-label', 'Friends and Quiz Duels');
        mBtn.addEventListener('click', () => openSocialHub());
        const rightGroup = mobileTopbar.lastElementChild;
        if (rightGroup && rightGroup.tagName === 'DIV') {
          rightGroup.insertBefore(mBtn, rightGroup.firstChild);
        }
      }
      const mCountKey = String(pendingCount > 0 ? 1 : 0);
      if (mBtn.dataset.renderedCount !== mCountKey) {
        mBtn.dataset.renderedCount = mCountKey;
        mBtn.innerHTML = `⚔️${pendingCount > 0 ? `<span class="premium-social-dot"></span>` : ''}`;
      }
    }
  }

  async function syncSocialProfile(silent = false) {
    const bridge = window.POLYGOT_SOCIAL_BRIDGE;
    if (!bridge) return false;
    const ident = bridge.getIdentity();
    if (!ident.rawIdentityKey) {
      errorMsg = 'Sign in with Google to connect with friends and play Quiz Duels.';
      if (!silent) renderModal();
      return false;
    }

    myUserId = await hashUserId(ident.rawIdentityKey);
    if (!silent) {
      loading = true;
      errorMsg = '';
      renderModal();
    }

    try {
      const res = await fetch(`${getApiBase()}/api/social/profile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          userId: myUserId,
          displayName: ident.displayName,
          avatarEmoji: ident.avatarEmoji,
          courseId: ident.courseId,
          courseTitle: ident.courseTitle,
          xp: ident.xp,
          streak: ident.streak,
          completedLessons: ident.completedLessons
        })
      });
      const data = await res.json().catch(() => ({}));
      loading = false;
      if (res.ok && data.ok) {
        myProfile = data.profile;
        friends = Array.isArray(data.friends) ? data.friends : [];
        duels = Array.isArray(data.duels) ? data.duels : [];
        injectNavTriggers();
      } else if (!silent) {
        errorMsg = data.error || 'Could not sync Friends Hub right now.';
      }
    } catch {
      loading = false;
      if (!silent) errorMsg = 'Could not reach Friends Hub (check your internet connection).';
    }

    if (!silent) renderModal();
    return Boolean(myProfile);
  }

  async function addFriendByCode(codeRaw) {
    const code = String(codeRaw || '').trim().toUpperCase();
    if (!code || !myUserId) return;
    busyMsg = 'Connecting with friend...';
    errorMsg = '';
    notice = '';
    renderModal();

    try {
      const res = await fetch(`${getApiBase()}/api/social/friends/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ userId: myUserId, friendCode: code })
      });
      const data = await res.json().catch(() => ({}));
      busyMsg = '';
      if (res.ok && data.ok) {
        friends = Array.isArray(data.friends) ? data.friends : friends;
        friendCodeInput = '';
        notice = `Connected with ${data.friend?.displayName || code}! You can now compare XP & launch Quiz Duels.`;
      } else {
        errorMsg = data.error || 'Could not add that Friend Code.';
      }
    } catch {
      busyMsg = '';
      errorMsg = 'Network error while connecting friend.';
    }
    renderModal();
  }

  async function removeFriend(friendUserId, friendName) {
    if (!myUserId || !friendUserId) return;
    busyMsg = `Removing ${friendName}...`;
    renderModal();
    try {
      const res = await fetch(`${getApiBase()}/api/social/friends/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ userId: myUserId, friendUserId })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        friends = Array.isArray(data.friends) ? data.friends : [];
        notice = `Removed ${friendName} from your friends list.`;
      }
    } catch {}
    busyMsg = '';
    renderModal();
  }

  async function shareTextOrCopy(title, text, url) {
    if (navigator.share) {
      try {
        await navigator.share({ title, text, url });
        notice = 'Invite shared!';
        renderModal();
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    const full = `${text} ${url}`.trim();
    try {
      await navigator.clipboard.writeText(full);
      notice = 'Copied invite link to clipboard! Paste it in WhatsApp, Messages, or Discord.';
    } catch {
      notice = `Share link: ${url}`;
    }
    renderModal();
  }

  async function inviteFromContacts() {
    const ident = window.POLYGOT_SOCIAL_BRIDGE?.getIdentity?.();
    const baseUrl = (ident?.publicWebUrl || 'https://mahesh-labs.github.io/polygot-premium/').replace(/\/+$/, '/');
    const inviteUrl = `${baseUrl}?friend=${encodeURIComponent(myProfile?.friendCode || '')}`;
    const defaultMsg = `Learn languages with me on Polygot Premium! Add my Friend Code ${myProfile?.friendCode || ''} and challenge me to a Quiz Duel:`;

    if (navigator.contacts && typeof navigator.contacts.select === 'function') {
      try {
        const picked = await navigator.contacts.select(['name', 'tel', 'email'], { multiple: false });
        const contactName = picked?.[0]?.name?.[0] || 'friend';
        const personalMsg = `Hey ${contactName}! Join me on Polygot Premium (Friend Code: ${myProfile?.friendCode || ''}) and let's battle in a Quiz Duel:`;
        await shareTextOrCopy('Join me on Polygot Premium!', personalMsg, inviteUrl);
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    await shareTextOrCopy('Join me on Polygot Premium!', defaultMsg, inviteUrl);
  }

  function stopQuizTimer() {
    if (quizTimerHandle) {
      clearInterval(quizTimerHandle);
      quizTimerHandle = null;
    }
  }

  function startNewDuel(opponentId = '', opponentName = '') {
    const bridge = window.POLYGOT_SOCIAL_BRIDGE;
    if (!bridge) return;
    const ident = bridge.getIdentity();
    const questions = bridge.generateDuelQuestions(5);
    if (questions.length < 3) {
      errorMsg = 'This course needs at least 4 vocabulary items to start a Quiz Duel.';
      renderModal();
      return;
    }
    stopQuizTimer();
    activeTab = 'duels';
    errorMsg = '';
    notice = '';
    activeQuiz = {
      mode: 'create',
      duelId: null,
      opponentId: opponentId || '',
      opponentName: opponentName || '',
      courseId: ident.courseId,
      courseTitle: ident.courseTitle,
      speechLocale: ident.speechLocale,
      questions,
      index: 0,
      score: 0,
      startedAt: Date.now(),
      elapsedMs: 0,
      answered: false,
      chosen: '',
      finished: false,
      submitting: false,
      resultDuel: null
    };
    quizTimerHandle = setInterval(() => {
      if (!activeQuiz || activeQuiz.finished) return;
      const el = document.getElementById('premium-duel-clock');
      if (el) el.textContent = formatSec(Date.now() - activeQuiz.startedAt);
    }, 100);
    renderModal();
  }

  function startAcceptDuel(duel) {
    if (!duel || !Array.isArray(duel.questions) || !duel.questions.length) return;
    stopQuizTimer();
    activeTab = 'duels';
    errorMsg = '';
    notice = '';
    activeQuiz = {
      mode: 'accept',
      duelId: duel.id,
      opponentId: duel.creatorId,
      opponentName: duel.creatorName,
      courseId: duel.courseId,
      courseTitle: duel.courseTitle,
      speechLocale: duel.speechLocale || 'en-US',
      questions: duel.questions,
      index: 0,
      score: 0,
      startedAt: Date.now(),
      elapsedMs: 0,
      answered: false,
      chosen: '',
      finished: false,
      submitting: false,
      resultDuel: null
    };
    quizTimerHandle = setInterval(() => {
      if (!activeQuiz || activeQuiz.finished) return;
      const el = document.getElementById('premium-duel-clock');
      if (el) el.textContent = formatSec(Date.now() - activeQuiz.startedAt);
    }, 100);
    renderModal();
  }

  function handleDuelOptionPick(optionValue) {
    if (!activeQuiz || activeQuiz.answered || activeQuiz.finished) return;
    const q = activeQuiz.questions[activeQuiz.index];
    activeQuiz.answered = true;
    activeQuiz.chosen = optionValue;
    if (optionValue === q.answer) {
      activeQuiz.score += 1;
    }
    renderModal();

    setTimeout(() => {
      if (!activeQuiz) return;
      if (activeQuiz.index + 1 < activeQuiz.questions.length) {
        activeQuiz.index += 1;
        activeQuiz.answered = false;
        activeQuiz.chosen = '';
        renderModal();
      } else {
        finishAndSubmitDuel();
      }
    }, 700);
  }

  async function finishAndSubmitDuel() {
    if (!activeQuiz) return;
    stopQuizTimer();
    activeQuiz.elapsedMs = Math.max(500, Date.now() - activeQuiz.startedAt);
    activeQuiz.finished = true;
    activeQuiz.submitting = true;
    renderModal();

    const ident = window.POLYGOT_SOCIAL_BRIDGE?.getIdentity?.();
    try {
      if (activeQuiz.mode === 'create') {
        const res = await fetch(`${getApiBase()}/api/social/duels/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            creatorId: myUserId,
            creatorName: ident?.displayName || myProfile?.displayName || 'Polygot Learner',
            opponentId: activeQuiz.opponentId,
            opponentName: activeQuiz.opponentName,
            courseId: activeQuiz.courseId,
            courseTitle: activeQuiz.courseTitle,
            speechLocale: activeQuiz.speechLocale,
            creatorScore: activeQuiz.score,
            creatorTimeMs: activeQuiz.elapsedMs,
            questions: activeQuiz.questions
          })
        });
        const data = await res.json().catch(() => ({}));
        activeQuiz.submitting = false;
        if (res.ok && data.ok && data.duel) {
          activeQuiz.resultDuel = data.duel;
          duels = [data.duel, ...duels.filter((d) => d.id !== data.duel.id)];
          window.POLYGOT_SOCIAL_BRIDGE?.awardSocialXp?.(10, 'Quiz Duel Created');
          await syncSocialProfile(true);
        } else {
          errorMsg = data.error || 'Could not save Quiz Duel.';
        }
      } else {
        const res = await fetch(`${getApiBase()}/api/social/duels/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            duelId: activeQuiz.duelId,
            userId: myUserId,
            displayName: ident?.displayName || myProfile?.displayName || 'Polygot Learner',
            score: activeQuiz.score,
            timeMs: activeQuiz.elapsedMs
          })
        });
        const data = await res.json().catch(() => ({}));
        activeQuiz.submitting = false;
        if (res.ok && data.ok && data.duel) {
          activeQuiz.resultDuel = data.duel;
          duels = [data.duel, ...duels.filter((d) => d.id !== data.duel.id)];
          const won = data.duel.winnerId === myUserId;
          const draw = data.duel.winnerId === 'draw';
          const xp = won ? 25 : draw ? 15 : 10;
          window.POLYGOT_SOCIAL_BRIDGE?.awardSocialXp?.(xp, won ? 'Quiz Duel Victory 🏆' : draw ? 'Quiz Duel Draw' : 'Quiz Duel Completed');
          await syncSocialProfile(true);
        } else {
          errorMsg = data.error || 'Could not submit duel score.';
        }
      }
    } catch {
      activeQuiz.submitting = false;
      errorMsg = 'Network error while saving duel results.';
    }
    renderModal();
  }

  async function openSocialHub(initialTab = null) {
    if (initialTab && ['friends', 'duels', 'challenges'].includes(initialTab)) {
      activeTab = initialTab;
    }
    open = true;
    errorMsg = '';
    notice = '';
    renderModal();
    await syncSocialProfile(false);
  }

  function closeSocialHub() {
    stopQuizTimer();
    activeQuiz = null;
    open = false;
    renderModal();
  }

  async function checkDeepLinks() {
    if (deepLinkHandled || !window.POLYGOT_SOCIAL_BRIDGE) return;
    const params = new URLSearchParams(window.location.search);
    const friendParam = params.get('friend');
    const duelParam = params.get('duel');
    if (!friendParam && !duelParam) return;
    const ident = window.POLYGOT_SOCIAL_BRIDGE.getIdentity();
    if (!ident.rawIdentityKey) return;

    deepLinkHandled = true;
    open = true;
    renderModal();
    const ok = await syncSocialProfile(false);
    if (!ok) return;

    if (friendParam) {
      activeTab = 'friends';
      await addFriendByCode(friendParam);
    } else if (duelParam) {
      activeTab = 'duels';
      try {
        const res = await fetch(`${getApiBase()}/api/social/duels/${encodeURIComponent(duelParam)}`);
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok && data.duel) {
          if (data.duel.status === 'pending' && data.duel.creatorId !== myUserId) {
            startAcceptDuel(data.duel);
          } else {
            duels = [data.duel, ...duels.filter((d) => d.id !== data.duel.id)];
            notice = data.duel.creatorId === myUserId
              ? `This is your duel (${data.duel.id}). Share it with a friend to play!`
              : `Duel ${data.duel.id} is already completed!`;
            renderModal();
          }
        }
      } catch {}
    }

    // Clean query params so reloads don't re-trigger
    try {
      const cleanUrl = window.location.origin + window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    } catch {}
  }

  function renderDuelArena() {
    if (!activeQuiz) return '';
    const ident = window.POLYGOT_SOCIAL_BRIDGE?.getIdentity?.();
    const baseUrl = (ident?.publicWebUrl || 'https://mahesh-labs.github.io/polygot-premium/').replace(/\/+$/, '/');

    if (activeQuiz.finished) {
      const rd = activeQuiz.resultDuel;
      const isCreate = activeQuiz.mode === 'create';
      const duelUrl = rd ? `${baseUrl}?duel=${encodeURIComponent(rd.id)}` : baseUrl;
      const won = rd && rd.winnerId === myUserId;
      const draw = rd && rd.winnerId === 'draw';

      return `
        <div class="premium-duel-result">
          ${
            activeQuiz.submitting
              ? `<div class="premium-ai-loading"><div class="premium-ai-spinner"></div><div>Saving your duel scorecard...</div></div>`
              : isCreate
                ? `
                  <div class="premium-duel-trophy">⚔️</div>
                  <h4 style="margin:6px 0 4px;font-size:19px;">Challenge Ready! (${activeQuiz.score}/${activeQuiz.questions.length} · ${formatSec(activeQuiz.elapsedMs)})</h4>
                  <p style="margin:0;font-size:13px;color:var(--text-muted);">
                    ${
                      activeQuiz.opponentName
                        ? `Sent directly to <strong>${esc(activeQuiz.opponentName)}</strong>'s Duel Inbox! You can also share the link directly.`
                        : `Share this link with any friend so they can play the exact same 5 questions and try to beat your score!`
                    }
                  </p>
                  <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:14px;">
                    <button type="button" class="btn btn-primary btn-sm" id="premium-duel-share-btn" data-duel-url="${esc(duelUrl)}" data-duel-score="${activeQuiz.score}/${activeQuiz.questions.length}">📤 Share Duel Link</button>
                    <button type="button" class="btn btn-sm" id="premium-duel-done-btn">Back to Duels</button>
                  </div>
                `
                : `
                  <div class="premium-duel-trophy">${won ? '🏆' : draw ? '🤝' : '⚔️'}</div>
                  <h4 style="margin:6px 0 4px;font-size:20px;">${won ? 'Victory! +25 XP' : draw ? 'Tie Match! +15 XP' : 'Great Effort! +10 XP'}</h4>
                  ${
                    rd
                      ? `
                        <div class="premium-duel-vs-grid">
                          <div class="premium-duel-vs-card ${rd.winnerId === myUserId ? 'is-winner' : ''}">
                            <div class="premium-duel-vs-name">You</div>
                            <div class="premium-duel-vs-score">${rd.opponentScore}/${rd.totalQuestions}</div>
                            <div class="premium-duel-vs-time">${formatSec(rd.opponentTimeMs)}</div>
                          </div>
                          <div class="premium-duel-vs-sep">VS</div>
                          <div class="premium-duel-vs-card ${rd.winnerId === rd.creatorId ? 'is-winner' : ''}">
                            <div class="premium-duel-vs-name">${esc(rd.creatorName)}</div>
                            <div class="premium-duel-vs-score">${rd.creatorScore}/${rd.totalQuestions}</div>
                            <div class="premium-duel-vs-time">${formatSec(rd.creatorTimeMs)}</div>
                          </div>
                        </div>
                      `
                      : ''
                  }
                  <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:14px;">
                    <button type="button" class="btn btn-primary btn-sm" id="premium-duel-rematch-btn">⚔️ Rematch</button>
                    <button type="button" class="btn btn-sm" id="premium-duel-done-btn">Back to Duels</button>
                  </div>
                `
          }
        </div>
      `;
    }

    const q = activeQuiz.questions[activeQuiz.index];
    const pct = Math.round(((activeQuiz.index + (activeQuiz.answered ? 1 : 0)) / activeQuiz.questions.length) * 100);

    return `
      <div class="premium-duel-arena">
        <div class="premium-duel-topbar">
          <span class="pill accent" style="font-size:11px;">Q ${activeQuiz.index + 1} / ${activeQuiz.questions.length}</span>
          <span style="font-size:12px;font-weight:800;color:var(--text-muted);">${esc(activeQuiz.courseTitle)}</span>
          <span class="pill" style="font-size:11px;">⏱ <span id="premium-duel-clock">${formatSec(Date.now() - activeQuiz.startedAt)}</span></span>
        </div>

        <div class="mini-progress-track" style="height:7px;">
          <div class="mini-progress-fill" style="width:${pct}%;"></div>
        </div>

        <div class="premium-duel-qcard">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
            <div class="premium-duel-qprompt">${esc(q.prompt)}</div>
            ${
              q.term
                ? `<button type="button" class="btn btn-sm premium-ai-speak-btn" data-duel-speak="${esc(q.term)}" title="Listen">🔊</button>`
                : ''
            }
          </div>
          ${q.reading && q.prompt.includes(q.term) ? `<div style="font-size:12px;color:var(--accent-text);font-weight:700;margin-top:3px;">${esc(q.reading)}</div>` : ''}
        </div>

        <div class="premium-duel-opts">
          ${q.options
            .map((opt) => {
              let cls = 'premium-duel-opt';
              if (activeQuiz.answered) {
                if (opt === q.answer) cls += ' is-correct';
                else if (opt === activeQuiz.chosen) cls += ' is-wrong';
              }
              return `<button type="button" class="${cls}" data-duel-opt="${esc(opt)}" ${activeQuiz.answered ? 'disabled' : ''}>${esc(opt)}</button>`;
            })
            .join('')}
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--text-muted);">
          <span>Score: <strong>${activeQuiz.score}</strong> / ${activeQuiz.questions.length}</span>
          <button type="button" class="btn btn-sm" id="premium-duel-cancel-btn">Cancel</button>
        </div>
      </div>
    `;
  }

  function renderModal() {
    const root = ensureRoot();
    if (!open) {
      root.innerHTML = '';
      return;
    }

    const ident = window.POLYGOT_SOCIAL_BRIDGE?.getIdentity?.();
    const baseUrl = (ident?.publicWebUrl || 'https://mahesh-labs.github.io/polygot-premium/').replace(/\/+$/, '/');
    const inviteUrl = `${baseUrl}?friend=${encodeURIComponent(myProfile?.friendCode || '')}`;
    const incomingDuels = duels.filter((d) => d.status === 'pending' && d.creatorId !== myUserId);
    const sentDuels = duels.filter((d) => d.status === 'pending' && d.creatorId === myUserId);
    const completedDuels = duels.filter((d) => d.status === 'completed');

    // Leaderboard combines me + all connected friends sorted by XP
    const board = myProfile
      ? [myProfile, ...friends.filter((f) => f.userId !== myProfile.userId)].sort((a, b) => b.xp - a.xp || b.duelWins - a.duelWins)
      : [];

    const claims = loadClaims();
    const communityGoals = [
      { id: 'c_friend1', title: 'Study Buddy', desc: 'Connect with your first friend on Polygot Premium', cur: friends.length, target: 1, xp: 20 },
      { id: 'c_duel1', title: 'First Duelist', desc: 'Play your first 5-question Quiz Duel', cur: Math.max(myProfile?.duelPlayed || 0, duels.length), target: 1, xp: 25 },
      { id: 'c_win1', title: 'Duel Champion', desc: 'Win a head-to-head Quiz Duel against a friend', cur: myProfile?.duelWins || 0, target: 1, xp: 35 },
      { id: 'c_squad3', title: 'Language Squad', desc: 'Connect with 3 friends on your Leaderboard', cur: friends.length, target: 3, xp: 50 },
      { id: 'c_win5', title: 'Grand Competitor', desc: 'Win 5 head-to-head Quiz Duels', cur: myProfile?.duelWins || 0, target: 5, xp: 75 }
    ];

    root.innerHTML = `
      <div id="premium-social-backdrop" class="ol-select-overlay premium-social-overlay" role="dialog" aria-modal="true" aria-label="Friends and Quiz Competitions">
        <div class="ol-select-modal premium-social-modal">
          <div class="premium-tutor-header">
            <div style="min-width:0;flex:1;">
              <div class="premium-tutor-title-row">
                <span class="premium-ai-title-badge">⚔️ Friends &amp; Duels</span>
                <span class="pill accent" style="font-size:10.5px;padding:2px 8px;">★ Premium Community</span>
                ${myProfile ? `<span class="pill" style="font-size:10.5px;padding:2px 8px;">🏆 ${myProfile.duelWins} Wins</span>` : ''}
              </div>
              <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">
                Connect with friends from contacts or invite links, compare XP &amp; battle in timed course quizzes
              </div>
            </div>
            <button type="button" class="ol-select-close" id="premium-social-close-btn" aria-label="Close">✕</button>
          </div>

          <div class="premium-social-tabs" role="tablist">
            <button type="button" role="tab" aria-selected="${activeTab === 'friends'}" class="premium-tutor-mode-btn ${activeTab === 'friends' ? 'active' : ''}" data-social-tab="friends">🏆 Friends (${friends.length})</button>
            <button type="button" role="tab" aria-selected="${activeTab === 'duels'}" class="premium-tutor-mode-btn ${activeTab === 'duels' ? 'active' : ''}" data-social-tab="duels">⚔️ Quiz Duels ${incomingDuels.length ? `(${incomingDuels.length})` : ''}</button>
            <button type="button" role="tab" aria-selected="${activeTab === 'challenges'}" class="premium-tutor-mode-btn ${activeTab === 'challenges' ? 'active' : ''}" data-social-tab="challenges">🎯 Challenges</button>
          </div>

          <div class="premium-social-body">
            ${notice ? `<div class="premium-social-notice">${esc(notice)}</div>` : ''}
            ${errorMsg ? `<div class="premium-tutor-err" style="border-radius:12px;">${esc(errorMsg)}</div>` : ''}
            ${busyMsg ? `<div class="premium-ai-loading"><div class="premium-ai-spinner"></div><div>${esc(busyMsg)}</div></div>` : ''}

            ${
              loading && !myProfile
                ? `<div class="premium-ai-loading"><div class="premium-ai-spinner"></div><div>Syncing your Friends Hub &amp; Leaderboard...</div></div>`
                : activeQuiz
                  ? renderDuelArena()
                  : activeTab === 'friends'
                    ? `
                      <div class="premium-social-invite-card">
                        <div class="premium-social-code-row">
                          <div>
                            <div class="premium-ai-block-label" style="margin-bottom:2px;">Your Friend Code</div>
                            <div class="premium-social-code">${esc(myProfile?.friendCode || '...')}</div>
                          </div>
                          <div style="display:flex;gap:6px;flex-wrap:wrap;">
                            <button type="button" class="btn btn-sm" id="premium-copy-code-btn">📋 Copy Code</button>
                            <button type="button" class="btn btn-primary btn-sm" id="premium-share-invite-btn">📤 Share Link</button>
                            <button type="button" class="btn btn-sm" id="premium-contacts-invite-btn">📱 Contacts</button>
                          </div>
                        </div>

                        <form id="premium-add-friend-form" class="premium-social-add-form">
                          <input
                            type="text"
                            class="input"
                            id="premium-friend-code-input"
                            value="${esc(friendCodeInput)}"
                            placeholder="Enter friend's code (e.g. PG-7K4M9X)..."
                            maxlength="16"
                          />
                          <button type="submit" class="btn btn-primary btn-sm">+ Add Friend</button>
                        </form>
                      </div>

                      <div class="premium-ai-block">
                        <div class="premium-ai-block-label">Friends XP Leaderboard</div>
                        ${
                          board.length <= 1
                            ? `<div style="font-size:12.5px;color:var(--text-muted);margin-bottom:8px;">Share your Friend Code above or invite a contact to climb the leaderboard together!</div>`
                            : ''
                        }
                        <div class="premium-social-board">
                          ${board
                            .map((p, i) => {
                              const isMe = p.userId === myUserId;
                              const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`;
                              return `
                                <div class="premium-social-row ${isMe ? 'is-me' : ''}">
                                  <span class="premium-social-rank">${medal}</span>
                                  <div class="premium-social-avatar">${esc(p.avatarEmoji || (p.displayName || 'P').slice(0, 2).toUpperCase())}</div>
                                  <div style="min-width:0;flex:1;">
                                    <div class="premium-social-name">
                                      ${esc(p.displayName)} ${isMe ? '<span class="pill accent" style="font-size:9.5px;padding:1px 6px;">You</span>' : ''}
                                    </div>
                                    <div class="premium-social-meta">
                                      ${esc(p.courseTitle || 'Polygot')} · 🔥 ${p.streak}d · 🏆 ${p.duelWins}W
                                    </div>
                                  </div>
                                  <div class="premium-social-xp">⚡ ${p.xp} XP</div>
                                  ${
                                    !isMe
                                      ? `
                                        <div style="display:flex;gap:5px;">
                                          <button type="button" class="btn btn-primary btn-sm" data-challenge-friend="${esc(p.userId)}" data-challenge-name="${esc(p.displayName)}">⚔️ Duel</button>
                                          <button type="button" class="btn btn-sm" data-remove-friend="${esc(p.userId)}" data-remove-name="${esc(p.displayName)}" title="Remove friend">✕</button>
                                        </div>
                                      `
                                      : ''
                                  }
                                </div>
                              `;
                            })
                            .join('')}
                        </div>
                      </div>
                    `
                    : activeTab === 'duels'
                      ? `
                        <div class="premium-social-invite-card">
                          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                            <div>
                              <div style="font-weight:800;font-size:15px;">⚔️ Head-to-Head Speed Quiz (5 Questions)</div>
                              <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
                                Active course: <strong>${esc(ident?.courseTitle || 'Current Course')}</strong> · Higher score wins (speed breaks ties!)
                              </div>
                            </div>
                          </div>
                          <div class="premium-social-add-form" style="margin-top:10px;">
                            <select class="input" id="premium-duel-opponent-select" style="flex:1;">
                              <option value="">🌐 Open Shareable Challenge Link (any friend/contact)</option>
                              ${friends
                                .map(
                                  (f) => `<option value="${esc(f.userId)}" ${selectedOpponentId === f.userId ? 'selected' : ''}>⚔️ Challenge ${esc(f.displayName)} (${esc(f.friendCode)})</option>`
                                )
                                .join('')}
                            </select>
                            <button type="button" class="btn btn-primary btn-sm" id="premium-start-duel-btn">Play &amp; Challenge ⚔️</button>
                          </div>
                        </div>

                        ${
                          incomingDuels.length
                            ? `
                              <div class="premium-ai-block is-summary">
                                <div class="premium-ai-block-label">Incoming Challenges (${incomingDuels.length})</div>
                                <div class="premium-social-board">
                                  ${incomingDuels
                                    .map(
                                      (d) => `
                                        <div class="premium-social-row">
                                          <div style="min-width:0;flex:1;">
                                            <div class="premium-social-name">${esc(d.creatorName)} challenged you!</div>
                                            <div class="premium-social-meta">${esc(d.courseTitle)} · Score to beat: <strong>${d.creatorScore}/${d.totalQuestions}</strong> (${formatSec(d.creatorTimeMs)})</div>
                                          </div>
                                          <button type="button" class="btn btn-primary btn-sm" data-accept-duel="${esc(d.id)}">⚔️ Accept</button>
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
                          sentDuels.length
                            ? `
                              <div class="premium-ai-block">
                                <div class="premium-ai-block-label">Waiting for Opponent (${sentDuels.length})</div>
                                <div class="premium-social-board">
                                  ${sentDuels
                                    .map(
                                      (d) => `
                                        <div class="premium-social-row">
                                          <div style="min-width:0;flex:1;">
                                            <div class="premium-social-name">${esc(d.courseTitle)} · ${d.opponentName ? `vs ${esc(d.opponentName)}` : 'Open Link'}</div>
                                            <div class="premium-social-meta">Your score: <strong>${d.creatorScore}/${d.totalQuestions}</strong> (${formatSec(d.creatorTimeMs)}) · ID ${esc(d.id)}</div>
                                          </div>
                                          <button type="button" class="btn btn-sm" data-share-duel-id="${esc(d.id)}" data-share-duel-score="${d.creatorScore}/${d.totalQuestions}">📤 Share</button>
                                        </div>
                                      `
                                    )
                                    .join('')}
                                </div>
                              </div>
                            `
                            : ''
                        }

                        <div class="premium-ai-block">
                          <div class="premium-ai-block-label">Completed Duels (${completedDuels.length})</div>
                          ${
                            completedDuels.length === 0
                              ? `<div style="font-size:12.5px;color:var(--text-muted);">No finished duels yet — play a quick 5-question quiz above and challenge a friend!</div>`
                              : `
                                <div class="premium-social-board">
                                  ${completedDuels
                                    .map((d) => {
                                      const won = d.winnerId === myUserId;
                                      const draw = d.winnerId === 'draw';
                                      return `
                                        <div class="premium-social-row">
                                          <div style="min-width:0;flex:1;">
                                            <div class="premium-social-name">
                                              ${won ? '🏆 Victory' : draw ? '🤝 Draw' : '⚔️ Completed'} · ${esc(d.courseTitle)}
                                            </div>
                                            <div class="premium-social-meta">
                                              ${esc(d.creatorName)} ${d.creatorScore}/${d.totalQuestions} (${formatSec(d.creatorTimeMs)}) vs ${esc(d.opponentName)} ${d.opponentScore}/${d.totalQuestions} (${formatSec(d.opponentTimeMs)})
                                            </div>
                                          </div>
                                        </div>
                                      `;
                                    })
                                    .join('')}
                                </div>
                              `
                          }
                        </div>
                      `
                      : `
                        <div class="premium-ai-block">
                          <div class="premium-ai-block-label">Community &amp; Friend Milestones</div>
                          <div class="premium-social-board">
                            ${communityGoals
                              .map((g) => {
                                const done = g.cur >= g.target;
                                const claimed = Boolean(claims[g.id]);
                                const pct = Math.min(100, Math.round((Math.min(g.cur, g.target) / g.target) * 100));
                                return `
                                  <div class="premium-social-row" style="flex-direction:column;align-items:stretch;gap:6px;">
                                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                                      <div>
                                        <div class="premium-social-name">${esc(g.title)}</div>
                                        <div class="premium-social-meta">${esc(g.desc)}</div>
                                      </div>
                                      ${
                                        claimed
                                          ? `<span class="pill accent" style="font-size:10.5px;">✓ Claimed</span>`
                                          : done
                                            ? `<button type="button" class="btn btn-primary btn-sm" data-claim-goal="${esc(g.id)}" data-claim-xp="${g.xp}">Claim +${g.xp} XP</button>`
                                            : `<span class="pill" style="font-size:10.5px;">${Math.min(g.cur, g.target)}/${g.target} · +${g.xp} XP</span>`
                                      }
                                    </div>
                                    <div class="mini-progress-track" style="height:6px;">
                                      <div class="mini-progress-fill" style="width:${pct}%;"></div>
                                    </div>
                                  </div>
                                `;
                              })
                              .join('')}
                          </div>
                        </div>
                      `
            }
          </div>
        </div>
      </div>
    `;

    // Wire events
    document.getElementById('premium-social-close-btn')?.addEventListener('click', closeSocialHub);
    document.getElementById('premium-social-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'premium-social-backdrop') closeSocialHub();
    });
    document.querySelectorAll('[data-social-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopQuizTimer();
        activeQuiz = null;
        activeTab = btn.dataset.socialTab;
        errorMsg = '';
        notice = '';
        renderModal();
      });
    });

    document.getElementById('premium-copy-code-btn')?.addEventListener('click', async () => {
      const code = myProfile?.friendCode || '';
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        notice = `Copied your Friend Code (${code})!`;
      } catch {
        notice = `Your Friend Code: ${code}`;
      }
      renderModal();
    });

    document.getElementById('premium-share-invite-btn')?.addEventListener('click', () => {
      shareTextOrCopy(
        'Join me on Polygot Premium!',
        `Practice languages with me on Polygot Premium! My Friend Code is ${myProfile?.friendCode || ''}:`,
        inviteUrl
      );
    });

    document.getElementById('premium-contacts-invite-btn')?.addEventListener('click', inviteFromContacts);

    const codeInp = document.getElementById('premium-friend-code-input');
    if (codeInp) {
      codeInp.addEventListener('input', () => {
        friendCodeInput = codeInp.value;
      });
    }
    document.getElementById('premium-add-friend-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      addFriendByCode(friendCodeInput);
    });

    document.querySelectorAll('[data-challenge-friend]').forEach((btn) => {
      btn.addEventListener('click', () => startNewDuel(btn.dataset.challengeFriend, btn.dataset.challengeName));
    });
    document.querySelectorAll('[data-remove-friend]').forEach((btn) => {
      btn.addEventListener('click', () => removeFriend(btn.dataset.removeFriend, btn.dataset.removeName));
    });

    const oppSel = document.getElementById('premium-duel-opponent-select');
    if (oppSel) {
      oppSel.addEventListener('change', () => {
        selectedOpponentId = oppSel.value;
      });
    }
    document.getElementById('premium-start-duel-btn')?.addEventListener('click', () => {
      const friend = friends.find((f) => f.userId === selectedOpponentId);
      startNewDuel(selectedOpponentId, friend?.displayName || '');
    });

    document.querySelectorAll('[data-accept-duel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = duels.find((x) => x.id === btn.dataset.acceptDuel);
        if (d) startAcceptDuel(d);
      });
    });

    document.querySelectorAll('[data-share-duel-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const url = `${baseUrl}?duel=${encodeURIComponent(btn.dataset.shareDuelId)}`;
        shareTextOrCopy(
          'Polygot Quiz Duel Challenge!',
          `I just scored ${btn.dataset.shareDuelScore} in a Polygot Quiz Duel! Think you can beat my time?`,
          url
        );
      });
    });

    document.querySelectorAll('[data-duel-opt]').forEach((btn) => {
      btn.addEventListener('click', () => handleDuelOptionPick(btn.dataset.duelOpt));
    });
    document.querySelectorAll('[data-duel-speak]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof window.POLYGOT_SPEAK === 'function') {
          window.POLYGOT_SPEAK(btn.dataset.duelSpeak, activeQuiz?.speechLocale);
        }
      });
    });
    document.getElementById('premium-duel-cancel-btn')?.addEventListener('click', () => {
      stopQuizTimer();
      activeQuiz = null;
      renderModal();
    });
    document.getElementById('premium-duel-done-btn')?.addEventListener('click', () => {
      activeQuiz = null;
      renderModal();
    });
    document.getElementById('premium-duel-rematch-btn')?.addEventListener('click', () => {
      const oppId = activeQuiz?.opponentId || '';
      const oppName = activeQuiz?.opponentName || '';
      startNewDuel(oppId, oppName);
    });
    document.getElementById('premium-duel-share-btn')?.addEventListener('click', (e) => {
      const url = e.currentTarget.dataset.duelUrl;
      const sc = e.currentTarget.dataset.duelScore;
      shareTextOrCopy('Polygot Quiz Duel Challenge!', `I scored ${sc} in a Polygot Quiz Duel! Try to beat me:`, url);
    });

    document.querySelectorAll('[data-claim-goal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gid = btn.dataset.claimGoal;
        const xp = Number(btn.dataset.claimXp) || 20;
        const curClaims = loadClaims();
        if (curClaims[gid]) return;
        curClaims[gid] = Date.now();
        saveClaims(curClaims);
        window.POLYGOT_SOCIAL_BRIDGE?.awardSocialXp?.(xp, 'Community Challenge Claimed ★');
        notice = `Claimed +${xp} XP!`;
        syncSocialProfile(true);
        renderModal();
      });
    });
  }

  window.POLYGOT_OPEN_FRIENDS_HUB = openSocialHub;

  window.addEventListener('polygot:course-change', () => {
    injectNavTriggers();
    checkDeepLinks();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) closeSocialHub();
  });

  const appRoot = document.getElementById('app');
  if (appRoot) {
    const observer = new MutationObserver(() => injectNavTriggers());
    observer.observe(appRoot, { childList: true, subtree: true });
  }
  injectNavTriggers();
  checkDeepLinks();
})();
