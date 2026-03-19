/**
 * РЕВОЛЮЦИЯ — Government AI
 * Heuristic-based AI that manages government resources and province control
 */

const GovAI = (() => {
  'use strict';

  // Government resources (mirroring player resources but for regime)
  let govRes = {
    military: 300,
    industry: 60,
    support: 40,      // regime loyalty among population
    morale: 65,
    international: 50 // foreign backing
  };

  // National spirits (foreign aid bonuses)
  let nationalSpirits = [];

  // AI action cooldowns (ticks)
  let cooldowns = {
    reinforce: 0,
    counterAttack: 0,
    propaganda: 0,
    foreignAid: 0
  };

  let difficulty = 'normal';

  function init(diff) {
    difficulty = diff;
    const settings = {
      casual: { military: 200, industry: 50, morale: 55 },
      normal: { military: 300, industry: 60, morale: 65 },
      hard:   { military: 450, industry: 75, morale: 80 }
    };
    Object.assign(govRes, settings[diff] || settings.normal);
    nationalSpirits = [];

    // Foreign aid starts active on hard
    if (diff === 'hard') {
      nationalSpirits.push({ name: 'Иностранные советники', bonus: { military: 5 }, duration: 999 });
    }
  }

  function tick(state) {
    const speed = DATA.difficulty[difficulty].aiSpeed;
    const r = state.resources;

    // Decrement cooldowns
    for (const k in cooldowns) if (cooldowns[k] > 0) cooldowns[k]--;

    // ---- Natural recovery / decay ----
    govRes.industry = Math.min(80, govRes.industry + 0.5 * speed);

    // Apply national spirits
    nationalSpirits.forEach(spirit => {
      for (const [k, v] of Object.entries(spirit.bonus || {})) {
        govRes[k] = Math.min(1000, govRes[k] + v * speed);
      }
      spirit.duration--;
    });
    nationalSpirits = nationalSpirits.filter(s => s.duration > 0);

    // ---- Decision tree ----

    // If revolutionary control is high → counter attack
    const revPct = MapRenderer.getRevControlPercent(state.provinces);

    if (revPct > 60 && govRes.military > 100 && cooldowns.counterAttack <= 0) {
      doCounterAttack(state, speed);
      cooldowns.counterAttack = 20;
    }

    // If revolution has high industrial capacity → propaganda campaign
    if (r.support > 65 && cooldowns.propaganda <= 0) {
      doPropagandaCampaign(state, speed);
      cooldowns.propaganda = 30;
    }

    // Reinforce weak provinces
    if (govRes.military > 150 && cooldowns.reinforce <= 0) {
      doReinforce(state, speed);
      cooldowns.reinforce = 15;
    }

    // If international support of revolution is high → seek foreign aid
    if (r.international > 60 && cooldowns.foreignAid <= 0) {
      doSeekForeignAid(state);
      cooldowns.foreignAid = 50;
    }

    // Military drain from contested provinces
    const contested = state.provinces.filter(p => p.control > 25 && p.control < 75).length;
    govRes.military = Math.max(0, govRes.military - contested * 0.3 * speed);

    // Morale effects on governance
    if (govRes.morale < 30) {
      govRes.military -= 2 * speed;
      govRes.industry -= 1 * speed;
    }
  }

  function doCounterAttack(state, speed) {
    // Find most contested province closest to revolutionary control → push back
    const targets = state.provinces
      .filter(p => p.control > 40)
      .sort((a, b) => b.control - a.control);

    if (targets.length === 0) return;

    const target = targets[0];
    const militaryEffect = speed * (3 + Math.random() * 5) * (govRes.military / 200);
    const fortBonus = target.fortification * 0.3;

    const delta = -(militaryEffect + fortBonus);

    if (Math.abs(delta) > 1) {
      target.control = Math.max(0, Math.min(100, target.control + delta));
      MapRenderer.updateProvince(target);

      if (Math.abs(delta) > 4) {
        MapRenderer.showBattleIcon(target.id, '🔵');
        Audio.playBoom(0.3);
        UI.addLog(`Режим атакует ${target.name}`, 'bad');
      }

      // Gov military cost
      govRes.military -= 5 * speed;

      // Effect on player morale
      if (target.control < 30 && state.resources.morale > 10) {
        state.resources.morale -= 2 * speed;
      }
    }
  }

  function doPropagandaCampaign(state, speed) {
    // Reduce player support in low-control provinces
    const targets = state.provinces.filter(p => p.control < 50);
    if (targets.length === 0) return;

    targets.forEach(p => {
      p.control = Math.max(0, p.control - (0.5 + Math.random()) * speed);
      MapRenderer.updateProvince(p);
    });

    govRes.industry -= 5;
    UI.addLog('Режим проводит пропаганду в ' + targets.length + ' провинциях', 'bad');
  }

  function doReinforce(state, speed) {
    // Reinforce government provinces (control < 30) with garrison
    const toReinforce = state.provinces
      .filter(p => p.control < 30)
      .sort((a, b) => b.strategic - a.strategic);

    if (toReinforce.length === 0) return;

    const target = toReinforce[0];
    target.garrison += Math.round(10 * speed * (govRes.military / 150));
    target.control = Math.max(0, target.control - (1 + Math.random() * 2) * speed);
    MapRenderer.updateProvince(target);
    govRes.military -= 10 * speed;
  }

  function doSeekForeignAid(state) {
    // Add a temporary national spirit bonus
    const roll = Math.random();
    if (roll > 0.5) {
      govRes.military += 30;
      govRes.industry += 10;
      state.resources.international = Math.max(0, state.resources.international - 8);
      nationalSpirits.push({
        name: 'Иностранная военная помощь режиму',
        bonus: { military: 3 },
        duration: 20
      });
      UI.addLog('Режим получил иностранную военную помощь!', 'bad');
      UI.updateGovSpirits(nationalSpirits);
    }
  }

  // Called when player takes certain actions
  function onPlayerAction(actionId, magnitude) {
    switch(actionId) {
      case 'sabotage':
        govRes.industry -= magnitude * 10;
        govRes.morale -= magnitude * 5;
        break;
      case 'strike':
        govRes.industry -= magnitude * 12;
        break;
      case 'propaganda':
        govRes.support -= magnitude * 8;
        break;
      case 'assault':
        govRes.military -= magnitude * 15;
        govRes.morale -= magnitude * 8;
        break;
    }

    govRes.industry = Math.max(0, govRes.industry);
    govRes.military = Math.max(0, govRes.military);
    govRes.morale   = Math.max(0, govRes.morale);
    govRes.support  = Math.max(0, govRes.support);
  }

  function getResources() {
    return { ...govRes };
  }

  function isDefeated() {
    return govRes.military < 20 && govRes.morale < 15;
  }

  return {
    init,
    tick,
    onPlayerAction,
    getResources,
    isDefeated
  };
})();
