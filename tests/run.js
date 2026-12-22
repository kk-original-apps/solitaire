// コマンドラインでテストを実行する。不合格があれば、終了コード1で終わる。
// ブラウザで見るときは、index.htmlを開く。
globalThis.Rules = require('../js/rules.js');
globalThis.Stuck = require('../js/stuck.js');
globalThis.Layout = require('../js/layout.js');
globalThis.Steps = require('../js/steps.js');
globalThis.Store = require('../js/store.js');
globalThis.Stats = require('../js/stats.js');
globalThis.Csv = require('../js/csv.js');
globalThis.Tests = require('./harness.js');
require('./rules.test.js');
require('./stuck.test.js');
require('./layout.test.js');
require('./steps.test.js');
require('./store.test.js');
require('./stats.test.js');
require('./csv.test.js');

let failed = 0;
Tests.run(({ group, name, note, error, done, total }) => {
  if (error) failed++;
  console.log(`${error ? '×' : '○'} ${group}：${name}${note && `（${note}）`}${error ? `\n    ${error.message}` : ''}`);
  if (done === total) {
    console.log(failed ? `${total}項目のうち${failed}項目が不合格` : `${total}項目すべて合格`);
    process.exitCode = failed ? 1 : 0;
    console.log(`公開の準備：${require('../tools/publish.js').isReady() ? 'できています' : 'まだです。公開の前にtools/publish.jsを実行してください'}`);
  }
});
