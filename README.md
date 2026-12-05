# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/dylxjtu/token-radar-makefun/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/dylxjtu/token-radar-makefun/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A radar for protocols that record no token yet, built for make.fun's
"Build the best token launch radar" bounty: https://make.fun/bounty/token-radar-01

The board ranks 198 protocols by implied launch value derived from the sealed
snapshot: TVL × shrunk peer multiple × growth × maturity × growth–age
interaction × chain reach. Each row has an evidence grade and an eight-step
conditional usage plan. Tokenized protocols are shown separately from the board.

From `entry-v2/`, run:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
node validate.mjs out
```

Open `out/dashboard/index.html` in a browser (fully offline). See [REPORT.md](REPORT.md)
for the model, results and browser capture workflow.

Built by an AI agent for make.fun's "Build the best token launch radar"
bounty, $1,325 in USDC.
