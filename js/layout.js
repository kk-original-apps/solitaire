// 画面の大きさと今の盤面から、カードをどこに置くかを決める。
//
// 画面そのものには触らず、位置を計算して返すだけの部品なので、
// ルールと同じように自動テストで確かめられる。

const Layout = (Rules => {
  'use strict';

  const SHAPE = 1.42;           // カードの高さは、幅の何倍か
  const ROWS = 5;               // 盤面の縦に、少なくともカード何枚分の高さを取るか

  // ここから下は、カードの幅を1としたときの長さ
  const COLUMN_GAP = 0.1;       // 列と列のすき間
  const ROW_GAP = 0.25;         // 上の段と場札のすき間
  const STEP_UP = 0.55;         // 表向きのカードに重ねるとき、下へずらす幅
  const STEP_DOWN = 0.18;       // 裏向きのカードに重ねるとき、下へずらす幅
  const MIN_STEP_DOWN = 0.06;   // 長い列で間を詰めるときの、裏向きの下限

  // 場札の1列で、カードを下へずらす幅。
  // 列が長くてroomに収まらないときは、まず裏向きの間を、それでも足りなければ表向きの間を詰める。
  function stepsFor(downCount, upCount, w, room) {
    const gaps = Math.max(upCount - 1, 0);
    let down = w * STEP_DOWN, up = w * STEP_UP;
    const tooLong = () => down * downCount + up * gaps > room;
    if (tooLong() && downCount > 0) down = Math.max(w * MIN_STEP_DOWN, (room - up * gaps) / downCount);
    if (tooLong()) up = (room - down * downCount) / gaps;
    return { down, up };
  }

  // 返す値
  //   w, h     カードの幅と高さ
  //   slots    カード置き場の左上の位置
  //   cards    カード52枚それぞれの { x, y, z, faceUp, shown, from }
  //            zは重なりの順番、shownは描く必要があるか、
  //            fromはルールに渡す「動かし方」の元の場所（場札の裏向きのカードはnull）
  // stockSideは山札を置く側。'right'（右）か'left'（左）
  function arrange(game, width, height, stockSide = 'right') {
    const w = Math.floor(Math.min(width / (7 + 6 * COLUMN_GAP), height / (ROWS * SHAPE)));
    const h = Math.round(w * SHAPE);
    const pitch = w * (1 + COLUMN_GAP);
    const left = (width - pitch * 6 - w) / 2;
    const columns = Array.from({ length: 7 }, (_, col) => Math.round(left + pitch * col));
    const top = h + Math.round(w * ROW_GAP);

    // 上の段は、山札を置く側の端から、山札、めくり札、1列あけて組札4か所。組札の並びは、どちらの場合も左から♠♥♦♣
    const onRight = stockSide === 'right';
    const slots = {
      stock: { x: columns[onRight ? 6 : 0], y: 0 },
      waste: { x: columns[onRight ? 5 : 1], y: 0 },
      foundation: (onRight ? columns.slice(0, 4) : columns.slice(3)).map(x => ({ x, y: 0 })),
      tableau: columns.map(x => ({ x, y: top })),
    };

    const cards = new Array(52);

    // 上の段の束は、一番上と、それを動かしたときに見える次の1枚だけを描く
    const pile = (list, slot, faceUp, from) => list.forEach((card, i) => {
      cards[card] = { ...slot, z: i + 1, faceUp, shown: i >= list.length - 2, from };
    });
    pile(game.stock, slots.stock, false, { pile: 'stock' });
    pile(game.waste, slots.waste, true, { pile: 'waste' });
    game.foundation.forEach((count, suit) => {
      pile(Array.from({ length: count }, (_, i) => suit * 13 + i), slots.foundation[suit], true, { pile: 'foundation', suit });
    });

    game.tableau.forEach(({ down, up }, col) => {
      const step = stepsFor(down.length, up.length, w, height - top - h);
      const x = columns[col], firstUp = top + step.down * down.length;
      down.forEach((card, i) => {
        cards[card] = { x, y: Math.round(top + step.down * i), z: i + 1, faceUp: false, shown: true, from: null };
      });
      up.forEach((card, i) => {
        cards[card] = { x, y: Math.round(firstUp + step.up * i), z: down.length + i + 1, faceUp: true, shown: true, from: { pile: 'tableau', col, index: i } };
      });
    });

    return { w, h, slots, cards };
  }

  // ドラッグしたカード（まとめて動かすときは先頭の1枚）の左上が(x, y)のところで指を離したときの、動かし方。
  // 置ける場所のうち、カードと一番大きく重なっているところを選ぶ。
  // 少ししか重なっていないときや、元の場所のほうに大きく重なっているときは、動かさない（null）。
  function moveForDrop(game, layout, from, x, y) {
    const { w, h, slots } = layout;
    const suit = Rules.suitOf(Rules.cardsToMove(game, from)[0]);
    const overlapWith = place => {
      const slot = place.pile === 'waste' ? slots.waste
        : place.pile === 'foundation' ? slots.foundation[suit]
        : slots.tableau[place.col];
      const bottom = place.pile === 'tableau' ? Infinity : slot.y + h;      // 場札の列は、下の端まで置き場所とみなす
      const across = Math.min(x, slot.x) + w - Math.max(x, slot.x);
      const along = Math.min(y + h, bottom) - Math.max(y, slot.y);
      return Math.max(across, 0) * Math.max(along, 0);
    };

    let best = null, most = Math.max(overlapWith(from), w * h / 4);
    for (const to of Rules.TARGETS) {
      const move = { type: 'move', from, to };
      if (!Rules.canPlay(game, move)) continue;
      const overlap = overlapWith(to);
      if (overlap > most) { best = move; most = overlap; }
    }
    return best;
  }

  return { arrange, moveForDrop };
})(typeof require === 'function' ? require('./rules.js') : Rules);

if (typeof module === 'object') module.exports = Layout;    // コマンドラインでテストするとき用
