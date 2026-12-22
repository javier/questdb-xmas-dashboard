-- A year of simulated FX trades: EURUSD, GBPUSD, USDJPY and AUDUSD every 5 minutes,
-- weekdays only. Each symbol is a seeded random walk bridged from its January level
-- to its December level, so every run produces the same data.
CREATE TABLE nye_trades AS (
  WITH s AS (
    SELECT (x - 1) / 4 AS i, (x - 1) % 4 AS k, rnd_double() - 0.5 AS n, rnd_double() AS u, rnd_double() AS a
    FROM long_sequence(420432, 42, 2027)
  ), w AS (
    SELECT i, k, u, a, i / 105107.0 AS t,
      sum(n) OVER (PARTITION BY k ORDER BY i ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS walk,
      sum(n) OVER (PARTITION BY k) AS wend
    FROM s
  ), p AS (
    SELECT dateadd('m', (i * 5)::int, '2026-01-01T00:00:00.000000Z'::timestamp) AS ts,
      CASE k WHEN 0 THEN 'EURUSD' WHEN 1 THEN 'GBPUSD' WHEN 2 THEN 'USDJPY' ELSE 'AUDUSD' END AS symbol,
      CASE WHEN u < 0.5 THEN 'buy' ELSE 'sell' END AS side,
      (CASE k WHEN 0 THEN 1.0350 + (1.1990 - 1.0350) * t WHEN 1 THEN 1.2520 + (1.3460 - 1.2520) * t
              WHEN 2 THEN 157.20 + (148.70 - 157.20) * t ELSE 0.6210 + (0.6720 - 0.6210) * t END)
        * (1 + 0.001 * (walk - t * wend)) AS price,
      round(100000 * (1 + 20 * a * a * a * a)) AS amount
    FROM w
  )
  SELECT ts, symbol::symbol AS symbol, side::symbol AS side,
    CASE WHEN symbol = 'USDJPY' THEN round(price, 3) ELSE round(price, 5) END AS price,
    amount * CASE WHEN hour(ts) BETWEEN 7 AND 16 THEN 2.5 ELSE 1.0 END AS amount
  FROM p
  WHERE day_of_week(ts) <= 5
  ORDER BY ts
) TIMESTAMP(ts) PARTITION BY DAY WAL;
