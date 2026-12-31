// 把介面文字換成簡體（用語也換成大陸習慣）；影片和貼文的標題保持原文
const WORDS = [['長影片', '长视频'], ['短影片', '短视频'], ['影片', '视频'], ['貼文', '帖子'], ['限動', '快拍'], ['留言', '评论'], ['海巡', '互动'], ['持平', '不变'], ['篩選', '筛选'], ['資料', '数据'], ['數據', '数据'], ['點擊', '点击'], ['標題', '标题']];
const FROM = '並併來個偉偵傳內兩凍別則剛動勢區卻吳員單圍圓圖執報塊夠寫專對帳幣幾張後從愛態應戰捨捲掛採換擇擊擋據敗數斷時暫會條標樣機橫檢欄殘沒況減測滿為無爾狀現畫當發監確禮種稱積筆範篩簡紀約純組結絕給統絲經網線縮總續與舊萬蓋薦號衛補裡視覽觀訂計記試認誤說請論謙識譯讀變讚貼資賈趨較載輪輸這連週進過達選還邊鈕錄鍾長閉開間閱關隊隱響頁頂項預頻題類顯飛餘馬體麼點齊龐';
const TO = '并并来个伟侦传内两冻别则刚动势区却吴员单围圆图执报块够写专对帐币几张后从爱态应战舍卷挂采换择击挡据败数断时暂会条标样机横检栏残没况减测满为无尔状现画当发监确礼种称积笔范筛简纪约纯组结绝给统丝经网线缩总续与旧万盖荐号卫补里视览观订计记试认误说请论谦识译读变赞贴资贾趋较载轮输这连周进过达选还边钮录钟长闭开间阅关队隐响页顶项预频题类显飞余马体么点齐庞';
const MAP = new Map([...FROM].map((c, i) => [c, TO[i]]));

let on = false;
const before = new Map(); // 節點 → 原文，切回其他隊時還原
export function toHans(text) {
  for (const [a, b] of WORDS) text = text.replaceAll(a, b);
  return [...text].map(c => MAP.get(c) ?? c).join('');
}
export const zhHans = text => (on ? toHans(text) : text);

function convert(root) {
  if (root.nodeType === 3) {
    const p = root.parentElement;
    if (!p || p.closest('a:not(.pi), .pt2, #teams, script, style')) return;
    const next = toHans(root.data);
    if (next !== root.data) { before.set(root, root.data); root.data = next; }
    return;
  }
  if (root.nodeType !== 1) return;
  for (const e of [root, ...root.querySelectorAll('[aria-label]')]) {
    const v = e.getAttribute('aria-label');
    if (v) e.setAttribute('aria-label', toHans(v));
  }
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  nodes.forEach(convert);
}

let watcher;
export function simplify(want) {
  if (want === on) return;
  on = want;
  document.documentElement.lang = on ? 'zh-Hans' : 'zh-Hant';
  if (on) {
    convert(document.body);
    watcher = new MutationObserver(list => { for (const m of list) m.addedNodes.forEach(convert); });
    watcher.observe(document.body, { childList: true, subtree: true });
  } else {
    watcher.disconnect();
    for (const [node, text] of before) if (node.isConnected) node.data = text;
    before.clear();
  }
  document.title = zhHans('頻道例行公事');
}
