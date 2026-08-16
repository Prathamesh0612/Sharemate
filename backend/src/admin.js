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

  if (request.method === 'POST' && path === '/api/admin/logout') {
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Set-Cookie': 'admin_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Strict'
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
    const { cleanupExpiredFiles } = await import('./storage.js');
    const cleaned = await cleanupExpiredFiles(env);
    await syncNodeStorage(env.DB);
    await logAdminAction(env.DB, { action: 'purge_expired', details: `Purged ${cleaned} expired files` });
    return jsonOk({ success: true, cleaned, message: `Purged ${cleaned} expired files and updated storage counters.` });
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

  const ipHash = await hashIp(ip_address.trim(), env.RATE_LIMIT_SALT);
  await addIpRule(env.DB, {
    ip_address: ip_address.trim(),
    ip_hash: ipHash,
    rule_type,
    reason: (reason || '').trim(),
  });

  await logAdminAction(env.DB, { action: 'add_ip_rule', details: `${rule_type.toUpperCase()} ${ip_address}` });
  return jsonOk({ success: true });
}

async function handleDeleteIpRule(request, env, secret) {
  let body;
  try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
  if (!body.ip_address) return jsonError('ip_address required', 400);
  await deleteIpRule(env.DB, body.ip_address.trim());
  await logAdminAction(env.DB, { action: 'delete_ip_rule', details: `Removed IP ${body.ip_address}` });
  return jsonOk({ success: true });
}

async function handleClearRateLimits(request, env, secret) {
  let body;
  try { body = await request.json(); } catch { return jsonError('Invalid JSON', 400); }
  if (!body.ip_hash && !body.ip_address) return jsonError('ip_hash or ip_address required', 400);
  const ipHash = body.ip_hash || (await hashIp(body.ip_address.trim(), env.RATE_LIMIT_SALT));
  await clearRateLimitsByHash(env.DB, ipHash);
  await logAdminAction(env.DB, { action: 'clear_rate_limits', details: `Reset limits for hash ${ipHash}` });
  return jsonOk({ success: true });
}

/**
 * Returns the HTML Status Dashboard.
 */
async function handleStatusPage(request, env, secret) {
  const [nodes, stats, ipRules, activeLimits, recentFiles] = await Promise.all([
    getAllNodes(env.DB),
    getFileStats(env.DB),
    getAllIpRules(env.DB).catch(() => []),
    getActiveRateLimits(env.DB).catch(() => []),
    getRecentFiles(env.DB, 25).catch(() => [])
  ]);

  const totalStorage = nodes.reduce((sum, n) => sum + n.bytes_limit, 0);
  const totalUsed = nodes.reduce((sum, n) => sum + n.bytes_used, 0);
  const totalPercentage = totalStorage > 0 ? Math.round((totalUsed / totalStorage) * 100) : 0;

  const nodeRows = nodes.map(node => {
    const usagePct = node.bytes_limit > 0 ? Math.min(100, Math.round((node.bytes_used / node.bytes_limit) * 100)) : 0;
    const isOver9Gb = node.bytes_used >= 9 * 1024 * 1024 * 1024;
    const limitGb = (node.bytes_limit / (1024 * 1024 * 1024)).toFixed(1);

    return `
      <tr>
        <td>
          <div style="font-weight: 700; color: #c084fc; font-size: 15px;">${escapeHtml(node.node_id)}</div>
          <div style="font-size: 11px; color: #64748b; font-family: monospace;">${escapeHtml(node.bucket_name)}</div>
        </td>
        <td style="font-family: monospace; font-size: 12px; color: #94a3b8;">
          ${escapeHtml(node.account_id.slice(0, 8))}...${escapeHtml(node.account_id.slice(-4))}
        </td>
        <td style="min-width: 180px;">
          <div style="display: flex; justify-content: space-between; font-size: 12px; font-weight: 600; margin-bottom: 4px;">
            <span>${formatBytes(node.bytes_used)} / ${limitGb} GB</span>
            <span style="color: ${usagePct > 90 ? '#f43f5e' : usagePct > 70 ? '#fbbf24' : '#34d399'};">${usagePct}%</span>
          </div>
          <div style="background: rgba(255, 255, 255, 0.08); border-radius: 999px; height: 8px; overflow: hidden;">
            <div style="background: ${usagePct > 90 ? 'linear-gradient(90deg, #f43f5e, #e11d48)' : usagePct > 70 ? 'linear-gradient(90deg, #fbbf24, #f59e0b)' : 'linear-gradient(90deg, #a855f7, #3b82f6)'}; width: ${usagePct}%; height: 100%; border-radius: 999px; transition: width 0.3s;"></div>
          </div>
          ${isOver9Gb ? '<div style="font-size: 10px; color: #f43f5e; margin-top: 3px; font-weight: 700;">⚠️ Overflow Threshold (≥9GB)</div>' : ''}
        </td>
        <td>
          <span class="badge ${node.is_active ? 'badge-success' : 'badge-danger'}">
            ${node.is_active ? '● Active' : '○ Disabled'}
          </span>
        </td>
        <td>
          <div class="action-btn-group">
            <button class="btn-sm btn-outline" onclick="refreshSingleNode('${escapeHtml(node.node_id)}')" title="Recalculate Storage Usage">🔄 Sync</button>
            <button class="btn-sm btn-outline" onclick="upgradeNodePrompt('${escapeHtml(node.node_id)}', ${limitGb})" title="Upgrade Node Capacity">⚡ ${limitGb}GB</button>
            <button class="btn-sm ${node.is_active ? 'btn-warn' : 'btn-success'}" onclick="toggleNodeState('${escapeHtml(node.node_id)}')" title="Toggle On/Off">
              ${node.is_active ? '⏸️ Disable' : '▶️ Enable'}
            </button>
            <button class="btn-sm btn-danger" onclick="wipeNodeFilesPrompt('${escapeHtml(node.node_id)}')" title="Delete All Files on This Node">🗑️ Wipe Files</button>
            <button class="btn-sm btn-danger" onclick="deleteNodePrompt('${escapeHtml(node.node_id)}')" title="Remove Node Completely">❌</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  const recentFileRows = recentFiles.map(f => {
    const isExpired = f.expires_at && new Date(f.expires_at) < new Date();
    return `
      <tr>
        <td style="font-family: monospace; font-weight: 700; color: #c084fc;">${escapeHtml(f.pin || f.file_id.slice(0, 8))}</td>
        <td style="max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(f.original_filename)}</td>
        <td style="font-family: monospace; font-size: 12px;">${formatBytes(f.file_size)}</td>
        <td><span class="badge" style="background: rgba(168, 85, 247, 0.15); color: #c084fc;">${escapeHtml(f.node_id || 'default')}</span></td>
        <td><span class="badge" style="background: rgba(59, 130, 246, 0.15); color: #60a5fa;">${escapeHtml(f.delivery_mode || 'pin')}</span></td>
        <td>${f.download_count} / ${f.max_downloads}</td>
        <td>
          <span class="badge ${isExpired ? 'badge-danger' : 'badge-success'}">
            ${isExpired ? 'Expired' : 'Active'}
          </span>
        </td>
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
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #07090e;
      --card-bg: rgba(15, 23, 42, 0.65);
      --card-border: rgba(255, 255, 255, 0.08);
      --primary: #a855f7;
      --primary-hover: #9333ea;
      --accent: #3b82f6;
      --success: #10b981;
      --danger: #f43f5e;
      --warning: #f59e0b;
      --text: #f8fafc;
      --text-muted: #94a3b8;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: var(--bg);
      background-image: 
        radial-gradient(at 0% 0%, rgba(168, 85, 247, 0.12) 0px, transparent 50%),
        radial-gradient(at 100% 100%, rgba(59, 130, 246, 0.1) 0px, transparent 50%);
      color: var(--text);
      font-family: 'Inter', -apple-system, sans-serif;
      padding: 32px 24px 64px;
      min-height: 100vh;
    }
    .container { max-width: 1240px; margin: 0 auto; }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 28px;
      flex-wrap: wrap;
      gap: 16px;
      padding-bottom: 20px;
      border-bottom: 1px solid var(--card-border);
    }
    .brand-title {
      font-family: 'Space Grotesk', sans-serif;
      font-size: 26px;
      font-weight: 700;
      background: linear-gradient(135deg, #c084fc, #60a5fa);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      letter-spacing: -0.5px;
    }
    .brand-sub { font-size: 13px; color: var(--text-muted); margin-top: 4px; }
    
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 16px;
      margin-bottom: 32px;
    }
    .stat-card {
      background: var(--card-bg);
      backdrop-filter: blur(12px);
      border: 1px solid var(--card-border);
      border-radius: 20px;
      padding: 20px;
      transition: transform 0.2s, border-color 0.2s;
    }
    .stat-card:hover { transform: translateY(-2px); border-color: rgba(168, 85, 247, 0.3); }
    .stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: var(--text-muted); font-weight: 700; margin-bottom: 8px; }
    .stat-val { font-size: 24px; font-weight: 800; font-family: 'Space Grotesk', sans-serif; color: #ffffff; }

    .action-bar {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 24px;
    }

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
    .btn-primary { background: linear-gradient(135deg, var(--primary), var(--primary-hover)); box-shadow: 0 4px 14px rgba(168, 85, 247, 0.3); }
    .btn-primary:hover { opacity: 0.95; transform: scale(1.02); }
    .btn-outline { background: rgba(255, 255, 255, 0.05); border: 1px solid var(--card-border); color: #e2e8f0; }
    .btn-outline:hover { background: rgba(255, 255, 255, 0.1); border-color: rgba(255, 255, 255, 0.2); }
    .btn-danger { background: rgba(244, 63, 94, 0.15); border: 1px solid rgba(244, 63, 94, 0.3); color: #f43f5e; }
    .btn-danger:hover { background: rgba(244, 63, 94, 0.3); color: white; }
    .btn-warn { background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.3); color: #fbbf24; }
    .btn-warn:hover { background: rgba(245, 158, 11, 0.3); color: white; }
    .btn-success { background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399; }
    .btn-success:hover { background: rgba(16, 185, 129, 0.3); color: white; }

    .btn-sm { padding: 6px 12px; font-size: 12px; border-radius: 8px; }
    .action-btn-group { display: flex; gap: 6px; flex-wrap: wrap; }

    .section {
      background: var(--card-bg);
      backdrop-filter: blur(12px);
      border: 1px solid var(--card-border);
      border-radius: 24px;
      padding: 24px;
      margin-bottom: 32px;
    }
    .section-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 18px;
    }
    .section-title { font-size: 17px; font-weight: 700; color: #ffffff; display: flex; align-items: center; gap: 8px; }

    table { width: 100%; border-collapse: collapse; text-align: left; }
    th { padding: 12px 16px; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: var(--text-muted); font-weight: 700; border-bottom: 1px solid var(--card-border); }
    td { padding: 14px 16px; font-size: 13.5px; border-bottom: 1px solid rgba(255, 255, 255, 0.04); vertical-align: middle; }
    tr:hover td { background: rgba(255, 255, 255, 0.02); }

    .badge {
      display: inline-flex;
      align-items: center;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
    }
    .badge-success { background: rgba(16, 185, 129, 0.15); color: #34d399; }
    .badge-danger { background: rgba(244, 63, 94, 0.15); color: #f43f5e; }

    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 18px; }
    .field label { display: block; font-size: 11.5px; font-weight: 600; color: var(--text-muted); margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px; }
    input, select {
      width: 100%;
      background: rgba(15, 23, 42, 0.8);
      border: 1.5px solid var(--card-border);
      border-radius: 12px;
      padding: 10px 14px;
      color: #ffffff;
      font-size: 13.5px;
      outline: none;
      transition: border-color 0.2s;
    }
    input:focus, select:focus { border-color: var(--primary); }

    .notice {
      padding: 12px 18px;
      border-radius: 12px;
      font-size: 13px;
      font-weight: 500;
      margin-bottom: 18px;
      display: none;
    }
    .notice-success { background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <h1 class="brand-title">🛡️ ShareMate Master Control</h1>
        <p class="brand-sub">Multi-Node R2 Storage Orchestrator &amp; Real-Time Firewall</p>
      </div>
      <div style="display: flex; gap: 10px;">
        <button class="btn btn-outline" onclick="syncAllNodes()">🔄 Refresh All Nodes</button>
        <button class="btn btn-danger" onclick="logout()">Logout</button>
      </div>
    </header>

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
        <div class="stat-val" style="color: #c084fc;">${formatBytes(totalUsed)} <span style="font-size: 14px; color: var(--text-muted); font-weight: normal;">(${totalPercentage}%)</span></div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Active File Records</div>
        <div class="stat-val">${stats.activeFiles}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Downloads Served</div>
        <div class="stat-val" style="color: #60a5fa;">${stats.totalDownloads}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">IP Firewall Rules</div>
        <div class="stat-val">${ipRules.length}</div>
      </div>
    </div>

    <div class="action-bar">
      <button class="btn btn-primary" onclick="syncAllNodes()">🔄 Sync &amp; Recalculate Storage</button>
      <button class="btn btn-warn" onclick="purgeExpiredFiles()">🧹 Force Purge Expired Files</button>
      <a href="#addNodeForm" class="btn btn-outline">➕ Add New Storage Node</a>
    </div>

    <!-- Storage Nodes Management -->
    <div class="section">
      <div class="section-header">
        <h2 class="section-title">📦 Storage Nodes Overview &amp; Control</h2>
        <span style="font-size: 12px; color: var(--text-muted);">Routing Rule: Fills Node 1 until &ge; 9GB or file exceeds capacity, then overflows to Node 2</span>
      </div>
      <div style="overflow-x: auto;">
        <table>
          <thead>
            <tr>
              <th>Node &amp; Bucket</th>
              <th>Account ID</th>
              <th>Storage Usage &amp; Capacity</th>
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

    <!-- Add New Node Form -->
    <div class="section" id="addNodeForm">
      <div class="section-header">
        <h2 class="section-title">➕ Register New Storage Node (Cloudflare R2)</h2>
      </div>
      <div class="notice notice-success" id="addNodeNotice"></div>
      <div class="form-grid">
        <div class="field">
          <label>Node ID (e.g. node-2)</label>
          <input type="text" id="nodeId" placeholder="node-2" />
        </div>
        <div class="field">
          <label>Cloudflare Account ID</label>
          <input type="text" id="accountId" placeholder="Found on Cloudflare dashboard" />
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
          <input type="text" id="bucketName" placeholder="sharemate-files-2" />
        </div>
        <div class="field">
          <label>Capacity Limit (GB)</label>
          <input type="number" id="bytesLimit" value="9.5" step="0.5" />
        </div>
      </div>
      <button class="btn btn-primary" onclick="submitAddNode()">Register Node</button>
    </div>

    <!-- Recent Active Files Explorer -->
    <div class="section">
      <div class="section-header">
        <h2 class="section-title">📁 Recent Active Uploads</h2>
      </div>
      <div style="overflow-x: auto;">
        <table>
          <thead>
            <tr>
              <th>PIN / ID</th>
              <th>File Name</th>
              <th>Size</th>
              <th>Node</th>
              <th>Mode</th>
              <th>Downloads</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${recentFileRows || '<tr><td colspan="7" style="text-align: center; padding: 20px; color: var(--text-muted);">No active files.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <script>
    const ADMIN_SECRET = "${secret}";

    async function apiPost(endpoint, data = {}) {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + ADMIN_SECRET
        },
        body: JSON.stringify(data)
      });
      return await res.json();
    }

    async function syncAllNodes() {
      try {
        const res = await apiPost('/api/admin/refresh-nodes');
        if (res.success) {
          alert('✅ All storage nodes synchronized successfully!');
          window.location.reload();
        } else {
          alert('Error: ' + res.error);
        }
      } catch (e) {
        alert('Network error: ' + e.message);
      }
    }

    async function refreshSingleNode(nodeId) {
      try {
        const res = await apiPost('/api/admin/refresh-nodes', { node_id: nodeId });
        if (res.success) {
          alert('✅ Node ' + nodeId + ' storage refreshed!');
          window.location.reload();
        }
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

    async function upgradeNodePrompt(nodeId, currentGb) {
      const newGb = prompt('Enter new storage limit in GB for node ' + nodeId + ':', currentGb);
      if (!newGb || isNaN(newGb)) return;
      const bytes = Math.round(parseFloat(newGb) * 1024 * 1024 * 1024);
      try {
        const res = await apiPost('/api/admin/upgrade-node', { node_id: nodeId, bytes_limit: bytes });
        if (res.success) {
          alert('✅ Node capacity updated to ' + newGb + ' GB!');
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function wipeNodeFilesPrompt(nodeId) {
      const confirm1 = confirm('⚠️ WARNING: This will PERMANENTLY DELETE all active files stored on node ' + nodeId + '. Are you sure?');
      if (!confirm1) return;
      const confirm2 = prompt('Type WIPE to confirm deleting all files on ' + nodeId + ':');
      if (confirm2 !== 'WIPE') {
        alert('Operation cancelled.');
        return;
      }
      try {
        const res = await apiPost('/api/admin/wipe-node', { node_id: nodeId });
        if (res.success) {
          alert('✅ ' + res.message);
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function deleteNodePrompt(nodeId) {
      if (!confirm('Are you sure you want to remove node ' + nodeId + ' from the registry?')) return;
      try {
        const res = await apiPost('/api/admin/delete-node', { node_id: nodeId });
        if (res.success) {
          alert('✅ Node removed.');
          window.location.reload();
        } else { alert(res.error); }
      } catch (e) { alert(e.message); }
    }

    async function purgeExpiredFiles() {
      if (!confirm('Run immediate cleanup of all expired files across all storage nodes?')) return;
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
          alert('✅ Node added successfully!');
          window.location.reload();
        } else {
          alert('Error: ' + res.error);
        }
      } catch (e) { alert(e.message); }
    }

    async function logout() {
      await fetch('/api/admin/logout', { method: 'POST' });
      window.location.reload();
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
      background: #07090e;
      background-image: radial-gradient(circle at 50% 30%, rgba(168, 85, 247, 0.15) 0%, transparent 60%);
      color: #ffffff;
      font-family: 'Inter', sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 20px;
    }
    .card {
      background: rgba(15, 23, 42, 0.7);
      backdrop-filter: blur(16px);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 28px;
      padding: 40px;
      width: 100%;
      max-width: 420px;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0,0,0,0.5);
    }
    h1 { font-family: 'Space Grotesk', sans-serif; font-size: 24px; font-weight: 700; margin-bottom: 8px; color: #ffffff; }
    p { font-size: 13.5px; color: #94a3b8; margin-bottom: 24px; }
    input {
      width: 100%;
      background: rgba(0, 0, 0, 0.4);
      border: 1.5px solid rgba(255, 255, 255, 0.1);
      border-radius: 14px;
      padding: 14px 18px;
      color: #ffffff;
      font-size: 15px;
      margin-bottom: 20px;
      outline: none;
      transition: border-color 0.2s;
    }
    input:focus { border-color: #a855f7; }
    button {
      width: 100%;
      background: linear-gradient(135deg, #a855f7, #9333ea);
      border: none;
      border-radius: 14px;
      padding: 14px;
      color: white;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 4px 16px rgba(168, 85, 247, 0.35);
      transition: transform 0.15s, opacity 0.15s;
    }
    button:hover { transform: translateY(-1px); opacity: 0.95; }
    .error { color: #f43f5e; font-size: 13px; margin-top: 14px; display: none; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <div style="font-size: 40px; margin-bottom: 12px;">🛡️</div>
    <h1>ShareMate Admin</h1>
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
