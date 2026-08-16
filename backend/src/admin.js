/**
 * admin.js — Master Admin Panel & Node Management for Sharemate
 * 
 * Protected by ADMIN_SECRET environment variable.
 * Access at: GET /admin or GET /api/admin/status
 */

import {
  getAllNodes,
  getFileStats,
  addNode,
  toggleNode,
  upgradeNode,
  deleteNode,
  syncNodeStorage,
  wipeNodeFiles,
  getRecentFiles,
  logAdminAction,
  addIpRule,
  deleteIpRule,
  getAllIpRules,
  clearRateLimitsByHash,
  getActiveRateLimits
} from './db.js';
import { formatBytes, hashIp } from './crypto-utils.js';

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function jsonOk(data) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
}

function jsonError(message, status = 400) {
  return new Response(JSON.stringify({ error: message, success: false }), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

export async function handleAdmin(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, ''); // normalize trailing slash

  // Auth check — Authorization header or admin_session cookie
  const authHeader = request.headers.get('Authorization') || '';
  const headerSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  
  const cookieHeader = request.headers.get('Cookie') || '';
  const cookieMatch = cookieHeader.match(/admin_session=([^;]+)/);
  const cookieSecret = cookieMatch ? cookieMatch[1] : '';

  const secret = headerSecret || cookieSecret;
  const isAuthenticated = secret && secret === env.ADMIN_SECRET;

  // CSRF Origin Check for mutating endpoints
  const origin = request.headers.get('Origin') || '';
  if (request.method !== 'GET' && request.method !== 'OPTIONS') {
    const isSameOrigin = origin && origin === url.origin;
    const isLocalhost = origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:');
    const isWorkersDev = origin.endsWith('.workers.dev');
    const allowedAdminOrigins = (env.FRONTEND_URL || '').split(',').map(o => o.trim());
    if (origin && !isSameOrigin && !isLocalhost && !isWorkersDev && origin !== 'https://sharemate.live' && origin !== 'https://www.sharemate.live' && !allowedAdminOrigins.includes(origin)) {
      return jsonError('Forbidden cross-origin request.', 403);
    }
  }

  const isAdminStatusPath = path === '/api/admin/status' || path === '/admin' || path === '/admin/status';

  // ── Authentication Endpoints ──
  if (request.method === 'POST' && path === '/api/admin/login') {
    let body;
    try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
    if (body.secret === env.ADMIN_SECRET) {
      const isProd = env.ENVIRONMENT !== 'development';
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': `admin_session=${body.secret}; HttpOnly; Path=/; Max-Age=86400; SameSite=Strict${isProd ? '; Secure' : ''}`
        }
      });
    }
    return jsonError('Invalid secret.', 401);
  }

  if ((request.method === 'POST' || request.method === 'GET') && (path === '/api/admin/logout' || path === '/admin/logout')) {
    const isProd = env.ENVIRONMENT !== 'development';
    const deleteCookie = `admin_session=; HttpOnly; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict${isProd ? '; Secure' : ''}`;
    if (request.method === 'GET') {
      return new Response(null, {
        status: 302,
        headers: {
          'Location': '/admin',
          'Set-Cookie': deleteCookie
        }
      });
    }
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Set-Cookie': deleteCookie
      }
    });
  }

  // Serve login page if unauthenticated
  if (request.method === 'GET' && isAdminStatusPath && !isAuthenticated) {
    return new Response(getLoginHtml(), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }

  if (!isAuthenticated) {
    return jsonError('Unauthorized. Admin session required.', 401);
  }

  // ── GET Dashboard Page ──
  if (request.method === 'GET' && isAdminStatusPath) {
    return await handleStatusPage(request, env, secret);
  }

  // ── Storage Node Control Endpoints ──
  
  // POST /api/admin/refresh-nodes — Sync and recalculate actual usage across all nodes
  if (request.method === 'POST' && (path === '/api/admin/refresh-nodes' || path === '/admin/refresh-nodes')) {
    let body = {};
    try { body = await request.json(); } catch {}
    await syncNodeStorage(env.DB, body.node_id || null);
    await logAdminAction(env.DB, { action: 'refresh_nodes', details: body.node_id ? `Node ${body.node_id}` : 'All nodes' });
    return jsonOk({ success: true, message: 'Storage nodes synchronized with active file records.' });
  }

  // POST /api/admin/toggle-node — Enable or disable a node
  if (request.method === 'POST' && (path === '/api/admin/toggle-node' || path === '/admin/toggle-node')) {
    let body;
    try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
    if (!body.node_id) return jsonError('node_id required', 400);
    const isActive = await toggleNode(env.DB, body.node_id);
    await logAdminAction(env.DB, { action: 'toggle_node', details: `Node ${body.node_id} set to ${isActive ? 'Active' : 'Disabled'}` });
    return jsonOk({ success: true, is_active: isActive });
  }

  // POST /api/admin/upgrade-node — Update capacity / bytes_limit for a node
  if (request.method === 'POST' && (path === '/api/admin/upgrade-node' || path === '/admin/upgrade-node')) {
    let body;
    try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
    if (!body.node_id || !body.bytes_limit) return jsonError('node_id and bytes_limit required', 400);
    await upgradeNode(env.DB, body.node_id, Number(body.bytes_limit));
    await logAdminAction(env.DB, { action: 'upgrade_node', details: `Node ${body.node_id} upgraded to ${formatBytes(body.bytes_limit)}` });
    return jsonOk({ success: true, message: 'Node storage capacity updated successfully.' });
  }

  // POST /api/admin/delete-node — Delete a storage node from the registry
  if (request.method === 'POST' && (path === '/api/admin/delete-node' || path === '/admin/delete-node')) {
    let body;
    try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
    if (!body.node_id) return jsonError('node_id required', 400);
    await deleteNode(env.DB, body.node_id);
    await logAdminAction(env.DB, { action: 'delete_node', details: `Deleted node ${body.node_id}` });
    return jsonOk({ success: true, message: `Node ${body.node_id} deleted.` });
  }

  // POST /api/admin/wipe-node — Purge all stored files from a specific node
  if (request.method === 'POST' && (path === '/api/admin/wipe-node' || path === '/admin/wipe-node')) {
    let body;
    try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
    if (!body.node_id) return jsonError('node_id required', 400);
    const count = await wipeNodeFiles(env.DB, body.node_id, env);
    await logAdminAction(env.DB, { action: 'wipe_node', details: `Wiped ${count} files from node ${body.node_id}` });
    return jsonOk({ success: true, deleted_files: count, message: `Deleted ${count} files and cleared node ${body.node_id}.` });
  }

  // POST /api/admin/purge-expired — Force cleanup of all expired files
  if (request.method === 'POST' && (path === '/api/admin/purge-expired' || path === '/admin/purge-expired')) {
    try {
      const { cleanupExpiredFiles } = await import('./index.js');
      if (typeof cleanupExpiredFiles === 'function') {
        await cleanupExpiredFiles(env);
      } else {
        // Fallback: direct database purge
        await env.DB.prepare(`UPDATE files SET is_deleted = 1 WHERE (expires_at < datetime('now') OR download_count >= max_downloads) AND is_deleted = 0`).run();
      }
      await syncNodeStorage(env.DB);
      await logAdminAction(env.DB, { action: 'purge_expired', details: `Purged expired files and synchronized storage` });
      return jsonOk({ success: true, message: 'Expired files purged and storage counters updated.' });
    } catch (err) {
      console.error('Purge error:', err);
      // Fallback clean
      try {
        await env.DB.prepare(`UPDATE files SET is_deleted = 1 WHERE (expires_at < datetime('now') OR download_count >= max_downloads) AND is_deleted = 0`).run();
        await syncNodeStorage(env.DB);
        return jsonOk({ success: true, message: 'Direct database purge succeeded.' });
      } catch (innerErr) {
        return jsonError('Purge failed: ' + err.message, 500);
      }
    }
  }

  // POST /api/admin/add-node — Add a new storage account
  if (request.method === 'POST' && (path === '/api/admin/add-node' || path === '/admin/add-node')) {
    return await handleAddNode(request, env, secret);
  }

  // POST /api/admin/ip-rules — Whitelist/Blacklist IP
  if (request.method === 'POST' && (path === '/api/admin/ip-rules' || path === '/admin/ip-rules')) {
    return await handleAddIpRule(request, env, secret);
  }

  // POST /api/admin/delete-ip-rule — Remove IP Rule
  if (request.method === 'POST' && (path === '/api/admin/delete-ip-rule' || path === '/admin/delete-ip-rule')) {
    return await handleDeleteIpRule(request, env, secret);
  }

  // POST /api/admin/clear-rate-limits — Reset IP limits
  if (request.method === 'POST' && (path === '/api/admin/clear-rate-limits' || path === '/admin/clear-rate-limits')) {
    return await handleClearRateLimits(request, env, secret);
  }

  return jsonError('Admin route not found.', 404);
}

async function handleAddNode(request, env, secret) {
  let body;
  try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
  const { node_id, account_id, access_key_id, secret_access_key, bucket_name, bytes_limit } = body;
  if (!node_id || !account_id || !access_key_id || !secret_access_key || !bucket_name) {
    return jsonError('All fields are required.', 400);
  }

  await addNode(env.DB, {
    node_id: node_id.trim(),
    account_id: account_id.trim(),
    access_key_id: access_key_id.trim(),
    secret_access_key: secret_access_key.trim(),
    bucket_name: bucket_name.trim(),
    bytes_limit: Number(bytes_limit) || Math.round(9.5 * 1024 * 1024 * 1024),
  });

  await logAdminAction(env.DB, { action: 'add_node', details: `Added node ${node_id}` });
  return jsonOk({ success: true, message: `Node ${node_id} added successfully.` });
}

async function handleAddIpRule(request, env, secret) {
  let body;
  try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
  const { ip_address, rule_type, reason } = body;
  if (!ip_address || !['blacklist', 'whitelist'].includes(rule_type)) {
    return jsonError('ip_address and valid rule_type required.', 400);
  }

  const ipHash = await hashIp(ip_address.trim(), env.RATE_LIMIT_SALT || 'salt');
  await addIpRule(env.DB, {
    ip_address: ip_address.trim(),
    ip_hash: ipHash,
    rule_type,
    reason: (reason || '').trim(),
  });

  await logAdminAction(env.DB, { action: 'add_ip_rule', details: `${rule_type.toUpperCase()} ${ip_address}` });
  return jsonOk({ success: true, ip_hash: ipHash, message: `Rule added for IP (Hash: ${ipHash.slice(0, 12)}...)` });
}

async function handleDeleteIpRule(request, env, secret) {
  let body;
  try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
  if (!body.ip_address) return jsonError('ip_address required', 400);
  await deleteIpRule(env.DB, body.ip_address.trim());
  await logAdminAction(env.DB, { action: 'delete_ip_rule', details: `Removed IP rule for ${body.ip_address}` });
  return jsonOk({ success: true, message: 'IP rule removed.' });
}

async function handleClearRateLimits(request, env, secret) {
  let body;
  try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
  if (!body.ip_hash && !body.ip_address) return jsonError('ip_hash or ip_address required', 400);
  const ipHash = body.ip_hash || (await hashIp(body.ip_address.trim(), env.RATE_LIMIT_SALT || 'salt'));
  await clearRateLimitsByHash(env.DB, ipHash);
  await logAdminAction(env.DB, { action: 'clear_rate_limits', details: `Reset limits for hash ${ipHash.slice(0, 12)}` });
  return jsonOk({ success: true, message: 'Rate limits cleared for this hashed IP.' });
}

/**
 * Returns the Modern HTML Status Dashboard with Multi-Tab UI.
 */
async function handleStatusPage(request, env, secret) {
  const [nodes, stats, ipRules, activeLimits, recentFiles, auditLogs] = await Promise.all([
    getAllNodes(env.DB),
    getFileStats(env.DB),
    getAllIpRules(env.DB).catch(() => []),
    getActiveRateLimits(env.DB).catch(() => []),
    getRecentFiles(env.DB, 35).catch(() => []),
    env.DB.prepare(`SELECT * FROM admin_audit_log ORDER BY created_at DESC LIMIT 30`).all().then(r => r.results || []).catch(() => [])
  ]);

  const totalStorage = nodes.reduce((sum, n) => sum + (n.bytes_limit || 0), 0);
  const totalUsed = nodes.reduce((sum, n) => sum + (n.bytes_used || 0), 0);
  const totalPercentage = totalStorage > 0 ? Math.round((totalUsed / totalStorage) * 100) : 0;

  // Render Nodes Rows
  const nodeRows = nodes.map(node => {
    const usagePct = node.bytes_limit > 0 ? Math.min(100, Math.round((node.bytes_used / node.bytes_limit) * 100)) : 0;
    const isOver9Gb = node.bytes_used >= 9 * 1024 * 1024 * 1024;
    const limitGb = (node.bytes_limit / (1024 * 1024 * 1024)).toFixed(1);

    return `
      <tr>
        <td>
          <div class="node-title">${escapeHtml(node.node_id)}</div>
          <div class="code-badge">${escapeHtml(node.bucket_name)}</div>
        </td>
        <td>
          <span class="code-mono">${escapeHtml(node.account_id ? (node.account_id.slice(0, 8) + '...' + node.account_id.slice(-4)) : 'N/A')}</span>
        </td>
        <td style="min-width: 200px;">
          <div class="progress-info">
            <span><strong>${formatBytes(node.bytes_used)}</strong> / ${limitGb} GB</span>
            <span class="${usagePct > 90 ? 'text-danger' : usagePct > 70 ? 'text-warn' : 'text-success'}">${usagePct}%</span>
          </div>
          <div class="progress-bar-wrap">
            <div class="progress-bar-fill ${usagePct > 90 ? 'bg-danger' : usagePct > 70 ? 'bg-warn' : 'bg-primary'}" style="width: ${usagePct}%;"></div>
          </div>
          ${isOver9Gb ? '<div class="overflow-badge">⚠️ &ge; 9GB (Overflow Activated)</div>' : ''}
        </td>
        <td>
          <span class="status-pill ${node.is_active ? 'pill-active' : 'pill-disabled'}">
            <span class="pill-dot"></span>
            ${node.is_active ? 'Active' : 'Disabled'}
          </span>
        </td>
        <td>
          <div class="action-btn-group">
            <button class="btn-action btn-sync" onclick="refreshSingleNode('${escapeHtml(node.node_id)}')" title="Recalculate Storage Usage">🔄 Sync</button>
            <button class="btn-action btn-upgrade" onclick="upgradeNodePrompt('${escapeHtml(node.node_id)}', ${limitGb})" title="Upgrade Node Capacity">⚡ ${limitGb}GB</button>
            <button class="btn-action ${node.is_active ? 'btn-toggle-off' : 'btn-toggle-on'}" onclick="toggleNodeState('${escapeHtml(node.node_id)}')" title="Toggle On/Off">
              ${node.is_active ? '⏸️ Disable' : '▶️ Enable'}
            </button>
            <button class="btn-action btn-wipe" onclick="wipeNodeFilesPrompt('${escapeHtml(node.node_id)}')" title="Delete All Files on This Node">🧹 Wipe</button>
            <button class="btn-action btn-delete" onclick="deleteNodePrompt('${escapeHtml(node.node_id)}')" title="Remove Node Completely">❌</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  // Render IP Rules Rows
  const ipRuleRows = (ipRules || []).map(r => {
    return `
      <tr>
        <td><strong>${escapeHtml(r.ip_address)}</strong></td>
        <td>
          <div class="hash-cell">
            <span class="code-mono" title="${escapeHtml(r.ip_hash)}">${escapeHtml(r.ip_hash ? (r.ip_hash.slice(0, 16) + '...' + r.ip_hash.slice(-8)) : '—')}</span>
            <button class="btn-mini" onclick="copyText('${escapeHtml(r.ip_hash)}')">📋</button>
          </div>
        </td>
        <td>
          <span class="status-pill ${r.rule_type === 'blacklist' ? 'pill-danger' : 'pill-active'}">
            ${r.rule_type === 'blacklist' ? '🚫 Blacklisted' : '✅ Whitelisted'}
          </span>
        </td>
        <td class="text-muted">${escapeHtml(r.reason || 'Manual rule')}</td>
        <td class="text-muted text-xs">${escapeHtml(r.created_at || '—')}</td>
        <td>
          <button class="btn-action btn-delete" onclick="deleteIpRulePrompt('${escapeHtml(r.ip_address)}')">🗑️ Remove</button>
        </td>
      </tr>
    `;
  }).join('');

  // Render Active Rate Limits Rows
  const rateLimitRows = (activeLimits || []).map(l => {
    return `
      <tr>
        <td>
          <div class="hash-cell">
            <span class="code-mono" title="${escapeHtml(l.ip_hash)}">${escapeHtml(l.ip_hash ? (l.ip_hash.slice(0, 16) + '...' + l.ip_hash.slice(-8)) : '—')}</span>
            <button class="btn-mini" onclick="copyText('${escapeHtml(l.ip_hash)}')">📋</button>
          </div>
        </td>
        <td><span class="tag-badge">${escapeHtml(l.action)}</span></td>
        <td class="text-muted">${escapeHtml(l.hour_bucket)}</td>
        <td><span class="count-badge ${l.count >= 20 ? 'count-high' : 'count-normal'}">${l.count} reqs</span></td>
        <td>
          <button class="btn-action btn-sync" onclick="clearLimitByHash('${escapeHtml(l.ip_hash)}')">🔓 Reset Limits</button>
        </td>
      </tr>
    `;
  }).join('');

  // Render Recent Files Rows
  const recentFileRows = recentFiles.map(f => {
    const isExpired = f.expires_at && new Date(f.expires_at) < new Date();
    return `
      <tr>
        <td><span class="code-pin">${escapeHtml(f.pin || f.file_id.slice(0, 8))}</span></td>
        <td class="filename-cell" title="${escapeHtml(f.original_filename)}">${escapeHtml(f.original_filename)}</td>
        <td class="code-mono">${formatBytes(f.file_size)}</td>
        <td><span class="node-tag">${escapeHtml(f.node_id || 'default')}</span></td>
        <td><span class="mode-tag">${escapeHtml(f.delivery_mode || 'pin')}</span></td>
        <td><strong>${f.download_count}</strong> / ${f.max_downloads}</td>
        <td>
          <span class="status-pill ${isExpired || f.is_deleted ? 'pill-danger' : 'pill-active'}">
            ${f.is_deleted ? 'Deleted' : isExpired ? 'Expired' : 'Active'}
          </span>
        </td>
      </tr>
    `;
  }).join('');

  // Render Audit Log Rows
  const auditLogRows = (auditLogs || []).map(a => {
    return `
      <tr>
        <td class="text-muted text-xs">${escapeHtml(a.created_at)}</td>
        <td><strong style="color: #38bdf8;">${escapeHtml(a.action)}</strong></td>
        <td>${escapeHtml(a.details || '—')}</td>
        <td class="code-mono text-xs">${escapeHtml(a.ip_address || 'Admin UI')}</td>
      </tr>
    `;
  }).join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ShareMate — Master Admin Console</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@600;700&family=JetBrains+Mono:wght@500;600&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #060813;
      --card-bg: rgba(14, 20, 40, 0.7);
      --card-border: rgba(255, 255, 255, 0.08);
      --primary: #38bdf8;
      --primary-glow: rgba(56, 189, 248, 0.25);
      --accent: #a855f7;
      --success: #10b981;
      --danger: #f43f5e;
      --warn: #f59e0b;
      --text: #f1f5f9;
      --text-muted: #94a3b8;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: var(--bg);
      background-image: 
        radial-gradient(at 0% 0%, rgba(56, 189, 248, 0.08) 0px, transparent 50%),
        radial-gradient(at 100% 0%, rgba(168, 85, 247, 0.08) 0px, transparent 50%),
        radial-gradient(at 50% 100%, rgba(16, 185, 129, 0.05) 0px, transparent 60%);
      color: var(--text);
      font-family: 'Inter', -apple-system, sans-serif;
      padding: 24px 20px 60px;
      min-height: 100vh;
    }
    .container { max-width: 1280px; margin: 0 auto; }
    
    /* Header */
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 24px;
      flex-wrap: wrap;
      gap: 16px;
      padding-bottom: 20px;
      border-bottom: 1px solid var(--card-border);
    }
    .brand-title {
      font-family: 'Space Grotesk', sans-serif;
      font-size: 26px;
      font-weight: 700;
      background: linear-gradient(135deg, #38bdf8, #a855f7);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      letter-spacing: -0.5px;
    }
    .brand-sub { font-size: 13px; color: var(--text-muted); margin-top: 3px; }
    
    /* Stats Bar */
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 14px;
      margin-bottom: 24px;
    }
    .stat-card {
      background: var(--card-bg);
      backdrop-filter: blur(12px);
      border: 1px solid var(--card-border);
      border-radius: 18px;
      padding: 18px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.3);
    }
    .stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px; color: var(--text-muted); font-weight: 700; margin-bottom: 6px; }
    .stat-val { font-size: 24px; font-weight: 800; font-family: 'Space Grotesk', sans-serif; color: #ffffff; }

    /* Navigation Tabs */
    .nav-tabs {
      display: flex;
      gap: 10px;
      border-bottom: 1px solid var(--card-border);
      margin-bottom: 24px;
      overflow-x: auto;
      padding-bottom: 8px;
    }
    .tab-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid var(--card-border);
      color: var(--text-muted);
      padding: 10px 20px;
      border-radius: 12px;
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
      white-space: nowrap;
    }
    .tab-btn:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
    .tab-btn.active {
      background: rgba(56, 189, 248, 0.15);
      border-color: #38bdf8;
      color: #38bdf8;
      box-shadow: 0 0 16px rgba(56, 189, 248, 0.2);
    }

    /* Tab Panes */
    .tab-pane { display: none; }
    .tab-pane.active { display: block; animation: fadeIn 0.25s ease-in-out; }
    @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }

    /* Section Cards */
    .section {
      background: var(--card-bg);
      backdrop-filter: blur(14px);
      border: 1px solid var(--card-border);
      border-radius: 22px;
      padding: 24px;
      margin-bottom: 28px;
      box-shadow: 0 12px 32px rgba(0,0,0,0.35);
    }
    .section-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 20px;
      flex-wrap: wrap;
      gap: 12px;
    }
    .section-title { font-size: 17px; font-weight: 700; color: #ffffff; display: flex; align-items: center; gap: 8px; }

    /* Tables */
    table { width: 100%; border-collapse: collapse; text-align: left; }
    th { padding: 12px 14px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.8px; color: var(--text-muted); font-weight: 700; border-bottom: 1px solid var(--card-border); }
    td { padding: 14px; font-size: 13.5px; border-bottom: 1px solid rgba(255, 255, 255, 0.04); vertical-align: middle; }
    tr:hover td { background: rgba(255, 255, 255, 0.02); }

    /* Badges & Pills */
    .code-mono { font-family: 'JetBrains Mono', monospace; font-size: 12px; color: #38bdf8; }
    .code-pin { font-family: 'JetBrains Mono', monospace; font-weight: 700; color: #a855f7; font-size: 14px; }
    .code-badge { font-size: 11px; color: #64748b; font-family: 'JetBrains Mono', monospace; }
    .node-title { font-weight: 700; color: #c084fc; font-size: 15px; }
    
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
    }
    .pill-active { background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3); }
    .pill-disabled { background: rgba(148, 163, 184, 0.15); color: #94a3b8; border: 1px solid rgba(148, 163, 184, 0.3); }
    .pill-danger { background: rgba(244, 63, 94, 0.15); color: #f43f5e; border: 1px solid rgba(244, 63, 94, 0.3); }
    .pill-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }

    .tag-badge { background: rgba(56, 189, 248, 0.12); color: #38bdf8; padding: 3px 8px; border-radius: 6px; font-size: 11.5px; font-weight: 600; }
    .node-tag { background: rgba(168, 85, 247, 0.15); color: #c084fc; padding: 3px 8px; border-radius: 6px; font-size: 11.5px; font-weight: 600; }
    .mode-tag { background: rgba(59, 130, 246, 0.15); color: #60a5fa; padding: 3px 8px; border-radius: 6px; font-size: 11.5px; }

    .count-badge { padding: 3px 8px; border-radius: 6px; font-weight: 700; font-size: 12px; }
    .count-normal { background: rgba(255, 255, 255, 0.06); color: #94a3b8; }
    .count-high { background: rgba(244, 63, 94, 0.2); color: #f43f5e; }

    /* Progress bar */
    .progress-info { display: flex; justify-content: space-between; font-size: 12px; font-weight: 600; margin-bottom: 5px; }
    .progress-bar-wrap { background: rgba(255, 255, 255, 0.08); border-radius: 999px; height: 8px; overflow: hidden; }
    .progress-bar-fill { height: 100%; border-radius: 999px; transition: width 0.3s; }
    .bg-primary { background: linear-gradient(90deg, #38bdf8, #818cf8); }
    .bg-warn { background: linear-gradient(90deg, #f59e0b, #fbbf24); }
    .bg-danger { background: linear-gradient(90deg, #f43f5e, #e11d48); }
    .overflow-badge { font-size: 10.5px; color: #f43f5e; font-weight: 700; margin-top: 4px; }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 18px;
      font-size: 13.5px;
      font-weight: 600;
      border-radius: 12px;
      cursor: pointer;
      border: none;
      transition: all 0.2s ease;
      color: white;
    }
    .btn-primary { background: linear-gradient(135deg, #38bdf8, #0284c7); box-shadow: 0 4px 14px rgba(56, 189, 248, 0.3); }
    .btn-primary:hover { opacity: 0.95; transform: scale(1.02); }
    .btn-outline { background: rgba(255, 255, 255, 0.05); border: 1px solid var(--card-border); color: #e2e8f0; }
    .btn-outline:hover { background: rgba(255, 255, 255, 0.1); border-color: rgba(255, 255, 255, 0.2); }
    .btn-danger { background: rgba(244, 63, 94, 0.15); border: 1px solid rgba(244, 63, 94, 0.3); color: #f43f5e; }
    .btn-danger:hover { background: rgba(244, 63, 94, 0.3); color: white; }
    .btn-warn { background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.3); color: #fbbf24; }
    .btn-warn:hover { background: rgba(245, 158, 11, 0.3); color: white; }

    .action-btn-group { display: flex; gap: 6px; flex-wrap: wrap; }
    .btn-action {
      padding: 5px 10px;
      font-size: 11.5px;
      font-weight: 600;
      border-radius: 8px;
      cursor: pointer;
      border: 1px solid var(--card-border);
      background: rgba(255, 255, 255, 0.05);
      color: var(--text);
      transition: all 0.15s;
    }
    .btn-action:hover { transform: translateY(-1px); }
    .btn-sync:hover { background: rgba(56, 189, 248, 0.2); border-color: #38bdf8; color: #38bdf8; }
    .btn-upgrade:hover { background: rgba(168, 85, 247, 0.2); border-color: #a855f7; color: #c084fc; }
    .btn-toggle-on { background: rgba(16, 185, 129, 0.15); border-color: rgba(16, 185, 129, 0.3); color: #34d399; }
    .btn-toggle-off { background: rgba(245, 158, 11, 0.15); border-color: rgba(245, 158, 11, 0.3); color: #fbbf24; }
    .btn-wipe { background: rgba(244, 63, 94, 0.12); border-color: rgba(244, 63, 94, 0.3); color: #f43f5e; }
    .btn-delete { background: rgba(244, 63, 94, 0.15); border-color: rgba(244, 63, 94, 0.4); color: #f43f5e; }

    .btn-mini {
      background: none;
      border: none;
      color: var(--text-muted);
      cursor: pointer;
      font-size: 12px;
      padding: 2px 4px;
      border-radius: 4px;
    }
    .btn-mini:hover { color: #fff; background: rgba(255, 255, 255, 0.1); }

    /* Forms */
    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin-bottom: 16px; }
    .field label { display: block; font-size: 11px; font-weight: 700; color: var(--text-muted); margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.6px; }
    input, select {
      width: 100%;
      background: rgba(8, 12, 26, 0.8);
      border: 1.5px solid var(--card-border);
      border-radius: 12px;
      padding: 10px 14px;
      color: #ffffff;
      font-size: 13.5px;
      outline: none;
      transition: border-color 0.2s;
    }
    input:focus, select:focus { border-color: var(--primary); box-shadow: 0 0 0 2px var(--primary-glow); }

    .hash-cell { display: flex; align-items: center; gap: 6px; }
    .filename-cell { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    .text-muted { color: var(--text-muted); }
    .text-xs { font-size: 11px; }
    .text-success { color: #34d399; }
    .text-warn { color: #fbbf24; }
    .text-danger { color: #f43f5e; }

    /* Toast */
    #toast {
      position: fixed;
      bottom: 24px;
      right: 24px;
      background: #0f172a;
      border: 1px solid rgba(56, 189, 248, 0.4);
      color: #fff;
      padding: 14px 22px;
      border-radius: 14px;
      box-shadow: 0 10px 30px rgba(0,0,0,0.5);
      font-size: 14px;
      font-weight: 600;
      display: none;
      z-index: 1000;
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <h1 class="brand-title">🛡️ ShareMate Master Control</h1>
        <p class="brand-sub">Multi-Node R2 Storage Orchestrator &amp; Real-Time Threat Intelligence</p>
      </div>
      <div style="display: flex; gap: 10px;">
        <button class="btn btn-primary" onclick="syncAllNodes()">🔄 Refresh All Nodes</button>
        <button class="btn btn-danger" onclick="logout()">Logout</button>
      </div>
    </header>

    <!-- Top Stats -->
    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">Active Storage Nodes</div>
        <div class="stat-val">${nodes.length}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Total Storage Capacity</div>
        <div class="stat-val">${formatBytes(totalStorage)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Total Used Space</div>
        <div class="stat-val" style="color: #38bdf8;">${formatBytes(totalUsed)} <span style="font-size: 13px; color: var(--text-muted);">(${totalPercentage}%)</span></div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Active File Records</div>
        <div class="stat-val">${stats.activeFiles}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Downloads Served</div>
        <div class="stat-val" style="color: #a855f7;">${stats.totalDownloads}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">IP Firewall Rules</div>
        <div class="stat-val" style="color: #f43f5e;">${(ipRules || []).length}</div>
      </div>
    </div>

    <!-- Navigation Tabs -->
    <div class="nav-tabs">
      <button class="tab-btn active" onclick="switchTab('nodesTab', this)">📦 Storage Nodes &amp; Orchestrator</button>
      <button class="tab-btn" onclick="switchTab('firewallTab', this)">🛡️ IP Firewall &amp; Rate Limits (Hashed IP)</button>
      <button class="tab-btn" onclick="switchTab('filesTab', this)">📁 Active Files &amp; Purge</button>
      <button class="tab-btn" onclick="switchTab('auditTab', this)">📜 Security Audit Log</button>
    </div>

    <!-- TAB 1: STORAGE NODES -->
    <div id="nodesTab" class="tab-pane active">
      <div class="section">
        <div class="section-header">
          <div>
            <h2 class="section-title">📦 Storage Nodes Overview &amp; Control</h2>
            <p style="font-size: 12px; color: var(--text-muted); margin-top: 4px;">Smart Routing: Fills Node 1 until &ge; 9GB or upload exceeds remaining room, then shifts to Node 2.</p>
          </div>
          <button class="btn btn-outline" onclick="syncAllNodes()">🔄 Sync Storage Counters</button>
        </div>

        <div style="overflow-x: auto;">
          <table>
            <thead>
              <tr>
                <th>Node &amp; Bucket</th>
                <th>Account ID</th>
                <th>Usage &amp; Threshold</th>
                <th>Status</th>
                <th>Quick Controls</th>
              </tr>
            </thead>
            <tbody>
              ${nodeRows || '<tr><td colspan="5" style="text-align: center; padding: 24px; color: var(--text-muted);">No storage nodes registered. Add your first node below.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Add New Node Card -->
      <div class="section">
        <div class="section-header">
          <h2 class="section-title">➕ Register New Storage Node (Cloudflare R2)</h2>
        </div>
        <div class="form-grid">
          <div class="field">
            <label>Node ID (e.g. node-3)</label>
            <input type="text" id="nodeId" placeholder="node-3" />
          </div>
          <div class="field">
            <label>Cloudflare Account ID</label>
            <input type="text" id="accountId" placeholder="Found on CF Dashboard" />
          </div>
          <div class="field">
            <label>R2 Access Key ID</label>
            <input type="text" id="accessKeyId" placeholder="From R2 API Token" />
          </div>
          <div class="field">
            <label>R2 Secret Access Key</label>
            <input type="password" id="secretKey" placeholder="Secret access key" />
          </div>
          <div class="field">
            <label>R2 Bucket Name</label>
            <input type="text" id="bucketName" placeholder="sharemate-bucket-3" />
          </div>
          <div class="field">
            <label>Capacity Limit (GB)</label>
            <input type="number" id="bytesLimit" value="9.5" step="0.5" />
          </div>
        </div>
        <button class="btn btn-primary" onclick="submitAddNode()">➕ Register Storage Node</button>
      </div>
    </div>

    <!-- TAB 2: ADVANCED IP FIREWALL & RATE LIMITS -->
    <div id="firewallTab" class="tab-pane">
      
      <!-- IP Rule Creation Card -->
      <div class="section">
        <div class="section-header">
          <div>
            <h2 class="section-title">🛡️ Add IP Firewall Rule</h2>
            <p style="font-size: 12px; color: var(--text-muted); margin-top: 4px;">Whitelist trusted IPs (bypass limits) or Blacklist abusive IPs (immediate 403 block).</p>
          </div>
        </div>
        <div class="form-grid" style="grid-template-columns: 2fr 1fr 2fr auto; align-items: end;">
          <div class="field">
            <label>IP Address (IPv4 / IPv6)</label>
            <input type="text" id="ruleIpAddress" placeholder="e.g. 203.0.113.45" />
          </div>
          <div class="field">
            <label>Rule Action</label>
            <select id="ruleType">
              <option value="blacklist">🚫 Blacklist (Block Access)</option>
              <option value="whitelist">✅ Whitelist (Bypass Limits)</option>
            </select>
          </div>
          <div class="field">
            <label>Reason / Note</label>
            <input type="text" id="ruleReason" placeholder="e.g. Repeated malicious OTP brute force" />
          </div>
          <button class="btn btn-primary" style="height: 42px;" onclick="submitAddIpRule()">Add Rule</button>
        </div>
      </div>

      <!-- Live IP Rules Table -->
      <div class="section">
        <div class="section-header">
          <h2 class="section-title">📜 Active Firewall Rules</h2>
        </div>
        <div style="overflow-x: auto;">
          <table>
            <thead>
              <tr>
                <th>Raw IP Address</th>
                <th>HMAC-SHA256 Hashed IP</th>
                <th>Rule Type</th>
                <th>Reason</th>
                <th>Created At</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${ipRuleRows || '<tr><td colspan="6" style="text-align: center; padding: 24px; color: var(--text-muted);">No IP rules configured.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Active Rate Limits Inspector -->
      <div class="section">
        <div class="section-header">
          <div>
            <h2 class="section-title">⚡ Real-Time Rate Limits Inspector (Hashed IPs)</h2>
            <p style="font-size: 12px; color: var(--text-muted); margin-top: 4px;">Inspect active request counters per hashed IP. Reset limits if a legit user got temporarily blocked.</p>
          </div>
        </div>
        <div style="overflow-x: auto;">
          <table>
            <thead>
              <tr>
                <th>Hashed IP Address</th>
                <th>Action Tracked</th>
                <th>Hour Window</th>
                <th>Request Count</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${rateLimitRows || '<tr><td colspan="5" style="text-align: center; padding: 24px; color: var(--text-muted);">No active rate limit records for today.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- TAB 3: ACTIVE FILES & PURGE -->
    <div id="filesTab" class="tab-pane">
      <div class="section">
        <div class="section-header">
          <div>
            <h2 class="section-title">📁 Recent Active Uploads</h2>
            <p style="font-size: 12px; color: var(--text-muted); margin-top: 4px;">Inspect active file records and PINs. Run force purge to clean up all expired files immediately.</p>
          </div>
          <button class="btn btn-warn" onclick="purgeExpiredFiles()">🧹 Force Purge Expired Files</button>
        </div>
        <div style="overflow-x: auto;">
          <table>
            <thead>
              <tr>
                <th>PIN / ID</th>
                <th>Filename</th>
                <th>Size</th>
                <th>Node</th>
                <th>Mode</th>
                <th>Downloads</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${recentFileRows || '<tr><td colspan="7" style="text-align: center; padding: 24px; color: var(--text-muted);">No active files found.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- TAB 4: AUDIT LOG -->
    <div id="auditTab" class="tab-pane">
      <div class="section">
        <div class="section-header">
          <h2 class="section-title">📜 Admin Security Audit Trail</h2>
        </div>
        <div style="overflow-x: auto;">
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Action</th>
                <th>Details</th>
                <th>Source IP</th>
              </tr>
            </thead>
            <tbody>
              ${auditLogRows || '<tr><td colspan="4" style="text-align: center; padding: 24px; color: var(--text-muted);">No audit log entries recorded.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>

  </div>

  <div id="toast"></div>

  <script>
    function showToast(msg) {
      const t = document.getElementById('toast');
      t.innerText = msg;
      t.style.display = 'block';
      setTimeout(() => { t.style.display = 'none'; }, 3000);
    }

    function copyText(text) {
      navigator.clipboard.writeText(text).then(() => {
        showToast('📋 Copied: ' + text.slice(0, 16) + '...');
      });
    }

    function switchTab(tabId, el) {
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.getElementById(tabId).classList.add('active');
      el.classList.add('active');
    }

    async function apiPost(url, data = {}) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      return await res.json();
    }

    async function syncAllNodes() {
      showToast('🔄 Synchronizing storage nodes...');
      try {
        const res = await apiPost('/api/admin/refresh-nodes');
        if (res.success) {
          alert('✅ ' + res.message);
          window.location.reload();
        } else { alert(res.error || 'Failed'); }
      } catch (e) { alert(e.message); }
    }

    async function refreshSingleNode(nodeId) {
      showToast('🔄 Recalculating node ' + nodeId + '...');
      try {
        const res = await apiPost('/api/admin/refresh-nodes', { node_id: nodeId });
        if (res.success) {
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function toggleNodeState(nodeId) {
      try {
        const res = await apiPost('/api/admin/toggle-node', { node_id: nodeId });
        if (res.success) {
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function upgradeNodePrompt(nodeId, currentLimitGb) {
      const newLimit = prompt('Enter new storage limit in GB for node ' + nodeId + ':', currentLimitGb);
      if (!newLimit || isNaN(newLimit)) return;
      const bytes = Math.round(parseFloat(newLimit) * 1024 * 1024 * 1024);
      try {
        const res = await apiPost('/api/admin/upgrade-node', { node_id: nodeId, bytes_limit: bytes });
        if (res.success) {
          alert('✅ Node capacity upgraded to ' + newLimit + ' GB');
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function wipeNodeFilesPrompt(nodeId) {
      if (!confirm('⚠️ WARNING: This will PERMANENTLY DELETE all active files on node ' + nodeId + '. Continue?')) return;
      const conf = prompt('Type WIPE to confirm deleting all files on ' + nodeId + ':');
      if (conf !== 'WIPE') return;
      try {
        const res = await apiPost('/api/admin/wipe-node', { node_id: nodeId });
        if (res.success) {
          alert('✅ ' + res.message);
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function deleteNodePrompt(nodeId) {
      if (!confirm('Remove storage node ' + nodeId + ' from the registry?')) return;
      try {
        const res = await apiPost('/api/admin/delete-node', { node_id: nodeId });
        if (res.success) {
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function purgeExpiredFiles() {
      if (!confirm('Run immediate purge of all expired files?')) return;
      try {
        const res = await apiPost('/api/admin/purge-expired');
        if (res.success) {
          alert('✅ ' + res.message);
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function submitAddNode() {
      const data = {
        node_id: document.getElementById('nodeId').value.trim(),
        account_id: document.getElementById('accountId').value.trim(),
        access_key_id: document.getElementById('accessKeyId').value.trim(),
        secret_access_key: document.getElementById('secretKey').value.trim(),
        bucket_name: document.getElementById('bucketName').value.trim(),
        bytes_limit: Math.round(parseFloat(document.getElementById('bytesLimit').value || 9.5) * 1024 * 1024 * 1024)
      };
      if (!data.node_id || !data.account_id || !data.access_key_id || !data.secret_access_key || !data.bucket_name) {
        alert('Please fill out all fields.');
        return;
      }
      try {
        const res = await apiPost('/api/admin/add-node', data);
        if (res.success) {
          alert('✅ Node registered successfully!');
          window.location.reload();
        } else { alert('Error: ' + res.error); }
      } catch (e) { alert(e.message); }
    }

    async function submitAddIpRule() {
      const ip = document.getElementById('ruleIpAddress').value.trim();
      const type = document.getElementById('ruleType').value;
      const reason = document.getElementById('ruleReason').value.trim();
      if (!ip) { alert('Enter an IP address'); return; }
      try {
        const res = await apiPost('/api/admin/ip-rules', { ip_address: ip, rule_type: type, reason });
        if (res.success) {
          alert('✅ ' + (res.message || 'Rule added'));
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function deleteIpRulePrompt(ip) {
      if (!confirm('Remove rule for ' + ip + '?')) return;
      try {
        const res = await apiPost('/api/admin/delete-ip-rule', { ip_address: ip });
        if (res.success) {
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function clearLimitByHash(ipHash) {
      try {
        const res = await apiPost('/api/admin/clear-rate-limits', { ip_hash: ipHash });
        if (res.success) {
          showToast('✅ Rate limits cleared for ' + ipHash.slice(0, 8));
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function logout() {
      try {
        await fetch('/api/admin/logout', { method: 'POST' });
      } catch (e) {}
      document.cookie = 'admin_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict; Secure';
      window.location.href = '/admin/logout';
    }
  </script>
</body>
</html>`;

  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

function getLoginHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ShareMate Admin — Login</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Space+Grotesk:wght@700&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #060813;
      background-image: radial-gradient(circle at 50% 30%, rgba(56, 189, 248, 0.15) 0%, transparent 60%);
      color: #ffffff;
      font-family: 'Inter', sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 20px;
    }
    .card {
      background: rgba(14, 20, 40, 0.75);
      backdrop-filter: blur(16px);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 28px;
      padding: 40px;
      width: 100%;
      max-width: 420px;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0,0,0,0.6);
    }
    h1 { font-family: 'Space Grotesk', sans-serif; font-size: 24px; font-weight: 700; margin-bottom: 8px; color: #ffffff; }
    p { font-size: 13.5px; color: #94a3b8; margin-bottom: 24px; }
    input {
      width: 100%;
      background: rgba(0, 0, 0, 0.5);
      border: 1.5px solid rgba(255, 255, 255, 0.1);
      border-radius: 14px;
      padding: 14px 18px;
      color: #ffffff;
      font-size: 15px;
      margin-bottom: 20px;
      outline: none;
      transition: border-color 0.2s;
    }
    input:focus { border-color: #38bdf8; }
    button {
      width: 100%;
      background: linear-gradient(135deg, #38bdf8, #0284c7);
      border: none;
      border-radius: 14px;
      padding: 14px;
      color: white;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 4px 16px rgba(56, 189, 248, 0.35);
      transition: transform 0.15s, opacity 0.15s;
    }
    button:hover { transform: translateY(-1px); opacity: 0.95; }
    .error { color: #f43f5e; font-size: 13px; margin-top: 14px; display: none; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <div style="font-size: 40px; margin-bottom: 12px;">🛡️</div>
    <h1>ShareMate Master Admin</h1>
    <p>Enter your master ADMIN_SECRET key</p>
    <form id="loginForm" onsubmit="handleLogin(event)">
      <input type="password" id="secretInput" placeholder="Enter ADMIN_SECRET..." required autofocus />
      <button type="submit">Unlock Console</button>
      <div id="errorMsg" class="error"></div>
    </form>
  </div>
  <script>
    async function handleLogin(e) {
      e.preventDefault();
      const secret = document.getElementById('secretInput').value.trim();
      const err = document.getElementById('errorMsg');
      err.style.display = 'none';
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ secret })
        });
        const data = await res.json();
        if (data.success) {
          window.location.reload();
        } else {
          err.innerText = data.error || 'Invalid Admin Secret.';
          err.style.display = 'block';
        }
      } catch (e) {
        err.innerText = 'Network error.';
        err.style.display = 'block';
      }
    }
  </script>
</body>
</html>`;
}
