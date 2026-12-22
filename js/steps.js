// 1ゲームの操作と、その時刻の書き方。
//
// 配ってからの操作を、古い順に1つの短い文字の列にする。1つの操作は「前の操作からの時間（0.1秒単位）＋記号」。
// 例：「25n8n14wc」は、配って2.5秒後に山札をめくり、0.8秒後にもう1枚めくり、
//     1.4秒後に、めくり札を場札の3列目へ動かしたことを表す。
//
//   n         山札をめくる
//   r         めくり札を山札に戻す
//   u         1手戻す
//   q         ゲームをやめる
//   元＋先    カードを動かす
//       元    a〜g：場札の1〜7列目　w：めくり札　S・H・D・C：♠・♥・♦・♣の組札
//       先    a〜g：場札の1〜7列目　z：組札
//
// 場札から何枚まとめて動かしたかは、書かなくてもわかる。行き先に置けるカードは、1枚に決まるため。
// 残した記録が読めなくなるので、記号の意味は変えない。

const Steps = (Rules => {
  'use strict';

  const UNIT = 100;                            // 時刻の細かさ（ミリ秒）
  const COLUMNS = 'abcdefg', SUITS = 'SHDC';
  const LETTERS = { draw: 'n', recycle: 'r', undo: 'u', quit: 'q' };

  // ---------- 書く ----------
  function letterOf({ pile, col, suit }) {
    if (pile === 'waste') return 'w';
    if (pile === 'tableau') return COLUMNS[col];
    return suit === undefined ? 'z' : SUITS[suit];
  }

  // stepsは { move, at } の並び。moveは動かし方（rules.jsの書き方か、{ type: 'undo' } か { type: 'quit' }）、
  // atは配ってからの時間（ミリ秒）。
  function write(steps) {
    let last = 0;
    return steps.map(({ move, at }) => {
      const now = Math.floor(at / UNIT), wait = now - last;
      last = now;
      return wait + (LETTERS[move.type] ?? letterOf(move.from) + letterOf(move.to));
    }).join('');
  }

  // ---------- 読む ----------
  function pileOf(letter) {
    if (letter === 'w') return { pile: 'waste' };
    if (letter === 'z') return { pile: 'foundation' };
    return COLUMNS.includes(letter)
      ? { pile: 'tableau', col: COLUMNS.indexOf(letter) }
      : { pile: 'foundation', suit: SUITS.indexOf(letter) };
  }

  function moveOf(game, letters) {
    const type = Object.keys(LETTERS).find(name => LETTERS[name] === letters);
    if (type) return { type };
    const from = pileOf(letters[0]), to = pileOf(letters[1]);
    if (from.pile === 'tableau') {             // 表向きの何枚目から動かしたかを、置けるかどうかで探す
      from.index = game.tableau[from.col].up.findIndex((_, index) => Rules.canPlay(game, { type: 'move', from: { ...from, index }, to }));
    }
    return { type: 'move', from, to };
  }

  // 同じ番号で配り直し、同じ順に動かして、最後の盤面（game）と操作の並び（steps）を返す。
  // pastは「1手戻す」で戻れる盤面。その盤面と、そこから動かした手の組を、古い順に並べる。
  // 読めない文字や、ルールに反する操作があれば、例外が起きる。
  function read(deal, text) {
    const steps = [], past = [];
    let game = Rules.newGame(deal), at = 0, length = 0;
    for (const [all, wait, letters] of text.matchAll(/(\d+)([nruq]|[a-gwSHDC][a-gz])/g)) {
      const move = moveOf(game, letters);
      if (move.type === 'undo') {
        game = Rules.undo(game, past.pop().game);          // 戻せる手がなければ、ここで例外が起きる
      } else if (move.type !== 'quit') {
        past.push({ game, move });
        game = Rules.play(game, move);
      }
      at += Number(wait) * UNIT;
      length += all.length;
      steps.push({ move, at });
    }
    if (length !== text.length) throw new Error(`読めない文字があります：${text}`);
    return { game, steps, past };
  }

  // 書き方に合っているか。ルールに反する操作があるかまでは調べない
  const isWritten = text => /^(\d+([nruq]|[a-gwSHDC][a-gz]))+$/.test(text);

  // 書いた文字から、手数、戻した回数、やめて終わったか、終わったときに組札にあった枚数（home）を求める。
  // 「1手戻す」は、手数を1つ減らし、動かしたカードを元に戻す
  function tally(text) {
    const all = text.match(/\D+/g), undos = all.filter(letters => letters === LETTERS.undo).length, quit = all[all.length - 1] === LETTERS.quit;
    const kept = [];                           // 戻されずに残った操作
    for (const letters of all) if (letters === LETTERS.undo) kept.pop(); else kept.push(letters);
    const home = kept.filter(([, to]) => to === 'z').length - kept.filter(([from]) => SUITS.includes(from)).length;
    return { moves: all.length - (quit ? 1 : 0) - 2 * undos, undos, quit, home };
  }

  return { write, read, isWritten, tally };
})(typeof require === 'function' ? require('./rules.js') : Rules);

if (typeof module === 'object') module.exports = Steps;    // コマンドラインでテストするとき用
