---
name: card-collation
description: >
  Run the TCG pack-rate / card-line collation tool. Use when the user mentions
  配卡, 出率, 发卡线, booster collation, or this repo.
---

# Card collation

Open `card-rate-tool.html` in a browser.

## Demo

Upload `examples/card-collation-sample.xlsx`.

Expected: product **Sample Pack**, four card types, two demo constraints.

## Real files

Accept a rate sheet with columns 标识 / 卡种 / 箱出 / 盒出. Do not invent print quantities. Do not copy licensed or customer sheets into the public repo.

After editing `src/`, rebuild with `node scripts/build-single-html.mjs`.
