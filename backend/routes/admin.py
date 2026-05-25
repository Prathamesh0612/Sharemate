# routes/admin.py — Admin dashboard, settings, IP management blueprint
import csv, io, time
from flask import Blueprint, render_template, request, redirect, url_for, flash, session, jsonify, Response
from core import (
    _cfg, cfg, save_config, 
    
    otp_storage, pin_sessions, pin_storage, bandwidth_stats, daily_upload_bytes,
    write_audit_log, smart_delete, _broadcast_to_all,
    require_admin, client_ip, _today
)
from datetime import datetime
import threading, logging, json
from models import db, IPBlacklist, AuditLog, TelegramUser, DailyBandwidth

admin_bp = Blueprint('admin_bp', __name__)


@admin_bp.route('/admin/dashboard')
@require_admin
def admin_dashboard():
    blacklist = [b.ip for b in IPBlacklist.query.all()]
    raw_audit = AuditLog.query.order_by(AuditLog.time.desc()).limit(20).all()
    audit = []
    for a in raw_audit:
        try: files = json.loads(a.files) if a.files else []
        except: files = []
        audit.append({
            'event': a.event, 'time': a.time.isoformat() if a.time else '',
            'ip': a.ip, 'country': a.country, 'city': a.city, 'mode': a.mode,
            'files': files, 'expiry_seconds': a.expiry_seconds
        })
    today = _today()
    bw = bandwidth_stats.get(today, {})
    dl = daily_upload_bytes.get(today, {})
    active_entries = sum(len(v) for v in otp_storage.values())
    active_pins = len(pin_sessions) + len(pin_storage)
    total_files = sum(len(e.get('files', [])) for entries in otp_storage.values() for e in entries)
    stats = {
        'active_entries': active_entries,
        'active_pins': active_pins,
        'total_files': total_files,
        'bandwidth_today': bw,
        'uploads_today': dl,
    }
    return render_template('admin.html', page='dashboard',
                           blacklist=blacklist, audit=audit, stats=stats,
                           config=dict(_cfg))


@admin_bp.route('/admin/settings', methods=['GET', 'POST'])
@require_admin
def admin_settings():
    if request.method == 'POST':
        try:
            new_cfg = {
                'rate_limit_max': int(request.form.get('rate_limit_max', 500)),
                'rate_limit_window': int(request.form.get('rate_limit_window', 60)),
                'default_expiry_hours': int(request.form.get('default_expiry_hours', 0)),
                'default_expiry_minutes': int(request.form.get('default_expiry_minutes', 10)),
                'default_expiry_seconds': int(request.form.get('default_expiry_seconds', 0)),
                'default_max_downloads': int(request.form.get('default_max_downloads', 3)),
                'max_files_per_upload': int(request.form.get('max_files_per_upload', 10)),
                'default_otp_length': int(request.form.get('default_otp_length', 6)),
                'default_otp_type': request.form.get('default_otp_type', 'numeric'),
                'otp_resend_max': int(request.form.get('otp_resend_max', 3)),
                'otp_resend_cooldown': int(request.form.get('otp_resend_cooldown', 60)),
                'blocked_extensions': [e.strip().lstrip('.') for e in request.form.get('blocked_extensions', '').split(',') if e.strip()],
                'daily_upload_limit_bytes': int(float(request.form.get('daily_upload_limit_mb', 1024)) * 1024 * 1024),
                'telegram_size_threshold_bytes': int(float(request.form.get('telegram_size_threshold_mb', 30)) * 1024 * 1024),
                'max_file_size_bytes': int(float(request.form.get('max_file_size_mb', 2048)) * 1024 * 1024),
                'pin_session_expiry_seconds': int(request.form.get('pin_session_expiry_seconds', 600)),
                'telegram_file_expiry_seconds': int(request.form.get('telegram_file_expiry_seconds', 3600)),
                'maintenance_mode': 'maintenance_mode' in request.form,
                'system_frozen': 'system_frozen' in request.form,
                'disable_telegram': 'disable_telegram' in request.form,
                'disable_email': 'disable_email' in request.form,
                'geo_logging': 'geo_logging' in request.form,
                'allow_anonymous_uploads': 'allow_anonymous_uploads' in request.form,
                'require_otp_for_download': 'require_otp_for_download' in request.form,
                'global_announcement': request.form.get('global_announcement', '').strip(),
            }
            save_config(new_cfg)
            flash('Configuration saved and hot-reloaded across all endpoints!', 'success')
        except Exception as ex:
            flash(f'Error saving settings: {ex}', 'error')
        return redirect(url_for('admin_bp.admin_settings'))
    return render_template('admin.html', page='settings', config=dict(_cfg))


@admin_bp.route('/admin/block-ip', methods=['POST'])
@require_admin
def admin_block_ip():
    ip_to_block = request.form.get('ip', '').strip()
    if ip_to_block:
        if not IPBlacklist.query.filter_by(ip=ip_to_block).first():
            db.session.add(IPBlacklist(ip=ip_to_block))
            db.session.commit()
            write_audit_log('admin_block_ip', client_ip(), 'admin', [ip_to_block], 0)
        return jsonify({'status': 'ok', 'blocked': ip_to_block})
    return jsonify({'status': 'error', 'message': 'No IP provided'}), 400


@admin_bp.route('/admin/unblock-ip', methods=['POST'])
@require_admin
def admin_unblock_ip():
    ip_to_unblock = request.form.get('ip', '').strip()
    if ip_to_unblock:
        IPBlacklist.query.filter_by(ip=ip_to_unblock).delete()
        db.session.commit()
        write_audit_log('admin_unblock_ip', client_ip(), 'admin', [ip_to_unblock], 0)
        return jsonify({'status': 'ok', 'unblocked': ip_to_unblock})
    return jsonify({'status': 'error', 'message': 'No IP provided'}), 400


@admin_bp.route('/admin/audit')
@require_admin
def admin_audit():
    page_num = int(request.args.get('page', 1))
    per_page = 50
    
    pagination = AuditLog.query.order_by(AuditLog.time.desc()).paginate(page=page_num, per_page=per_page, error_out=False)
    
    entries = []
    for a in pagination.items:
        try: files = json.loads(a.files) if a.files else []
        except: files = []
        entries.append({
            'event': a.event, 'time': a.time.isoformat() if a.time else '',
            'ip': a.ip, 'country': a.country, 'city': a.city, 'mode': a.mode,
            'files': files, 'expiry_seconds': a.expiry_seconds
        })
        
    return render_template('admin.html', page='audit', entries=entries,
                           total=pagination.total, page_num=page_num, per_page=per_page)


@admin_bp.route('/admin/sessions/kill', methods=['POST'])
@require_admin
def admin_kill_session():
    code = request.form.get('code')
    if code in pin_sessions:
        _broadcast_to_all(pin_sessions[code], {'type': 'session_closed', 'message': 'Admin closed this session.'})
        pin_sessions.pop(code, None)
        return jsonify({'status': 'ok'})
    if code in pin_storage:
        pin_storage.pop(code, None)
        return jsonify({'status': 'ok'})
    return jsonify({'status': 'error', 'message': 'Session not found'})


@admin_bp.route('/admin/audit/export')
@require_admin
def admin_audit_export():
    raw_audit = AuditLog.query.order_by(AuditLog.time.asc()).all()
    audit = []
    for a in raw_audit:
        try: files = json.loads(a.files) if a.files else []
        except: files = []
        audit.append({
            'event': a.event, 'time': a.time.isoformat() if a.time else '',
            'ip': a.ip, 'country': a.country, 'city': a.city, 'mode': a.mode,
            'files': files, 'expiry_seconds': a.expiry_seconds
        })
    si = io.StringIO()
    cw = csv.writer(si)
    cw.writerow(['Time (UTC)', 'Event', 'IP', 'Country', 'City', 'Mode', 'Files', 'Expiry (s)'])
    for row in audit:
        raw_time = row.get('time', '')
        try:
            if raw_time:
                dt = datetime.fromisoformat(raw_time.replace('Z', '+00:00'))
                time_str = dt.strftime('%Y-%m-%d %H:%M:%S')
            else:
                time_str = ''
        except Exception:
            time_str = str(raw_time)[:19]
        files = ", ".join(row.get('files') or [])
        cw.writerow([
            time_str,
            row.get('event', row.get('action', '')),
            row.get('ip', ''),
            row.get('country', ''),
            row.get('city', ''),
            row.get('mode', row.get('target', '')),
            files,
            row.get('expiry_seconds', '')
        ])
    return Response(si.getvalue(), mimetype='text/csv',
                    headers={'Content-Disposition': 'attachment; filename=sharemate_audit_export.csv'})


@admin_bp.route('/admin/clear-expired', methods=['GET', 'POST'])
def admin_clear_expired():
    from core import ADMIN_PASSWORD, purge_expired_data
    if not session.get('admin_logged_in') and request.args.get('cron_key') != ADMIN_PASSWORD:
        from flask import redirect, url_for
        return redirect(url_for('auth_bp.admin_login'))
        
    deleted = purge_expired_data()
    return jsonify({'status': 'ok', 'message': f'Cleanup complete. Purged {deleted} entries.'})


@admin_bp.route('/admin/api/sessions')
@require_admin
def admin_api_sessions():
    """Return real-time list of all active sessions."""
    now = time.time()
    sessions_out = []
    for code, s in list(pin_sessions.items()):
        remaining = int(s['expiry_seconds'] - (now - s['created']))
        if remaining <= 0:
            continue
        sessions_out.append({
            'code': code,
            'type': 'tunnel',
            'participants': len(s.get('participants', {})),
            'history_items': len(s.get('history', [])),
            'remaining_seconds': remaining,
            'creator': s.get('creator', 'unknown'),
        })
    for pin, e in list(pin_storage.items()):
        remaining = int(e['expiry_seconds'] - (now - e['time']))
        if remaining <= 0:
            continue
        sessions_out.append({
            'code': pin,
            'type': 'file_pin',
            'participants': 1,
            'history_items': len(e.get('files', [])),
            'remaining_seconds': remaining,
            'creator': 'uploader',
        })
    return jsonify({'sessions': sessions_out, 'total': len(sessions_out)})


@admin_bp.route('/admin/freeze', methods=['POST'])
@require_admin
def admin_toggle_freeze():
    """Toggle system_frozen flag."""
    current = cfg('system_frozen')
    new_state = not current
    new_cfg = dict(_cfg)
    new_cfg['system_frozen'] = new_state
    save_config(new_cfg)
    state_label = 'FROZEN' if new_state else 'ACTIVE'
    write_audit_log('system_freeze_toggle', client_ip(), 'admin', [f'System set to {state_label}'], 0)
    return jsonify({'status': 'ok', 'frozen': new_state, 'message': f'System is now {state_label}.'})


@admin_bp.route('/admin/freeze-ip', methods=['POST'])
@require_admin
def admin_freeze_ip():
    """Temporarily block an IP for a given number of minutes using Postgres blocked_until."""
    import time
    ip_addr = request.form.get('ip', '').strip()
    if not ip_addr:
        return jsonify({'status': 'error', 'message': 'No IP provided'}), 400
        
    minutes = int(request.form.get('minutes', 60))
    unblock_ts = time.time() + (minutes * 60)
    
    b = IPBlacklist.query.filter_by(ip=ip_addr).first()
    if b:
        b.blocked_until = unblock_ts
    else:
        db.session.add(IPBlacklist(ip=ip_addr, blocked_until=unblock_ts))
    db.session.commit()
    
    write_audit_log('admin_temp_freeze_ip', client_ip(), 'admin', [ip_addr], minutes * 60)
    return jsonify({'status': 'ok', 'message': f'IP {ip_addr} temporarily blocked for {minutes} minute(s).'})


@admin_bp.route('/admin/api/telegram-users')
@require_admin
def admin_telegram_users():
    import time
    users = TelegramUser.query.all()
    user_list = []
    for u in users:
        user_list.append({
            'chat_id': u.chat_id,
            'username': u.username or '(unknown)',
            'has_password': bool(u.password_hash),
            'attempts': u.attempts,
            'blocked': (u.blocked_until or 0) > time.time(),
        })
    return jsonify({'total': len(user_list), 'users': user_list})


@admin_bp.route('/admin/broadcast', methods=['POST'])
@require_admin
def admin_set_announcement():
    """Update global announcement banner instantly."""
    msg = request.form.get('message', '').strip()
    new_cfg = dict(_cfg)
    new_cfg['global_announcement'] = msg
    save_config(new_cfg)
    action = 'set' if msg else 'cleared'
    write_audit_log('admin_announcement', client_ip(), 'admin', [f'Announcement {action}'], 0)
    return jsonify({'status': 'ok', 'message': f'Announcement {action} successfully.', 'announcement': msg})


@admin_bp.route('/admin/clean-db', methods=['POST'])
@require_admin
def admin_clean_db():
    import glob
    confirm_text = request.form.get('confirm_text', '')
    if confirm_text != 'CONFIRM':
        return jsonify({'status': 'error', 'message': 'Invalid confirmation.'})

    total_deleted = 0
    all_files = []
    for key, entries in otp_storage.items():
        for e in entries:
            all_files.extend(e.get('files', []))
    for key, e in pin_storage.items():
        all_files.extend(e.get('files', []))
    for key, s in pin_sessions.items():
        for item in s.get('history', []):
            if 'file_meta' in item:
                all_files.append(item['file_meta'])

    for fm in all_files:
        try:
            smart_delete(fm)
            total_deleted += 1
        except Exception as e:
            logging.error(f"Failed to delete {fm.get('file_name')} during nuclear reset: {e}")

    otp_storage.clear()
    pin_storage.clear()
    pin_sessions.clear()

    # Clear Postgres tables
    TelegramUser.query.delete()
    AuditLog.query.delete()
    DailyBandwidth.query.delete()
    IPBlacklist.query.delete()
    db.session.commit()

    for f in glob.glob('/tmp/*'):
        try: os.remove(f)
        except: pass

    write_audit_log('nuclear_reset', client_ip(), 'admin', [f"{total_deleted} files physically deleted"], 0)
    return jsonify({'status': 'ok', 'message': f'Database completely wiped. {total_deleted} physical files removed.'})
