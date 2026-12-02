/**
 * Polygot Premium — Isolated Premium Edition Overlay Module.
 *
 * Lives strictly under `src/premium/` so syncing upstream updates from base `mahesh-labs/polygot`
 * NEVER causes merge conflicts! Future Premium features (Phase D AI Language Tutor, etc.)
 * register cleanly here without patching core app files.
 */

window.POLYGOT_PREMIUM = {
  edition: 'premium',
  name: 'Polygot Premium',
  features: {
    aiAssistantReady: true,
    royalThemeDecoration: true
  }
};

document.body.classList.add('polygot-premium-edition');

function decoratePremiumUi() {
  // 1. Desktop sidebar brand badge — aligned cleanly in .brand-subrow next to version tag
  const brandSubrow = document.querySelector('.sidebar .brand-subrow');
  if (brandSubrow && !brandSubrow.querySelector('.premium-crown-badge')) {
    const badge = document.createElement('span');
    badge.className = 'premium-crown-badge sidebar-pill';
    badge.textContent = '★ PREMIUM';
    brandSubrow.insertBefore(badge, brandSubrow.firstChild);
  }

  // 2. Mobile topbar compact Premium badge next to brand icon
  const mobileBrandWrap = document.querySelector('.mobile-topbar > div:first-child');
  if (mobileBrandWrap && !mobileBrandWrap.querySelector('.premium-crown-badge')) {
    const badge = document.createElement('span');
    badge.className = 'premium-crown-badge compact';
    badge.textContent = '★';
    badge.title = 'Polygot Premium';
    mobileBrandWrap.insertBefore(badge, mobileBrandWrap.children[1] || null);
  }

  // 3. Settings view — Polygot Premium Edition card (slot for Phase D AI Tutor & Premium tools)
  const settingsAccordionStack = document.querySelector('.accordion-stack');
  if (settingsAccordionStack && !document.getElementById('polygot-premium-banner-card')) {
    const card = document.createElement('section');
    card.id = 'polygot-premium-banner-card';
    card.className = 'premium-edition-card';
    card.innerHTML = `
      <div>
        <div class="premium-edition-title">
          <span>Polygot Premium</span>
          <span class="premium-crown-badge">★ PREMIUM</span>
        </div>
        <div class="premium-edition-sub">
          Synced automatically with the Polygot core engine · Includes ✦ AI Explain, Course AI Tutor, ⚔️ Friends &amp; Quiz Duels &amp; Exclusive Crowned Achievements.
        </div>
      </div>
      <span class="pill accent">Premium Active</span>
    `;
    settingsAccordionStack.parentElement.insertBefore(card, settingsAccordionStack);
  }
}

const appRoot = document.getElementById('app');
if (appRoot) {
  const observer = new MutationObserver(() => decoratePremiumUi());
  observer.observe(appRoot, { childList: true, subtree: true });
}
decoratePremiumUi();
