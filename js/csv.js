// 記録をCSV（表計算ソフトや統計ソフトで開ける、コンマ区切りの文字）に書き出し、読み込んで元に戻す。
//
// 1行が1ゲームで、見送りと練習も含めた全部の記録を、古い順に並べる。日時には時差を付け、ミリ秒まで書くので、
// 読み込むと、元の記録とまったく同じ内容に戻る。

const Csv = ((Steps, Store) => {
  'use strict';

  // ---------- 値の書き方 ----------
  const SIDES = { right: '右', left: '左' };

  // 日時を、この端末の時刻と、世界標準時との差で書く。例：2026-12-22T17:20:31.123+09:00
  function dateText(time) {
    const ahead = -new Date(time).getTimezoneOffset(), two = number => String(Math.floor(number)).padStart(2, '0');
    const local = new Date(time + ahead * 60000).toISOString().slice(0, -1);
    return `${local}${ahead < 0 ? '-' : '+'}${two(Math.abs(ahead) / 60)}:${two(Math.abs(ahead) % 60)}`;
  }

  // 読んだ文字を、記録の値に戻す。おかしな内容なら例外が起きる
  function check(good, value) {
    if (!good) throw new Error('読めない値');
    return value;
  }
  const upTo = most => text => check(/^\d+$/.test(text) && Number(text) <= most, Number(text));
  const count = upTo(Number.MAX_SAFE_INTEGER);
  const seconds = text => check(/^\d+(\.\d+)?$/.test(text) && Number(text) < 1e9, Math.round(Number(text) * 1000));
  const date = text => check(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}[+-]\d\d:\d\d$/.test(text) && !Number.isNaN(Date.parse(text)), Date.parse(text));
  const nameIn = names => text => check(Object.values(names).includes(text), Object.keys(names).find(name => names[name] === text));

  // ---------- 列 ----------
  // writeは記録から書く文字を作り、readは読んだ文字を、記録のkeyの値に戻す。
  // readのない列は、分析しやすいように添えるだけで、読み込むときには使わない。
  const COLUMNS = [
    { title: '区分', write: record => Store.isPractice(record) ? '練習' : '正式' },
    { title: '試行回数', write: (record, no) => record.result === 'skipped' ? '' : no },      // 区分ごとに数えて、何回目の試行か
    { title: '配置の番号', key: 'deal', write: ({ deal }) => deal, read: upTo(2 ** 32 - 1) },
    { title: '版', key: 'version', write: ({ version }) => version, read: count },
    { title: '配った日時', key: 'startedAt', write: ({ startedAt }) => dateText(startedAt), read: date },
    { title: '終わった日時', key: 'endedAt', write: ({ endedAt }) => dateText(endedAt), read: date },
    { title: '結果', key: 'result', write: ({ result }) => Store.RESULTS[result], read: nameIn(Store.RESULTS) },
    { title: '時間（秒）', key: 'time', write: ({ time }) => (time / 1000).toFixed(3), read: seconds },
    { title: '手数', key: 'moves', write: record => record.moves + Store.autoMoves(record), read: count },
    { title: 'うち自動', key: 'auto', write: Store.autoMoves, read: count, added: true },      // 前の版で書き出したファイルにはない。その「手数」は、手で動かした分だけ
    { title: '組札の枚数', key: 'foundation', write: ({ foundation }) => foundation, read: upTo(52) },
    { title: '戻した回数', key: 'undos', write: ({ undos }) => undos, read: count },
    { title: '山札の位置', key: 'stockSide', write: ({ stockSide }) => SIDES[stockSide] ?? '', read: text => text === '' ? undefined : nameIn(SIDES)(text) },     // はじめのころの記録にはない
    { title: '操作と時刻', key: 'steps', write: ({ steps }) => steps, read: text => check(Steps.isWritten(text), text) },
  ];

  // ---------- 書き出す ----------
  // 先頭の印（BOM）は、Excelで開いたときに文字化けしないようにするため
  function write(records) {
    const tries = { true: 0, false: 0 };
    const rows = records.map(record => {
      const practice = Store.isPractice(record);
      if (record.result !== 'skipped') tries[practice]++;
      return COLUMNS.map(column => column.write(record, tries[practice]));
    });
    return '\uFEFF' + [COLUMNS.map(({ title }) => title), ...rows].map(row => `${row.join(',')}\r\n`).join('');
  }

  // ---------- 読み込む ----------
  // 文字を、行と列に分ける。ほかのソフトで保存し直すと、値が「"」で囲まれていることがある。
  // 「"」が閉じていないときなど、読めない文字があれば、そこで止めて、wholeをfalseにする
  function split(text) {
    const rows = [];
    let row = [], length = 0;
    for (const [all, quoted, plain, stop] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\r|\n|$)/gy)) {
      row.push(quoted ?? plain);
      length += all.length;
      if (stop === ',') continue;
      rows.push(row);
      row = [];
      if (length === text.length) break;
    }
    return { rows, whole: length === text.length };
  }

  // 書き出した文字から、記録の並びに戻す。読めなければ、そのまま画面に出せる説明の付いた例外が起きる
  function read(text) {
    const { rows: [titles = [], ...rows], whole } = split(text.replace(/^\uFEFF/, ''));
    const columns = COLUMNS.filter(column => column.read).map(column => ({ ...column, place: titles.indexOf(column.title) }));
    if (columns.some(({ place, added }) => place < 0 && !added)) throw new Error('このアプリで書き出したファイルではないようです。');
    if (!whole) throw new Error('ファイルの書き方が崩れています。');
    return rows.flatMap((row, i) => {
      if (row.join('') === '') return [];                    // 空の行
      const values = {};
      for (const { title, key, place, read } of columns.filter(({ place }) => place >= 0)) {
        try {
          const value = read(row[place]);
          if (value !== undefined) values[key] = value;
        } catch {
          throw new Error(`${i + 2}行目の「${title}」を読めませんでした。`);
        }
      }
      const { auto = 0, ...rest } = values, record = { ...rest, moves: rest.moves - auto };       // 記録には、手で動かした分の手数だけを残す
      // 途中で切れたファイルでも、操作の切れ目で切れていれば、ここまで読めてしまう。操作の数が、ほかの列と合うかで見分ける
      const { moves, undos, quit } = Steps.tally(record.steps), fits = values.auto === undefined || auto === Store.autoMoves(record);
      if (moves !== record.moves || !fits || undos !== record.undos || quit === (record.result === 'cleared')) throw new Error(`${i + 2}行目の「操作と時刻」が、手数や結果と合いません。`);
      return [record];
    });
  }

  return { write, read };
})(...(typeof require === 'function' ? [require('./steps.js'), require('./store.js')] : [Steps, Store]));

if (typeof module === 'object') module.exports = Csv;      // コマンドラインでテストするとき用
