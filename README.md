# TCG Card Collation

Single-page **pack-rate / collation** tool for card lines. MIT.

把出率表做成可打印的配卡方案。浏览器打开即可，不用起服务器。

排产（APS）是另一个仓库：**tcg-factory-aps**。

## Who it is for

计划员 / 工艺：已有箱出、盒出、卡种标识，要排出发卡线上怎么配。

不要把带客户 IP 的真实出率表提交进 git。

## Use

1. Download this repo (Code → Download ZIP, or `git clone https://github.com/liamliu-yu/tcg-card-collation.git`).
2. Open `card-rate-tool.html` in a browser.
3. Upload `examples/card-collation-sample.xlsx`, or pick a preset and download a blank template.

Demo product is **Sample Pack** (placeholder). Expected: four card types, two demo constraints.

The **五槽标准包** preset is a made-up 5-card pack: slots plus a few box rules (exact / mutual / every-N-boxes / conditional). Card names are fictional. Fill in quantities and upload.

Your own sheet needs columns: 标识 / 卡种 / 箱出 / 盒出. The tool does not invent print quantities.

## Develop

```bash
node tests/core.test.mjs
node scripts/build-single-html.mjs   # after editing src/
```

Engine is `src/core.js`. The HTML file is a built bundle.

## License

MIT. See [LICENSE](LICENSE).
