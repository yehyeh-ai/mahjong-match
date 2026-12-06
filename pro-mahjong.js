/**
 * 麻將配對 — 專業模式：台灣 16 張四人麻將（1 人對戰 3 家電腦）
 * 支援：完整 144 張牌、東南西北風、自動補花、吃／碰／明槓／暗槓／補槓、聽牌提示、自摸／榮胡／搶槓、莊家連莊與台數結算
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
  const BASE_POINTS = 300;
  const TAI_POINTS = 100;

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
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

    // 嘗試刻子
    if (counts[i] >= 3) {
      counts[i] -= 3;
      if (extractMeldsFast(counts, remainingMelds - 1, i)) {
        counts[i] += 3;
        return true;
      }
      counts[i] += 3;
    }

    // 嘗試順子（僅萬、筒、條）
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
    for (let i = 0; i < 34; i++) {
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

  // ---------------- 台灣 16 張台數計算 ----------------
  function calculateTai(winnerSeat, winInfo) {
    const p = state.players[winnerSeat];
    const counts = handToCounts(p.hand);
    if (!winInfo.isSelfDraw && winInfo.winTile) {
      counts[ID_TO_IDX[winInfo.winTile.id]] += 1;
    }

    const decomps = findWinningDecompositions(counts, p.melds.length);
    const seatWindIdx = (winnerSeat - state.dealerSeat + 4) % 4; // 0:東 1:南 2:西 3:北
    const roundWindIdx = state.roundWind; // 0..3

    // 判斷是否門清（吃、碰、明槓皆破門清；暗槓不破門清）
    const hasOpenMeld = p.melds.some((m) => m.type !== 'ankong');
    const isMenQing = !hasOpenMeld;

    // 聽牌數判定是否獨聽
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

      // 莊家與連莊台（贏家為莊家，或放槍者為莊家）
      const dealerInvolved = winnerSeat === state.dealerSeat || (!winInfo.isSelfDraw && winInfo.fromSeat === state.dealerSeat);
      if (dealerInvolved) {
        add('莊家', 1);
        if (state.dealerStreak > 0) {
          add(`連 ${state.dealerStreak} 拉 ${state.dealerStreak}`, state.dealerStreak * 2);
        }
      }

      // 門清 / 自摸 / 門清一摸三
      if (isMenQing && winInfo.isSelfDraw) {
        add('門清一摸三', 3);
      } else {
        if (isMenQing) add('門清', 1);
        if (winInfo.isSelfDraw) add('自摸', 1);
      }

      if (winInfo.isKongDraw && winInfo.isSelfDraw) add('槓上開花', 1);
      if (winInfo.isRobKong) add('搶槓', 1);
      if (winInfo.isSeaBottom && winInfo.isSelfDraw) add('海底撈月', 1);

      // 整理全部 5 組面子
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
      const targetFlowerVal = seatWindIdx + 1; // 東=1, 南=2, 西=3, 北=4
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

      if (allPongs) {
        add('碰碰胡', 4);
      }

      if (allChows && !hasHonor && p.flowers.length === 0 && !winInfo.isSelfDraw && !isSingleWait) {
        add('平胡', 2);
      }

      if (isSingleWait) {
        add('獨聽', 1);
      }

      // 全求人：5 組全明副露且榮胡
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

    // 1. 優先計算完整刻子
    for (let i = 0; i < 34; i++) {
      if (c[i] >= 3) {
        score += 36;
        c[i] -= 3;
      }
    }
    // 2. 計算完整順子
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
    // 3. 剩餘對子與搭子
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
    // 4. 孤張價值（中張 > 邊張 > 孤字牌）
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
    // 若有可聽牌的出牌，優先選擇聽牌張數最多的打法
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
      // 微小隨機擾動避免死板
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
    // 字牌刻子或提升明顯時碰牌
    const isHonor = tile.suit === 'wind' || tile.suit === 'dragon';
    return isHonor ? after >= before - 2 : after > before + 6;
  }

  function aiShouldChow(player, tile, combos) {
    if (combos.length === 0) return null;
    const before = evaluateHandEfficiency(handToCounts(player.hand));
    let bestCombo = null;
    let bestGain = 8; // 門檻較高，避免亂吃拆牌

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
    token: 0,
    wall: [],
    players: [], // 0:你, 1:下家(右), 2:對家(上), 3:上家(左)
    dealerSeat: 0,
    dealerStreak: 0,
    roundWind: 0, // 0東 1南 2西 3北
    handCount: 1,
    currentSeat: 0,
    phase: 'idle', // 'player-turn' | 'player-claim' | 'ai-turn' | 'ended'
    selectedUid: null,
    justDrawnUid: null,
    lastDiscard: null, // { seat, tileObj }
    pendingClaims: null,
    pendingSelfActions: null,
    lastActionToast: null,
    tenpaiDiscardMap: {},
    waitingTileIds: []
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
      melds: [], // { type: 'chow'|'pong'|'kong'|'ankong', tiles: [Tile...] }
      flowers: [],
      discards: []
    }));
  }

  // ---------------- DOM 參照 ----------------
  const dom = {};

  function cacheDom() {
    dom.screen = document.getElementById('pro-screen');
    dom.roundInfo = document.getElementById('pro-round-info');
    dom.wallRemain = document.getElementById('pro-wall-remain');
    dom.centerWind = document.getElementById('pro-center-wind');
    dom.centerRemain = document.getElementById('pro-center-remain');
    dom.centerTurn = document.getElementById('pro-center-turn');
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

    // 結算與規則視窗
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
  function startNewMatch() {
    state.dealerSeat = 0;
    state.dealerStreak = 0;
    state.roundWind = 0;
    state.handCount = 1;
    state.players = createInitialPlayers(false);
    startHand();
  }

  function startHand() {
    state.token += 1;
    const tok = state.token;
    state.active = true;
    state.players = createInitialPlayers(true);
    state.wall = shuffle(Tiles.createProDeck());
    state.currentSeat = state.dealerSeat;
    state.phase = 'ai-turn';
    state.selectedUid = null;
    state.justDrawnUid = null;
    state.lastDiscard = null;
    state.pendingClaims = null;
    state.pendingSelfActions = null;
    state.tenpaiDiscardMap = {};
    state.waitingTileIds = [];

    hideResultModal();

    // 發 16 張給四家，莊家多拿 1 張
    for (let r = 0; r < 16; r++) {
      for (let s = 0; s < 4; s++) {
        const seat = (state.dealerSeat + s) % 4;
        state.players[seat].hand.push(state.wall.shift());
      }
    }
    const dealerFirstDraw = state.wall.shift();
    state.players[state.dealerSeat].hand.push(dealerFirstDraw);
    state.justDrawnUid = dealerFirstDraw.uid;

    // 開局四家自動補花
    let flowerReplaced = false;
    for (let s = 0; s < 4; s++) {
      const seat = (state.dealerSeat + s) % 4;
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
    if (flowerReplaced) {
      showActionToast('開局自動補花完成！');
    } else {
      showActionToast(`${WIND_CHARS[state.roundWind]}風圈・${SEAT_NAMES[state.dealerSeat]}作莊`);
    }

    setTimeout(() => {
      if (state.token !== tok) return;
      enterTurnAfterDraw(state.dealerSeat, false);
    }, 520);
  }

  function sortHand(player) {
    player.hand.sort((a, b) => Tiles.compareTiles(a.tile, b.tile));
  }

  function getRemainingPlayableWall() {
    return Math.max(0, state.wall.length - DEAD_WALL_COUNT);
  }

  function drawForSeat(seat, fromTail = false, isKongDraw = false) {
    const tok = state.token;
    if (state.wall.length <= DEAD_WALL_COUNT) {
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
      }, 420);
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
      ankongs: [], // tileId[]
      addKongs: [] // { meldIndex, tileObj }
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
      // 玩家回合
      state.phase = 'player-turn';
      state.selectedUid = null;
      state.pendingSelfActions = { ...selfAct, isKongDraw };
      state.tenpaiDiscardMap = getDiscardTenpaiMap(p.hand, p.melds.length);
      renderAll();
      return;
    }

    // 電腦回合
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
    }, 520);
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
    if (seat === 0) {
      state.waitingTileIds = getWaitingTileIds(p.hand, p.melds.length);
    }

    AudioFX.playDiscard();
    renderAll();

    // 檢查其餘三家是否可胡／槓／碰／吃
    const claims = evaluateDiscardClaims(seat, tileObj.tile);

    // 1. 先檢查胡牌（依逆時針順位）
    const humanCanHu = claims.huSeats.includes(0);
    const higherPriorityAiHu = claims.huSeats.find((s) => s !== 0 && (!humanCanHu || seatOrderDist(seat, s) < seatOrderDist(seat, 0)));

    if (higherPriorityAiHu !== undefined) {
      setTimeout(() => {
        if (state.token !== tok) return;
        declareWin(higherPriorityAiHu, {
          isSelfDraw: false,
          fromSeat: seat,
          winTile: tileObj.tile
        });
      }, 480);
      return;
    }

    const humanHasClaim =
      humanCanHu ||
      claims.pongSeat === 0 ||
      claims.kongSeat === 0 ||
      (claims.chowSeat === 0 && claims.chowCombos.length > 0);

    // 若玩家只能吃，但有 AI 想碰／槓，則 AI 碰／槓優先
    const aiBlocksHumanChow =
      !humanCanHu &&
      claims.pongSeat !== 0 &&
      claims.kongSeat !== 0 &&
      ((claims.kongSeat !== null && claims.kongSeat !== 0) ||
        (claims.pongSeat !== null && claims.pongSeat !== 0 && aiShouldPong(state.players[claims.pongSeat], tileObj.tile)));

    if (humanHasClaim && !aiBlocksHumanChow) {
      state.phase = 'player-claim';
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
    return (targetSeat - fromSeat + 4) % 4;
  }

  function evaluateDiscardClaims(fromSeat, tile) {
    const huSeats = [];
    let kongSeat = null;
    let pongSeat = null;
    let chowSeat = null;
    let chowCombos = [];

    for (let step = 1; step <= 3; step++) {
      const s = (fromSeat + step) % 4;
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
    // 其他 AI 胡牌
    const aiHu = claims.huSeats.find((s) => s !== 0);
    if (aiHu !== undefined) {
      setTimeout(() => {
        if (state.token !== tok) return;
        declareWin(aiHu, { isSelfDraw: false, fromSeat, winTile: tileObj.tile });
      }, 460);
      return;
    }

    // AI 明槓 / 碰
    if (claims.kongSeat !== null && claims.kongSeat !== 0) {
      setTimeout(() => {
        if (state.token !== tok) return;
        executeOpenKong(claims.kongSeat, fromSeat, tileObj);
      }, 480);
      return;
    }

    if (claims.pongSeat !== null && claims.pongSeat !== 0) {
      const aiPlayer = state.players[claims.pongSeat];
      if (aiShouldPong(aiPlayer, tileObj.tile)) {
        setTimeout(() => {
          if (state.token !== tok) return;
          executePong(claims.pongSeat, fromSeat, tileObj);
        }, 480);
        return;
      }
    }

    // AI 下家吃牌
    if (claims.chowSeat !== null && claims.chowSeat !== 0) {
      const aiPlayer = state.players[claims.chowSeat];
      const chosen = aiShouldChow(aiPlayer, tileObj.tile, claims.chowCombos);
      if (chosen) {
        setTimeout(() => {
          if (state.token !== tok) return;
          executeChow(claims.chowSeat, fromSeat, tileObj, chosen);
        }, 480);
        return;
      }
    }

    // 無人吃碰槓 → 下家摸牌
    const nextSeat = (fromSeat + 1) % 4;
    setTimeout(() => {
      if (state.token !== tok) return;
      drawForSeat(nextSeat, false, false);
    }, 380);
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
      state.pendingSelfActions = { canTsumo: false, ankongs: [], addKongs: [], isKongDraw: false };
      state.tenpaiDiscardMap = getDiscardTenpaiMap(p.hand, p.melds.length);
      renderAll();
    } else {
      state.phase = 'ai-turn';
      renderAll();
      setTimeout(() => {
        if (state.token !== tok) return;
        discardTile(seat, aiChooseDiscard(p));
      }, 550);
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
    }, 450);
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
    }, 450);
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

    // 檢查其他家搶槓胡
    for (let step = 1; step <= 3; step++) {
      const s = (seat + step) % 4;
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
    }, 450);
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
      state.pendingSelfActions = { canTsumo: false, ankongs: [], addKongs: [], isKongDraw: false };
      state.tenpaiDiscardMap = getDiscardTenpaiMap(p.hand, p.melds.length);
      renderAll();
    } else {
      state.phase = 'ai-turn';
      renderAll();
      setTimeout(() => {
        if (state.token !== tok) return;
        discardTile(seat, aiChooseDiscard(p));
      }, 550);
    }
  }

  // ---------------- 胡牌與流局結算 ----------------
  function declareWin(winnerSeat, winInfo) {
    state.phase = 'ended';
    state.pendingClaims = null;
    state.pendingSelfActions = null;

    const winner = state.players[winnerSeat];
    const taiResult = calculateTai(winnerSeat, winInfo);
    const totalPerLoser = BASE_POINTS + taiResult.tai * TAI_POINTS;
    const deltas = [0, 0, 0, 0];

    if (winInfo.isSelfDraw) {
      for (let s = 0; s < 4; s++) {
        if (s === winnerSeat) continue;
        // 若自己非莊家但其中一家是莊家，莊家多付莊家台+連莊台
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

    for (let s = 0; s < 4; s++) {
      state.players[s].score += deltas[s];
    }

    AudioFX.playHu();
    renderAll();

    // 準備下一局莊家狀態
    const dealerWon = winnerSeat === state.dealerSeat;
    if (dealerWon) {
      state.dealerStreak += 1;
    } else {
      state.dealerStreak = 0;
      const prevDealer = state.dealerSeat;
      state.dealerSeat = (state.dealerSeat + 1) % 4;
      if (prevDealer === 3) {
        state.roundWind = (state.roundWind + 1) % 4;
      }
    }
    state.handCount += 1;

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
    state.dealerStreak += 1; // 台灣麻將流局連莊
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
    }, 1700);
  }

  function renderAll() {
    if (!state.active) return;

    const remain = getRemainingPlayableWall();
    const streakLabel = state.dealerStreak > 0 ? ` 連${state.dealerStreak}` : '';
    dom.roundInfo.textContent = `${WIND_CHARS[state.roundWind]}風圈・第 ${state.handCount} 局（${SEAT_NAMES[state.dealerSeat]}作莊${streakLabel}）`;
    dom.wallRemain.textContent = `剩餘 ${remain} 張`;
    dom.centerWind.textContent = `${WIND_CHARS[state.roundWind]}風`;
    dom.centerRemain.textContent = `剩 ${remain} 張`;
    dom.centerTurn.textContent = `輪到：${SEAT_NAMES[state.currentSeat]}`;

    // 渲染四家資訊、花牌、副露、牌河
    state.players.forEach((p, seat) => {
      const ui = dom.seats[seat];
      const windIdx = (seat - state.dealerSeat + 4) % 4;

      ui.wind.textContent = WIND_CHARS[windIdx];
      ui.score.textContent = p.score.toLocaleString();
      ui.dealer.hidden = seat !== state.dealerSeat;
      ui.badge.classList.toggle('is-active-turn', state.currentSeat === seat && state.phase !== 'ended');

      // 花牌
      ui.flowers.innerHTML = '';
      p.flowers.forEach((f) => {
        const chip = document.createElement('span');
        chip.className = 'pro-flower-chip';
        chip.textContent = f.tile.char;
        chip.title = f.tile.name;
        ui.flowers.appendChild(chip);
      });

      // 副露（吃／碰／槓）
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

      // 電腦暗牌背面顯示
      if (seat !== 0 && ui.backs) {
        ui.backs.innerHTML = '';
        const count = p.hand.length;
        for (let i = 0; i < count; i++) {
          const back = document.createElement('span');
          back.className = 'pro-back-tile';
          ui.backs.appendChild(back);
        }
      }

      // 牌河（棄牌區）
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

    // 整理顯示順序：已排序手牌 + 剛摸進來的牌放最右邊並空出明顯間距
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
      if (canInteract && state.tenpaiDiscardMap[item.tile.id]) {
        btn.classList.add('is-tenpai-discard');
      }
      btn.disabled = !canInteract;
      btn.addEventListener('click', () => handlePlayerTileTap(item.uid));
      dom.playerHand.appendChild(btn);
    });

    // 更新聽牌提示與出牌按鈕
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

    if (state.selectedUid === uid) {
      // 第二次點擊同一張牌 → 出牌
      discardTile(0, item);
    } else {
      state.selectedUid = uid;
      AudioFX.playSelect();
      renderPlayerHand();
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
          label: '暗槓',
          cls: 'pro-act-btn--kong',
          onClick: () => {
            if (act.ankongs.length === 1) {
              executeAnKong(0, act.ankongs[0]);
            } else {
              showKongSubPicker(act.ankongs.map((id) => ({
                label: Tiles.getById(id).name,
                tiles: [Tiles.getById(id)],
                onPick: () => executeAnKong(0, id)
              })));
            }
          }
        });
      }
      if (act.addKongs.length > 0) {
        buttons.push({
          label: '補槓',
          cls: 'pro-act-btn--kong',
          onClick: () => {
            if (act.addKongs.length === 1) {
              executeAddKong(0, act.addKongs[0]);
            } else {
              showKongSubPicker(act.addKongs.map((ak) => ({
                label: ak.tileObj.tile.name,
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
          label: '槓',
          cls: 'pro-act-btn--kong',
          onClick: () => executeOpenKong(0, c.fromSeat, c.tileObj)
        });
      }
      if (c.canPong) {
        buttons.push({
          label: '碰',
          cls: 'pro-act-btn--pong',
          onClick: () => executePong(0, c.fromSeat, c.tileObj)
        });
      }
      if (c.chowCombos.length > 0) {
        buttons.push({
          label: '吃',
          cls: 'pro-act-btn--chow',
          onClick: () => {
            if (c.chowCombos.length === 1) {
              executeChow(0, c.fromSeat, c.tileObj, c.chowCombos[0]);
            } else {
              showKongSubPicker(c.chowCombos.map((pairIds) => {
                const trio = [Tiles.getById(pairIds[0]), Tiles.getById(pairIds[1]), c.tileObj.tile].sort(Tiles.compareTiles);
                return {
                  label: trio.map((t) => t.name).join(''),
                  tiles: trio,
                  onPick: () => executeChow(0, c.fromSeat, c.tileObj, pairIds)
                };
              }));
            }
          }
        });
      }
      buttons.push({
        label: '過',
        cls: 'pro-act-btn--pass',
        onClick: () => {
          AudioFX.playDeselect();
          const saved = state.pendingClaims;
          state.pendingClaims = null;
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
      el.textContent = b.label;
      el.addEventListener('click', b.onClick);
      dom.actionBar.appendChild(el);
    });
  }

  function showKongSubPicker(options) {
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
    if (isDraw) {
      dom.resultBadge.textContent = '本局流局';
      dom.resultBadge.className = 'pro-result-badge pro-result-badge--draw';
      dom.resultTitle.textContent = '海底保留牌已盡・流局連莊';
      dom.resultHand.innerHTML = '';
      dom.resultTaiList.innerHTML = '<span class="pro-tai-chip">四家無勝負，下局由原莊家連莊</span>';
    } else {
      const winner = state.players[winnerSeat];
      const winTypeText = winInfo.isSelfDraw
        ? '自摸！'
        : (winInfo.isRobKong ? `搶槓胡（${SEAT_NAMES[winInfo.fromSeat]}放槍）` : `胡牌！（${SEAT_NAMES[winInfo.fromSeat]}放槍）`);
      dom.resultBadge.textContent = `${winner.name} ${winTypeText}`;
      dom.resultBadge.className = 'pro-result-badge';
      dom.resultTitle.textContent = `共 ${taiResult.tai} 台（底 ${BASE_POINTS} / 台 ${TAI_POINTS}）`;

      // 展示胡牌手牌與副露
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

      // 台數明細
      dom.resultTaiList.innerHTML = taiResult.items
        .map((it) => `<span class="pro-tai-chip">${it.name}${it.tai > 0 ? ` +${it.tai}台` : ''}</span>`)
        .join('');
    }

    // 四家分數變化
    dom.resultScores.innerHTML = state.players
      .map((p, idx) => {
        const d = deltas[idx];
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
    startNewMatch,
    stop
  };
})(window);
