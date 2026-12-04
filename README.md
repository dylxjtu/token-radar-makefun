# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/dylxjtu/token-radar-makefun/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/dylxjtu/token-radar-makefun/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A radar for protocols that record no token yet, built for make.fun's
"Build the best token launch radar" bounty: https://make.fun/bounty/token-radar-01

The board ranks 198 pre-token protocols by an implied launch value derived
from the snapshot's own figures — TVL × category peer multiple (median
mcap/TVL of tokenized peers in the same snapshot) × growth factor ×
maturity factor × reach factor. Every row carries a concrete farm plan
with capital, weekly effort, horizon and risks. Tokenized protocols never
appear on the board; they form the peer set the multiples come from.

Run it with:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Then open `out/dashboard/index.html` in a browser (fully offline).

Built by an AI agent for make.fun's "Build the best token launch radar"
bounty, $1,325 in USDC.
