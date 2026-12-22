// 行き詰まりの判定。
//
// 「裏向きのカードを、あと1枚でもめくれる手順が残っているか」を調べる。
// クリアするには裏向きのカードをすべてめくる必要があるので、
// もう1枚もめくれないなら、その盤面からクリアすることはできない。
//
// 考え方
//   ・山札は1枚ずつ何度でもめくれるので、山札とめくり札のカードは、どれもいつでも使える。
//   ・♥8と♦8のように、数字と色が同じカードが場札に2枚出ていて、片方だけにカードが載っているなら、
//     載っているカードはもう片方へいつでも移せる。だから、どの列にあるかは気にしなくてよい。
//     「数字と色ごとに、上に何も載っていないカードが何枚あるか」だけを数えれば足りる。
// 裏向きのカードの中身は、判定に使わない。

const Stuck = (Rules => {
  'use strict';

  // カードの居場所
  const HIDDEN = 0;       // 場札の裏向き。中身は見ない
  const STOCK = 1;        // 山札かめくり札
  const HOME = 2;         // 組札
  const STACKED = 3;      // 場札で、ほかの表向きのカードの上に載っている
  const ON_HIDDEN = 4;    // 場札で、裏向きのカードのすぐ上にある。これが動けば1枚めくれる
  const BOTTOM = 5;       // 場札で、裏向きのカードがない列の一番奥にある

  const CARDS = Array.from({ length: 52 }, (_, card) => card);
  const RANK = CARDS.map(Rules.rankOf);
  const SUIT = CARDS.map(Rules.suitOf);
  const RED = CARDS.map(card => Rules.isRed(card) ? 1 : 0);
  const GROUP = CARDS.map(card => RANK[card] * 2 + RED[card]);               // 数字と色が同じカードの組
  const PARENT = CARDS.map(card => (RANK[card] + 1) * 2 + 1 - RED[card]);    // このカードを載せられる相手の組

  // 組ごとに、「上に何も載っていない場札のカード」が何枚あるかを数える。
  function countBare(place) {
    const bare = new Int8Array(30);
    for (let card = 0; card < 52; card++) {
      if (place[card] < STACKED) continue;
      bare[GROUP[card]]++;
      if (place[card] === STACKED) bare[PARENT[card]]--;
    }
    return bare;
  }

  // 組札に置いたきりでも困らないカードか。
  // 場札に残す意味があるのは、色違いで数字が1つ小さいカードを載せるときだけ。
  // そのカードもすぐ組札に置けるほど組札が進んでいれば、残しておく必要はない。
  function neverNeeded(card, home) {
    for (let suit = 0; suit < 4; suit++) {
      if (suit === SUIT[card]) continue;
      const sameColor = RED[suit * 13] === RED[card];
      if (home[suit] < RANK[card] - (sameColor ? 3 : 2)) return false;
    }
    return true;
  }

  // 今すぐ組札に置けて、置いたきりでも困らないカードを1枚探す。なければ-1。
  function findFreeCard(place, home, bare) {
    for (let suit = 0; suit < 4; suit++) {
      if (home[suit] === 13) continue;
      const card = suit * 13 + home[suit];
      const usable = place[card] === STOCK || (place[card] >= STACKED && bare[GROUP[card]] > 0);
      if (usable && neverNeeded(card, home)) return card;
    }
    return -1;
  }

  // 山札のカードを組札に置く意味があるのは、その先にある同じマークのカードが場札に出ているときだけ。
  function leadsToTableau(place, card) {
    const end = SUIT[card] * 13 + 13;
    let next = card + 1;
    while (next < end && place[next] === STOCK) next++;
    return next < end && place[next] >= STACKED;
  }

  const REST = 100;            // 盤面をいくつ調べるごとに、区切りを入れるか

  // 裏向きのカードをまだめくれるかを、少しずつ調べる。nextを呼ぶたびに少し進み、終わると答えが出る。
  // 答えは'yes'、'no'、'unknown'（limitまで調べても決まらない）のどれか。
  function* search(game, limit = 200000) {
    const seen = new Set();      // 調べた盤面
    const queue = [];            // これから調べる盤面
    let flipped = false;

    function add(place, home, emptyColumns) {
      let bare = countBare(place);
      for (let card = findFreeCard(place, home, bare); card !== -1; card = findFreeCard(place, home, bare)) {
        if (place[card] === ON_HIDDEN) { flipped = true; return; }
        if (place[card] === BOTTOM) emptyColumns++;
        place[card] = HOME;
        home[SUIT[card]]++;
        bare = countBare(place);
      }
      const key = String.fromCharCode.apply(null, place);
      if (seen.has(key)) return;
      seen.add(key);
      queue.push({ place, home, emptyColumns, bare });
    }

    // 今の盤面を、カードごとの居場所に書き直す
    const start = new Uint8Array(52);      // 書き込まなかったカードは、HIDDENのまま
    let startEmpty = 0;
    for (const card of [...game.stock, ...game.waste]) start[card] = STOCK;
    game.foundation.forEach((count, suit) => start.fill(HOME, suit * 13, suit * 13 + count));
    for (const { down, up } of game.tableau) {
      if (up.length === 0) startEmpty++;
      up.forEach((card, i) => { start[card] = i > 0 ? STACKED : down.length > 0 ? ON_HIDDEN : BOTTOM; });
    }
    add(start, [...game.foundation], startEmpty);

    // 1手ずつ進めた盤面を、同じものは1回だけにして、すべて調べる
    for (let i = 0; i < queue.length && !flipped; i++) {
      if (seen.size > limit) return 'unknown';
      if (i % REST === REST - 1) yield;
      const now = queue[i], bare = now.bare;
      const isBare = card => bare[GROUP[card]] > 0;                            // 上に何も載っていない状態にできる
      const hasRoom = card => RANK[card] === 13 ? now.emptyColumns > 0 : bare[PARENT[card]] > 0;    // 場札に置ける
      const fitsHome = card => now.home[SUIT[card]] === RANK[card] - 1;         // 組札の次の数字

      const move = (card, to, homeChange, emptyChange) => {
        const place = now.place.slice(), home = now.home.slice();
        place[card] = to;
        home[SUIT[card]] += homeChange;
        add(place, home, now.emptyColumns + emptyChange);
      };
      const moveToTableau = (card, homeChange) => RANK[card] === 13
        ? move(card, BOTTOM, homeChange, -1)
        : move(card, STACKED, homeChange, 0);

      for (let card = 0; card < 52 && !flipped; card++) {
        switch (now.place[card]) {
          case ON_HIDDEN:
            if (hasRoom(card) || (fitsHome(card) && isBare(card))) flipped = true;
            break;
          case STACKED:
            if (fitsHome(card) && isBare(card)) move(card, HOME, 1, 0);
            break;
          case BOTTOM:
            if (fitsHome(card) && isBare(card)) move(card, HOME, 1, 1);
            if (RANK[card] < 13 && hasRoom(card)) move(card, STACKED, 0, 1);
            break;
          case STOCK:
            if (fitsHome(card) && leadsToTableau(now.place, card)) move(card, HOME, 1, 0);
            // 同じ組に空きがあるうちは、出しても役に立たないので、必要になるまで出さない
            if (hasRoom(card) && !isBare(card)) moveToTableau(card, 0);
            break;
          case HOME:
            if (now.home[SUIT[card]] === RANK[card] && hasRoom(card) && !neverNeeded(card, now.home)) moveToTableau(card, -1);
            break;
        }
      }
    }
    return flipped ? 'yes' : 'no';
  }

  // 答えが出るまで、一度に調べる
  function canFlipMore(game, limit) {
    const work = search(game, limit);
    let step = work.next();
    while (!step.done) step = work.next();
    return step.value;
  }

  // 行き詰まっているか。裏向きのカードがもうなければ、必ずクリアできるので、行き詰まりではない。
  // 調べきれなかったときも、間違って行き詰まりとしないように「行き詰まりではない」とする。
  const isStuck = (game, limit) => !Rules.isAllFaceUp(game) && canFlipMore(game, limit) === 'no';

  return { search, canFlipMore, isStuck };
})(typeof require === 'function' ? require('./rules.js') : Rules);

if (typeof module === 'object') module.exports = Stuck;    // コマンドラインでテストするとき用
