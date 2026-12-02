/**
 * Polygot Premium — Exclusive Custom Achievement Badges.
 * Registers cleanly via `window.POLYGOT_PREMIUM_ACHIEVEMENT_PROVIDER` before `app.js` boots,
 * adding an exclusive ★ Polygot Premium trophy track with bespoke Imperial Royal Gold crests.
 */

window.POLYGOT_PREMIUM_ACHIEVEMENT_PROVIDER = function getPremiumAchievementCategories() {
  return [
    {
      id: 'premium',
      label: '★ Polygot Premium',
      subtitle: 'Exclusive Royal Gold & Obsidian crests reserved for Polygot Premium members',
      isPremium: true,
      metricSummary: 'Exclusive',
      paletteKey: 'premium',
      steps: [
        {
          id: 'prem-founder',
          tier: 8,
          target: 1,
          stepTag: '★ VIP',
          emblem: 'crown',
          paletteKey: 'premium',
          tierLabel: 'Royal VIP',
          metricKey: 'isPremium',
          title: 'Founding Premium',
          desc: 'Activate Polygot Premium Edition'
        },
        {
          id: 'prem-streak-7',
          tier: 6,
          target: 7,
          stepTag: '★ 7D',
          emblem: 'days',
          paletteKey: 'premium',
          tierLabel: 'Royal Flame',
          metricKey: 'days',
          title: 'Golden Streak',
          desc: 'Hold a 7-day streak in Polygot Premium'
        },
        {
          id: 'prem-xp-500',
          tier: 7,
          target: 500,
          stepTag: '★ 500',
          emblem: 'xp',
          paletteKey: 'premium',
          tierLabel: 'Sovereign',
          metricKey: 'xp',
          title: 'Royal Scholar',
          desc: 'Earn 500 XP in Polygot Premium'
        },
        {
          id: 'prem-time-5h',
          tier: 7,
          target: 300,
          stepTag: '★ 5h',
          emblem: 'time',
          paletteKey: 'premium',
          tierLabel: 'Chrono Elite',
          metricKey: 'time',
          title: 'Dedicated Elite',
          desc: 'Spend 5 hours learning in Premium'
        },
        {
          id: 'prem-chars-25',
          tier: 7,
          target: 25,
          stepTag: '★ 25',
          emblem: 'chars',
          paletteKey: 'premium',
          tierLabel: 'Imperial Ink',
          metricKey: 'chars',
          title: 'Calligraphy Sovereign',
          desc: 'Master 25 characters in Writing'
        },
        {
          id: 'prem-polyglot-3',
          tier: 8,
          target: 3,
          stepTag: '★ 3',
          emblem: 'languages',
          paletteKey: 'premium',
          tierLabel: 'Grand Crown',
          metricKey: 'languages',
          title: 'Grand Polyglot',
          desc: 'Study 3+ language courses in Premium'
        }
      ]
    }
  ];
};
