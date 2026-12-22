// 公開の前に実行する。前に公開したときからファイルが変わっていれば、次のことをする。
//   1. index.htmlとreport.htmlの「?v=」の番号を、1つ増やす
//   2. sw.jsの、番号とファイルの一覧を作り直す
// 一覧には、ファイルごとの指紋（ハッシュ：中身が1文字でも違えば変わる値）を入れる。
// 公開したとおりのファイルがそろったかを、受け取ったブラウザが確かめられるようにするため。
const fs = require('fs'), path = require('path'), { createHash } = require('crypto');

const PAGES = ['index.html', 'report.html'];
const LIST = /const VERSION = (\d+);\nconst FILES = \{[^}]*\};/;
const placeOf = file => path.resolve(__dirname, '..', file);
const read = file => fs.readFileSync(placeOf(file), 'utf8');
const printOf = data => `sha256-${createHash('sha256').update(data).digest('base64')}`;

// 番号をversionにしたときの、2つのページとsw.jsの中身。一覧には、ページと、ページが<link>と<script>で読み込むファイルを全部入れる
function contents(version) {
  const pages = PAGES.map(page => [page, read(page).replace(/\?v=\d+/g, `?v=${version}`)]);
  const parts = new Set(pages.flatMap(([, text]) => [...text.matchAll(/<(?:link|script) [^>]*(?:href|src)="([^"]+)"/g)].map(found => found[1])));
  const files = [...pages, ...[...parts].map(part => [part, fs.readFileSync(placeOf(part.split('?')[0]))])];
  const list = files.map(([file, data]) => `  '${file}': '${printOf(data)}',\n`).join('');
  return [...pages, ['sw.js', read('sw.js').replace(LIST, () => `const VERSION = ${version};\nconst FILES = {\n${list}};`)]];
}

const version = () => Number(read('sw.js').match(LIST)[1]);
const isReady = () => contents(version()).every(([file, text]) => text === read(file));

if (require.main === module) {
  if (isReady()) {
    console.log(`変わったファイルはありません（番号は${version()}のまま）`);
  } else {
    for (const [file, text] of contents(version() + 1)) fs.writeFileSync(placeOf(file), text);
    console.log(`番号を${version()}にして、sw.jsの一覧を作り直しました`);
  }
}

module.exports = { isReady };
