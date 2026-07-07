import { computeRealizedStats, prisma } from '@trench/shared';

/**
 * Realized-P&L report over CLOSED positions — the Phase 1 acceptance
 * artifact. Win rate is always printed together with avg win, avg loss, and
 * max drawdown; open-position marks are a footnote, never the headline.
 *
 * Usage: npm run report [-- live]   (defaults to paper)
 */
async function main(): Promise<void> {
  const mode = process.argv[2] === 'live' ? 'live' : 'paper';

  const closed = await prisma.position.findMany({
    where: { status: 'closed', mode },
    include: { token: true },
    orderBy: { closedAt: 'asc' },
  });
  const openCount = await prisma.position.count({ where: { status: 'open', mode } });

  const stats = computeRealizedStats(
    closed.map((p) => ({ realizedPnl: p.realizedPnl, closedAt: p.closedAt ?? p.openedAt })),
  );

  const sol = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(4)} SOL`;
  const line = '─'.repeat(72);

  console.log(line);
  console.log(` REALIZED P&L REPORT — closed positions only · mode: ${mode}`);
  console.log(line);

  if (stats.closedCount === 0) {
    console.log(' no closed positions yet — run the paper engine for a real trial period');
    console.log(` open positions right now: ${openCount} (unrealized, not reported here)`);
    console.log(line);
    await prisma.$disconnect();
    return;
  }

  console.log(` closed positions : ${stats.closedCount}`);
  console.log(` total realized   : ${sol(stats.totalRealizedPnl)}`);
  console.log(' —— read the next four together, never win rate alone ——');
  console.log(` win rate         : ${(stats.winRate * 100).toFixed(1)}%`);
  console.log(` avg win          : ${sol(stats.avgWin)}`);
  console.log(` avg loss         : ${sol(stats.avgLoss)}`);
  console.log(` max drawdown     : ${stats.maxDrawdown.toFixed(4)} SOL`);
  console.log(line);

  console.log(' most recent closes:');
  console.log(' closed at            symbol      setup                    risk  realized');
  for (const p of closed.slice(-15)) {
    const when = (p.closedAt ?? p.openedAt).toISOString().replace('T', ' ').slice(0, 19);
    console.log(
      ` ${when}  ${p.token.symbol.slice(0, 10).padEnd(10)}  ${p.token.setup.padEnd(23)}  ` +
        `${String(p.token.riskScore ?? '—').padStart(4)}  ${sol(p.realizedPnl)}`,
    );
  }
  console.log(line);
  console.log(` open positions right now: ${openCount} (unrealized, not included above)`);
  console.log(line);

  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(String(error?.message ?? error));
  process.exit(1);
});
