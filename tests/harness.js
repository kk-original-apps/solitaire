// 小さなテスト道具。test()で項目を登録し、run()で上から順に実行する。

const Tests = (() => {
  'use strict';

  // ---------- 登録と実行 ----------
  const items = [];
  const show = value => JSON.stringify(value);

  // bodyの中で例外が起きなければ合格。bodyが文字を返したら、結果に添えて表示する。
  function test(group, name, body) { items.push({ group, name, body }); }

  function ok(value, message) {
    if (!value) throw new Error(message);
  }
  function equal(actual, expected, label = '') {
    if (show(actual) !== show(expected)) {
      throw new Error(`${label && label + '：'}期待した値は${show(expected)}、実際の値は${show(actual)}`);
    }
  }
  async function run(report) {
    for (const [index, { group, name, body }] of items.entries()) {
      let note = '', error = null;
      try { note = body() || ''; } catch (e) { error = e; }
      report({ group, name, note, error, done: index + 1, total: items.length });
      await new Promise(resolve => setTimeout(resolve));      // 画面を描き直す間をあける
    }
  }

  // ---------- 盤面を文字で書くための道具 ----------
  function card(name) {                                        // card('♥Q') は24
    const suit = Rules.SUITS.indexOf(name[0]), rank = Rules.RANKS.indexOf(name.slice(1));
    ok(suit >= 0 && rank >= 0, `カードの書き方が正しくありません：${name}`);
    return suit * 13 + rank;
  }
  const cards = text => text.split(' ').filter(Boolean).map(card);
  const names = list => list.map(Rules.nameOf).join(' ');

  // columnsに、場札の表向きのカードを列ごとに書く。書かなかったカードは、すべて1列目の裏向きに入る。
  // stockとwasteは、右端が一番手前。foundationは { '♥': 6 } のように、何枚積んだかを書く。
  function board({ columns = [], stock = '', waste = '', foundation = {}, stockSeen = true }) {
    const up = Array.from({ length: 7 }, (_, col) => cards(columns[col] || ''));
    const home = Rules.SUITS.map(suit => foundation[suit] || 0);
    const used = [...up.flat(), ...cards(stock), ...cards(waste)];
    home.forEach((count, suit) => { for (let i = 0; i < count; i++) used.push(suit * 13 + i); });
    ok(new Set(used).size === used.length, '同じカードが2回書かれています');
    const hidden = Array.from({ length: 52 }, (_, c) => c).filter(c => !used.includes(c));
    if (up[0].length === 0 && hidden.length > 0) up[0].push(hidden.pop());
    return {
      deal: 0, stock: cards(stock), waste: cards(waste), stockSeen, foundation: home, moves: 0,
      tableau: up.map((list, col) => ({ down: col === 0 ? hidden : [], up: list })),
    };
  }

  // その盤面でできる、すべての動かし方
  function legalMoves(game) {
    const from = [{ pile: 'waste' }];
    game.tableau.forEach((column, col) => column.up.forEach((_, index) => from.push({ pile: 'tableau', col, index })));
    for (let suit = 0; suit < 4; suit++) from.push({ pile: 'foundation', suit });
    const to = [{ pile: 'foundation' }];
    for (let col = 0; col < 7; col++) to.push({ pile: 'tableau', col });
    const moves = [{ type: 'draw' }, { type: 'recycle' }];
    for (const f of from) for (const t of to) moves.push({ type: 'move', from: f, to: t });
    return moves.filter(move => Rules.canPlay(game, move));
  }

  // カードが52枚そろい、場札の並びが正しいかを確かめる
  function checkBoard(game) {
    const all = [...game.stock, ...game.waste];
    game.foundation.forEach((count, suit) => { for (let i = 0; i < count; i++) all.push(suit * 13 + i); });
    for (const { down, up } of game.tableau) {
      all.push(...down, ...up);
      ok(up.length > 0 || down.length === 0, '一番手前が裏向きの列があります');
      for (let i = 1; i < up.length; i++) {
        const back = up[i - 1], front = up[i];
        ok(Rules.rankOf(back) === Rules.rankOf(front) + 1 && Rules.isRed(back) !== Rules.isRed(front), `並びがくずれています：${names(up)}`);
      }
    }
    equal(all.sort((a, b) => a - b), Array.from({ length: 52 }, (_, c) => c), '52枚のカード');
  }

  return { test, ok, equal, run, card, cards, names, board, legalMoves, checkBoard };
})();

if (typeof module === 'object') module.exports = Tests;
