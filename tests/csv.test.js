// 記録の書き出しと読み込みのテスト。
{
  const { test, ok, equal } = Tests;
  const BOM = '\uFEFF', START = Date.parse('2026-12-22T17:20:31.123+09:00');

  const record = (i, more = {}) => ({                         // 6つの操作のうち1つが「1手戻す」なので、手で動かした手数は4。組札には1枚も残らないので、自動の分は52
    deal: 4294967295 - i, version: 2, startedAt: START + i * 3600000, endedAt: START + i * 3600000 + 116789, result: 'cleared',
    time: 115234, moves: 4, foundation: 52, undos: 1, stockSide: 'right', steps: '25n8wc14cz119u2r30n', ...more,
  });
  const RECORDS = [
    record(0, { version: 1, result: 'stuck', foundation: 7, moves: 3, undos: 0, stockSide: undefined, steps: '25n8wc14cz30q' }),
    record(1, { version: 1, result: 'skipped', time: 0, moves: 0, foundation: 0, undos: 0, stockSide: undefined, steps: '31q' }),
    record(2, { version: 1 }),
    record(3, { result: 'skipped', time: 0, moves: 0, foundation: 0, undos: 0, steps: '31q' }),
    record(4, { time: 7, stockSide: 'left' }),
    record(6, { time: 1005 }),                                // 1.005×1000は、計算機では1005より少し小さくなる
    record(5, { deal: 0, result: 'quit', time: 3600000, foundation: 0, steps: '25n8wc14cz119u2r30n5q' }),
  ];
  const messageOf = text => { try { Csv.read(text); return ''; } catch (error) { return error.message; } };
  const lines = Csv.write(RECORDS).slice(1).split('\r\n'), titles = lines[0].split(',');
  // 3件目の記録だけを書いたファイルの、列の中身を変えたもの
  const changed = values => {
    const cells = lines[3].split(',');
    for (const [title, value] of Object.entries(values)) cells[titles.indexOf(title)] = value;
    return [lines[0], cells.join(',')].join('\r\n');
  };

  test('書き出しと読み込み', '書き出して読み込むと、元の記録とまったく同じ内容に戻る', () => {
    equal(Csv.read(Csv.write(RECORDS)), RECORDS);
    equal(Csv.read(Csv.write([])), []);
  });
  test('書き出しと読み込み', '実際に遊んだ操作の列も、元に戻る', () => {
    const { legalMoves } = Tests, all = [];
    for (let deal = 0; deal < 30; deal++) {
      let game = Rules.newGame(deal);
      const steps = [];
      for (let i = 0; i < 100; i++) {
        const moves = legalMoves(game), move = moves[(i * 7 + deal) % moves.length];
        game = Rules.play(game, move);
        steps.push({ move, at: i * 777 }, { move: { type: 'undo' }, at: i * 777 + 300 }, { move, at: i * 777 + 500 });
      }
      all.push(record(deal, { deal, result: 'quit', moves: 100, undos: 100, steps: Steps.write([...steps, { move: { type: 'quit' }, at: 99999 }]) }));
    }
    equal(Csv.read(Csv.write(all)), all);
  });
  test('書き出しと読み込み', '1行が1ゲームで、列の名前と値は日本語で書く', () => {
    ok(Csv.write(RECORDS).startsWith(BOM), 'Excelが文字の種類を見分けるための印がありません');
    equal(lines.length, RECORDS.length + 2);                  // 列の名前の行と、最後の改行の後ろ
    equal(lines[0], '区分,試行回数,配置の番号,版,配った日時,終わった日時,結果,時間（秒）,手数,うち自動,組札の枚数,戻した回数,山札の位置,操作と時刻');
    const cells = lines[5].split(',');
    equal([cells[0], cells[2], cells[3], ...cells.slice(6)], ['正式', '4294967291', '2', 'クリア', '0.007', '56', '52', '52', '1', '左', '25n8wc14cz119u2r30n']);
    equal(lines[7].split(',').slice(6, 10), ['途中でやめた', '3600.000', '4', '0'], 'クリアしなかったゲームには、自動の分はない');
  });
  test('書き出しと読み込み', '「うち自動」の列がない、前の版で書き出したファイルも読める', () => {
    const former = '区分,試行回数,配置の番号,版,配った日時,終わった日時,結果,時間（秒）,手数,組札の枚数,戻した回数,山札の位置,操作と時刻\r\n'
      + '正式,1,4294967291,2,2026-12-22T21:20:31.123+09:00,2026-12-22T21:22:27.912+09:00,クリア,0.007,4,52,1,左,25n8wc14cz119u2r30n\r\n';
    equal(Csv.read(former), [RECORDS[4]]);
    equal(messageOf(former.replace(',4,52,', ',56,52,')), '2行目の「操作と時刻」が、手数や結果と合いません。', '手数が合わないとき');
  });
  test('書き出しと読み込み', '試行回数は、練習と正式な記録で別に数え、見送りでは空にする', () => {
    equal(lines.slice(1, 8).map(line => line.split(',').slice(0, 2).join('')), ['練習1', '練習', '練習2', '正式', '正式1', '正式2', '正式3']);
  });
  test('書き出しと読み込み', '日時は時差を付けて書くので、ほかの国で読み込んでも同じ時刻になる', () => {
    const cell = lines[1].split(',')[4];
    ok(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.123[+-]\d\d:\d\d$/.test(cell), cell);
    equal(new Date(cell).getTime(), START);
    const elsewhere = [lines[0], lines[1].replace(cell, '2026-12-22T03:20:31.123-05:00')].join('\n');
    equal(Csv.read(elsewhere)[0].startedAt, START);
  });
  test('書き出しと読み込み', '日時は、端末の時刻と時差で書く', () => {
    const actual = Date.prototype.getTimezoneOffset, time = Date.parse('2026-12-22T08:20:31.123Z');
    const places = [[-540, '2026-12-22T17:20:31.123+09:00'], [-330, '2026-12-22T13:50:31.123+05:30'], [0, '2026-12-22T08:20:31.123+00:00'], [210, '2026-12-22T04:50:31.123-03:30']];
    try {
      for (const [offset, text] of places) {                  // 日本、インド、英国、カナダの東の端
        Date.prototype.getTimezoneOffset = () => offset;
        equal(Csv.write([record(0, { startedAt: time })]).split('\r\n')[1].split(',')[4], text);
      }
    } finally {
      Date.prototype.getTimezoneOffset = actual;
    }
  });
  test('書き出しと読み込み', 'ほかのソフトで保存し直して、書き方が少し変わっても読める', () => {
    const quoted = lines.map(line => line && line.split(',').map(cell => `"${cell}"`).join(','));
    const swapped = lines.map(line => line && line.split(',').reverse().join(','));
    const short = lines.map(line => line.replace(',3600.000,', ',3600,'));       // 小数点以下の0が消える
    const noted = lines.map((line, i) => line && line + (i === 0 ? ',メモ' : ',"長考, ""あと1枚""\n惜しい"'));
    const variants = { 印がない: lines.join('\r\n'), 印と引用符: BOM + quoted.join('\r\n'), 列を足した: noted.join('\r\n'), 改行の種類: lines.join('\n'), 最後の改行がない: lines.join('\r\n').trimEnd(), 引用符: quoted.join('\r\n'), 列の順番: swapped.join('\r\n'), 時間の0: short.join('\r\n'), 空の行: [...lines, ',,,,,,,,,,,,', ''].join('\r\n') };
    for (const [name, text] of Object.entries(variants)) equal(Csv.read(text), RECORDS, name);
  });
  test('書き出しと読み込み', 'ほかのファイルは読み込まない', () => {
    for (const text of ['', 'こんにちは', '日付,金額\r\n12/22,300\r\n', '<!doctype html><p>a</p>', lines[0].replace('手数', '手'), '{"a":1}']) {
      equal(messageOf(text), 'このアプリで書き出したファイルではないようです。', text);
    }
    const began = Date.now();
    equal(messageOf('"'.repeat(1000001)), 'このアプリで書き出したファイルではないようです。', '引用符が並んだ大きなファイル');
    equal(messageOf(`${lines[0]}\r\n${'x'.repeat(1000000)}"`), 'ファイルの書き方が崩れています。', '長い文字の後に、引用符があるファイル');
    ok(Date.now() - began < 1000, '大きなファイルを見分けるのに、時間がかかりすぎます');
  });
  test('書き出しと読み込み', '1か所でも読めなければ、何行目のどの列かを知らせる', () => {
    const broken = {
      配置の番号: ['', '-1', '4294967296', '1.79793E+12', 'abc'], 版: ['', 'x'], 配った日時: ['', '2026/12/22 17:20', '2026-13-22T17:20:31.123+09:00'],
      終わった日時: ['46378.7'], 結果: ['', '勝ち'], '時間（秒）': ['', '1:55', '-3', '9'.repeat(400)], 手数: ['', '1.5'], うち自動: ['', '-1'], 組札の枚数: ['53'], 戻した回数: ['x'],
      山札の位置: ['上'], 操作と時刻: ['', '25', '25n8', '25x', 'n25', 'x25n'],
    };
    let checked = 0;
    for (const [title, values] of Object.entries(broken)) for (const value of values) {
      const cells = lines[3].split(',');
      cells[titles.indexOf(title)] = value;
      equal(messageOf([...lines.slice(0, 3), cells.join(','), ...lines.slice(4)].join('\r\n')), `4行目の「${title}」を読めませんでした。`, `${title}が「${value}」`);
      checked++;
    }
    return `${checked}通りの壊れ方で確認`;
  });
  test('書き出しと読み込み', '操作の数が、手数、戻した回数、結果と合わなければ、読み込まない', () => {
    const wrong = [
      { 手数: '57' }, { うち自動: '51' }, { 手数: '55', うち自動: '51' }, { 戻した回数: '0' }, { 結果: '途中でやめた' },
      { 操作と時刻: '25n8wc14cz119u2r' }, { 操作と時刻: '25n8wc14cz119u2r30n5q' },
      { 手数: '54', うち自動: '51', 戻した回数: '0', 操作と時刻: '25n8wc' },      // 「25n8wc14cz」の、組札に積む最後の操作が欠けたもの。手数の合計だけを見ると、合ってしまう
    ];
    for (const values of wrong) equal(messageOf(changed(values)), '2行目の「操作と時刻」が、手数や結果と合いません。', JSON.stringify(values));
    equal(messageOf(changed({ 手数: '54', うち自動: '51', 戻した回数: '0', 操作と時刻: '25n8wc14cz' })), '', '欠けていなければ読める');
  });
  test('書き出しと読み込み', 'ファイルがどこで切れていても、欠けた記録は読み込まない', () => {
    const text = Csv.write(RECORDS);
    let refused = 0;
    for (let length = 0; length < text.length; length++) {
      const part = text.slice(0, length);
      if (messageOf(part) === '') equal(Csv.read(part), RECORDS.slice(0, Csv.read(part).length), `${length}文字で切れたとき`); else refused++;
    }
    ok(refused > .95 * text.length, `断ったのは${refused}か所だけ`);
    equal(messageOf(`${text}"閉じていない`), 'ファイルの書き方が崩れています。');
    return `${text.length}か所で切って確認`;
  });
}
