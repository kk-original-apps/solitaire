// アプリのファイルを端末に残し、通信できないときも開けるようにする（サービスワーカー）。
// ページとは別にブラウザの中で動き、ページがファイルを読もうとするたびに、端末に残したものを渡す。
//
// 新しい版を公開すると、ブラウザは、アプリを開いたときに、このファイルが変わったことに気づく。
// そこで新しい版のファイルを全部受け取り、指紋が一覧と合うことを確かめてから、新しい版に切り替える。
// 1つでも受け取れないか、合わなければ、今の版を使い続け、次に開いたときにやり直す。
// 切り替わるのは画面を開いた後なので、新しい版が見えるのは、その次に開いたときになる。

// 版の番号と、端末に残すファイルの一覧（名前と指紋）。公開の前にtools/publish.jsが書き換えるので、手では変えない
const VERSION = 7;
const FILES = {
  'index.html': 'sha256-VtfIqhSeiJO4w00LRRR3t51yia/XKNfLIlcSpqVQJWg=',
  'report.html': 'sha256-w55U9FUgKzFD/WL51+XjwQc/PynakFff1E+zR6l7BJg=',
  'manifest.webmanifest': 'sha256-X2RrfK5bjSWRprbgQWmZpztyz1ErUfMVLyfqRUvrrXU=',
  'icons/icon-192.png': 'sha256-MZDMxwzcXURmp22yTFDkhl/dlKHfT4TWTyapCeqE8kc=',
  'css/style.css?v=7': 'sha256-d5tIEn57MdRhLsj+xBQv3GZqh3wfs2TIY0T34oA4ijo=',
  'js/rules.js?v=7': 'sha256-p8Dr/6jD+1uxdP5bqRfCWfTv3qJZnSxcnHs4HrtDQQg=',
  'js/stuck.js?v=7': 'sha256-2epGNYGAYDyomWTFmxZR6zNiTJZ5VpHS4RN2pLFlpgo=',
  'js/layout.js?v=7': 'sha256-LZgcXMqyT2qlse6DyV3ygwfGYPCyjV44XbdG4MfTAAc=',
  'js/steps.js?v=7': 'sha256-ShU84J4nZ7USoRpIhNyaMu4L/KW9aCn914tpD2XMnqU=',
  'js/store.js?v=7': 'sha256-vu74GMnRC5Mhwccy2ahZUnyWHcT50QrpKBJzy9MSEBk=',
  'js/app.js?v=7': 'sha256-v6dKuwK7iBLTxEa/AwjEKzAtsSYcwZN21u9cEq1n60s=',
  'css/report.css?v=7': 'sha256-ty6WcLxSBpl24nX2N+8vfjZJAK4AioMAeni0mnGt5C0=',
  'js/stats.js?v=7': 'sha256-K6chfT2qYR/KGBDQy/osjT3EWq1qeQdBxvQtn4AD9gY=',
  'js/csv.js?v=7': 'sha256-Ffqp1y5EtK5NL+2Sg2/QRA4Hvw8C9txdzCo6rgby5SQ=',
  'js/report.js?v=7': 'sha256-Jd3q671nJIu8ND39oUAclRCG59friebKuNxIcOeqCRI=',
};

// ファイルを残す場所の名前。同じアドレスの下にほかのアプリを置いても混ざらないように、アプリの名前を付ける
const APP = 'solitaire-', PLACE = APP + VERSION;

// ---------- 新しい版を受け取る ----------
self.addEventListener('install', event => {
  self.skipWaiting();                                        // 前の版の画面が開いたままでも、待たずに切り替える
  event.waitUntil(keepAll());
});

async function keepAll() {
  // cache: 'reload'は、ブラウザが前に読んだファイルを使い回さないため。integrityは、指紋が合わなければ失敗させるため
  const files = await Promise.all(Object.entries(FILES).map(async ([file, integrity]) => [file, await fetch(file, { cache: 'reload', integrity })]));
  const place = await caches.open(PLACE);
  await Promise.all(files.map(([file, response]) => place.put(file, response)));
}

// ---------- 古い版を片づける ----------
// 1つ前の版は残しておく。切り替わった瞬間に読み込みの途中だった画面が、残りのファイルを読めるようにするため
self.addEventListener('activate', event => event.waitUntil(removeOld()));

async function removeOld() {
  const places = (await caches.keys()).filter(name => name.startsWith(APP));      // 作った順に並んでいる
  await Promise.all(places.slice(0, -2).map(name => caches.delete(name)));
}

// ---------- ページにファイルを渡す ----------
self.addEventListener('fetch', event => event.respondWith(answer(event.request)));

// 端末に残したものがないときや、読めないときは、ネットから読む
async function answer(request) {
  const kept = await find(request.mode === 'navigate' ? pageOf(request.url) : request).catch(() => undefined);
  return kept ?? fetch(request);
}

// 今の版を探し、なければ1つ前の版を探す
async function find(name) {
  const place = await caches.open(PLACE);
  return await place.match(name) ?? caches.match(name);
}

// 開こうとしている画面のファイル。「…/solitaire/」はindex.htmlのこと。「?」から後ろは見ない
function pageOf(url) {
  const { pathname } = new URL(url), top = new URL('./', self.location).pathname;
  return pathname === top ? 'index.html' : pathname;
}
