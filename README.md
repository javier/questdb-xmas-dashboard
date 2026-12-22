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
reached midnight by then, starting at Kiritimati, on a 30 second loop. The
countdown loops every hour, so with the defaults it always reads 07:xx:xx:
the minutes and seconds tick, the hour stays put. That is intended, since it
shows what the dashboard looks like at the posting time.

### Watching it live on New Year's Eve

Set `replay` to `false` and `simulated_now` to `now()`. The countdown, the
gauge and the map then follow the real clock, all the way to midnight in
`tz`, and the candle chart shows the whole hour.

## How the video was made

The clip at the top was recorded from the live dashboard by JavaScript running
in the page, with no screen recorder, video editor or post-processing.

1. **Find the charts.** Each panel is an Apache ECharts canvas inside a React
   app. ECharts isn't exposed globally, so the script reaches each chart
   instance through React's internal state (`__reactFiber$...` on the chart's
   DOM node).
2. **Redraw the dashboard on a hidden canvas.** Every frame paints the full
   dashboard onto a smaller output canvas with the same proportions, so there
   are no side bars. The sizes depend on your screen and window: in this take
   the dashboard measured 2063x1568 and the output was 1576x1200, with the
   close-up scale tuned to match. Panel backgrounds, titles and
   icons come from the DOM, read once. The countdown text is read live from the
   DOM. Charts in the wide shot are copied from the on-screen canvases; for
   close-ups they are re-rendered at 1.75x so they stay sharp when zoomed:

   ```js
   chart.getZr().painter.getRenderedCanvas({ pixelRatio: 1.75 })
   ```

3. **Move a virtual camera.** A camera is a centre point plus a width, eased
   between keyframes:

   | Time | Shot |
   |------|------|
   | 0 to 8.2 s | Full dashboard, still |
   | 9.2 to 10.3 s | Order book tree and countdown |
   | 11.4 to 14.7 s | 2027 calendar and world map |
   | 15.8 to 18.3 s | Candlesticks, slow pan following the price |
   | 19.4 s to end | Full dashboard |

4. **Sync with the data.** The animations follow the wall clock, so the start
   can be planned. The candle replay restarts when epoch seconds % 11 = 0, and
   the map wave when epoch seconds % 35 = 0. The final take started when
   epoch % 11 = 0 and epoch % 35 = 9, so the candle chart is empty at 0 s and
   new cities light up while the camera is on the map. That alignment comes
   round every 385 s.
5. **Encode in the browser** with `MediaRecorder`, pushing frames by hand:

   ```js
   const stream = canvas.captureStream(0);
   const track = stream.getVideoTracks()[0];
   const recorder = new MediaRecorder(stream, {
     mimeType: 'video/mp4;codecs=avc1.64002A', // H.264
     videoBitsPerSecond: 16e6
   });
   // on each requestAnimationFrame: draw the frame, then
   track.requestFrame();
   ```

   The result is saved as a normal browser download.
6. **Check the take.** Log the gap between frames to catch stutter (anything
   over 40 ms), then seek through the video and review key frames side by side.

### Record your own take

[`scripts/record-dashboard.js`](scripts/record-dashboard.js) puts those steps
together in one file:

1. Open the dashboard in Chrome, full screen and in preview mode.
2. Paste the script into the DevTools console.
3. Optionally run `dashboardRecorder.preview(10)` to see the framing at 10 s
   (`dashboardRecorder.closePreview()` closes it).
4. Run `dashboardRecorder.record()`. It waits for the next aligned start,
   records, and downloads `dashboard.mp4`. `dashboardRecorder.cancel()` stops
   it.

The wait can take up to about 6.5 minutes, because the candle and map cycles
only line up every 385 s. To start sooner, loosen `isGoodStart` near the top
of the script: `epoch % 11 === 0` alone keeps the empty-chart start and
ignores the map.

It is example code for this dashboard. The camera positions assume a
dashboard of about 2063x1568, the start rule assumes `replay_seconds` is 6
(a 6 s replay plus the 5 s hold), and it finds the dashboard by the console's
`GridScroll` and `CellWrapper` class names. To adapt it, edit `CONFIG`
(size, bitrate, duration, file name), `HEADLINE` and `CANDLES` (the charts it
watches), `isGoodStart` and `buildKeyframes()` (the camera moves; keep only
the first and last keyframes for a static video).

Limitations: the tab must stay visible, because Chrome throttles hidden tabs.
Steps 1 and 2 rely on React and ECharts internals, which can change between
console versions. The layout is read once, so don't scroll or resize during a
take.

### The simple way

A screen recording works too, without the camera moves:

1. Open the notebook in preview mode, make the browser full screen and wait a
   few seconds for the charts to settle.
2. Record about 35 seconds (on macOS, Cmd+Shift+5). That covers one full map
   wave and three loops of the candle replay.
3. Convert it to an MP4 that social networks accept:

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
scripts/             The in-browser recorder used for the video
docs/                Preview GIF and video
```

## License

[Apache License 2.0](LICENSE)
