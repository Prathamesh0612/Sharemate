/**
 * admin.js — Secret Admin Panel for managing storage nodes
 * 
 * Protected by ADMIN_SECRET environment variable.
 * Access at: GET /api/admin/status, then enter ADMIN_SECRET in the login form.
 * Add a node at: POST /api/admin/add-node
 * 
 * This means you NEVER need to touch the code to add more accounts.
 * Just open this URL and fill in the form!
 */

import { getAllNodes, getFileStats, addNode, logAdminAction } from './db.js';
import { formatBytes } from './crypto-utils.js';

/**
 * Handles admin panel requests.
 * 
 * @param {Request} request
 * @param {object} env - Worker environment (DB, ADMIN_SECRET)
 * @returns {Response}
 */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Handles admin panel requests.
 * 
 * @param {Request} request
 * @param {object} env - Worker environment (DB, ADMIN_SECRET)
 * @returns {Response}
 */
export async function handleAdmin(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  // Auth check — strictly use Authorization header
  const authHeader = request.headers.get('Authorization') || '';
  const secret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  const isAuthenticated = secret && secret === env.ADMIN_SECRET;

  const isAdminStatusPath = path === '/api/admin/status' || path === '/admin' || path === '/admin/' || path === '/admin/status';

  // Serve login page if unauthenticated and viewing the status page
  if (request.method === 'GET' && isAdminStatusPath && !isAuthenticated) {
    return new Response(getLoginHtml(), { headers: { 'Content-Type': 'text/html' } });
  }

  if (!isAuthenticated) {
    return new Response(
      JSON.stringify({ error: 'Unauthorized. Provide Authorization: Bearer YOUR_ADMIN_SECRET header.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // GET /api/admin/status — Show all nodes and file stats as a beautiful HTML page
  if (request.method === 'GET' && isAdminStatusPath) {
    return await handleStatusPage(request, env, secret);
  }

  // POST /api/admin/add-node — Add a new Cloudflare R2 account
  if (request.method === 'POST' && (path === '/api/admin/add-node' || path === '/admin/add-node' || path === '/admin/add-node/')) {
    return await handleAddNode(request, env, secret);
  }

  return new Response(JSON.stringify({ error: 'Admin route not found.' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Returns a beautiful HTML status dashboard showing all storage nodes.
 */
async function handleStatusPage(request, env, secret) {
  const [nodes, stats] = await Promise.all([
    getAllNodes(env.DB),
    getFileStats(env.DB),
  ]);

  const totalStorage = nodes.reduce((sum, n) => sum + n.bytes_limit, 0);
  const totalUsed = nodes.reduce((sum, n) => sum + n.bytes_used, 0);
  const workerUrl = env.WORKER_URL || new URL(request.url).origin;

  const nodeRows = nodes.map(node => `
    <tr style="border-bottom: 1px solid #333;">
      <td style="padding: 12px; font-weight: bold; color: #7ee787;">${escapeHtml(node.node_id)}</td>
      <td style="padding: 12px; font-family: monospace; font-size: 12px; color: #8b949e;">${escapeHtml(node.account_id.slice(0, 8))}...${escapeHtml(node.account_id.slice(-4))}</td>
      <td style="padding: 12px;">${escapeHtml(node.bucket_name)}</td>
      <td style="padding: 12px;">
        <div style="background: #21262d; border-radius: 6px; height: 16px; width: 120px;">
          <div style="background: ${node.usage_percent > 85 ? '#f85149' : node.usage_percent > 60 ? '#e3b341' : '#3fb950'}; width: ${Math.min(node.usage_percent, 100)}%; height: 100%; border-radius: 6px;"></div>
        </div>
        <span style="font-size: 12px; color: #8b949e;">${formatBytes(node.bytes_used)} / ${formatBytes(node.bytes_limit)} (${node.usage_percent}%)</span>
      </td>
      <td style="padding: 12px;">
        <span style="padding: 4px 10px; border-radius: 20px; font-size: 12px; background: ${node.is_active ? '#1f4a2e' : '#4a1f1f'}; color: ${node.is_active ? '#3fb950' : '#f85149'};">
          ${node.is_active ? '✅ Active' : '🔴 Full / Disabled'}
        </span>
      </td>
      <td style="padding: 12px; font-size: 12px; color: #8b949e;">${escapeHtml(new Date(node.created_at).toLocaleDateString())}</td>
    </tr>
  `).join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Sharemate Admin — Storage Status</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #0d1117; color: #c9d1d9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding: 32px; }
    h1 { color: #58a6ff; margin-bottom: 8px; }
    .subtitle { color: #8b949e; margin-bottom: 32px; font-size: 14px; }
    .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; margin-bottom: 32px; }
    .stat-card { background: #161b22; border: 1px solid #30363d; border-radius: 12px; padding: 20px; }
    .stat-label { font-size: 12px; color: #8b949e; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 8px; }
    .stat-value { font-size: 28px; font-weight: bold; color: #58a6ff; }
    .section-title { font-size: 18px; font-weight: bold; color: #c9d1d9; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; background: #161b22; border: 1px solid #30363d; border-radius: 12px; overflow: hidden; margin-bottom: 32px; }
    th { padding: 12px; text-align: left; background: #21262d; color: #8b949e; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; }
    tr:hover { background: #1c2128; }
    .add-form { background: #161b22; border: 1px solid #30363d; border-radius: 12px; padding: 24px; }
    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 16px; margin-bottom: 16px; }
    label { display: block; font-size: 12px; color: #8b949e; margin-bottom: 6px; }
    input { width: 100%; background: #0d1117; border: 1px solid #30363d; border-radius: 8px; padding: 10px 14px; color: #c9d1d9; font-size: 14px; }
    input:focus { outline: none; border-color: #58a6ff; }
    button { background: #238636; color: white; border: none; border-radius: 8px; padding: 12px 24px; font-size: 14px; font-weight: bold; cursor: pointer; }
    button:hover { background: #2ea043; }
    .success { color: #3fb950; background: #1f4a2e; padding: 12px; border-radius: 8px; margin-top: 12px; display: none; }
    .logout-btn { background: #f85149; margin-left: auto; display: block; margin-bottom: 20px; }
    .logout-btn:hover { background: #da3633; }
  </style>
</head>
<body>
  <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px;">
    <div>
      <h1>🛡️ Sharemate Admin Panel</h1>
      <p class="subtitle" style="margin-bottom: 0;">Storage Node Status Dashboard — Keep your access secret!</p>
    </div>
    <button class="logout-btn" onclick="logout()">Logout</button>
  </div>

  <div class="stats-grid">
    <div class="stat-card">
      <div class="stat-label">Total Storage Nodes</div>
      <div class="stat-value">${nodes.length}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Total Storage Capacity</div>
      <div class="stat-value">${formatBytes(totalStorage)}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Total Storage Used</div>
      <div class="stat-value">${formatBytes(totalUsed)}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Active Files</div>
      <div class="stat-value">${stats.activeFiles}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Total Downloads Served</div>
      <div class="stat-value">${stats.totalDownloads}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Active Nodes</div>
      <div class="stat-value">${nodes.filter(n => n.is_active).length} / ${nodes.length}</div>
    </div>
  </div>

  <p class="section-title">📦 Storage Nodes</p>
  <table>
    <thead>
      <tr>
        <th>Node ID</th>
        <th>Account ID</th>
        <th>Bucket</th>
        <th>Usage</th>
        <th>Status</th>
        <th>Added</th>
      </tr>
    </thead>
    <tbody>${nodeRows || '<tr><td colspan="6" style="padding:20px; text-align:center; color:#8b949e;">No nodes yet. Add your first account below!</td></tr>'}</tbody>
  </table>

  <p class="section-title">➕ Add New Storage Account</p>
  <div class="add-form">
    <p style="color: #8b949e; font-size: 14px; margin-bottom: 20px;">
      Add a new Cloudflare R2 account to the storage pool. Get these credentials from each account's R2 dashboard.
    </p>
    <div class="form-grid">
      <div>
        <label>Node ID (make up a name)</label>
        <input type="text" id="nodeId" placeholder="e.g. acc_2 or friend_john" />
      </div>
      <div>
        <label>Cloudflare Account ID</label>
        <input type="text" id="accountId" placeholder="Found on CF Dashboard homepage" />
      </div>
      <div>
        <label>R2 Access Key ID</label>
        <input type="text" id="accessKeyId" placeholder="From R2 → Manage API Tokens" />
      </div>
      <div>
        <label>R2 Secret Access Key</label>
        <input type="password" id="secretKey" placeholder="Shown once when creating token" />
      </div>
      <div>
        <label>R2 Bucket Name</label>
        <input type="text" id="bucketName" placeholder="e.g. sharemate-files-2" />
      </div>
      <div>
        <label>Storage Limit (GB) — default 9.5</label>
        <input type="number" id="bytesLimit" placeholder="9.5" value="9.5" step="0.5" />
      </div>
    </div>
    <button onclick="addNode()">Add Storage Node</button>
    <div class="success" id="successMsg">✅ Node added successfully! Refresh the page to see it.</div>
  </div>

  <script>
    const ADMIN_TOKEN = sessionStorage.getItem('admin_secret') || '';
    
    function logout() {
      sessionStorage.removeItem('admin_secret');
      window.location.reload();
    }

    async function addNode() {
      const data = {
        node_id: document.getElementById('nodeId').value.trim(),
        account_id: document.getElementById('accountId').value.trim(),
        access_key_id: document.getElementById('accessKeyId').value.trim(),
        secret_access_key: document.getElementById('secretKey').value.trim(),
        bucket_name: document.getElementById('bucketName').value.trim(),
        bytes_limit: Math.round(parseFloat(document.getElementById('bytesLimit').value || 9.5) * 1024 * 1024 * 1024),
      };

      if (!data.node_id || !data.account_id || !data.access_key_id || !data.secret_access_key || !data.bucket_name) {
        alert('Please fill in all fields!');
        return;
      }

      try {
        const basePath = window.location.pathname.endsWith('/') 
          ? window.location.pathname.slice(0, -1) 
          : window.location.pathname;
        const adminBase = basePath.endsWith('/status') ? basePath.slice(0, -7) : basePath;
        const res = await fetch(adminBase + '/add-node', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + ADMIN_TOKEN,
          },
          body: JSON.stringify(data),
        });
        const json = await res.json();
        if (json.success) {
          document.getElementById('successMsg').style.display = 'block';
        } else {
          alert('Error: ' + json.error);
        }
      } catch (err) {
        alert('Network error: ' + err.message);
      }
    }
  </script>
</body>
</html>`;

  return new Response(html, { headers: { 'Content-Type': 'text/html' } });
}

/**
 * Handles POST /api/admin/add-node — adds a new R2 account
 */
async function handleAddNode(request, env, adminSecret) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError('Invalid JSON body', 400);
  }

  const { node_id, account_id, access_key_id, secret_access_key, bucket_name, bytes_limit } = body;

  if (!node_id || !account_id || !access_key_id || !secret_access_key || !bucket_name) {
    return jsonError('All fields are required: node_id, account_id, access_key_id, secret_access_key, bucket_name', 400);
  }

  try {
    await addNode(env.DB, { node_id, account_id, access_key_id, secret_access_key, bucket_name, bytes_limit });

    // Audit log
    const ip = request.headers.get('CF-Connecting-IP') || '0.0.0.0';
    await logAdminAction(env.DB, {
      action: 'add_node',
      details: `Added storage node "${node_id}" (bucket: ${bucket_name})`,
      ip_address: ip,
    });

    return new Response(JSON.stringify({ success: true, message: `Node ${node_id} added successfully!` }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    if (err.message?.includes('UNIQUE constraint failed')) {
      return jsonError(`A node with ID "${node_id}" already exists. Choose a different node_id.`, 409);
    }
    console.error('Admin add-node error:', err);
    return jsonError('Failed to add node. Please try again.', 500);
  }
}

function jsonError(message, status = 500) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getLoginHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Sharemate Admin — Login</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #0d1117; color: #c9d1d9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; padding: 16px; }
    .card { background: #161b22; border: 1px solid #30363d; border-radius: 12px; padding: 32px; width: 100%; max-width: 400px; text-align: center; box-shadow: 0 8px 24px rgba(0,0,0,0.5); }
    h1 { color: #58a6ff; font-size: 24px; margin-bottom: 24px; }
    label { display: block; font-size: 14px; color: #8b949e; text-align: left; margin-bottom: 8px; }
    input { width: 100%; background: #0d1117; border: 1px solid #30363d; border-radius: 8px; padding: 12px; color: #c9d1d9; font-size: 14px; margin-bottom: 20px; text-align: center; }
    input:focus { outline: none; border-color: #58a6ff; }
    button { width: 100%; background: #238636; color: white; border: none; border-radius: 8px; padding: 12px; font-size: 14px; font-weight: bold; cursor: pointer; transition: background 0.2s; }
    button:hover { background: #2ea043; }
    .error { color: #f85149; background: rgba(248, 81, 73, 0.1); border: 1px solid rgba(248, 81, 73, 0.2); border-radius: 8px; padding: 10px; font-size: 13px; margin-top: 16px; display: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>🛡️ Admin Area</h1>
    <form id="loginForm" onsubmit="handleLogin(event)">
      <label for="secret">Enter Admin Secret Key</label>
      <input type="password" id="secret" required placeholder="••••••••••••••••" />
      <button type="submit">Authenticate</button>
      <div class="error" id="errorMsg"></div>
    </form>
  </div>
  <script>
    // If we already have a session secret, try to load status dashboard directly
    const sessionSecret = sessionStorage.getItem('admin_secret');
    if (sessionSecret) {
      loadDashboard(sessionSecret);
    }

    async function handleLogin(event) {
      event.preventDefault();
      const secret = document.getElementById('secret').value.trim();
      if (!secret) return;
      await loadDashboard(secret);
    }

    async function loadDashboard(secret) {
      const errorMsg = document.getElementById('errorMsg');
      errorMsg.style.display = 'none';

      try {
        const response = await fetch(window.location.pathname, {
          headers: { 'Authorization': 'Bearer ' + secret }
        });
        if (response.ok) {
          sessionStorage.setItem('admin_secret', secret);
          const html = await response.text();
          document.open();
          document.write(html);
          document.close();
        } else {
          sessionStorage.removeItem('admin_secret');
          const data = await response.json().catch(() => ({}));
          errorMsg.textContent = data.error || 'Authentication failed. Please check your secret.';
          errorMsg.style.display = 'block';
        }
      } catch (err) {
        errorMsg.textContent = 'Network error: ' + err.message;
        errorMsg.style.display = 'block';
      }
    }
  </script>
</body>
</html>`;
}
