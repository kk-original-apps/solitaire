// 端末の中への保存。
//
// 途中のゲームと、終わったゲームの記録と、設定を、ブラウザの保存場所（localStorage）に置く。外部には送らない。
// 保存や読み込みができないとき（ブラウザの設定で止められているときなど）は、例外が起きる。

const Store = (Steps => {
  'use strict';

  // 途中のゲームの書き方を変えて、前の版では読めなくなったら、名前の番号を増やす。
  // 前の版のタブが開いたままになっていても、互いのゲームを上書きしないようにするため。
  const GAME = 'solitaire.game2';
  const FORMER_GAME = 'solitaire.game';                     // 「1手戻す」がなかったときの名前
  const TIME = 'solitaire.time';
  const RECORDS = 'solitaire.records';
  const SETTINGS = 'solitaire.settings';

  // ---------- 版 ----------
  // 難しさや時間の測り方が変わる変更をしたら、版を1つ増やす。版が違う記録は、そのままでは比べられない。
  //   1  「1手戻す」と「自動で仕上げ」がない
  //   2  「1手戻す」「自動で仕上げ」「行き詰まりのお知らせ」が付いた
  const VERSION = 2;
  const OFFICIAL = 2;                                       // 正式な記録を始める版。それより前は「練習」とする
  const isPractice = ({ version }) => !(version >= OFFICIAL);

  // ---------- 途中のゲーム ----------
  // 盤面そのものではなく、次の5つを文字にして残す。
  //   deal       配置の番号
  //   version    配ったときの版
  //   startedAt  配った日時（1970年1月1日からのミリ秒）
  //   time       配ってからの時間（ミリ秒）。画面を見ていない間は含まない
  //   steps      操作と時刻（steps.jsの書き方）

  const readGame = storage => storage.getItem(GAME);        // 途中のゲームがなければnull

  // アプリを開いたときに読む。途中のゲームがなく、前の版が残したものがあれば、今の名前に移して続きにする
  function openGame(storage) {
    const former = storage.getItem(FORMER_GAME);
    if (readGame(storage) === null && former !== null) {
      storage.setItem(GAME, former);
      storage.removeItem(FORMER_GAME);
    }
    return readGame(storage);
  }

  // 残した文字を返す
  function saveGame(storage, { deal, version, startedAt, time, steps }) {
    const text = JSON.stringify({ deal, version, startedAt, time, steps: Steps.write(steps) });
    storage.setItem(GAME, text);
    return text;
  }

  // 残した文字から、保存したときの盤面、操作の並び、「1手戻す」で戻れる盤面に戻す。
  // 途中のゲームがないときと、内容がおかしいとき（ルールに反する操作があるときも含む）はnull。
  function restoreGame(text) {
    try {
      const { deal, version, startedAt, time, steps: written } = JSON.parse(text);
      const { game, steps, past } = Steps.read(deal, written);
      const last = steps.length > 0 ? steps[steps.length - 1].at : 0;
      if (!Number.isFinite(time) || time < last) return null;
      return { game, steps, past, version, startedAt, time };
    } catch {
      return null;
    }
  }

  // 画面を離れるときは、それまでの時間だけを別に残す。盤面も書くと、離れたタブの処理が遅れたときに、
  // 別のタブで先へ進めたゲームを、古い盤面で上書きしてしまう。その時点では、別のタブが書いた内容もまだ見えない。
  function saveTime(storage, { deal, startedAt, time, steps }) {
    storage.setItem(TIME, JSON.stringify({ deal, startedAt, time, steps: steps.length }));
  }

  // 同じゲームの同じところで残した時間。なければ0
  function loadTime(storage, { deal, startedAt, steps }) {
    const text = storage.getItem(TIME);
    try {
      const left = JSON.parse(text);
      return left.deal === deal && left.startedAt === startedAt && left.steps === steps.length && Number.isFinite(left.time) ? left.time : 0;
    } catch {
      return 0;
    }
  }

  // ---------- 終わったゲームの記録 ----------
  // 1回ごとの記録を、古い順に並べる。
  //   deal        配置の番号
  //   version     配ったときの版
  //   startedAt   配った日時（1970年1月1日からのミリ秒）
  //   endedAt     終わった日時
  //   result      結果。次のRESULTSのどれか
  //   time        時間（ミリ秒）。最初の1手から計る
  //   moves       手数。手で動かした分だけで、自動で仕上げた分は含まない（下のautoMoves）
  //   foundation  組札に積めた枚数。クリアなら52
  //   undos       1手戻した回数
  //   stockSide   終わったときの山札の位置（設定の値）。版1の記録にはない
  //   steps       操作と時刻（steps.jsの書き方）

  const RESULTS = { cleared: 'クリア', stuck: '行き詰まり', quit: '途中でやめた', skipped: '見送り' };

  // クリアしたゲームで、自動で組札に積んだ枚数。1枚を1手とし、画面とCSVファイルに出す手数に足す。
  // 操作の列からいつでも求められるので、記録には残さない。だから、手数に数えていなかったころの記録にも足せる。読めない記録では0とする
  const autoMoves = ({ result, steps }) => result === 'cleared' && Steps.isWritten(steps) ? 52 - Steps.tally(steps).home : 0;

  const loadRecords = storage => JSON.parse(storage.getItem(RECORDS) ?? '[]');

  // 記録を1件加えて、途中のゲームを消す。何回目の試行になったかを返す（練習と正式な記録は別に数え、見送りは数えない）。
  // これまでの記録を読めないときは、例外が起きて何も書き込まない。前の記録を上書きして失わないようにするため。
  function finishGame(storage, record) {
    const records = [...loadRecords(storage), record];
    storage.setItem(RECORDS, JSON.stringify(records));
    storage.removeItem(GAME);
    return records.filter(other => other.result !== 'skipped' && isPractice(other) === isPractice(record)).length;
  }

  // そのゲームが、もう記録されているか
  const keyOf = ({ deal, startedAt }) => `${deal} ${startedAt}`;
  const isRecorded = (storage, game) => loadRecords(storage).some(record => keyOf(record) === keyOf(game));

  // 書き出したファイルなどから読んだ記録のうち、まだない分だけを返す
  function newRecords(storage, records) {
    const known = new Set(loadRecords(storage).map(keyOf));
    return records.filter(record => !known.has(keyOf(record)) && known.add(keyOf(record)));
  }

  // まだない分を、終わった日時の順のところに差し込む。今ある記録は、消したり、書き換えたり、並べ替えたりしない
  function addRecords(storage, records) {
    const added = newRecords(storage, records).sort((a, b) => a.endedAt - b.endedAt), all = [];
    let next = 0;
    for (const record of loadRecords(storage)) {
      while (next < added.length && added[next].endedAt < record.endedAt) all.push(added[next++]);
      all.push(record);
    }
    storage.setItem(RECORDS, JSON.stringify([...all, ...added.slice(next)]));
  }

  // ---------- 設定 ----------
  //   stockSide  山札を置く側。right：右　left：左
  //   limit      平均残り時間を計算するときの持ち時間（分）
  const DEFAULT_SETTINGS = { stockSide: 'right', limit: 5 };

  // 保存した設定。まだ変えていない項目と、内容がおかしい項目は、はじめの設定にする
  function loadSettings(storage) {
    const text = storage.getItem(SETTINGS);
    try {
      const { stockSide, limit } = JSON.parse(text);
      return { stockSide: stockSide === 'left' ? 'left' : 'right', limit: limit > 0 && Number.isFinite(limit) ? limit : DEFAULT_SETTINGS.limit };
    } catch {
      return DEFAULT_SETTINGS;
    }
  }
  const saveSettings = (storage, settings) => storage.setItem(SETTINGS, JSON.stringify(settings));

  return {
    RECORDS, SETTINGS, VERSION, isPractice, readGame, openGame, saveGame, restoreGame, saveTime, loadTime,
    RESULTS, autoMoves, loadRecords, finishGame, isRecorded, newRecords, addRecords,
    DEFAULT_SETTINGS, loadSettings, saveSettings,
  };
})(typeof require === 'function' ? require('./steps.js') : Steps);

if (typeof module === 'object') module.exports = Store;    // コマンドラインでテストするとき用
