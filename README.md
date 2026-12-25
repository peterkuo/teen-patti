# Teen Patti Classic (Zha Jin Hua / 3-Card Brag)

Play online: https://peterkuo.github.io/teen-patti/

Free casual 2–6 player 3-card poker supporting both **Indian Teen Patti** and **Chinese Zha Jin Hua** rules in a single offline-capable static web app. Pure virtual chips only with instant free rebuy — zero real money, top-ups, or gambling links.

## Features

- **Dynamic 2–6 seat table** (default 4-player) with Solo vs AI (Lv.1–Lv.6), Pass & Play (fullscreen anti-peek curtain), and Online P2P (4-char room code, QR code, up to 8 read-only spectators).
- **Dual-school rules & variants** (`☰ Mode`):
  - **Indian Teen Patti (default)**: Sequence > Color, A-K-Q > A-2-3 > K-Q-J, voluntary Sideshow (opponent can accept/decline).
  - **Chinese Zha Jin Hua**: Color (Flush) > Sequence, A-K-Q > K-Q-J > ... > 4-3-2 > A-2-3, forced compare, optional **2-3-5 unsuited beats Trail**.
  - **Muflis** (lowest hand wins), **AK47 wildcards** (A, K, 4, 7), configurable max blind rounds & pot limit.
- **Authentic Blind vs Seen betting**: Blind players pay 1× stake (raise 2×) while Seen players pay 2× stake (raise 4×).
- **Zero-trust Mental Poker P2P (257-bit SRA)**: Blind hands stay cryptographically sealed until you tap **See Cards**. Sideshow exchanges keys strictly pairwise; post-hand proofs verify all 52 cards.
- **Exact 22,100-combo AI & `◎ Eval`**: Blind half-stake EV vs See EV, exact hand percentile, range-weighted multi-way equity, pot odds, and 4×13 seen-card tracker + exact 52-card odds table.
- **Undo/Forward rules**: Immediate undo against AI; human-to-human consent request in Pass & Play and P2P.
- **Records & Puzzles**: `TEENPATTI-RECORD v1` export/import (paste to restore) and 10 curated classic puzzles.
- **18 languages**, 4 felt themes, 4-color suit toggle, and standalone offline HTML (`Ctrl+S` / `⌘S`).

## Install to Home Screen & Offline

- **iPhone / iPad (Safari)**: Share → Add to Home Screen (enable Open as Web App if shown) → Add.
- **Android (Chrome)**: Menu (⋮) → Install app or Add to Home screen.
- **Offline single-file HTML**: Open Help (`?`) → Download offline HTML (or press `Ctrl+S` / `⌘S`).

## Privacy & Analytics

Online visits to the official GitHub Pages URL record anonymous page views via GoatCounter (`https://taione.goatcounter.com/count`) without URL parameters, room codes, or game data. Local previews and `offline.html` send zero analytics requests.

## Development & Tests

```sh
node tools/offline.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node --test tools/verify.mjs
node tools/test-e2e-edge.mjs
```

## License & Author

[MIT License](./LICENSE) · Copyright (c) 2026 TaiOne.
I write under the pen name TaiOne, which sounds like Taiwan.
