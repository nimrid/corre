import type { Request, Response } from "express";
import { pool } from "../db.js";
import { broadcastNotification } from "../services/notificationService.js";

export async function getDashboardStats(_req: Request, res: Response) {
  try {
    const [
      statsResult,
      savingsResult,
      dailyUsersResult,
      monthlyUsersResult,
      dailyTxResult,
      monthlyTxResult,
    ] = await Promise.all([
      pool.query(`
        SELECT 
          (SELECT COUNT(*) FROM users) as total_users,
          (SELECT COUNT(*) FROM suspicious_activity) as suspicious_flags,
          (SELECT COUNT(*) FROM wallets) as total_wallets,
          (SELECT COUNT(*) FROM users WHERE created_at >= NOW() - INTERVAL '60 days') as active_users,
          (SELECT SUM(CASE WHEN usdc_amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN usdc_amount::numeric ELSE 0 END) FROM stock_purchases) as total_stock_purchases,
          (SELECT SUM(CASE WHEN usdc_amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN usdc_amount::numeric ELSE 0 END) FROM stock_sales) as total_stock_sales,
          (SELECT SUM(CASE WHEN amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN amount::numeric ELSE 0 END) FROM transactions WHERE asset_symbol = 'USDC') as base_transaction_volume,
          (SELECT SUM(amount) FROM private_market_purchases WHERE status = 'CONFIRMED') as total_private_market_volume
      `),
      pool.query(`
        SELECT 
          vault_type, 
          direction, 
          SUM(CASE WHEN usdc_amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN usdc_amount::numeric ELSE 0 END) as total 
        FROM savings_activity 
        GROUP BY vault_type, direction
      `),
      pool.query(`
        SELECT TO_CHAR(DATE(created_at), 'YYYY-MM-DD') as date, COUNT(*) as count 
        FROM users WHERE created_at >= NOW() - INTERVAL '30 days' 
        GROUP BY DATE(created_at) ORDER BY date ASC
      `),
      pool.query(`
        SELECT TO_CHAR(created_at, 'YYYY-MM') as date, COUNT(*) as count 
        FROM users WHERE created_at >= NOW() - INTERVAL '12 months' 
        GROUP BY TO_CHAR(created_at, 'YYYY-MM') ORDER BY date ASC
      `),
      pool.query(`
        WITH all_activity AS (
          SELECT created_at, CASE WHEN amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN amount::numeric ELSE 0 END as volume FROM transactions WHERE asset_symbol = 'USDC'
          UNION ALL
          SELECT created_at, CASE WHEN usdc_amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN usdc_amount::numeric ELSE 0 END as volume FROM savings_activity
          UNION ALL
          SELECT created_at, CASE WHEN usdc_amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN usdc_amount::numeric ELSE 0 END as volume FROM stock_purchases
          UNION ALL
          SELECT created_at, CASE WHEN usdc_amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN usdc_amount::numeric ELSE 0 END as volume FROM stock_sales
        )
        SELECT TO_CHAR(DATE(created_at), 'YYYY-MM-DD') as date, COUNT(*) as count, SUM(volume) as volume 
        FROM all_activity 
        WHERE created_at >= NOW() - INTERVAL '30 days' 
        GROUP BY DATE(created_at) 
        ORDER BY date ASC
      `),
      pool.query(`
        WITH all_activity AS (
          SELECT created_at, CASE WHEN amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN amount::numeric ELSE 0 END as volume FROM transactions WHERE asset_symbol = 'USDC'
          UNION ALL
          SELECT created_at, CASE WHEN usdc_amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN usdc_amount::numeric ELSE 0 END as volume FROM savings_activity
          UNION ALL
          SELECT created_at, CASE WHEN usdc_amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN usdc_amount::numeric ELSE 0 END as volume FROM stock_purchases
          UNION ALL
          SELECT created_at, CASE WHEN usdc_amount ~ '^[0-9]+(\\.[0-9]+)?$' THEN usdc_amount::numeric ELSE 0 END as volume FROM stock_sales
        )
        SELECT TO_CHAR(created_at, 'YYYY-MM') as date, COUNT(*) as count, SUM(volume) as volume 
        FROM all_activity 
        WHERE created_at >= NOW() - INTERVAL '12 months' 
        GROUP BY TO_CHAR(created_at, 'YYYY-MM') 
        ORDER BY date ASC
      `),
    ]);

    const statsRow = statsResult.rows[0];
    const totalUsers = parseInt(statsRow.total_users || "0", 10);
    const suspiciousFlags = parseInt(statsRow.suspicious_flags || "0", 10);
    const totalWallets = parseInt(statsRow.total_wallets || "0", 10);
    const activeUsers = parseInt(statsRow.active_users || "0", 10);
    const totalStockPurchases = parseFloat(statsRow.total_stock_purchases || "0");
    const totalStockSales = parseFloat(statsRow.total_stock_sales || "0");
    const baseTransactionVolume = parseFloat(statsRow.base_transaction_volume || "0");
    const totalPrivateMarketVolume = parseFloat(statsRow.total_private_market_volume || "0");

    let standardSavings = 0;
    let shieldedSavings = 0;

    for (const row of savingsResult.rows) {
      const type = row.vault_type.toLowerCase();
      const amount = parseFloat(row.total);
      
      if (type === 'standard' || type === 'regular') {
        if (row.direction === 'deposit') standardSavings += amount;
        else if (row.direction === 'withdrawal') standardSavings -= amount;
      } else if (type === 'shielded' || type === 'protected') {
        if (row.direction === 'deposit') shieldedSavings += amount;
        else if (row.direction === 'withdrawal') shieldedSavings -= amount;
      }
    }

    const netStockInvestments = totalStockPurchases - totalStockSales;

    // Add savings and gross stock trading volume to the total volume
    const transactionVolume =
      baseTransactionVolume +
      totalStockPurchases +
      totalStockSales +
      Math.abs(standardSavings) +
      Math.abs(shieldedSavings);

    return res.json({
      totalUsers,
      activeUsers,
      standardSavings,
      shieldedSavings,
      netStockInvestments,
      suspiciousFlags,
      transactionVolume,
      totalWallets,
      totalPrivateMarketVolume,
      charts: {
        dailyUsers: dailyUsersResult.rows.map(r => ({ date: r.date, count: parseInt(r.count, 10) })),
        monthlyUsers: monthlyUsersResult.rows.map(r => ({ date: r.date, count: parseInt(r.count, 10) })),
        dailyTransactions: dailyTxResult.rows.map(r => ({ date: r.date, count: parseInt(r.count, 10), volume: parseFloat(r.volume || '0') })),
        monthlyTransactions: monthlyTxResult.rows.map(r => ({ date: r.date, count: parseInt(r.count, 10), volume: parseFloat(r.volume || '0') }))
      }
    });
  } catch (err) {
    console.error("Error fetching admin stats:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}

export async function getUsersList(_req: Request, res: Response) {
  try {
    const query = `
      SELECT id, email, created_at AS joined_at, solana_wallet
      FROM (
        SELECT DISTINCT ON (u.id)
          u.id,
          u.email,
          u.created_at,
          w.address AS solana_wallet
        FROM users u
        LEFT JOIN wallets w ON u.id = w.user_id AND w.chain_type = 'solana'
        ORDER BY u.id, w.is_linked DESC NULLS LAST, w.id ASC NULLS LAST
      ) sub
      ORDER BY created_at DESC
      LIMIT 500
    `;
    const result = await pool.query(query);
    return res.json(result.rows);
  } catch (err) {
    console.error("Error fetching users list:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}

export async function getNotificationAudience(_req: Request, res: Response) {
  try {
    const [usersRes, pushRes, emailRes] = await Promise.all([
      pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM users`),
      pool.query<{ count: string }>(`SELECT COUNT(DISTINCT privy_user_id)::text AS count FROM push_subscriptions`),
      pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM users WHERE email IS NOT NULL AND TRIM(email) <> ''`),
    ]);

    return res.json({
      totalUsers: Number(usersRes.rows[0]?.count ?? 0),
      pushSubscribers: Number(pushRes.rows[0]?.count ?? 0),
      emailableUsers: Number(emailRes.rows[0]?.count ?? 0),
    });
  } catch (err) {
    console.error("Error fetching notification audience:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
}

export async function sendAdminBroadcast(req: Request, res: Response) {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  const rawActionUrl = typeof req.body?.actionUrl === "string" ? req.body.actionUrl.trim() : "/home";
  const campaignId =
    typeof req.body?.campaignId === "string" && req.body.campaignId.trim()
      ? req.body.campaignId.trim().slice(0, 80)
      : `campaign-${Date.now()}`;
  const testRecipient =
    typeof req.body?.testRecipient === "string" ? req.body.testRecipient.trim() : undefined;

  if (!title || title.length > 140) {
    return res.status(400).json({ error: "Title is required (max 140 characters)." });
  }
  if (!body || body.length > 1000) {
    return res.status(400).json({ error: "Message body is required (max 1000 characters)." });
  }
  if (!/^\/(?!\/|\\)/.test(rawActionUrl) || /[\u0000-\u001F\u007F]/.test(rawActionUrl)) {
    return res.status(400).json({ error: "Destination link must be a safe internal path starting with /." });
  }

  const channels = {
    inApp: req.body?.channels?.inApp !== false,
    push: req.body?.channels?.push !== false,
    email: req.body?.channels?.email === true,
  };

  if (!channels.inApp && !channels.push && !channels.email) {
    return res.status(400).json({ error: "Select at least one delivery channel." });
  }

  try {
    const summary = await broadcastNotification({
      title,
      body,
      actionUrl: rawActionUrl,
      campaignId,
      channels,
      testRecipient,
    });

    if (testRecipient && summary.targetUsers === 0) {
      return res.status(404).json({ error: `No user found matching "${testRecipient}".` });
    }

    return res.json(summary);
  } catch (err) {
    console.error("Error sending admin broadcast:", err);
    return res.status(500).json({ error: "Failed to send broadcast" });
  }
}
