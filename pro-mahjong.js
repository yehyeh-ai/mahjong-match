/**
 * 麻將配對 — 專業模式：台灣 16 張麻將（支援：二人單挑 1v1 / 單人自摸練習 / 四人對戰 1v3）
 * 支援：東南西北風、自動補花、吃／碰／明槓／暗槓／補槓、聽牌提示、自摸／榮胡／搶槓、莊家連莊與台數結算
 */
(function (global) {
  'use strict';

  const Tiles = global.MahjongTiles;
  const AudioFX = global.MahjongAudio;

  // 34 種標準麻將牌 ID 順序（不含花牌）
  const STD_IDS = [
    'wan-1', 'wan-2', 'wan-3', 'wan-4', 'wan-5', 'wan-6', 'wan-7', 'wan-8', 'wan-9',
    'tong-1', 'tong-2', 'tong-3', 'tong-4', 'tong-5', 'tong-6', 'tong-7', 'tong-8', 'tong-9',
    'tiao-1', 'tiao-2', 'tiao-3', 'tiao-4', 'tiao-5', 'tiao-6', 'tiao-7', 'tiao-8', 'tiao-9',
    'wind-dong', 'wind-nan', 'wind-xi', 'wind-bei',
    'dragon-zhong', 'dragon-fa', 'dragon-bai'
  ];
  const ID_TO_IDX = Object.fromEntries(STD_IDS.map((id, i) => [id, i]));

  const WIND_CHARS = ['東', '南', '西', '北'];
  const SEAT_NAMES = ['你', '下家', '對家', '上家'];
  const DEAD_WALL_COUNT = 16; // 台灣麻將鐵八墩保留 16 張
  const SOLO_MAX_DRAWS = 40;  // 單人自摸練習每局可摸牌次數（補花與暗槓不扣次數）
  const BASE_POINTS = 300;
  const TAI_POINTS = 100;

  const VARIANT_META = {
    duel: { tag: '專業・二人單挑', short: '二人單挑', desc: '1 人對戰 1 家電腦' },
    solo: { tag: '專業・單人自摸', short: '單人自摸', desc: '純 1 人自摸練習' },
    four: { tag: '專業・四人對戰', short: '四人對戰', desc: '1 人對戰 3 家電腦' }
  };

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // 建立牌組：四人對戰用完整 144 張；二人單挑與單人自摸採用萬+筒+風+三元+花共 108 張，進張快、對弈節奏明快
  function createDeckForVariant(variant) {
    if (variant === 'four') {
      return Tiles.createProDeck();
    }
    const deck = [];
    let uid = 1;
    Tiles.ALL_TILES.forEach((tile) => {
      if (tile.suit === 'tiao') return; // 精簡一條花色，讓 1v1 與單人練習進張與大牌更流暢
      const copies = tile.suit === 'flower' ? 1 : 4;
      for (let i = 0; i < copies; i++) {
        deck.push({ uid: `p-${uid++}`, tile });
      }
    });
    return deck;
  }

  // ---------------- 核心胡牌與聽牌演算法 ----------------
  function handToCounts(tileObjs) {
    const counts = new Int8Array(34);
    for (const item of tileObjs) {
      const id = item.tile ? item.tile.id : item.id;
      const idx = ID_TO_IDX[id];
      if (idx !== undefined) counts[idx] += 1;
    }
    return counts;
  }

  function extractMeldsFast(counts, remainingMelds, startIdx) {
    if (remainingMelds === 0) return true;
    let i = startIdx;
    while (i < 34 && counts[i] === 0) i++;
    if (i >= 34) return false;

    if (counts[i] >= 3) {
      counts[i] -= 3;
      if (extractMeldsFast(counts, remainingMelds - 1, i)) {
        counts[i] += 3;
        return true;
      }
      counts[i] += 3;
    }

    if (i < 27 && (i % 9) <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
      counts[i] -= 1;
      counts[i + 1] -= 1;
      counts[i + 2] -= 1;
      if (extractMeldsFast(counts, remainingMelds - 1, i)) {
        counts[i] += 1;
        counts[i + 1] += 1;
        counts[i + 2] += 1;
        return true;
      }
      counts[i] += 1;
      counts[i + 1] += 1;
      counts[i + 2] += 1;
    }

    return false;
  }

  function canWinCounts(counts, meldCount) {
    const neededMelds = 5 - meldCount;
    let total = 0;
    for (let i = 0; i < 34; i++) total += counts[i];
    if (total !== neededMelds * 3 + 2) return false;

    for (let p = 0; p < 34; p++) {
      if (counts[p] >= 2) {
        counts[p] -= 2;
        const ok = extractMeldsFast(counts, neededMelds, 0);
        counts[p] += 2;
        if (ok) return true;
      }
    }
    return false;
  }

  function canWinHand(handObjs, meldCount, extraTile = null) {
    const counts = handToCounts(handObjs);
    if (extraTile) {
      const idx = ID_TO_IDX[extraTile.id];
      if (idx === undefined) return false;
      counts[idx] += 1;
    }
    return canWinCounts(counts, meldCount);
  }

  function findWinningDecompositions(counts, meldCount) {
    const neededMelds = 5 - meldCount;
    const results = [];

    function backtrack(remMelds, startIdx, currentMelds, pairIdx) {
      if (results.length >= 16) return;
      if (remMelds === 0) {
        results.push({ pairIdx, concealedMelds: currentMelds.slice() });
        return;
      }
      let i = startIdx;
      while (i < 34 && counts[i] === 0) i++;
      if (i >= 34) return;

      if (counts[i] >= 3) {
        counts[i] -= 3;
        currentMelds.push({ type: 'pong', indices: [i, i, i] });
        backtrack(remMelds - 1, i, currentMelds, pairIdx);
        currentMelds.pop();
        counts[i] += 3;
      }

      if (i < 27 && (i % 9) <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
        counts[i] -= 1;
        counts[i + 1] -= 1;
        counts[i + 2] -= 1;
        currentMelds.push({ type: 'chow', indices: [i, i + 1, i + 2] });
        backtrack(remMelds - 1, i, currentMelds, pairIdx);
        currentMelds.pop();
        counts[i] += 1;
        counts[i + 1] += 1;
        counts[i + 2] += 1;
      }
    }

    for (let p = 0; p < 34; p++) {
      if (counts[p] >= 2) {
        counts[p] -= 2;
        backtrack(neededMelds, 0, [], p);
        counts[p] += 2;
      }
    }
    return results;
  }

  function getWaitingTileIds(hand16Objs, meldCount) {
    const counts = handToCounts(hand16Objs);
    const waits = [];
    const skipTiao = state.variant !== 'four';
    for (let i = 0; i < 34; i++) {
      if (skipTiao && i >= 18 && i <= 26) continue;
      if (counts[i] >= 4) continue;
      counts[i] += 1;
      if (canWinCounts(counts, meldCount)) {
        waits.push(STD_IDS[i]);
      }
      counts[i] -= 1;
    }
    return waits;
  }

  function getDiscardTenpaiMap(hand17Objs, meldCount) {
    const map = {};
    const checked = new Set();
    for (let i = 0; i < hand17Objs.length; i++) {
      const id = hand17Objs[i].tile.id;
      if (checked.has(id)) continue;
      checked.add(id);
      const reduced = hand17Objs.filter((_, idx) => idx !== i);
      const waits = getWaitingTileIds(reduced, meldCount);
      if (waits.length > 0) {
        map[id] = waits;
      }
    }
    return map;
  }

  // ---------------- 座位輔助 ----------------
  function getActiveSeats() {
    if (state.variant === 'solo') return [0];
    if (state.variant === 'duel') return [0, 2];
    return [0, 1, 2, 3];
  }

  function getNextSeat(seat) {
    const active = getActiveSeats();
    const idx = active.indexOf(seat);
    return active[(idx + 1) % active.length];
  }

  function getSeatWindIndex(seat) {
    const active = getActiveSeats();
    const sIdx = active.indexOf(seat);
    const dIdx = active.indexOf(state.dealerSeat);
    if (sIdx === -1 || dIdx === -1) return 0;
    return (sIdx - dIdx + active.length) % active.length;
  }

  // ---------------- 台灣 16 張台數計算 ----------------
  function calculateTai(winnerSeat, winInfo) {
    const p = state.players[winnerSeat];
    const counts = handToCounts(p.hand);
    if (!winInfo.isSelfDraw && winInfo.winTile) {
      counts[ID_TO_IDX[winInfo.winTile.id]] += 1;
    }

    const decomps = findWinningDecompositions(counts, p.melds.length);
    const seatWindIdx = getSeatWindIndex(winnerSeat);
    const roundWindIdx = state.roundWind;

    const hasOpenMeld = p.melds.some((m) => m.type !== 'ankong');
    const isMenQing = !hasOpenMeld;

    const handWithoutWin = p.hand.slice();
    if (winInfo.isSelfDraw && winInfo.winTile) {
      const rmIdx = handWithoutWin.findIndex((x) => x.tile.id === winInfo.winTile.id);
      if (rmIdx !== -1) handWithoutWin.splice(rmIdx, 1);
    }
    const waitIds = getWaitingTileIds(handWithoutWin, p.melds.length);
    const isSingleWait = waitIds.length === 1;

    let bestScore = null;

    const evalDecomp = (decomp) => {
      const items = [];
      let tai = 0;
      const add = (name, n) => {
        if (n > 0) {
          items.push({ name, tai: n });
          tai += n;
        }
      };

      // 莊家與連莊（單人自摸練習不重複計莊家台，改計連勝紀錄）
      if (state.variant !== 'solo') {
        const dealerInvolved =
          winnerSeat === state.dealerSeat ||
          (!winInfo.isSelfDraw && winInfo.fromSeat === state.dealerSeat);
        if (dealerInvolved) {
          add('莊家', 1);
          if (state.dealerStreak > 0) {
            add(`連 ${state.dealerStreak} 拉 ${state.dealerStreak}`, state.dealerStreak * 2);
          }
        }
      }

      if (isMenQing && winInfo.isSelfDraw) {
        add('門清一摸三', 3);
      } else {
        if (isMenQing) add('門清', 1);
        if (winInfo.isSelfDraw) add('自摸', 1);
      }

      if (winInfo.isKongDraw && winInfo.isSelfDraw) add('槓上開花', 1);
      if (winInfo.isRobKong) add('搶槓', 1);
      if (winInfo.isSeaBottom && winInfo.isSelfDraw) add('海底撈月', 1);

      const allMelds = [
        ...p.melds.map((m) => ({
          type: m.type === 'chow' ? 'chow' : 'pong',
          indices: m.tiles.slice(0, 3).map((t) => ID_TO_IDX[t.id]),
          isOpen: m.type !== 'ankong'
        })),
        ...decomp.concealedMelds.map((m) => ({
          type: m.type,
          indices: m.indices,
          isOpen: false
        }))
      ];

      // 三元牌與大小三元
      let dragonPongs = 0;
      const dragonNames = { 31: '紅中', 32: '青發', 33: '白板' };
      const dragonPongList = [];
      for (const m of allMelds) {
        if (m.type === 'pong' && m.indices[0] >= 31 && m.indices[0] <= 33) {
          dragonPongs += 1;
          dragonPongList.push(dragonNames[m.indices[0]]);
        }
      }
      const pairIsDragon = decomp.pairIdx >= 31 && decomp.pairIdx <= 33;

      if (dragonPongs === 3) {
        add('大三元', 8);
      } else if (dragonPongs === 2 && pairIsDragon) {
        add('小三元', 4);
      } else {
        dragonPongList.forEach((dName) => add(`${dName}刻`, 1));
      }

      // 圈風刻、門風刻
      const roundWindTileIdx = 27 + roundWindIdx;
      const seatWindTileIdx = 27 + seatWindIdx;
      for (const m of allMelds) {
        if (m.type === 'pong') {
          if (m.indices[0] === roundWindTileIdx) add(`圈風（${WIND_CHARS[roundWindIdx]}）`, 1);
          if (m.indices[0] === seatWindTileIdx) add(`門風（${WIND_CHARS[seatWindIdx]}）`, 1);
        }
      }

      // 正花與花槓
      const targetFlowerVal = seatWindIdx + 1;
      let rightFlowers = 0;
      let seasonCount = 0;
      let plantCount = 0;
      p.flowers.forEach((f) => {
        if (f.tile.value === targetFlowerVal) rightFlowers += 1;
        if (f.tile.group === 'season') seasonCount += 1;
        if (f.tile.group === 'plant') plantCount += 1;
      });
      if (rightFlowers > 0) add(`正花 ×${rightFlowers}`, rightFlowers);
      if (seasonCount === 4) add('春夏秋冬花槓', 2);
      if (plantCount === 4) add('梅蘭竹菊花槓', 2);

      // 牌型判定
      const allTileIndices = [decomp.pairIdx];
      allMelds.forEach((m) => allTileIndices.push(...m.indices));

      const suitsUsed = new Set();
      let hasHonor = false;
      allTileIndices.forEach((idx) => {
        if (idx < 9) suitsUsed.add('wan');
        else if (idx < 18) suitsUsed.add('tong');
        else if (idx < 27) suitsUsed.add('tiao');
        else hasHonor = true;
      });

      if (suitsUsed.size === 1 && !hasHonor) {
        add('清一色', 8);
      } else if (suitsUsed.size === 1 && hasHonor) {
        add('混一色', 4);
      }

      const allPongs = allMelds.every((m) => m.type === 'pong');
      const allChows = allMelds.every((m) => m.type === 'chow');

      if (allPongs) add('碰碰胡', 4);
      if (allChows && !hasHonor && p.flowers.length === 0 && !winInfo.isSelfDraw && !isSingleWait) {
        add('平胡', 2);
      }
      if (isSingleWait) add('獨聽', 1);
      if (p.melds.length === 5 && p.melds.every((m) => m.type !== 'ankong') && !winInfo.isSelfDraw) {
        add('全求人', 2);
      }

      if (items.length === 0) {
        items.push({ name: '雞胡（底台）', tai: 0 });
      }

      return { tai, items };
    };

    for (const d of decomps) {
      const res = evalDecomp(d);
      if (!bestScore || res.tai > bestScore.tai) {
        bestScore = res;
      }
    }

    return bestScore || { tai: 0, items: [{ name: '胡牌', tai: 0 }] };
  }

  // ---------------- 電腦 AI 評估與決策 ----------------
  function evaluateHandEfficiency(counts) {
    let score = 0;
    const c = Int8Array.from(counts);

    for (let i = 0; i < 34; i++) {
      if (c[i] >= 3) {
        score += 36;
        c[i] -= 3;
      }
    }
    for (let s = 0; s < 3; s++) {
      const base = s * 9;
      for (let v = 0; v <= 6; v++) {
        while (c[base + v] > 0 && c[base + v + 1] > 0 && c[base + v + 2] > 0) {
          score += 34;
          c[base + v] -= 1;
          c[base + v + 1] -= 1;
          c[base + v + 2] -= 1;
        }
      }
    }
    let pairs = 0;
    for (let i = 0; i < 34; i++) {
      if (c[i] >= 2) {
        pairs += 1;
        score += pairs === 1 ? 18 : 13;
        c[i] -= 2;
      }
    }
    for (let s = 0; s < 3; s++) {
      const base = s * 9;
      for (let v = 0; v < 8; v++) {
        if (c[base + v] > 0 && c[base + v + 1] > 0) {
          const isTwoSided = v > 0 && v < 7;
          score += isTwoSided ? 13 : 8;
          c[base + v] -= 1;
          c[base + v + 1] -= 1;
        }
      }
      for (let v = 0; v < 7; v++) {
        if (c[base + v] > 0 && c[base + v + 2] > 0) {
          score += 7;
          c[base + v] -= 1;
          c[base + v + 2] -= 1;
        }
      }
    }
    for (let i = 0; i < 34; i++) {
      if (c[i] > 0) {
        if (i >= 27) score += 0.5;
        else {
          const v = i % 9;
          score += (v >= 2 && v <= 6) ? 3.2 : 1.5;
        }
      }
    }
    return score;
  }

  function aiChooseDiscard(player) {
    const tenpaiMap = getDiscardTenpaiMap(player.hand, player.melds.length);
    let bestTenpaiId = null;
    let bestWaitCount = 0;
    for (const [id, waits] of Object.entries(tenpaiMap)) {
      if (waits.length > bestWaitCount) {
        bestWaitCount = waits.length;
        bestTenpaiId = id;
      }
    }
    if (bestTenpaiId) {
      return player.hand.find((x) => x.tile.id === bestTenpaiId);
    }

    const baseCounts = handToCounts(player.hand);
    let bestObj = player.hand[0];
    let bestEval = -Infinity;
    const seen = new Set();

    for (const item of player.hand) {
      if (seen.has(item.tile.id)) continue;
      seen.add(item.tile.id);
      const idx = ID_TO_IDX[item.tile.id];
      baseCounts[idx] -= 1;
      const sc = evaluateHandEfficiency(baseCounts) + Math.random() * 0.4;
      baseCounts[idx] += 1;
      if (sc > bestEval) {
        bestEval = sc;
        bestObj = item;
      }
    }
    return bestObj;
  }

  function getChowCombos(handObjs, discardTile) {
    if (!['wan', 'tong', 'tiao'].includes(discardTile.suit)) return [];
    const s = discardTile.suit;
    const v = discardTile.value;
    const has = (val) => handObjs.some((x) => x.tile.suit === s && x.tile.value === val);
    const combos = [];
    if (v >= 3 && has(v - 2) && has(v - 1)) combos.push([`${s}-${v - 2}`, `${s}-${v - 1}`]);
    if (v >= 2 && v <= 8 && has(v - 1) && has(v + 1)) combos.push([`${s}-${v - 1}`, `${s}-${v + 1}`]);
    if (v <= 7 && has(v + 1) && has(v + 2)) combos.push([`${s}-${v + 1}`, `${s}-${v + 2}`]);
    return combos;
  }

  function aiShouldPong(player, tile) {
    const before = evaluateHandEfficiency(handToCounts(player.hand));
    const afterCounts = handToCounts(player.hand);
    afterCounts[ID_TO_IDX[tile.id]] -= 2;
    const after = evaluateHandEfficiency(afterCounts) + 34;
    const isHonor = tile.suit === 'wind' || tile.suit === 'dragon';
    return isHonor ? after >= before - 2 : after > before + 6;
  }

  function aiShouldChow(player, tile, combos) {
    if (combos.length === 0) return null;
    const before = evaluateHandEfficiency(handToCounts(player.hand));
    let bestCombo = null;
    let bestGain = 8;

    for (const pairIds of combos) {
      const afterCounts = handToCounts(player.hand);
      afterCounts[ID_TO_IDX[pairIds[0]]] -= 1;
      afterCounts[ID_TO_IDX[pairIds[1]]] -= 1;
      const gain = (evaluateHandEfficiency(afterCounts) + 32) - before;
      if (gain > bestGain) {
        bestGain = gain;
        bestCombo = pairIds;
      }
    }
    return bestCombo;
  }

  // ---------------- 遊戲狀態 ----------------
  const state = {
    active: false,
    variant: 'duel', // 'duel' | 'solo' | 'four'
    token: 0,
    wall: [],
    players: [],
    dealerSeat: 0,
    dealerStreak: 0,
    roundWind: 0,
    handCount: 1,
    currentSeat: 0,
    phase: 'idle',
    selectedUid: null,
    justDrawnUid: null,
    lastDiscard: null,
    pendingClaims: null,
    pendingSelfActions: null,
    lastActionToast: null,
    tenpaiDiscardMap: {},
    waitingTileIds: [],
    hintUid: null,
    hintActionKey: null,
    hintMessage: '',
    // 單人自摸練習統計
    soloDrawsLeft: SOLO_MAX_DRAWS,
    soloWins: 0,
    soloBestTai: 0
  };

  function createInitialPlayers(keepScores = false) {
    const oldScores = keepScores && state.players.length === 4
      ? state.players.map((p) => p.score)
      : [10000, 10000, 10000, 10000];

    return [0, 1, 2, 3].map((seat) => ({
      seat,
      name: SEAT_NAMES[seat],
      isHuman: seat === 0,
      score: oldScores[seat],
      hand: [],
      melds: [],
      flowers: [],
      discards: []
    }));
  }

  // ---------------- DOM 參照 ----------------
  const dom = {};

  function cacheDom() {
    dom.screen = document.getElementById('pro-screen');
    dom.modeTag = document.getElementById('pro-mode-tag');
    dom.variantBtn = document.getElementById('pro-variant-cycle');
    dom.variantBtnText = document.getElementById('pro-variant-btn-text');
    dom.hintBtn = document.getElementById('pro-hint-btn');
    dom.roundInfo = document.getElementById('pro-round-info');
    dom.wallRemain = document.getElementById('pro-wall-remain');
    dom.centerWind = document.getElementById('pro-center-wind');
    dom.centerRemain = document.getElementById('pro-center-remain');
    dom.centerTurn = document.getElementById('pro-center-turn');
    dom.soloStats = document.getElementById('pro-solo-stats');
    dom.actionToast = document.getElementById('pro-action-toast');

    dom.seats = [0, 1, 2, 3].map((s) => ({
      badge: document.getElementById(`pro-seat-badge-${s}`),
      wind: document.getElementById(`pro-seat-wind-${s}`),
      score: document.getElementById(`pro-seat-score-${s}`),
      dealer: document.getElementById(`pro-seat-dealer-${s}`),
      flowers: document.getElementById(`pro-seat-flowers-${s}`),
      melds: document.getElementById(`pro-seat-melds-${s}`),
      backs: document.getElementById(`pro-seat-backs-${s}`),
      river: document.getElementById(`pro-river-${s}`)
    }));

    dom.playerHand = document.getElementById('pro-player-hand');
    dom.tenpaiChip = document.getElementById('pro-tenpai-chip');
    dom.actionBar = document.getElementById('pro-action-bar');
    dom.subPicker = document.getElementById('pro-sub-picker');
    dom.discardHint = document.getElementById('pro-discard-hint');
    dom.discardConfirmBtn = document.getElementById('pro-discard-confirm-btn');

    dom.resultModal = document.getElementById('pro-result-modal');
    dom.resultBadge = document.getElementById('pro-result-badge');
    dom.resultTitle = document.getElementById('pro-result-title');
    dom.resultHand = document.getElementById('pro-result-hand');
    dom.resultTaiList = document.getElementById('pro-result-tai-list');
    dom.resultScores = document.getElementById('pro-result-scores');
    dom.resultNextBtn = document.getElementById('pro-result-next-btn');
    dom.resultHomeBtn = document.getElementById('pro-result-home-btn');

    dom.rulesModal = document.getElementById('pro-rules-modal');
  }

  // ---------------- 牌局啟動與流程 ----------------
  function setVariant(v) {
    if (VARIANT_META[v]) {
      state.variant = v;
    }
  }

  function getVariant() {
    return state.variant;
  }

  function applyVariantClass() {
    if (!dom.screen) return;
    dom.screen.classList.remove('pro-variant--four', 'pro-variant--duel', 'pro-variant--solo');
    dom.screen.classList.add(`pro-variant--${state.variant}`);
  }

  function startNewMatch(variant = null) {
    if (variant) setVariant(variant);
    state.dealerSeat = 0;
    state.dealerStreak = 0;
    state.roundWind = 0;
    state.handCount = 1;
    state.soloWins = 0;
    state.soloBestTai = 0;
    state.players = createInitialPlayers(false);
    startHand();
  }

  function startHand() {
    state.token += 1;
    const tok = state.token;
    state.active = true;
    state.players = createInitialPlayers(true);
    state.wall = shuffle(createDeckForVariant(state.variant));
    state.currentSeat = state.dealerSeat;
    state.phase = 'ai-turn';
    state.selectedUid = null;
    state.justDrawnUid = null;
    state.lastDiscard = null;
    state.pendingClaims = null;
    state.pendingSelfActions = null;
    state.tenpaiDiscardMap = {};
    state.waitingTileIds = [];
    state.hintUid = null;
    state.hintActionKey = null;
    state.hintMessage = '';
    state.soloDrawsLeft = SOLO_MAX_DRAWS;

    applyVariantClass();
    hideResultModal();

    const activeSeats = getActiveSeats();

    // 發 16 張給參戰座位，莊家多拿 1 張
    for (let r = 0; r < 16; r++) {
      for (let i = 0; i < activeSeats.length; i++) {
        const seat = activeSeats[(activeSeats.indexOf(state.dealerSeat) + i) % activeSeats.length];
        state.players[seat].hand.push(state.wall.shift());
      }
    }
    const dealerFirstDraw = state.wall.shift();
    state.players[state.dealerSeat].hand.push(dealerFirstDraw);
    state.justDrawnUid = dealerFirstDraw.uid;

    // 開局自動補花
    let flowerReplaced = false;
    for (let i = 0; i < activeSeats.length; i++) {
      const seat = activeSeats[(activeSeats.indexOf(state.dealerSeat) + i) % activeSeats.length];
      const p = state.players[seat];
      let hasFlower = true;
      while (hasFlower && state.wall.length > DEAD_WALL_COUNT) {
        const idx = p.hand.findIndex((x) => x.tile.suit === 'flower');
        if (idx === -1) {
          hasFlower = false;
        } else {
          const fl = p.hand.splice(idx, 1)[0];
          p.flowers.push(fl);
          const rep = state.wall.pop();
          p.hand.push(rep);
          if (seat === state.dealerSeat) state.justDrawnUid = rep.uid;
          flowerReplaced = true;
        }
      }
      sortHand(p);
    }

    renderAll();

    if (state.variant === 'solo') {
      showActionToast(flowerReplaced ? '開局自動補花完成！開始自摸練習' : '單人自摸練習開始！');
    } else if (flowerReplaced) {
      showActionToast('開局自動補花完成！');
    } else {
      showActionToast(`${WIND_CHARS[state.roundWind]}風圈・${SEAT_NAMES[state.dealerSeat]}作莊`);
    }

    setTimeout(() => {
      if (state.token !== tok) return;
      enterTurnAfterDraw(state.dealerSeat, false);
    }, state.variant === 'solo' ? 280 : 480);
  }

  function sortHand(player) {
    player.hand.sort((a, b) => Tiles.compareTiles(a.tile, b.tile));
  }

  function getRemainingPlayableWall() {
    if (state.variant === 'solo') {
      return Math.max(0, Math.min(state.soloDrawsLeft, state.wall.length - 8));
    }
    return Math.max(0, state.wall.length - DEAD_WALL_COUNT);
  }

  function drawForSeat(seat, fromTail = false, isKongDraw = false) {
    const tok = state.token;

    if (state.variant === 'solo') {
      if (!fromTail) {
        if (state.soloDrawsLeft <= 0 || state.wall.length <= 8) {
          handleDrawGame();
          return;
        }
        state.soloDrawsLeft -= 1;
      } else if (state.wall.length <= 0) {
        handleDrawGame();
        return;
      }
    } else if (state.wall.length <= DEAD_WALL_COUNT) {
      handleDrawGame();
      return;
    }

    const drawn = fromTail ? state.wall.pop() : state.wall.shift();
    const p = state.players[seat];

    if (drawn.tile.suit === 'flower') {
      p.flowers.push(drawn);
      AudioFX.playAction();
      showActionToast(`${p.name} 補花（${drawn.tile.name}）`);
      renderAll();
      setTimeout(() => {
        if (state.token !== tok) return;
        drawForSeat(seat, true, isKongDraw);
      }, 360);
      return;
    }

    p.hand.push(drawn);
    state.currentSeat = seat;
    state.justDrawnUid = drawn.uid;
    if (seat === 0) AudioFX.playDraw();

    enterTurnAfterDraw(seat, isKongDraw);
  }

  function getSelfActions(player) {
    const actions = {
      canTsumo: canWinHand(player.hand, player.melds.length),
      ankongs: [],
      addKongs: []
    };

    if (getRemainingPlayableWall() > 0) {
      const counts = {};
      player.hand.forEach((x) => {
        counts[x.tile.id] = (counts[x.tile.id] || 0) + 1;
      });
      for (const [id, cnt] of Object.entries(counts)) {
        if (cnt === 4) actions.ankongs.push(id);
      }

      player.melds.forEach((m, idx) => {
        if (m.type === 'pong') {
          const matchObj = player.hand.find((x) => x.tile.id === m.tiles[0].id);
          if (matchObj) actions.addKongs.push({ meldIndex: idx, tileObj: matchObj });
        }
      });
    }

    return actions;
  }

  function enterTurnAfterDraw(seat, isKongDraw) {
    const tok = state.token;
    const p = state.players[seat];
    state.currentSeat = seat;
    const selfAct = getSelfActions(p);

    if (seat === 0) {
      state.phase = 'player-turn';
      state.selectedUid = null;
      state.hintUid = null;
      state.hintActionKey = null;
      state.hintMessage = '';
      state.pendingSelfActions = { ...selfAct, isKongDraw };
      state.tenpaiDiscardMap = getDiscardTenpaiMap(p.hand, p.melds.length);
      renderAll();
      return;
    }

    state.phase = 'ai-turn';
    state.pendingSelfActions = null;
    renderAll();

    setTimeout(() => {
      if (state.token !== tok) return;

      if (selfAct.canTsumo) {
        const winObj = p.hand.find((x) => x.uid === state.justDrawnUid) || p.hand[p.hand.length - 1];
        declareWin(seat, {
          isSelfDraw: true,
          fromSeat: seat,
          winTile: winObj.tile,
          isKongDraw,
          isSeaBottom: getRemainingPlayableWall() === 0
        });
        return;
      }

      if (selfAct.ankongs.length > 0) {
        executeAnKong(seat, selfAct.ankongs[0]);
        return;
      }

      if (selfAct.addKongs.length > 0) {
        executeAddKong(seat, selfAct.addKongs[0]);
        return;
      }

      const discardObj = aiChooseDiscard(p);
      discardTile(seat, discardObj);
    }, state.variant === 'duel' ? 460 : 520);
  }

  function discardTile(seat, tileObj) {
    const tok = state.token;
    const p = state.players[seat];
    const idx = p.hand.findIndex((x) => x.uid === tileObj.uid);
    if (idx === -1) return;

    p.hand.splice(idx, 1);
    sortHand(p);
    p.discards.push(tileObj);

    state.lastDiscard = { seat, tileObj };
    state.selectedUid = null;
    state.justDrawnUid = null;
    state.pendingSelfActions = null;
    state.tenpaiDiscardMap = {};
    state.hintUid = null;
    state.hintActionKey = null;
    state.hintMessage = '';
    if (seat === 0) {
      state.waitingTileIds = getWaitingTileIds(p.hand, p.melds.length);
    }

    AudioFX.playDiscard();
    renderAll();

    // 單人自摸練習：無對手，短暫停頓後直接摸下一張！
    if (state.variant === 'solo') {
      state.phase = 'ai-turn';
      setTimeout(() => {
        if (state.token !== tok) return;
        drawForSeat(0, false, false);
      }, 220);
      return;
    }

    // 檢查其餘參戰座位是否可胡／槓／碰／吃
    const claims = evaluateDiscardClaims(seat, tileObj.tile);

    const humanCanHu = claims.huSeats.includes(0);
    const higherPriorityAiHu = claims.huSeats.find(
      (s) => s !== 0 && (!humanCanHu || seatOrderDist(seat, s) < seatOrderDist(seat, 0))
    );

    if (higherPriorityAiHu !== undefined) {
      setTimeout(() => {
        if (state.token !== tok) return;
        declareWin(higherPriorityAiHu, {
          isSelfDraw: false,
          fromSeat: seat,
          winTile: tileObj.tile
        });
      }, 450);
      return;
    }

    const humanHasClaim =
      humanCanHu ||
      claims.pongSeat === 0 ||
      claims.kongSeat === 0 ||
      (claims.chowSeat === 0 && claims.chowCombos.length > 0);

    const aiBlocksHumanChow =
      !humanCanHu &&
      claims.pongSeat !== 0 &&
      claims.kongSeat !== 0 &&
      ((claims.kongSeat !== null && claims.kongSeat !== 0) ||
        (claims.pongSeat !== null && claims.pongSeat !== 0 && aiShouldPong(state.players[claims.pongSeat], tileObj.tile)));

    if (humanHasClaim && !aiBlocksHumanChow) {
      state.phase = 'player-claim';
      state.hintUid = null;
      state.hintActionKey = null;
      state.hintMessage = '';
      state.pendingClaims = {
        fromSeat: seat,
        tileObj,
        canHu: humanCanHu,
        canKong: claims.kongSeat === 0,
        canPong: claims.pongSeat === 0,
        chowCombos: claims.chowSeat === 0 ? claims.chowCombos : [],
        allClaims: claims
      };
      AudioFX.playHint();
      renderAll();
      return;
    }

    resolveAiClaimsOrNextTurn(seat, tileObj, claims);
  }

  function seatOrderDist(fromSeat, targetSeat) {
    const active = getActiveSeats();
    const fIdx = active.indexOf(fromSeat);
    const tIdx = active.indexOf(targetSeat);
    return (tIdx - fIdx + active.length) % active.length;
  }

  function evaluateDiscardClaims(fromSeat, tile) {
    const active = getActiveSeats();
    const fromIdx = active.indexOf(fromSeat);
    const huSeats = [];
    let kongSeat = null;
    let pongSeat = null;
    let chowSeat = null;
    let chowCombos = [];

    for (let step = 1; step < active.length; step++) {
      const s = active[(fromIdx + step) % active.length];
      const p = state.players[s];
      if (canWinHand(p.hand, p.melds.length, tile)) {
        huSeats.push(s);
      }
      const sameCount = p.hand.filter((x) => x.tile.id === tile.id).length;
      if (sameCount >= 3 && getRemainingPlayableWall() > 0) {
        kongSeat = s;
        pongSeat = s;
      } else if (sameCount >= 2) {
        pongSeat = s;
      }
      if (step === 1) {
        const combos = getChowCombos(p.hand, tile);
        if (combos.length > 0) {
          chowSeat = s;
          chowCombos = combos;
        }
      }
    }

    return { huSeats, kongSeat, pongSeat, chowSeat, chowCombos };
  }

  function resolveAiClaimsOrNextTurn(fromSeat, tileObj, claims) {
    const tok = state.token;
    const aiHu = claims.huSeats.find((s) => s !== 0);
    if (aiHu !== undefined) {
      setTimeout(() => {
        if (state.token !== tok) return;
        declareWin(aiHu, { isSelfDraw: false, fromSeat, winTile: tileObj.tile });
      }, 440);
      return;
    }

    if (claims.kongSeat !== null && claims.kongSeat !== 0) {
      setTimeout(() => {
        if (state.token !== tok) return;
        executeOpenKong(claims.kongSeat, fromSeat, tileObj);
      }, 450);
      return;
    }

    if (claims.pongSeat !== null && claims.pongSeat !== 0) {
      const aiPlayer = state.players[claims.pongSeat];
      if (aiShouldPong(aiPlayer, tileObj.tile)) {
        setTimeout(() => {
          if (state.token !== tok) return;
          executePong(claims.pongSeat, fromSeat, tileObj);
        }, 450);
        return;
      }
    }

    if (claims.chowSeat !== null && claims.chowSeat !== 0) {
      const aiPlayer = state.players[claims.chowSeat];
      const chosen = aiShouldChow(aiPlayer, tileObj.tile, claims.chowCombos);
      if (chosen) {
        setTimeout(() => {
          if (state.token !== tok) return;
          executeChow(claims.chowSeat, fromSeat, tileObj, chosen);
        }, 450);
        return;
      }
    }

    const nextSeat = getNextSeat(fromSeat);
    setTimeout(() => {
      if (state.token !== tok) return;
      drawForSeat(nextSeat, false, false);
    }, 340);
  }

  // ---------------- 執行吃、碰、槓 ----------------
  function popDiscardFromRiver(fromSeat, tileObj) {
    const river = state.players[fromSeat].discards;
    const idx = river.findIndex((x) => x.uid === tileObj.uid);
    if (idx !== -1) river.splice(idx, 1);
    state.lastDiscard = null;
  }

  function executePong(seat, fromSeat, tileObj) {
    const tok = state.token;
    const p = state.players[seat];
    popDiscardFromRiver(fromSeat, tileObj);

    const taken = [tileObj.tile];
    for (let k = 0; k < 2; k++) {
      const idx = p.hand.findIndex((x) => x.tile.id === tileObj.tile.id);
      if (idx !== -1) taken.push(p.hand.splice(idx, 1)[0].tile);
    }
    p.melds.push({ type: 'pong', tiles: taken });
    state.currentSeat = seat;
    state.pendingClaims = null;
    AudioFX.playAction();
    showActionToast(`${p.name} 碰！「${tileObj.tile.name}」`);

    if (seat === 0) {
      state.phase = 'player-turn';
      state.selectedUid = null;
      state.hintUid = null;
      state.hintActionKey = null;
      state.hintMessage = '';
      state.pendingSelfActions = { canTsumo: false, ankongs: [], addKongs: [], isKongDraw: false };
      state.tenpaiDiscardMap = getDiscardTenpaiMap(p.hand, p.melds.length);
      renderAll();
    } else {
      state.phase = 'ai-turn';
      renderAll();
      setTimeout(() => {
        if (state.token !== tok) return;
        discardTile(seat, aiChooseDiscard(p));
      }, 500);
    }
  }

  function executeOpenKong(seat, fromSeat, tileObj) {
    const tok = state.token;
    const p = state.players[seat];
    popDiscardFromRiver(fromSeat, tileObj);

    const taken = [tileObj.tile];
    for (let k = 0; k < 3; k++) {
      const idx = p.hand.findIndex((x) => x.tile.id === tileObj.tile.id);
      if (idx !== -1) taken.push(p.hand.splice(idx, 1)[0].tile);
    }
    p.melds.push({ type: 'kong', tiles: taken });
    state.currentSeat = seat;
    state.pendingClaims = null;
    AudioFX.playAction();
    showActionToast(`${p.name} 槓！「${tileObj.tile.name}」`);
    renderAll();

    setTimeout(() => {
      if (state.token !== tok) return;
      drawForSeat(seat, true, true);
    }, 420);
  }

  function executeAnKong(seat, tileId) {
    const tok = state.token;
    const p = state.players[seat];
    const taken = [];
    for (let k = 0; k < 4; k++) {
      const idx = p.hand.findIndex((x) => x.tile.id === tileId);
      if (idx !== -1) taken.push(p.hand.splice(idx, 1)[0].tile);
    }
    p.melds.push({ type: 'ankong', tiles: taken });
    state.pendingSelfActions = null;
    AudioFX.playAction();
    showActionToast(`${p.name} 暗槓！`);
    renderAll();

    setTimeout(() => {
      if (state.token !== tok) return;
      drawForSeat(seat, true, true);
    }, 400);
  }

  function executeAddKong(seat, addKongInfo) {
    const tok = state.token;
    const p = state.players[seat];
    const idx = p.hand.findIndex((x) => x.uid === addKongInfo.tileObj.uid);
    if (idx === -1) return;
    const tileObj = p.hand.splice(idx, 1)[0];
    const meld = p.melds[addKongInfo.meldIndex];
    meld.type = 'kong';
    meld.tiles.push(tileObj.tile);
    state.pendingSelfActions = null;

    const active = getActiveSeats();
    const sIdx = active.indexOf(seat);
    for (let step = 1; step < active.length; step++) {
      const s = active[(sIdx + step) % active.length];
      if (canWinHand(state.players[s].hand, state.players[s].melds.length, tileObj.tile)) {
        if (s === 0) {
          state.phase = 'player-claim';
          state.pendingClaims = {
            fromSeat: seat,
            tileObj,
            canHu: true,
            canKong: false,
            canPong: false,
            chowCombos: [],
            isRobKong: true,
            robResumeSeat: seat
          };
          showActionToast(`${p.name} 補槓「${tileObj.tile.name}」，可搶槓胡！`);
          AudioFX.playHint();
          renderAll();
          return;
        } else {
          declareWin(s, { isSelfDraw: false, fromSeat: seat, winTile: tileObj.tile, isRobKong: true });
          return;
        }
      }
    }

    AudioFX.playAction();
    showActionToast(`${p.name} 補槓！「${tileObj.tile.name}」`);
    renderAll();

    setTimeout(() => {
      if (state.token !== tok) return;
      drawForSeat(seat, true, true);
    }, 420);
  }

  function executeChow(seat, fromSeat, tileObj, pairIds) {
    const tok = state.token;
    const p = state.players[seat];
    popDiscardFromRiver(fromSeat, tileObj);

    const taken = [tileObj.tile];
    pairIds.forEach((id) => {
      const idx = p.hand.findIndex((x) => x.tile.id === id);
      if (idx !== -1) taken.push(p.hand.splice(idx, 1)[0].tile);
    });
    taken.sort(Tiles.compareTiles);
    p.melds.push({ type: 'chow', tiles: taken });
    state.currentSeat = seat;
    state.pendingClaims = null;
    AudioFX.playAction();
    showActionToast(`${p.name} 吃！「${taken.map((t) => t.name).join('')}」`);

    if (seat === 0) {
      state.phase = 'player-turn';
      state.selectedUid = null;
      state.hintUid = null;
      state.hintActionKey = null;
      state.hintMessage = '';
      state.pendingSelfActions = { canTsumo: false, ankongs: [], addKongs: [], isKongDraw: false };
      state.tenpaiDiscardMap = getDiscardTenpaiMap(p.hand, p.melds.length);
      renderAll();
    } else {
      state.phase = 'ai-turn';
      renderAll();
      setTimeout(() => {
        if (state.token !== tok) return;
        discardTile(seat, aiChooseDiscard(p));
      }, 500);
    }
  }

  // ---------------- 胡牌與流局結算 ----------------
  function declareWin(winnerSeat, winInfo) {
    state.phase = 'ended';
    state.pendingClaims = null;
    state.pendingSelfActions = null;

    const activeSeats = getActiveSeats();
    const taiResult = calculateTai(winnerSeat, winInfo);
    const totalPerLoser = BASE_POINTS + taiResult.tai * TAI_POINTS;
    const deltas = [0, 0, 0, 0];

    if (state.variant === 'solo') {
      deltas[0] = totalPerLoser;
      state.players[0].score += totalPerLoser;
      state.soloWins += 1;
      state.dealerStreak += 1;
      if (taiResult.tai > state.soloBestTai) {
        state.soloBestTai = taiResult.tai;
      }
      state.handCount += 1;
    } else {
      if (winInfo.isSelfDraw) {
        for (const s of activeSeats) {
          if (s === winnerSeat) continue;
          let pay = totalPerLoser;
          if (winnerSeat !== state.dealerSeat && s === state.dealerSeat) {
            pay += (1 + state.dealerStreak * 2) * TAI_POINTS;
          }
          deltas[s] -= pay;
          deltas[winnerSeat] += pay;
        }
      } else {
        deltas[winInfo.fromSeat] -= totalPerLoser;
        deltas[winnerSeat] += totalPerLoser;
      }

      for (const s of activeSeats) {
        state.players[s].score += deltas[s];
      }

      const dealerWon = winnerSeat === state.dealerSeat;
      if (dealerWon) {
        state.dealerStreak += 1;
      } else {
        state.dealerStreak = 0;
        const prevDealer = state.dealerSeat;
        const nextDealer = getNextSeat(prevDealer);
        state.dealerSeat = nextDealer;
        if (nextDealer === 0) {
          state.roundWind = (state.roundWind + 1) % 4;
        }
      }
      state.handCount += 1;
    }

    AudioFX.playHu();
    renderAll();

    showResultModal({
      isDraw: false,
      winnerSeat,
      winInfo,
      taiResult,
      deltas
    });
  }

  function handleDrawGame() {
    state.phase = 'ended';
    state.pendingClaims = null;
    state.pendingSelfActions = null;

    if (state.variant === 'solo') {
      state.dealerStreak = 0;
    } else {
      state.dealerStreak += 1;
    }
    state.handCount += 1;
    renderAll();

    showResultModal({
      isDraw: true,
      deltas: [0, 0, 0, 0]
    });
  }

  // ---------------- 畫面渲染 ----------------
  function showActionToast(text) {
    if (!dom.actionToast) return;
    dom.actionToast.textContent = text;
    dom.actionToast.classList.add('is-visible');
    clearTimeout(state.lastActionToast);
    state.lastActionToast = setTimeout(() => {
      dom.actionToast.classList.remove('is-visible');
    }, 1600);
  }

  function renderAll() {
    if (!state.active) return;

    const meta = VARIANT_META[state.variant];
    const remain = getRemainingPlayableWall();

    dom.modeTag.textContent = meta.tag;
    dom.variantBtnText.textContent = meta.short;

    if (state.variant === 'solo') {
      dom.roundInfo.textContent = `第 ${state.handCount} 局・已自摸 ${state.soloWins} 局`;
      dom.wallRemain.textContent = `剩餘可摸 ${remain} 張`;
      dom.centerWind.textContent = '單人自摸';
      dom.centerRemain.textContent = `剩 ${remain} 張`;
      dom.centerTurn.textContent = `最高 ${state.soloBestTai} 台`;
      if (dom.soloStats) {
        dom.soloStats.innerHTML = `
          <span class="pro-solo-stat">第 <strong>${state.handCount}</strong> 局</span>
          <span class="pro-solo-stat">剩餘可摸 <strong>${remain}</strong> 張</span>
          <span class="pro-solo-stat">自摸勝場 <strong>${state.soloWins}</strong></span>
          <span class="pro-solo-stat">最高紀錄 <strong>${state.soloBestTai} 台</strong></span>
        `;
      }
    } else {
      const streakLabel = state.dealerStreak > 0 ? ` 連${state.dealerStreak}` : '';
      dom.roundInfo.textContent = `${WIND_CHARS[state.roundWind]}風圈・第 ${state.handCount} 局（${SEAT_NAMES[state.dealerSeat]}作莊${streakLabel}）`;
      dom.wallRemain.textContent = `剩餘 ${remain} 張`;
      dom.centerWind.textContent = `${WIND_CHARS[state.roundWind]}風`;
      dom.centerRemain.textContent = `剩 ${remain} 張`;
      dom.centerTurn.textContent = `輪到：${SEAT_NAMES[state.currentSeat]}`;
    }

    const activeSeats = getActiveSeats();

    activeSeats.forEach((seat) => {
      const p = state.players[seat];
      const ui = dom.seats[seat];
      const windIdx = getSeatWindIndex(seat);

      ui.wind.textContent = WIND_CHARS[windIdx];
      ui.score.textContent = p.score.toLocaleString();
      ui.dealer.hidden = state.variant === 'solo' ? true : seat !== state.dealerSeat;
      ui.badge.classList.toggle('is-active-turn', state.currentSeat === seat && state.phase !== 'ended');

      ui.flowers.innerHTML = '';
      p.flowers.forEach((f) => {
        const chip = document.createElement('span');
        chip.className = 'pro-flower-chip';
        chip.textContent = f.tile.char;
        chip.title = f.tile.name;
        ui.flowers.appendChild(chip);
      });

      ui.melds.innerHTML = '';
      p.melds.forEach((m) => {
        const grp = document.createElement('div');
        grp.className = 'pro-meld-group';
        m.tiles.forEach((t, idx) => {
          const mini = document.createElement('div');
          mini.className = 'pro-mini-tile';
          if (m.type === 'ankong' && seat !== 0 && idx < 3) {
            mini.classList.add('pro-mini-tile--back');
          } else {
            mini.innerHTML = Tiles.renderTileSVG(t);
            mini.title = t.name;
          }
          grp.appendChild(mini);
        });
        ui.melds.appendChild(grp);
      });

      if (seat !== 0 && ui.backs) {
        ui.backs.innerHTML = '';
        for (let i = 0; i < p.hand.length; i++) {
          const back = document.createElement('span');
          back.className = 'pro-back-tile';
          ui.backs.appendChild(back);
        }
      }

      ui.river.innerHTML = '';
      p.discards.forEach((d) => {
        const tileEl = document.createElement('div');
        tileEl.className = 'pro-river-tile';
        if (state.lastDiscard && state.lastDiscard.tileObj.uid === d.uid) {
          tileEl.classList.add('is-latest');
        }
        tileEl.innerHTML = Tiles.renderTileSVG(d.tile);
        tileEl.title = d.tile.name;
        ui.river.appendChild(tileEl);
      });
    });

    renderPlayerHand();
    renderActionBar();
  }

  function renderPlayerHand() {
    const p = state.players[0];
    dom.playerHand.innerHTML = '';

    const ordered = p.hand.slice();
    let drawnItem = null;
    if (state.justDrawnUid) {
      const dIdx = ordered.findIndex((x) => x.uid === state.justDrawnUid);
      if (dIdx !== -1) {
        drawnItem = ordered.splice(dIdx, 1)[0];
      }
    }
    ordered.sort((a, b) => Tiles.compareTiles(a.tile, b.tile));
    if (drawnItem) ordered.push(drawnItem);

    const canInteract = state.phase === 'player-turn';

    ordered.forEach((item) => {
      const btn = Tiles.createTileElement(item.tile, { extraClass: 'pro-hand-tile' });
      btn.dataset.uid = item.uid;
      if (drawnItem && item.uid === drawnItem.uid) {
        btn.classList.add('is-drawn');
      }
      if (state.selectedUid === item.uid) {
        btn.classList.add('is-selected');
      }
      if (canInteract && state.hintUid === item.uid) {
        btn.classList.add('is-hint');
      }
      if (canInteract && state.tenpaiDiscardMap[item.tile.id]) {
        btn.classList.add('is-tenpai-discard');
      }
      btn.disabled = !canInteract;
      btn.addEventListener('click', () => handlePlayerTileTap(item.uid));
      dom.playerHand.appendChild(btn);
    });

    dom.discardHint.classList.remove('is-hint-msg');
    if (canInteract && state.selectedUid) {
      const sel = p.hand.find((x) => x.uid === state.selectedUid);
      if (sel) {
        const waits = state.tenpaiDiscardMap[sel.tile.id];
        if (waits) {
          const waitNames = waits.map((id) => Tiles.getById(id).name).join('、');
          dom.discardHint.textContent = `打出「${sel.tile.name}」即可聽牌（等 ${waitNames}）`;
        } else {
          dom.discardHint.textContent = `已選「${sel.tile.name}」，再點一次牌或按右側出牌`;
        }
        dom.discardConfirmBtn.hidden = false;
      }
    } else if (state.hintMessage) {
      dom.discardConfirmBtn.hidden = true;
      dom.discardHint.textContent = state.hintMessage;
      dom.discardHint.classList.add('is-hint-msg');
    } else {
      dom.discardConfirmBtn.hidden = true;
      dom.discardHint.textContent = canInteract
        ? '請點選一張牌（點一下抬起、再點一次出牌）'
        : (state.phase === 'player-claim' ? '請選擇上方操作（吃／碰／槓／胡／過）' : `${SEAT_NAMES[state.currentSeat]} 思考中…`);
    }

    if (state.waitingTileIds.length > 0 && state.phase !== 'ended') {
      const names = state.waitingTileIds.map((id) => Tiles.getById(id).name).join('、');
      dom.tenpaiChip.textContent = `已聽牌：等 ${names}`;
      dom.tenpaiChip.hidden = false;
    } else {
      dom.tenpaiChip.hidden = true;
    }
  }

  function handlePlayerTileTap(uid) {
    if (state.phase !== 'player-turn') return;
    const p = state.players[0];
    const item = p.hand.find((x) => x.uid === uid);
    if (!item) return;

    state.hintUid = null;
    state.hintActionKey = null;
    state.hintMessage = '';

    if (state.selectedUid === uid) {
      discardTile(0, item);
    } else {
      state.selectedUid = uid;
      AudioFX.playSelect();
      renderPlayerHand();
    }
  }

  // ---------------- 智慧提示系統 ----------------
  function chooseDeterministicDiscard(player) {
    const baseCounts = handToCounts(player.hand);
    let bestObj = player.hand[0];
    let bestEval = -Infinity;
    const seen = new Set();

    for (const item of player.hand) {
      if (seen.has(item.tile.id)) continue;
      seen.add(item.tile.id);
      const idx = ID_TO_IDX[item.tile.id];
      baseCounts[idx] -= 1;
      const sc = evaluateHandEfficiency(baseCounts);
      baseCounts[idx] += 1;
      if (sc > bestEval) {
        bestEval = sc;
        bestObj = item;
      }
    }
    return bestObj;
  }

  function explainDiscardReason(player, tile) {
    const sameCount = player.hand.filter((x) => x.tile.id === tile.id).length;
    if ((tile.suit === 'wind' || tile.suit === 'dragon') && sameCount === 1) {
      return '單張字牌，較難與其他牌湊成組合';
    }
    if (['wan', 'tong', 'tiao'].includes(tile.suit)) {
      const hasNear = player.hand.some(
        (x) => x.tile.suit === tile.suit && x.tile.value !== tile.value && Math.abs(x.tile.value - tile.value) <= 2
      );
      if (!hasNear && sameCount === 1) {
        return '單張孤牌，附近沒有相鄰數字可搭順子';
      }
      if (tile.value === 1 || tile.value === 9) {
        return '邊緣數字牌，先保留中間較容易搭成順子的牌';
      }
    }
    return '打出這張能保留最多的順子與刻子進張機會';
  }

  function showSmartHint() {
    if (!state.active || state.phase === 'ended') return;

    state.hintUid = null;
    state.hintActionKey = null;
    state.hintMessage = '';

    // 情境 A：輪到電腦出牌
    if (state.phase === 'ai-turn') {
      state.hintMessage = '目前輪到電腦出牌，等輪到您時按提示就會顯示建議喔！';
      renderPlayerHand();
      return;
    }

    const p = state.players[0];

    // 情境 B：輪到玩家回應「吃／碰／槓／胡／過」
    if (state.phase === 'player-claim' && state.pendingClaims) {
      const c = state.pendingClaims;
      AudioFX.playHint();
      if (c.canHu) {
        state.hintActionKey = 'hu';
        state.hintMessage = `提示：這張「${c.tileObj.tile.name}」已經可以胡牌了！建議點選「${c.isRobKong ? '搶槓胡！' : '胡！'}」`;
      } else if (c.canKong) {
        state.hintActionKey = 'kong';
        state.hintMessage = `提示：手上有三張「${c.tileObj.tile.name}」，建議點選「槓」並多補一張牌！`;
      } else if (c.canPong && aiShouldPong(p, c.tileObj.tile)) {
        state.hintActionKey = 'pong';
        state.hintMessage = `提示：建議點選「碰」，把「${c.tileObj.tile.name}」湊成刻子讓牌型更快成形！`;
      } else if (c.chowCombos.length > 0 && aiShouldChow(p, c.tileObj.tile, c.chowCombos)) {
        const bestPair = aiShouldChow(p, c.tileObj.tile, c.chowCombos);
        const trio = [Tiles.getById(bestPair[0]), Tiles.getById(bestPair[1]), c.tileObj.tile].sort(Tiles.compareTiles);
        state.hintActionKey = 'chow';
        state.hintMessage = `提示：建議點選「吃」，湊成「${trio.map((t) => t.name).join('・')}」順子！`;
      } else {
        state.hintActionKey = 'pass';
        state.hintMessage = '提示：建議點選「過」，保留現有牌型自己摸牌會更順手！';
      }
      renderPlayerHand();
      renderActionBar();
      return;
    }

    // 情境 C：輪到玩家出牌（摸牌或吃碰後）
    if (state.phase === 'player-turn') {
      AudioFX.playHint();
      const act = state.pendingSelfActions;

      // 1. 可自摸優先
      if (act && act.canTsumo) {
        state.hintActionKey = 'tsumo';
        state.hintMessage = '提示：已經湊齊胡牌牌型了！請點選上方「自摸！」完成胡牌！';
        renderPlayerHand();
        renderActionBar();
        return;
      }

      // 2. 有可聽牌的出牌
      const tenpaiEntries = Object.entries(state.tenpaiDiscardMap);
      if (tenpaiEntries.length > 0) {
        tenpaiEntries.sort((a, b) => b[1].length - a[1].length);
        const [bestId, waits] = tenpaiEntries[0];
        const targetObj = p.hand.find((x) => x.tile.id === bestId);
        if (targetObj) {
          state.selectedUid = null;
          state.hintUid = targetObj.uid;
          const waitNames = waits.map((id) => Tiles.getById(id).name).join('、');
          state.hintMessage = `提示：建議打出發亮的「${targetObj.tile.name}」，馬上進入聽牌（等 ${waitNames}）！`;
          renderPlayerHand();
          return;
        }
      }

      // 3. 可暗槓或補槓
      if (act && act.ankongs.length > 0) {
        const kTile = Tiles.getById(act.ankongs[0]);
        state.hintActionKey = 'ankong';
        state.hintMessage = `提示：手上有四張「${kTile.name}」，可以點選上方「暗槓」補摸一張牌！`;
        renderPlayerHand();
        renderActionBar();
        return;
      }
      if (act && act.addKongs.length > 0) {
        const kTile = act.addKongs[0].tileObj.tile;
        state.hintActionKey = 'addkong';
        state.hintMessage = `提示：摸到第四張「${kTile.name}」，可以點選上方「補槓」補摸一張牌！`;
        renderPlayerHand();
        renderActionBar();
        return;
      }

      // 4. 一般理牌出牌建議
      const bestObj = chooseDeterministicDiscard(p);
      if (bestObj) {
        const reason = explainDiscardReason(p, bestObj.tile);
        state.selectedUid = null;
        state.hintUid = bestObj.uid;
        state.hintMessage = `提示：建議先打發亮的「${bestObj.tile.name}」（${reason}）`;
        renderPlayerHand();
      }
    }
  }

  function renderActionBar() {
    dom.actionBar.innerHTML = '';
    dom.subPicker.innerHTML = '';
    dom.subPicker.hidden = true;

    const buttons = [];

    if (state.phase === 'player-turn' && state.pendingSelfActions) {
      const act = state.pendingSelfActions;
      if (act.canTsumo) {
        buttons.push({
          key: 'tsumo',
          label: '自摸！',
          cls: 'pro-act-btn--hu',
          onClick: () => {
            const p = state.players[0];
            const winObj = p.hand.find((x) => x.uid === state.justDrawnUid) || p.hand[p.hand.length - 1];
            declareWin(0, {
              isSelfDraw: true,
              fromSeat: 0,
              winTile: winObj.tile,
              isKongDraw: act.isKongDraw,
              isSeaBottom: getRemainingPlayableWall() === 0
            });
          }
        });
      }
      if (act.ankongs.length > 0) {
        buttons.push({
          key: 'ankong',
          label: '暗槓',
          cls: 'pro-act-btn--kong',
          onClick: () => {
            if (act.ankongs.length === 1) {
              executeAnKong(0, act.ankongs[0]);
            } else {
              showSubPicker(act.ankongs.map((id) => ({
                tiles: [Tiles.getById(id)],
                onPick: () => executeAnKong(0, id)
              })));
            }
          }
        });
      }
      if (act.addKongs.length > 0) {
        buttons.push({
          key: 'addkong',
          label: '補槓',
          cls: 'pro-act-btn--kong',
          onClick: () => {
            if (act.addKongs.length === 1) {
              executeAddKong(0, act.addKongs[0]);
            } else {
              showSubPicker(act.addKongs.map((ak) => ({
                tiles: [ak.tileObj.tile],
                onPick: () => executeAddKong(0, ak)
              })));
            }
          }
        });
      }
    }

    if (state.phase === 'player-claim' && state.pendingClaims) {
      const c = state.pendingClaims;
      if (c.canHu) {
        buttons.push({
          key: 'hu',
          label: c.isRobKong ? '搶槓胡！' : '胡！',
          cls: 'pro-act-btn--hu',
          onClick: () => {
            declareWin(0, {
              isSelfDraw: false,
              fromSeat: c.fromSeat,
              winTile: c.tileObj.tile,
              isRobKong: Boolean(c.isRobKong)
            });
          }
        });
      }
      if (c.canKong) {
        buttons.push({
          key: 'kong',
          label: '槓',
          cls: 'pro-act-btn--kong',
          onClick: () => executeOpenKong(0, c.fromSeat, c.tileObj)
        });
      }
      if (c.canPong) {
        buttons.push({
          key: 'pong',
          label: '碰',
          cls: 'pro-act-btn--pong',
          onClick: () => executePong(0, c.fromSeat, c.tileObj)
        });
      }
      if (c.chowCombos.length > 0) {
        buttons.push({
          key: 'chow',
          label: '吃',
          cls: 'pro-act-btn--chow',
          onClick: () => {
            if (c.chowCombos.length === 1) {
              executeChow(0, c.fromSeat, c.tileObj, c.chowCombos[0]);
            } else {
              showSubPicker(c.chowCombos.map((pairIds) => {
                const trio = [Tiles.getById(pairIds[0]), Tiles.getById(pairIds[1]), c.tileObj.tile].sort(Tiles.compareTiles);
                return {
                  tiles: trio,
                  onPick: () => executeChow(0, c.fromSeat, c.tileObj, pairIds)
                };
              }));
            }
          }
        });
      }
      buttons.push({
        key: 'pass',
        label: '過',
        cls: 'pro-act-btn--pass',
        onClick: () => {
          AudioFX.playDeselect();
          const saved = state.pendingClaims;
          state.pendingClaims = null;
          state.hintUid = null;
          state.hintActionKey = null;
          state.hintMessage = '';
          state.phase = 'ai-turn';
          renderAll();
          if (saved.isRobKong) {
            drawForSeat(saved.robResumeSeat, true, true);
          } else {
            resolveAiClaimsOrNextTurn(saved.fromSeat, saved.tileObj, saved.allClaims);
          }
        }
      });
    }

    dom.actionBar.hidden = buttons.length === 0;
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `pro-act-btn ${b.cls}`;
      if (state.hintActionKey && state.hintActionKey === b.key) {
        el.classList.add('is-hint');
      }
      el.textContent = b.label;
      el.addEventListener('click', b.onClick);
      dom.actionBar.appendChild(el);
    });
  }

  function showSubPicker(options) {
    dom.subPicker.innerHTML = '';
    const title = document.createElement('span');
    title.className = 'pro-sub-picker__label';
    title.textContent = '請選擇組合：';
    dom.subPicker.appendChild(title);

    options.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pro-combo-btn';
      opt.tiles.forEach((t) => {
        const mini = document.createElement('span');
        mini.className = 'pro-combo-tile';
        mini.innerHTML = Tiles.renderTileSVG(t);
        btn.appendChild(mini);
      });
      btn.addEventListener('click', () => {
        dom.subPicker.hidden = true;
        opt.onPick();
      });
      dom.subPicker.appendChild(btn);
    });
    dom.subPicker.hidden = false;
  }

  // ---------------- 結算與規則視窗 ----------------
  function showResultModal({ isDraw, winnerSeat, winInfo, taiResult, deltas }) {
    const activeSeats = getActiveSeats();

    if (isDraw) {
      dom.resultBadge.textContent = state.variant === 'solo' ? '本輪練習結束' : '本局流局';
      dom.resultBadge.className = 'pro-result-badge pro-result-badge--draw';
      if (state.variant === 'solo') {
        const waits = state.waitingTileIds;
        dom.resultTitle.textContent = waits.length > 0 ? '已達聽牌，差臨門一腳！' : '可摸牌數已用完，再來一局！';
        dom.resultHand.innerHTML = '';
        dom.resultTaiList.innerHTML = waits.length > 0
          ? `<span class="pro-tai-chip">本局已聽牌：等 ${waits.map((id) => Tiles.getById(id).name).join('、')}</span>`
          : '<span class="pro-tai-chip">慢慢組牌找順子與刻子，下一局會更順手！</span>';
      } else {
        dom.resultTitle.textContent = '海底保留牌已盡・流局連莊';
        dom.resultHand.innerHTML = '';
        dom.resultTaiList.innerHTML = '<span class="pro-tai-chip">本局無勝負，下局由原莊家連莊</span>';
      }
    } else {
      const winner = state.players[winnerSeat];
      const winTypeText = winInfo.isSelfDraw
        ? '自摸！'
        : (winInfo.isRobKong ? `搶槓胡（${SEAT_NAMES[winInfo.fromSeat]}放槍）` : `胡牌！（${SEAT_NAMES[winInfo.fromSeat]}放槍）`);
      dom.resultBadge.textContent = `${winner.name} ${winTypeText}`;
      dom.resultBadge.className = 'pro-result-badge';
      dom.resultTitle.textContent = `共 ${taiResult.tai} 台（底 ${BASE_POINTS} / 台 ${TAI_POINTS}）`;

      dom.resultHand.innerHTML = '';
      winner.melds.forEach((m) => {
        const grp = document.createElement('div');
        grp.className = 'pro-result-group';
        m.tiles.forEach((t) => {
          const el = document.createElement('span');
          el.className = 'pro-result-tile';
          el.innerHTML = Tiles.renderTileSVG(t);
          grp.appendChild(el);
        });
        dom.resultHand.appendChild(grp);
      });

      const handGrp = document.createElement('div');
      handGrp.className = 'pro-result-group';
      const displayHand = winner.hand.map((x) => x.tile);
      if (!winInfo.isSelfDraw && winInfo.winTile) {
        displayHand.push(winInfo.winTile);
      }
      displayHand.sort(Tiles.compareTiles);
      let winHighlighted = false;
      displayHand.forEach((t) => {
        const el = document.createElement('span');
        el.className = 'pro-result-tile';
        if (!winHighlighted && winInfo.winTile && t.id === winInfo.winTile.id) {
          el.classList.add('is-win-tile');
          winHighlighted = true;
        }
        el.innerHTML = Tiles.renderTileSVG(t);
        handGrp.appendChild(el);
      });
      dom.resultHand.appendChild(handGrp);

      dom.resultTaiList.innerHTML = taiResult.items
        .map((it) => `<span class="pro-tai-chip">${it.name}${it.tai > 0 ? ` +${it.tai}台` : ''}</span>`)
        .join('');
    }

    if (state.variant === 'solo') {
      const d0 = deltas[0];
      dom.resultScores.innerHTML = `
        <div class="pro-score-row">
          <span class="pro-score-row__name">本局得分</span>
          <span class="pro-score-row__delta ${d0 > 0 ? 'is-plus' : ''}">${d0 > 0 ? `+${d0.toLocaleString()}` : '±0'}</span>
          <strong class="pro-score-row__total">${state.players[0].score.toLocaleString()}</strong>
        </div>
        <div class="pro-score-row">
          <span class="pro-score-row__name">自摸勝場 / 最高台</span>
          <strong class="pro-score-row__total">${state.soloWins} 勝・${state.soloBestTai} 台</strong>
        </div>
      `;
    } else {
      dom.resultScores.innerHTML = activeSeats
        .map((seat) => {
          const p = state.players[seat];
          const d = deltas[seat];
          const dText = d > 0 ? `+${d.toLocaleString()}` : (d < 0 ? d.toLocaleString() : '±0');
          const cls = d > 0 ? 'is-plus' : (d < 0 ? 'is-minus' : '');
          return `
            <div class="pro-score-row">
              <span class="pro-score-row__name">${p.name}</span>
              <span class="pro-score-row__delta ${cls}">${dText}</span>
              <strong class="pro-score-row__total">${p.score.toLocaleString()}</strong>
            </div>
          `;
        })
        .join('');
    }

    dom.resultModal.hidden = false;
  }

  function hideResultModal() {
    if (dom.resultModal) dom.resultModal.hidden = true;
  }

  function stop() {
    state.token += 1;
    state.active = false;
    hideResultModal();
    if (dom.rulesModal) dom.rulesModal.hidden = true;
  }

  function bindEvents() {
    dom.variantBtn.addEventListener('click', () => {
      AudioFX.playSelect();
      const order = ['duel', 'solo', 'four'];
      const next = order[(order.indexOf(state.variant) + 1) % order.length];
      if (global.MahjongApp && global.MahjongApp.syncProVariant) {
        global.MahjongApp.syncProVariant(next);
      }
      startNewMatch(next);
    });

    dom.hintBtn.addEventListener('click', showSmartHint);

    document.getElementById('pro-restart-btn').addEventListener('click', () => {
      AudioFX.playSelect();
      startHand();
    });

    document.getElementById('pro-rules-btn').addEventListener('click', () => {
      AudioFX.playSelect();
      dom.rulesModal.hidden = false;
    });

    document.getElementById('pro-rules-close-btn').addEventListener('click', () => {
      AudioFX.playSelect();
      dom.rulesModal.hidden = true;
    });

    dom.discardConfirmBtn.addEventListener('click', () => {
      if (state.phase !== 'player-turn' || !state.selectedUid) return;
      const item = state.players[0].hand.find((x) => x.uid === state.selectedUid);
      if (item) discardTile(0, item);
    });

    dom.resultNextBtn.addEventListener('click', () => {
      AudioFX.playSelect();
      startHand();
    });

    dom.resultHomeBtn.addEventListener('click', () => {
      AudioFX.playSelect();
      stop();
      if (global.MahjongApp && global.MahjongApp.goHome) {
        global.MahjongApp.goHome();
      }
    });
  }

  function init() {
    cacheDom();
    bindEvents();
  }

  global.ProMahjong = {
    init,
    setVariant,
    getVariant,
    startNewMatch,
    stop
  };
})(window);
