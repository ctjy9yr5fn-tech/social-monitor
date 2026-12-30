# social-monitor 社群監控

監控名單上的帳號每天有沒有更新：YT 長影片／短影片／貼文、IG 貼文／短影片、Threads 發文／海巡回覆。

- `accounts.json`：監控名單，增減帳號改這裡；`team` 相同的帳號會放在同一個分頁。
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
- IG 上的影片一律算「短影片」。YouTube 直播不在監控範圍。
- 超過一天的 YouTube 內容只有大略日期，標示為「約」；開始監控後的新內容則準到小時。
