# social-monitor 社群監控

監控名單上的帳號每天有沒有更新：YT 長影片／短影片／直播／貼文、IG 貼文／短影片／限動、Threads 發文／海巡回覆。

- `accounts.json`：監控名單，增減帳號改這裡；`team` 相同的帳號會放在同一個分頁。沒有 `threads` 就不顯示那兩欄；有 `telegram` 會追蹤頻道訂閱數。
- `.github/workflows/monitor.yml`：檢查並把結果存到 `site/data.json`。由 cron-job.org 每 30 分鐘呼叫 workflow_dispatch 觸發；停止更新時先檢查那邊的任務和 GitHub 金鑰。
- `site/`：網頁。repo 開啟 GitHub Pages（Settings → Pages → Source 選 GitHub Actions）後，每次檢查完自動發布。

在自己電腦上執行：

```bash
npm install && npx playwright install chromium
npm run check   # 檢查一次
npm run serve   # 開 http://localhost:8080
```

## 限制

- 只讀不需登入的公開內容。Threads 每次只看得到最近約 4 則、IG 約 6 則；兩次檢查之間超過這個數量時，網頁會顯示「4+」（至少 4 則）。
- 帳號沒開放 IG 公開嵌入時讀不到，網頁顯示「無法判斷」，不會誤報成沒更新。
- IG 上的影片一律算「短影片」。
- 超過一天的 YouTube 內容只有大略日期，標示為「約」；開始監控後的新內容則準到小時。
- IG 限動未登入只看得到「目前有沒有」，沒有則數與內容；從前一天延續下來的限動，要到午夜後的檢查才能確定當天有沒有發。
- YouTube 直播算在開播那天。開始與結束時間由平台的「幾小時前結束」和影片長度推算，監控期間開播的較準，其餘標「約」。
- 讚數與留言數：IG、YouTube、Threads 都有（作者隱藏或關閉時不顯示）。YouTube 影片發布 30 天內會更新（3 天內較頻繁，之後一天一次，14 天後一週一次）；IG 只更新最近 6 則，Threads 只更新最近 4 則。
- 粉絲數從 2026-12-31 開始記錄，無法回補。IG、Threads 是精確數字；YouTube 滿 1,000 訂閱後只公開三位有效數字（例如 1,830），增減以 10 為單位跳動。
- 觀看數：YouTube 長片、短片、直播都有，滿 1,000 是概數；IG 短影片也有（發布 30 天內更新，每輪最多查 8 支）。YouTube 貼文、IG 貼文、Threads 沒有公開觀看數。
- 「狗哥K大」分頁的介面由 `site/zh.js` 轉成簡體；新增介面文字時，要把用到的繁體字補進對照表。
- 「數據曲線」（`site/curves.js`）：每點是當天發布內容目前累積的數字，算到昨天；前一期紀錄不足或數字還在補查時不做比較。
- 「需要注意」（`site/insight.js`）：斷更、一般觀看下滑一半以上、近兩週 5 則以上但一般觀看 20 以下；「表現突出」是近 7 天達到自己平常 5 倍的內容。「全員比較」用中位數。加 `?solo` 時只顯示該隊。
- IG 嵌入頁的粉絲數比個人頁延後更新；個人頁很快會被限流，所以沒有改用。
