// 端末の中への保存。
//
// 途中のゲームと、終わったゲームの記録を、ブラウザの保存場所（localStorage）に置く。外部には送らない。
// 保存や読み込みができないとき（ブラウザの設定で止められているときなど）は、例外が起きる。

const Store = (Rules => {
  'use strict';

  const GAME = 'solitaire.game';
  const RECORDS = 'solitaire.records';

  // ---------- 途中のゲーム ----------
  // 盤面そのものではなく、次の3つを文字にして残す。
  //   deal     配置の番号
  //   plays    配ってから今までの動かし方。古い順
  //   time     かかった時間（ミリ秒）

  const readGame = storage => storage.getItem(GAME);        // 途中のゲームがなければnull

  // 残した文字を返す
  function saveGame(storage, { deal, plays, time }) {
    const text = JSON.stringify({ deal, plays, time });
    storage.setItem(GAME, text);
    return text;
  }

  // 同じ番号で配り直し、同じ順に動かして、残したときの盤面に戻す。
  // 途中のゲームがないときと、内容がおかしいとき（ルールに反する動かし方があるときも含む）はnull。
  function restoreGame(text) {
    try {
      const { deal, plays, time } = JSON.parse(text);
      if (!Number.isFinite(time) || time < 0) return null;
      return { game: plays.reduce((game, move) => Rules.play(game, move), Rules.newGame(deal)), plays, time };
    } catch {
      return null;
    }
  }

  // ---------- 終わったゲームの記録 ----------
  // 1回ごとの記録を、古い順に並べる。並んだ順番が、そのまま通し番号（通算試行回数）になる。
  //   endedAt     終わった日時（1970年1月1日からのミリ秒）
  //   won         クリアしたか
  //   time        時間（ミリ秒）
  //   moves       手数
  //   foundation  組札に積めた枚数。クリアなら52
  //   undos       1手戻した回数
  //   deal        配置の番号

  const loadRecords = storage => JSON.parse(storage.getItem(RECORDS) ?? '[]');

  // 記録を1件加えて、途中のゲームを消す。加えた記録の通し番号を返す。
  // これまでの記録を読めないときは、例外が起きて何も書き込まない。前の記録を上書きして失わないようにするため。
  function finishGame(storage, record) {
    const records = [...loadRecords(storage), record];
    storage.setItem(RECORDS, JSON.stringify(records));
    storage.removeItem(GAME);
    return records.length;
  }

  return { readGame, saveGame, restoreGame, loadRecords, finishGame };
})(typeof require === 'function' ? require('./rules.js') : Rules);

if (typeof module === 'object') module.exports = Store;    // コマンドラインでテストするとき用
