# Call It
- [x] Round board, play and sample leaderboard.
- [x] CoinGecko key stored privately; price and OHLCV proxy with 30-second cache.
- [x] Create game tables using provisional columns (the supplied table list was a placeholder).
- [x] Finish persistent round prices and verify real-price overlay.
- [x] Final phone and desktop checks, tests and save.
- [x] Add the supplied table fields and access protections without breaking existing data (retain existing primary keys; entries stay server-only).
- [x] Switch game writes to the supplied field names and verify guest lock-in and reload; 13 tests pass.
- [x] Round mechanics: 60-second lock window, shared p0 baseline, sigma5 and calm gate, void rule (unwatched rounds stay void, confirmed).
- [x] Every-minute sampling job created; checked by running it by hand. It only runs on its own once the app is published.
