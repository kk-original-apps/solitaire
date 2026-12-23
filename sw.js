// アプリのファイルを端末に残し、通信できないときも開けるようにする（サービスワーカー）。
// ページとは別にブラウザの中で動き、ページがファイルを読もうとするたびに、端末に残したものを渡す。
//
// 新しい版を公開すると、ブラウザは、アプリを開いたときに、このファイルが変わったことに気づく。
// そこで新しい版のファイルを全部受け取り、指紋が一覧と合うことを確かめてから、新しい版に切り替える。
// 1つでも受け取れないか、合わなければ、今の版を使い続け、次に開いたときにやり直す。
// 切り替わるのは画面を開いた後なので、新しい版が見えるのは、その次に開いたときになる。

// 版の番号と、端末に残すファイルの一覧（名前と指紋）。公開の前にtools/publish.jsが書き換えるので、手では変えない
const VERSION = 9;
const FILES = {
  'index.html': 'sha256-kfurus4cStSjVng08Gjhvk0ZvAqvIk2gACpc3VY7LvY=',
  'report.html': 'sha256-4+PJB5+pv6zeFGnLH2aikM7mhmtwITCT8FltV/vXI7U=',
  'manifest.webmanifest': 'sha256-X2RrfK5bjSWRprbgQWmZpztyz1ErUfMVLyfqRUvrrXU=',
  'icons/icon-192.png': 'sha256-MZDMxwzcXURmp22yTFDkhl/dlKHfT4TWTyapCeqE8kc=',
  'css/style.css?v=9': 'sha256-N9mAqRzXusOf7n/+2uiURUBv4kT2jZBljzaKq7x9zGc=',
  'js/rules.js?v=9': 'sha256-oGjN/iXTTJm4LSb44+3qi8E7j5VXpnW/7m3SwmtvQcA=',
  'js/stuck.js?v=9': 'sha256-2epGNYGAYDyomWTFmxZR6zNiTJZ5VpHS4RN2pLFlpgo=',
  'js/layout.js?v=9': 'sha256-LZgcXMqyT2qlse6DyV3ygwfGYPCyjV44XbdG4MfTAAc=',
  'js/steps.js?v=9': 'sha256-ruBpl5CTmnkLaurVA26TjUQW6a15mu6WGLBbiv4JZmM=',
  'js/store.js?v=9': 'sha256-7eTkxcdwZ05+wW2pC0RsQbtIibh5zFgUUtSEajvLb9Q=',
  'js/app.js?v=9': 'sha256-9jYUiMESzE0ldrxg38kgt5Fr++xDWk3157nUiDDbrJ0=',
  'css/report.css?v=9': 'sha256-a4sozmREFDXZNjdhIk9o3mdusDQNqGlEqmKr6td7avM=',
  'js/stats.js?v=9': 'sha256-rOjMYl+84P+YoW4ubUSxG1nOBE7GI7EfZDjvNHvdLXY=',
  'js/csv.js?v=9': 'sha256-C0yNBl2hDWJE6D2+lt2eCYfvHeD9fRTPYP7q7PrmPRc=',
  'js/report.js?v=9': 'sha256-cL0sGVXYGXKEuqXZW8yTsIErIeh0/aLLPqWJO+yP9dU=',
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
