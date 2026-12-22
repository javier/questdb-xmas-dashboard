# QuestDB Happy New Year Dashboard 🎄🎆

![The dashboard counting down to 2027](docs/preview.gif)

[Watch the full-quality video](docs/happy-new-year-2027.mp4)

A festive dashboard for New Year's Eve, built as a notebook in the
[QuestDB](https://questdb.com) Web Console. Every chart is a SQL query on
QuestDB 10.4, the order book Christmas tree, the twinkling lights and the
fireworks included.

> **The market data is simulated.** Prices, trades and order books come from
> seeded random walks generated in SQL. They are decoration, not market data.
> The New Year tracker map is the exception: it uses real time zones.

## What's on the dashboard

| Panel | What it is | How it's made |
|-------|------------|---------------|
| **HAPPY NEW YEAR marquee** | A light board of red, green and gold bulbs that twinkles every second | A 5x7 dot font stored as strings in SQL, one scatter point per bulb, random colour per refresh |
| **Countdown** | Hours, minutes and seconds until midnight in the chosen time zone | A stat tile fed by `to_str(..., 'HH:mm:ss')` |
| **2026 progress** | How much of the year is done | A gauge, rounded down so it reads 99.9% until midnight |
| **Counting down the last hour of 2026** | One-minute candles replaying the last hour of the year, with fireworks going off as it goes, and a fuse that rises to a final rocket at midnight | Candles from `SAMPLE BY 1m`, fireworks as points on circles computed in SQL, all driven by a playhead variable |
| **Order book tree** | A Christmas tree made of cumulative order book depth: bids to the left, asks to the right, level 1 at the top | `UNNEST` and `array_cum_sum` over 2D order book arrays, drawn as stacked horizontal bars, with random ornaments |
| **2026, one cell per day** | A calendar of 2026 where the days spell **2027** | A calendar heatmap; a 5x7 bitmap picks which days light up |
| **Who has rung in 2027?** | A world map where each city lights up after its local midnight | `to_utc('2027-01-01', tz)` per city, compared with the dashboard clock |
| **Wreath** | Happy · New · Year · from · QuestDB · 2027 | A donut chart |

## Run it locally

You need [Docker](https://docs.docker.com/get-docker/) and `curl`.

1. **Start QuestDB 10.4.**

   ```bash
   docker compose up -d
   ```

   The Web Console is at <http://localhost:9000>. If something else already
   uses port 9000, change the port mapping in `docker-compose.yml` and pass the
   new URL to the next step with `QDB_URL`.

2. **Create the data.**

   ```bash
   ./setup.sh
   # or, for another port or host:
   QDB_URL=http://localhost:19000 ./setup.sh
   ```

   This creates three tables, all prefixed with `nye_` so they don't clash
   with your own: `nye_trades` (a year of simulated FX trades, about 300k rows),
   `nye_market_data` (3,600 order book snapshots) and `nye_cities`. It drops
   and recreates those three tables on every run, and touches nothing else.
   The data is seeded, so every run produces the same candles.

3. **Import the notebook.** Open <http://localhost:9000>, open the tab bar
   menu, choose **Import tabs** and select `notebook/happy-new-year-2027.json`.

4. **Open the notebook tab** and switch it to preview mode for a clean view.

## Variables

The dashboard is driven by notebook variables, which you can edit in the
Variables popover:

| Variable | Default | What it does |
|----------|---------|--------------|
| `tz` | `'Europe/Madrid'` | Time zone for the countdown and its label. Any IANA zone works, for example `'America/New_York'`. |
| `target` | `to_utc('2027-01-01T00:00:00', @tz)` | Midnight in that time zone. |
| `simulated_now` | `to_utc('2026-12-31T16:00:00', @tz)` | The moment the dashboard pretends it is. The countdown, the gauge and the map all start from here. |
| `replay` | `true` | `true` animates everything. `false` freezes the countdown, gauge and map at `simulated_now` and shows the full candle chart, which is what you want for a still screenshot. |
| `replay_seconds` | `6` | How many real seconds the candle replay takes to play the last hour. Each loop then holds the finale for 5 seconds. |
| `playhead` | (computed) | Position of the candle replay, from 0 to 1. |
| `clock` | (computed) | The replay's simulated time. |

While `replay` is `true`, the countdown ticks in real time from
`simulated_now`, and the map replays the wave of cities that have already
reached midnight by then, starting at Kiritimati, on a 30 second loop.

## Recording a clip

1. Open the notebook in preview mode, make the browser full screen and wait a
   few seconds for the charts to settle.
2. Record about 35 seconds of screen (on macOS, Cmd+Shift+5). That covers one
   full map wave and three loops of the candle replay.
3. Convert the recording to an MP4 that social networks accept:

   ```bash
   ffmpeg -i recording.mov -vf "fps=30,scale=1920:-2" -c:v libx264 -pix_fmt yuv420p \
     -crf 20 -movflags +faststart -an happy-new-year.mp4
   ```

For a still image, set `replay` to `false` and take a screenshot.

## Clean up

```bash
docker compose down -v
```

This removes the `questdb-xmas` container and its `questdb-xmas-data` volume.

## Repository layout

```
docker-compose.yml   QuestDB 10.4 with a named volume
setup.sh             Creates the nye_ tables through the REST API
sql/                 One statement per file, run in order by setup.sh
notebook/            The Web Console notebook to import
```

## License

[Apache License 2.0](LICENSE)
