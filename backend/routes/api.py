# routes/api.py — API endpoints, SSE streams, PIN tunnel blueprint
import os, json, time, tempfile
import queue as _queue
from flask import (
    Blueprint, request, jsonify, Response, stream_with_context, url_for, session
)
from werkzeug.utils import secure_filename
from core import (
    cfg, pin_sessions, otp_storage, pin_storage, bandwidth_stats,
    check_rate_limit, client_ip, is_extension_blocked,
    stream_encrypt_to_temp, smart_upload, smart_stream_decrypt, smart_delete,
    record_upload_bytes, record_bandwidth, _broadcast_to_all,
    create_pin_session, resolve_telegram_user, get_entry_status_data, _today,
    process_telegram_update, TELEGRAM_BOT_TOKEN, purge_expired_data
)

api_bp = Blueprint('api_bp', __name__)


# ─────────────────────────────────────────────────────────────────────────────
# TELEGRAM WEBHOOK  (production — Render / Vercel)
# ─────────────────────────────────────────────────────────────────────────────
@api_bp.route('/api/telegram-webhook', methods=['POST'])
def telegram_webhook():
    """
    Telegram calls this URL for every new message when a webhook is registered.

    Security: Telegram sends the secret token we set in set_telegram_webhook()
    via the X-Telegram-Bot-Api-Secret-Token header. We verify it matches before
    processing anything, so random POST requests are ignored.
    """
    # Derive the same secret we used when registering the webhook
    secret = "".join(c for c in (TELEGRAM_BOT_TOKEN or "") if c.isalnum() or c in "-_")[:32]
    incoming_secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token", "")

    if not secret or incoming_secret != secret:
        return jsonify({"error": "Unauthorized"}), 403

    data = request.get_json(silent=True) or {}
    # Process the update using the shared handler
    from flask import current_app
    process_telegram_update(current_app._get_current_object(), data)
    return jsonify({"ok": True})


# ─────────────────────────────────────────────────────────────────────────────
# AUTONOMOUS CLEANUP CRON (Triggered by Vercel)
# ─────────────────────────────────────────────────────────────────────────────
# Cleanup Cron moved to bottom of file



# ─────────────────────────────────────────────────────────────────────────────
# TELEGRAM VERIFY
# ─────────────────────────────────────────────────────────────────────────────
@api_bp.route('/api/verify_telegram_user', methods=['POST'])
def api_verify_telegram_user():
    if not check_rate_limit(client_ip()):
        return jsonify({'error': 'Too many requests'}), 429
    identifier = request.form.get('telegram_id', '').strip()
    if not identifier:
        return jsonify({'exists': False, 'message': 'No ID provided'})
    chat_id = resolve_telegram_user(identifier)
    if chat_id:
        return jsonify({'exists': True, 'message': 'User verified successfully', 'chat_id': chat_id})
    return jsonify({'exists': False, 'message': 'User not found. Ensure they have sent /start to the bot and have a Username set in their Telegram profile (or use their numeric Chat ID).'})


# ─────────────────────────────────────────────────────────────────────────────
# ENTRY STATUS & STATS
# ─────────────────────────────────────────────────────────────────────────────
@api_bp.route('/api/status/<token>')
def api_entry_status(token):
    """Return real-time status of an uploaded entry (for senders to track)."""
    return jsonify(get_entry_status_data(token))


@api_bp.route('/api/stats')
def api_stats():
    today = _today()
    bw = bandwidth_stats.get(today, {})
    total_dl_bytes = sum(v.get('download', 0) for v in bw.values())
    total_ul_bytes = sum(v.get('upload', 0) for v in bw.values())
    return jsonify({
        'active_entries': sum(len(v) for v in otp_storage.values()),
        'active_pins': len(pin_sessions) + len(pin_storage),
        'total_files': sum(len(e.get('files', [])) for entries in otp_storage.values() for e in entries),
        'today_download_bytes': total_dl_bytes,
        'today_upload_bytes': total_ul_bytes,
    })


# ─────────────────────────────────────────────────────────────────────────────
# PIN SESSION TUNNEL ROUTES
# ─────────────────────────────────────────────────────────────────────────────
@api_bp.route('/pin/create')
def pin_create():
    """Create a new multi-participant PIN session."""
    if not check_rate_limit(client_ip()):
        return jsonify({'error': 'Too many requests'}), 429
    expiry = int(request.args.get('expiry', cfg('pin_session_expiry_seconds')))
    code, sess = create_pin_session(expiry)
    return jsonify({'pin': code, 'expires_in': expiry, 'status': 'waiting'})


@api_bp.route('/pin/<code>/join', methods=['POST'])
def pin_join(code):
    """Join a PIN session. First joiner is creator; all others are participants."""
    if not check_rate_limit(client_ip()):
        return jsonify({'error': 'Too many requests'}), 429
    sess = pin_sessions.get(code)
    if not sess:
        return jsonify({'valid': False, 'message': 'Invalid or expired PIN'}), 404
    if time.time() - sess['created'] > sess['expiry_seconds']:
        pin_sessions.pop(code, None)
        return jsonify({'valid': False, 'message': 'PIN has expired'}), 410

    node_id = request.form.get('node_id') or request.args.get('node_id') or os.urandom(8).hex()
    participants = sess['participants']

    if node_id not in participants:
        # We no longer store the local queue object in participants dict
        # because it won't serialize to Redis/JSON.
        participants[node_id] = {'joined_at': time.time()}

    is_creator = False
    if sess['creator'] is None:
        sess['creator'] = node_id
        is_creator = True
    elif sess['creator'] == node_id:
        is_creator = True

    if not is_creator:
        _broadcast_to_all(sess, {
            'type': 'participant_joined',
            'node_id': node_id,
            'participant_count': len(participants)
        }, exclude_node_id=node_id)
    
    # SAVE to Redis (since sess is a copy)
    pin_sessions[code] = sess

    def _ser_item(item):
        qi = {k: v for k, v in item.items() if k != 'file_meta'}
        if 'file_meta' in item:
            qi['download_url'] = url_for('api_bp.pin_tunnel_download',
                                         code=code, item_id=item['id'], _external=True)
        return qi

    history_out = [_ser_item(i) for i in sess.get('history', [])]

    return jsonify({
        'valid': True,
        'is_creator': is_creator,
        'node_id': node_id,
        'code': code,
        'participant_count': len(participants),
        'history': history_out,
        'expires_in': int(sess['expiry_seconds'] - (time.time() - sess['created']))
    })


@api_bp.route('/pin/<code>/push', methods=['POST'])
def pin_push(code):
    """Push a file, text, or reaction — broadcast to all participants."""
    if not check_rate_limit(client_ip()):
        return jsonify({'error': 'Too many requests'}), 429
    sess = pin_sessions.get(code)
    if not sess or time.time() - sess['created'] > sess['expiry_seconds']:
        return jsonify({'error': 'Session expired'}), 410

    node_id      = request.form.get('node_id') or request.args.get('node_id') or ''
    is_creator   = sess.get('creator') == node_id
    sender_label = 'creator' if is_creator else node_id[:8]
    push_type    = request.form.get('type', 'text')

    client_msg_id = request.form.get('msg_id')
    item_id = client_msg_id if client_msg_id else os.urandom(6).hex()

    item = {
        'id': item_id,
        'from': node_id,
        'from_label': sender_label,
        'is_creator': is_creator,
        'type': push_type,
        'timestamp': time.time()
    }

    if push_type == 'text':
        item['content'] = request.form.get('content', '')

    elif push_type == 'file':
        f = request.files.get('file')
        if not f or not f.filename:
            return jsonify({'error': 'No file provided'}), 400
        filename = secure_filename(f.filename)
        if is_extension_blocked(filename):
            return jsonify({'error': 'File type blocked'}), 403
        fd, local_path = tempfile.mkstemp()
        os.close(fd)
        checksum      = stream_encrypt_to_temp(f, local_path)
        upload_result = smart_upload(local_path, filename)
        os.remove(local_path)
        ip = client_ip()
        record_upload_bytes(ip, upload_result.get('size', 0))
        record_bandwidth(ip, upload_result.get('size', 0), 'upload')
        item.update({'filename': filename, 'checksum': checksum,
                     'file_meta': upload_result, 'file_size': upload_result.get('size', 0)})

    elif push_type == 'reaction':
        target_id = request.form.get('target_id')
        emoji     = request.form.get('emoji')
        item.update({'target_id': target_id, 'emoji': emoji})

        reactions_state = {}
        for hist_item in sess['history']:
            if hist_item.get('id') == target_id:
                if 'reactions' not in hist_item:
                    hist_item['reactions'] = {}
                user_list = hist_item['reactions'].setdefault(emoji, [])
                if node_id in user_list:
                    user_list.remove(node_id)
                else:
                    user_list.append(node_id)
                reactions_state = hist_item['reactions']
                break
        item['reactions'] = reactions_state

    # Only append text/files to history; reactions modify existing history inline
    if push_type != 'reaction':
        sess['history'].append(item)
        if len(sess['history']) > 200:
            sess['history'] = sess['history'][-200:]

    queue_item = {k: v for k, v in item.items() if k != 'file_meta'}
    if 'file_meta' in item:
        queue_item['download_url'] = url_for('api_bp.pin_tunnel_download',
                                              code=code, item_id=item['id'], _external=True)

    if push_type == 'reaction':
        _broadcast_to_all(sess, queue_item)          # Everyone (including sender) for sync
    else:
        _broadcast_to_all(sess, queue_item, exclude_node_id=node_id)

    # SAVE to Redis (history or reactions updated)
    pin_sessions[code] = sess

    return jsonify({'status': 'ok', 'item_id': item_id})


@api_bp.route('/pin/<code>/typing', methods=['POST'])
def pin_typing(code):
    """Broadcast a typing indicator to all other participants."""
    sess = pin_sessions.get(code)
    if not sess: return jsonify({'ok': False}), 404
    node_id    = request.form.get('node_id', '')
    is_creator = sess.get('creator') == node_id
    _broadcast_to_all(sess, {
        'type': 'typing',
        'node_id': node_id,
        'is_creator': is_creator,
    }, exclude_node_id=node_id)
    return jsonify({'ok': True})


@api_bp.route('/pin/<code>/stream')
def pin_stream(code):
    """SSE stream — delivers pushed items and events to this participant in real time."""
    sess = pin_sessions.get(code)
    if not sess:
        return Response('data: {"type":"error","message":"Session not found"}\n\n',
                        mimetype='text/event-stream')
    node_id = request.args.get('node_id', '')

    if node_id not in sess.get('participants', {}):
        sess['participants'][node_id] = {'joined_at': time.time()}
        pin_sessions[code] = sess # SAVE to Redis
        
    from core import _get_from_queue

    def generate():
        is_creator = sess.get('creator') == node_id
        yield f"data: {json.dumps({'type': 'connected', 'node_id': node_id, 'is_creator': is_creator, 'code': code, 'participant_count': len(sess['participants'])})}\n\n"

        for item in sess.get('history', []):
            qi = {k: v for k, v in item.items() if k != 'file_meta'}
            if 'file_meta' in item:
                qi['download_url'] = url_for('api_bp.pin_tunnel_download', code=code, item_id=item['id'], _external=True)
            yield f"data: {json.dumps(qi)}\n\n"

        while True:
            try:
                msg = _get_from_queue(node_id, timeout=3)
                if msg:
                    yield f"data: {json.dumps(msg)}\n\n"
                    if msg.get('type') in ('expired', 'session_closed'):
                        break
                else:
                    # No message - send heartbeat and check expiry
                    expiry_remaining = int(sess['expiry_seconds'] - (time.time() - sess['created']))
                    if expiry_remaining <= 0:
                        yield f"data: {json.dumps({'type': 'expired'})}\n\n"
                        _broadcast_to_all(sess, {'type': 'expired'}, exclude_node_id=node_id)
                        pin_sessions.pop(code, None)
                        break
                    yield f"data: {json.dumps({'type': 'heartbeat', 'remaining': expiry_remaining, 'participant_count': len(sess['participants'])})}\n\n"
                    
                    # Optimized to 15s to stay within Upstash Free Tier (10k/day) limits
                    import time
                    time.sleep(15)
            except Exception as e:
                logging.error(f"SSE Error: {e}")
                break

    return Response(stream_with_context(generate()),
                    mimetype='text/event-stream',
                    headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})


@api_bp.route('/pin/<code>/download/<item_id>')
def pin_tunnel_download(code, item_id):
    """Download a file pushed into a PIN tunnel session."""
    sess = pin_sessions.get(code)
    if not sess: 
        from flask import abort
        abort(404)
    item = next((i for i in sess['history'] if i.get('id') == item_id and i.get('type') == 'file'), None)
    if not item: 
        from flask import abort
        abort(404)
    fm = item.get('file_meta', {})
    expiry = item.get('expiry_seconds', 600)
    if 'time' in item and (time.time() - item['time']) > expiry:
        from flask import abort
        abort(410) # Gone
    filename = item.get('filename', 'file')
    def gen():
        yield from smart_stream_decrypt(fm)
    record_bandwidth(client_ip(), fm.get('size', 0), 'download')
    return Response(stream_with_context(gen()), mimetype='application/octet-stream',
                    headers={'Content-Disposition': f'attachment; filename="{filename}"'})


@api_bp.route('/pin/<code>/status')
def pin_status(code):
    """Check PIN session status and participant count."""
    sess = pin_sessions.get(code)
    if not sess:
        return jsonify({'valid': False})
    remaining = int(sess['expiry_seconds'] - (time.time() - sess['created']))
    return jsonify({
        'valid': remaining > 0,
        'participant_count': len(sess.get('participants', {})),
        'remaining_seconds': max(0, remaining),
        'history_count': len(sess['history']),
    })


@api_bp.route('/pin/<code>/disconnect', methods=['DELETE', 'POST', 'GET'])
def pin_disconnect(code):
    """Cleanly disconnect from a PIN session."""
    sess = pin_sessions.get(code)
    if not sess:
        return jsonify({'status': 'ok'})

    node_id = request.args.get('node_id') or request.form.get('node_id') or ''

    if not node_id and request.is_json:
        node_id = request.json.get('node_id', '')

    if not node_id and request.data:
        import re
        data_str = request.data.decode('utf-8', errors='ignore')
        match = re.search(r'name="node_id"\s*\r?\n\s*\r?\n(.*?)\s*\r?\n', data_str)
        if match:
            node_id = match.group(1).strip()

    node_id    = node_id.strip()
    is_creator = (sess.get('creator') == node_id)

    if is_creator:
        _broadcast_to_all(sess, {
            'type': 'session_closed',
            'message': 'The session creator has left. Session closed.'
        })
        pin_sessions.pop(code, None)
    else:
        if node_id in sess.get('participants', {}):
            sess['participants'].pop(node_id, None)
            _broadcast_to_all(sess, {
                'type': 'participant_left',
                'node_id': node_id,
                'participant_count': len(sess['participants'])
            })

@api_bp.route('/api/cron/cleanup', methods=['GET', 'POST'])
def cron_cleanup():
    """
    Periodic Cleanup Triggered by an External Cron Job or Vercel.
    Deletes expired files from Telegram and Google Drive.
    
    Security: Supports Bearer token (Vercel) or X-Cron-Secret header.
    """
    cron_secret = os.getenv('CRON_SECRET')
    auth_header = request.headers.get('Authorization')
    custom_header = request.headers.get('X-Cron-Secret')
    
    # Validation logic
    authorized = False
    if not cron_secret:
        # If no secret set, allow only if admin manually logged in
        authorized = session.get('admin_logged_in', False)
    else:
        # Check Bearer token (Vercel)
        if auth_header == f"Bearer {cron_secret}":
            authorized = True
        # Check custom header
        elif custom_header == cron_secret:
            authorized = True
        # Check admin session
        elif session.get('admin_logged_in'):
            authorized = True

    if authorized:
        deleted = purge_expired_data()
        return jsonify({
            'status': 'success', 
            'message': f'Cleanup complete. Purged {deleted} entries.',
            'num_deleted': deleted,
            'timestamp': time.time()
        })
    
    return jsonify({'status': 'error', 'message': 'Unauthorized'}), 401
