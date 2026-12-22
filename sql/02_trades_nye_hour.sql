-- The countdown hour: one EURUSD trade per second from 23:00 to 23:59:59 UTC on
-- New Year's Eve, rallying into midnight. The last trade of the year prints at 1.2027.
INSERT INTO nye_trades
SELECT dateadd('s', i::int, '2026-12-31T23:00:00.000000Z'::timestamp) AS ts, 'EURUSD' AS symbol,
  CASE WHEN u < 0.55 THEN 'buy' ELSE 'sell' END AS side,
  round((1.1990 + (1.2027 - 1.1990) * t) * (1 + 0.00006 * (walk - t * wend)), 5) AS price,
  round(50000 * (1 + 10 * a * a * a) * (1 + 3 * t * t)) AS amount
FROM (
  SELECT i, u, a, i / 3599.0 AS t,
    sum(n) OVER (ORDER BY i ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS walk,
    sum(n) OVER () AS wend
  FROM (SELECT x - 1 AS i, rnd_double() - 0.5 AS n, rnd_double() AS u, rnd_double() AS a FROM long_sequence(3600, 12, 31))
);
