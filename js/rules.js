// ソリティア（クロンダイク、1枚めくり）のルール。
//
// 画面のことは何も知らない部品。「今の盤面」と「動かし方」を受け取り、
// 動かせるかどうかと、動かした後の盤面を返す。
// 盤面は書き換えず、毎回新しく作って返す。前の盤面を取っておけば「1手戻す」に使える。

const Rules = (() => {
  'use strict';

  // ---------- カード ----------
  // カードは0〜51の整数で表す。マークの番号×13＋（数字−1）。
  // 例：0は♠A、12は♠K、13は♥A、51は♣K。
  const SUITS = ['♠', '♥', '♦', '♣'];
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const KING = 13;

  const rankOf = card => card % 13 + 1;             // 数字。1（A）〜13（K）
  const suitOf = card => Math.floor(card / 13);     // マークの番号。0〜3
  const isRed = card => suitOf(card) === 1 || suitOf(card) === 2;
  const nameOf = card => SUITS[suitOf(card)] + RANKS[rankOf(card) - 1];

  // ---------- 配る ----------
  const DEAL_COUNT = 2 ** 32;                       // 配置の番号は0〜4294967295

  // 配置の番号から、いつも同じ順番で出てくる乱数（0〜4294967295）を作る。sfc32という方式。
  function randomSource(dealNumber) {
    let a = 0x9E3779B9, b = 0x243F6A88, c = 0xB7E15162, d = dealNumber;
    const next = () => {
      const t = (a + b + d) >>> 0;
      d = (d + 1) >>> 0;
      a = (b ^ (b >>> 9)) >>> 0;
      b = (c + (c << 3)) >>> 0;
      c = (((c << 21) | (c >>> 11)) + t) >>> 0;
      return t;
    };
    for (let i = 0; i < 15; i++) next();            // 番号の違いがよく混ざるまで空回しする
    return next;
  }

  // 0以上n未満の整数を、どれも同じ確率で選ぶ。割り切れずに余る端の分は、引き直す。
  function pickBelow(next, n) {
    const usable = DEAL_COUNT - DEAL_COUNT % n;
    let value = next();
    while (value >= usable) value = next();
    return value % n;
  }

  // 52枚を切る。後ろから順に、残りの中から1枚ずつ選んでいく。
  function shuffledDeck(dealNumber) {
    const next = randomSource(dealNumber);
    const deck = Array.from({ length: 52 }, (_, card) => card);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = pickBelow(next, i + 1);
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  function newGame(dealNumber) {
    if (!Number.isInteger(dealNumber) || dealNumber < 0 || dealNumber >= DEAL_COUNT) {
      throw new Error(`配置の番号が正しくありません：${dealNumber}`);
    }
    const deck = shuffledDeck(dealNumber);
    const tableau = [];
    for (let col = 0; col < 7; col++) {
      const cards = deck.splice(0, col + 1);
      tableau.push({ down: cards.slice(0, -1), up: cards.slice(-1) });
    }
    return {
      deal: dealNumber,           // 配置の番号
      stock: deck,                // 山札。配列の最後が、次にめくるカード
      waste: [],                  // めくり札。配列の最後が、一番手前
      stockSeen: false,           // 山札のカードを、ひととおり見終わったか
      tableau,                    // 場札7列。downは裏向き、upは表向き。どちらも配列の最後が手前
      foundation: [0, 0, 0, 0],   // 組札。マークごとに、Aから何枚積んだか
      moves: 0,                   // 手数
    };
  }

  const randomDealNumber = () => crypto.getRandomValues(new Uint32Array(1))[0];

  // ---------- 動かす ----------
  // 動かし方（move）の書き方
  //   { type: 'draw' }              山札を1枚めくる
  //   { type: 'recycle' }           めくり札を山札に戻す
  //   { type: 'move', from, to }    カードを動かす
  //       from  { pile: 'waste' }                  めくり札の一番手前
  //             { pile: 'tableau', col, index }    場札のcol列目。表向きのindex枚目（0から数える）から手前すべて
  //             { pile: 'foundation', suit }       組札の一番手前
  //       to    { pile: 'tableau', col } か { pile: 'foundation' }

  // 動かそうとしているカード。動かせるものがなければ空の配列。
  function cardsToMove(game, from) {
    if (from.pile === 'waste') return game.waste.slice(-1);
    if (from.pile === 'foundation') {
      const count = game.foundation[from.suit];
      return count > 0 ? [from.suit * 13 + count - 1] : [];
    }
    const column = game.tableau[from.col];
    return column && from.index >= 0 ? column.up.slice(from.index) : [];
  }

  // 場札の列に置けるか。空いた列にはKだけ、それ以外は色違いで数字が1つ大きいカードの上だけ。
  function fitsOnColumn(card, column) {
    if (column.up.length === 0) return column.down.length === 0 && rankOf(card) === KING;
    const front = column.up[column.up.length - 1];
    return rankOf(front) === rankOf(card) + 1 && isRed(front) !== isRed(card);
  }

  // 組札に置けるか。同じマークの、次の数字だけ。
  const fitsOnFoundation = (card, foundation) => foundation[suitOf(card)] === rankOf(card) - 1;

  function canPlay(game, move) {
    if (move.type === 'draw') return game.stock.length > 0;
    if (move.type === 'recycle') return game.stock.length === 0 && game.waste.length > 0;
    const cards = cardsToMove(game, move.from);
    if (cards.length === 0) return false;
    if (move.to.pile === 'foundation') {
      return cards.length === 1 && fitsOnFoundation(cards[0], game.foundation);
    }
    const target = game.tableau[move.to.col];
    return target !== undefined && fitsOnColumn(cards[0], target);
  }

  // 1手進めた盤面を返す。
  function play(game, move) {
    if (!canPlay(game, move)) throw new Error(`動かせない手です：${JSON.stringify(move)}`);
    const next = { ...game, moves: game.moves + 1 };

    if (move.type === 'draw') {
      next.stock = game.stock.slice(0, -1);
      next.waste = [...game.waste, ...game.stock.slice(-1)];
      next.stockSeen = game.stockSeen || next.stock.length === 0;
      return next;
    }
    if (move.type === 'recycle') {                  // 裏返して戻すので、最初にめくったカードが次も最初に出る
      next.stock = [...game.waste].reverse();
      next.waste = [];
      return next;
    }

    const cards = cardsToMove(game, move.from);
    next.tableau = [...game.tableau];
    next.foundation = [...game.foundation];

    // 元の場所から取る
    if (move.from.pile === 'waste') {
      next.waste = game.waste.slice(0, -1);
    } else if (move.from.pile === 'foundation') {
      next.foundation[move.from.suit]--;
    } else {
      const { down, up } = game.tableau[move.from.col];
      const rest = up.slice(0, move.from.index);
      next.tableau[move.from.col] = rest.length === 0 && down.length > 0
        ? { down: down.slice(0, -1), up: down.slice(-1) }    // 裏向きの一番手前を表に返す
        : { down, up: rest };
    }

    // 新しい場所に置く
    if (move.to.pile === 'foundation') {
      next.foundation[suitOf(cards[0])]++;
    } else {
      const { down, up } = next.tableau[move.to.col];
      next.tableau[move.to.col] = { down, up: [...up, ...cards] };
    }
    return next;
  }

  // 1手戻した盤面を返す。beforeは、その手を動かす前の盤面。手数も1つ減る。
  // 山札をひととおり見終わっていれば、見る前まで戻っても、見終わったままとする。
  const undo = (game, before) => ({ ...before, stockSeen: game.stockSeen });

  // カードを置く場所。タップでは、この順番に探す（組札が先、次に場札の左の列から）。
  const TARGETS = [{ pile: 'foundation' }, ...Array.from({ length: 7 }, (_, col) => ({ pile: 'tableau', col }))];

  // タップしたカードの動かし方。動かせる場所がなければnull。
  function moveForTap(game, from) {
    if (from.pile === 'foundation') return null;              // 組札から戻すのは、ドラッグだけにする
    const wholeColumn = from.pile === 'tableau' && from.index === 0 && game.tableau[from.col].down.length === 0;
    for (const to of TARGETS) {
      // 列をまるごと別の空いた列に移しても、何も変わらない（列の一番奥にあるKのとき）
      if (wholeColumn && to.pile === 'tableau' && game.tableau[to.col].up.length === 0) continue;
      const move = { type: 'move', from, to };
      if (canPlay(game, move)) return move;
    }
    return null;
  }

  // ---------- 終わり方 ----------
  const isWon = game => game.foundation.every(count => count === 13);
  const isAllFaceUp = game => game.tableau.every(column => column.down.length === 0);

  // 自動で仕上げるときに、残りの中で一番小さいカードを1枚、組札に積む。1枚を1手と数える。
  // 場札がすべて表向きなら、そのカードは列の一番手前にあるか、山札かめくり札の中にあって必ずめくれる。
  function finishStep(game) {
    const suit = game.foundation.indexOf(Math.min(...game.foundation));
    const card = suit * 13 + game.foundation[suit];
    const without = cards => cards.filter(other => other !== card);
    return {
      card,
      game: {
        ...game,
        stock: without(game.stock),
        waste: without(game.waste),
        tableau: game.tableau.map(({ down, up }) => ({ down, up: without(up) })),
        foundation: game.foundation.map((count, i) => i === suit ? count + 1 : count),
        moves: game.moves + 1,
      },
    };
  }

  return {
    SUITS, RANKS, DEAL_COUNT, rankOf, suitOf, isRed, nameOf,
    shuffledDeck, newGame, randomDealNumber,
    TARGETS, cardsToMove, canPlay, play, undo, moveForTap, isWon, isAllFaceUp, finishStep,
  };
})();

if (typeof module === 'object') module.exports = Rules;    // コマンドラインでテストするとき用
