# routes/upload.py — Upload, receive, download, OTP, PIN-upload blueprint
import os, random, time, tempfile, base64, hashlib, json, threading, mimetypes, logging
from io import BytesIO
from flask import (
    Blueprint, render_template, request, redirect, url_for,
    flash, jsonify, Response, stream_with_context, session, abort, send_file,
    current_app
)
from werkzeug.utils import secure_filename
from werkzeug.security import generate_password_hash, check_password_hash
import qrcode

from core import (
    cfg, otp_storage, pin_storage,
    check_rate_limit, client_ip, is_email_valid, get_msg,
    stream_encrypt_to_temp, smart_upload, smart_delete, smart_stream_decrypt,
    stream_from_telegram, get_drive_service, cipher, _telegram_download_raw,
    generate_otp, send_otp_email, resolve_telegram_user, send_telegram_msg,
    is_extension_blocked, check_daily_limit, record_upload_bytes, record_bandwidth,
    write_audit_log, generate_pin, OTP_RESEND_MAX, OTP_RESEND_COOLDOWN,
    TELEGRAM_BOT_TOKEN, increment_delete_count, block_ip, is_ip_blacklisted
)

upload_bp = Blueprint('upload_bp', __name__)


# ─────────────────────────────────────────────────────────────────────────────
# STATIC PAGES
# ─────────────────────────────────────────────────────────────────────────────
@upload_bp.route('/set_language/<lang>')
def set_language(lang):
    if lang in ['en', 'hi', 'mr']:
        session['lang'] = lang
    return jsonify({'status': 'ok', 'lang': lang})

@upload_bp.route('/')
def index():
    return redirect(current_app.config['BASE_URL'])

@upload_bp.route('/team')
def team():
    return redirect(f"{current_app.config['BASE_URL']}/team")

@upload_bp.route('/service')
def service():
    return redirect(f"{current_app.config['BASE_URL']}/services")

@upload_bp.route('/about')
def about():
    return redirect(f"{current_app.config['BASE_URL']}/about")

@upload_bp.route('/privacy-policy')
def pp():
    return redirect(current_app.config['BASE_URL'])


# ─────────────────────────────────────────────────────────────────────────────
# UPLOAD ROUTE
# ─────────────────────────────────────────────────────────────────────────────
@upload_bp.route('/upload', methods=['GET', 'POST'])
def upload_route():
    if request.method == 'POST':
        if cfg('maintenance_mode'):
            return jsonify({'status': 'error', 'message': 'System is currently under maintenance. Uploads disabled.'}), 503

        if not check_rate_limit(client_ip()):
            return jsonify({'status': 'error', 'message': 'Too many requests. Please wait a moment.'}), 429

        days    = int(request.form.get('expiry-days', 0) or 0)
        hours   = int(request.form.get('expiry-hours', 0) or 0)
        minutes = int(request.form.get('expiry-minutes', 10) or 10)
        seconds = int(request.form.get('expiry-seconds', 0) or 0)
        expiry_seconds = days * 86400 + hours * 3600 + minutes * 60 + seconds
        max_d          = int(request.form.get('max-downloads', 1) or 1)
        view_opt       = request.form.get('download', 'download')
        qr_mode        = request.form.get('qr-mode', 'normal')
        block_screenshots = request.form.get('block-screenshots', 'off') == 'on'
        watermark         = request.form.get('watermark', 'off') == 'on'
        recipient_mode    = request.form.get('recipient_mode', 'email')

        if recipient_mode == 'telegram' and cfg('disable_telegram'):
            return jsonify({'status': 'error', 'message': 'Telegram transfers are currently disabled by the Administrator.'}), 403
        if recipient_mode == 'email' and cfg('disable_email'):
            return jsonify({'status': 'error', 'message': 'Email transfers are currently disabled by the Administrator.'}), 403

        should_send_email = request.form.get('send_email') == 'on' and recipient_mode == 'email'
        ip = client_ip()

        if not check_daily_limit(ip):
            return jsonify({'status': 'error', 'message': 'Daily upload limit reached. Try again tomorrow.'}), 429

        try:
            base_url = current_app.config.get('BASE_URL') or request.host_url.rstrip('/')
            
            files_payload = []

            if request.form.get('upload-type') == 'text':
                text = request.form.get('text-content', '')
                text_hash = hashlib.sha256(text.encode()).hexdigest()
                
                # Dynamic Naming Scheme: email_rand.txt (Local only to save Redis API hits)
                emails = request.form.getlist('email[]')
                if not emails and request.form.get('email'): 
                    emails = [request.form.get('email')]
                
                prefix = "sharemate"
                if emails:
                    prefix = secure_filename(emails[0].split('@')[0]) or "sharemate"
                
                # Local random index to avoid Redis overhead on Vercel
                idx = random.randint(10, 99)
                filename = f"{prefix}_{idx}.txt"
                
                fd, path = tempfile.mkstemp()
                os.write(fd, cipher.encrypt(text.encode()))
                os.close(fd)
                
                upload_result = smart_upload(path, filename)
                os.remove(path)
                
                meta = {'file_name': filename, 'is_text': True, 'checksum': text_hash,
                        'downloads': 0, **upload_result}
                files_payload.append(meta)
                record_upload_bytes(ip, upload_result.get('size', 0))
                record_bandwidth(ip, upload_result.get('size', 0), 'upload')
            else:
                files = request.files.getlist('file[]')
                if not files or not files[0].filename:
                    return jsonify({'status': 'error', 'message': get_msg('no_file')})
                for file in files:
                    filename = secure_filename(file.filename)
                    if is_extension_blocked(filename):
                        return jsonify({'status': 'error', 'message': f'File type ".{file.filename.rsplit(".",1)[-1]}" is blocked by the administrator.'})
                    fd, path = tempfile.mkstemp()
                    os.close(fd)
                    file_checksum = stream_encrypt_to_temp(file, path)
                    file_size = os.path.getsize(path)
                    max_size = cfg('max_file_size_bytes') or (2 * 1024 * 1024 * 1024)
                    if file_size > max_size:
                        os.remove(path)
                        mb = max_size // (1024 * 1024)
                        return jsonify({'status': 'error', 'message': f'File "{filename}" is too large. Limit is {mb} MB.'})
                    upload_result = smart_upload(path, filename)
                    os.remove(path)
                    meta = {'file_name': filename, 'is_text': False, 'checksum': file_checksum,
                            'downloads': 0, **upload_result}
                    files_payload.append(meta)
                    record_upload_bytes(ip, upload_result.get('size', 0))
                    record_bandwidth(ip, upload_result.get('size', 0), 'upload')

            token_raw = f"{time.time()}|{qr_mode}|{__import__('random').randint(1000,9999)}"
            token = base64.urlsafe_b64encode(token_raw.encode()).decode()
            
            # Support multiple recipient modes
            modes = request.form.getlist('recipient_mode[]') or [request.form.get('recipient_mode', 'qr')]
            
            result_data = _process_metadata(
                token=token, files=files_payload, expiry_seconds=expiry_seconds,
                max_d=max_d, view_opt=view_opt, qr_mode=qr_mode,
                recipient_modes=modes, should_send_email=should_send_email,
                download_url=f"{base_url}/receive?token={token}&mode={qr_mode}", 
                block_screenshots=block_screenshots, watermark=watermark,
                otp_length=int(request.form.get('otp-length', 6)),
                otp_type=request.form.get('otp-type', 'numeric')
            )

            if result_data.get('status') == 'error':
                return jsonify(result_data), 400

            return jsonify({
                "status": "success",
                "token": token,
                "pin": result_data.get('pin'),
                "download_url": f"{base_url}/receive?token={token}&mode={qr_mode}",
                "modes": modes
            })

        except Exception as upload_err:
            import logging
            logging.error("Upload error: %s", upload_err, exc_info=True)
            return jsonify({'status': 'error', 'message': f'Server error during upload: {upload_err}. Please check storage credentials (Drive/Telegram) and try again.'}), 500

    # GET /upload — redirect to React frontend
    return redirect(f"{current_app.config['BASE_URL']}/upload")


def _bg_send_files_to_telegram(chat_id, files_meta, fallback_url):
    import requests as _req
    for fm in files_meta:
        if fm.get('size', 0) > 49 * 1024 * 1024:
            send_telegram_msg(chat_id, f"📂 '{fm['file_name']}' is too large for Telegram directly.\nDownload here: {fallback_url}")
            continue
        fd, temp_path = tempfile.mkstemp()
        os.close(fd)
        try:
            with open(temp_path, 'wb') as t:
                for chunk in smart_stream_decrypt(fm):
                    t.write(chunk)
            url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendDocument"
            with open(temp_path, 'rb') as t:
                res = _req.post(url, data={'chat_id': chat_id}, files={'document': (fm['file_name'], t, 'application/octet-stream')}, timeout=120)
                if not res.ok or not res.json().get('ok'):
                    raise Exception(f"Telegram API responded with: {res.text}")
        except Exception as e:
            import logging
            logging.exception("Failed direct telegram send: %s", e)
            send_telegram_msg(chat_id, f"❌ Failed to transfer '{fm['file_name']}'.\nDownload here: {fallback_url}")
        finally:
            if os.path.exists(temp_path): os.remove(temp_path)


def _smart_delete_entry(token_key, entry):
    """Physically delete all files in an entry and remove it from Redis (incl. reverse indices)."""
    import logging
    token = entry.get('token')
    
    # 1. Physical Storage Deletion
    for f in entry.get('files', []):
        try:
            smart_delete(f)
            logging.info(f"[STORAGE] Physically deleted file_id={f.get('file_id')} ({f.get('file_name')})")
        except Exception as e:
            logging.error(f"[STORAGE ERROR] Failed to delete file {f.get('file_name')}: {e}")

    # 2. Reverse Index Cleanup (__idx__<email> -> [token_keys...])
    recipients = entry.get('recipients', {})
    if recipients:
        for email in recipients.keys():
            idx_key = f'__idx__{email}'
            idx = otp_storage.get(idx_key, [])
            if token_key in idx:
                idx.remove(token_key)
                if idx:
                    otp_storage[idx_key] = idx
                else:
                    otp_storage.pop(idx_key, None)
                logging.info(f"[INDEX] Cleaned up token {token} from index for {email}")

    # 3. PIN cleanup (if any)
    pin = entry.get('pin')
    if pin:
        try:
            pin_storage.pop(pin, None)
            logging.info(f"[PIN] Cleaned up alias {pin} for token={token}")
        except:
            pass

    # 4. Metadata Deletion
    try:
        otp_storage.pop(token_key, None)
        logging.info(f"[REDIS] Removed metadata for token={token}")
    except Exception as e:
        logging.error(f"[REDIS ERROR] Failed to remove metadata for token {token}: {e}")


def _all_recipients_done(entry):
    """Return True if every recipient has reached their download limit."""
    recipients = entry.get('recipients', {})
    if not recipients:
        return False
    max_d = entry.get('max_downloads', 1)
    return all(r.get('downloads', 0) >= max_d for r in recipients.values())


def _process_metadata(token, files, expiry_seconds, max_d, view_opt, qr_mode,
                      recipient_modes, should_send_email, download_url,
                      block_screenshots=False, watermark=False,
                      otp_length=6, otp_type='numeric'):
    import logging
    logging.info(f"Processing multi-channel metadata for {recipient_modes}, token={token}")

    filenames = [f['file_name'] for f in files]
    token_key = f'__tok__{token}'
    
    # 1. Base Entry Create
    entry = {
        'token': token,
        'files': files,
        'time': time.time(),
        'max_downloads': max_d,
        'expiry_seconds': expiry_seconds,
        'view_option': view_opt,
        'qr_mode': qr_mode,
        'modes': recipient_modes,
        'block_screenshots': block_screenshots,
        'watermark': watermark,
        'otp_length': otp_length,
        'otp_type': otp_type,
        'resends': 0,
        'last_resend': 0,
        'recipients': {}
    }

    # 2. Add Email Recipients if requested
    if 'email' in recipient_modes:
        raw_list   = request.form.getlist('email[]') or request.form.getlist('email')
        email_list = [e.strip() for e in raw_list if is_email_valid(e.strip())]
        if email_list:
            for email in email_list:
                otp_plain = generate_otp(otp_length, otp_type)
                entry['recipients'][email] = {
                    'otp_hash': generate_password_hash(otp_plain),
                    'downloads': 0,
                    'done': False,
                    '_otp_plain': otp_plain
                }
            # Send Emails
            if should_send_email:
                for email, rdata in entry['recipients'].items():
                    send_otp_email(email, rdata['_otp_plain'], expiry_seconds // 60)
            # Remove plain OTPs from storage
            for email in entry['recipients']:
                entry['recipients'][email].pop('_otp_plain', None)

    # 5. Handle PIN Alias (Generate before entry)
    gen_pin = None
    if 'pin' in recipient_modes:
        gen_pin = generate_pin()
        entry['pin'] = gen_pin
        # PIN points to the TOKEN KEY so validation can find the master entry
        pin_storage[gen_pin] = {
            'token_key': token_key,
            'time': entry['time'],
            'expiry_seconds': entry['expiry_seconds']
        }
        logging.info(f"[PIN] Created alias {gen_pin} -> {token_key}")

    # 6. Store Master Entry (including PIN if generated)
    otp_storage[token_key] = [entry]

    # 7. Handle Email Reverse Index
    if 'email' in recipient_modes:
        for email in entry['recipients']:
            idx = otp_storage.get(f'__idx__{email}', [])
            if token_key not in idx:
                idx.append(token_key)
                otp_storage[f'__idx__{email}'] = idx

    # 8. Handle Telegram Dispatch
    if 'telegram' in recipient_modes:
        tg_input = request.form.get('telegram_id', '').strip().lower()
        if tg_input:
            if not tg_input.startswith('@') and not tg_input.isdigit():
                tg_input = f"@{tg_input}"
            chat_id = resolve_telegram_user(tg_input)
            if chat_id:
                send_telegram_msg(chat_id, f"📦 **You have a new shared file bundle!**\nAccess it here: {download_url}")
                # Start background file push for small files
                threading.Thread(target=_bg_send_files_to_telegram, args=(chat_id, files, download_url)).start()

    try:
        write_audit_log('upload', client_ip(), str(recipient_modes), filenames, expiry_seconds)
    except:
        pass

    return {'status': 'success', 'pin': gen_pin}



@upload_bp.route('/delete-upload', methods=['POST'])
def delete_upload_route():
    ip = client_ip()
    if is_ip_blacklisted(ip):
        return jsonify({'status': 'error', 'message': 'Access Denied: Your IP is blacklisted.'}), 403
    count = increment_delete_count(ip)
    if count > 30:
        block_ip(ip, "Flood Attack: Excessive deletions")
        return jsonify({'status': 'error', 'message': 'Too many attempts. Your IP has been blocked.'}), 403
    if count > 10:
        return jsonify({'status': 'error', 'message': 'Rate limit exceeded. Please wait a minute.'}), 429

    data  = request.get_json() or {}
    token = data.get('token')
    if not token:
        return jsonify({'status': 'error', 'message': 'No token'})

    deleted = False

    # Try new token-keyed storage first
    token_key = f'__tok__{token}'
    entries = otp_storage.get(token_key)
    if entries:
        for entry in entries:
            _smart_delete_entry(token_key, entry)
        deleted = True
    else:
        # Fallback: legacy scan
        for key, entries in list(otp_storage.items()):
            if not isinstance(entries, list): continue
            if key.startswith('__tok__') or key.startswith('__idx__'): continue
            for entry in entries[:]:
                if isinstance(entry, dict) and entry.get('token') == token:
                    for f in entry.get('files', []):
                        try: smart_delete(f)
                        except: pass
                    entries.remove(entry)
                    if entries:
                        otp_storage[key] = entries
                    else:
                        try: otp_storage.pop(key, None)
                        except: pass
                    deleted = True
                    break
            if deleted: break

    return jsonify({'status': 'deleted' if deleted else 'not_found'})



@upload_bp.route('/validate', methods=['POST'])
def validate_otp():
    data  = request.get_json() or {}
    email = (data.get('email') or '').strip()
    token = (data.get('token') or '').strip()
    otp   = (data.get('otp')   or '').replace(" ", "")

    # ── New: token-keyed multi-recipient lookup ───────────────────────────────
    if token and email and otp:
        token_key = f'__tok__{token}'
        entries   = otp_storage.get(token_key, [])
        for e in entries:
            if e.get('token') != token: continue
            # JIT expiry check
            if time.time() - e.get('time', 0) > e.get('expiry_seconds', 3600):
                _smart_delete_entry(token_key, e)
                return jsonify({'valid': False, 'expired': True, 'message': 'This link has expired. Files have been deleted.'})
            recip = e.get('recipients', {}).get(email)
            if recip and check_password_hash(recip['otp_hash'], otp):
                session['download_email'] = email
                session['download_token'] = token
                return jsonify({
                    'valid': True,
                    'files': e['files'],
                    'token': e['token'],
                    'max_downloads': e['max_downloads'],
                    'view_option': e.get('view_option', 'download'),
                    'block_screenshots': e.get('block_screenshots', False),
                    'watermark': e.get('watermark', False)
                })
        # If token key found but OTP wrong
        if entries:
            return jsonify({'valid': False, 'message': 'Invalid OTP. Please check your email.'})

    # ── Legacy: email-keyed lookup (Telegram / QR / old entries) ─────────────
    if email and otp:
        entries = otp_storage.get(email, [])
        for e in entries:
            stored_otp = e.get('otp')
            matched = False
            if e.get('mode') == 'email' and stored_otp:
                try:
                    if check_password_hash(stored_otp, otp): matched = True
                except:
                    if stored_otp == otp: matched = True
            
            if matched:
                # JIT expiry check
                if time.time() - e.get('time', 0) > e.get('expiry_seconds', 3600):
                    _smart_delete_entry(email, e)
                    return jsonify({'valid': False, 'expired': True, 'message': 'This link has expired. Files have been deleted.'})
                
                session['download_email'] = email
                session['download_otp']   = otp
                return jsonify({
                    'valid': True,
                    'files': e['files'], 'token': e['token'],
                    'max_downloads': e['max_downloads'],
                    'view_option': e.get('view_option', 'download'),
                    'block_screenshots': e.get('block_screenshots', False),
                    'watermark': e.get('watermark', False)
                })

    # ── QR / Token-only mode ──────────────────────────────────────────────────
    if token:
        tk = f'__tok__{token}'
        entries = otp_storage.get(tk, [])
        for e in entries:
            if isinstance(e, dict) and e.get('token') == token:
                # JIT expiry check (Explicit)
                if time.time() - e.get('time', 0) > e.get('expiry_seconds', 3600):
                    _smart_delete_entry(tk, e)
                    return jsonify({'valid': False, 'expired': True, 'message': 'This link has expired. Files have been deleted.'})
                
                session['download_email'] = email or "QR Guest"
                session['download_token'] = token
                return jsonify({
                    'valid': True,
                    'files': e['files'], 'token': e['token'],
                    'max_downloads': e['max_downloads'],
                    'view_option': e.get('view_option', 'download'),
                    'block_screenshots': e.get('block_screenshots', False),
                    'watermark': e.get('watermark', False)
                })

        # Fallback (very rare/legacy)
        for em, entries in list(otp_storage.items()):
            if not isinstance(entries, list): continue
            if em.startswith('__tok__') or em.startswith('__idx__'): continue
            for e in entries:
                if isinstance(e, dict) and e.get('token') == token:
                    # JIT expiry check
                    if time.time() - e.get('time', 0) > e.get('expiry_seconds', 3600):
                        _smart_delete_entry(em, e)
                        return jsonify({'valid': False, 'expired': True, 'message': 'This link has expired. Files have been deleted.'})
                    
                    session['download_email'] = em
                    session['download_otp']   = e.get('otp') or e.get('token')
                    return jsonify({
                        'valid': True,
                        'files': e['files'], 'token': e['token'],
                        'max_downloads': e['max_downloads'],
                        'view_option': e.get('view_option', 'download'),
                        'block_screenshots': e.get('block_screenshots', False),
                        'watermark': e.get('watermark', False)
                    })
    return jsonify({'valid': False, 'message': 'Invalid or expired OTP.'})



@upload_bp.route('/resend-otp', methods=['POST'])
def resend_otp():
    data  = request.get_json() or {}
    email = (data.get('email') or '').strip()
    token = (data.get('token') or '').strip()

    entry = None
    token_key = None

    # 1. New Mode: Lookup by token or index
    if not token and email:
        idx = otp_storage.get(f'__idx__{email}', [])
        if idx: token = idx[-1].replace('__tok__', '') # Most recent one

    if token:
        tk = f'__tok__{token}'
        entries = otp_storage.get(tk, [])
        if entries:
            entry = entries[-1] # New format has one entry per key usually
            token_key = tk

    # 2. Legacy Mode Fallback
    if not entry and email:
        entries = otp_storage.get(email, [])
        if entries:
            # Filter for email mode entries
            email_entries = [e for e in entries if e.get('mode') == 'email']
            if email_entries:
                entry = email_entries[-1]
                token_key = email

    if not entry:
        return jsonify({'success': False, 'message': 'No pending share found for this email.'})

    # Check cooldown and max resends
    now = time.time()
    if entry.get('resends', 0) >= OTP_RESEND_MAX:
        return jsonify({'success': False, 'message': 'Maximum resend attempts reached for this file.'})
    
    last_resend = entry.get('last_resend', 0)
    if now - last_resend < OTP_RESEND_COOLDOWN:
        remaining = int(OTP_RESEND_COOLDOWN - (now - last_resend))
        return jsonify({'success': False, 'message': f'Please wait {remaining}s before resending.'})

    # Generate and update OTP
    new_otp_plain = generate_otp(entry.get('otp_length', 6), entry.get('otp_type', 'numeric'))
    
    if entry.get('recipients') and email in entry['recipients']:
        # New mode: update specific recipient's hash
        entry['recipients'][email]['otp_hash'] = generate_password_hash(new_otp_plain)
    else:
        # Legacy mode: update top-level hash
        entry['otp'] = generate_password_hash(new_otp_plain)

    entry['resends'] = entry.get('resends', 0) + 1
    entry['last_resend'] = now
    
    # Save back
    if token_key.startswith('__tok__'):
        otp_storage[token_key] = [entry]
    else:
        # Legacy save
        ents = otp_storage.get(token_key, [])
        for i, e in enumerate(ents):
            if e.get('token') == entry.get('token'):
                ents[i] = entry
                break
        otp_storage[token_key] = ents

    return jsonify({'success': send_otp_email(email, new_otp_plain, entry['expiry_seconds'] // 60)})


# ─────────────────────────────────────────────────────────────────────────────
# RECEIVE / DOWNLOAD ROUTES
# ─────────────────────────────────────────────────────────────────────────────
@upload_bp.route('/receive', methods=['GET'])
def receive_file_route():
    """Redirect all /receive GET requests to the Vite React frontend.
    The React app handles validation via /validate API endpoint.
    """
    token = request.args.get('token')
    mode  = request.args.get('mode', 'normal')
    target = '/receive'
    if token:
        target += f'?token={token}&mode={mode}'
    # In dev mode (no dist built), redirect to Vite dev server
    import os
    dist_index = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'frontend', 'dist', 'index.html')
    if not os.path.exists(dist_index):
        full_target = f"{current_app.config['BASE_URL']}{target}"
        return redirect(full_target)
    # In production, serve from dist — let catch-all handle it
    from flask import send_from_directory
    return send_from_directory(
        os.path.join(os.path.dirname(os.path.dirname(__file__)), 'frontend', 'dist'),
        'index.html'
    )


@upload_bp.route('/download/<file_id>')
def download_single_file(file_id):
    email = session.get('download_email')
    dl_token = session.get('download_token') or request.args.get('token')

    if not email:
        email = request.args.get('email')

    # Initialize entry so all branches below can safely test it
    entry         = None
    token_key     = None
    is_multirecip = False

    # 0. PIN Access Resolution (for Master-Alias)
    pin_code = session.get('pin_access')
    if pin_code:
        pin_entry = pin_storage.get(pin_code)
        if pin_entry and 'token_key' in pin_entry:
            tk = pin_entry['token_key']
            candidates = otp_storage.get(tk, [])
            if candidates:
                entry = candidates[0]
                token_key = tk
        elif pin_entry:
            # Legacy standalone PIN entry
            entry = pin_entry
            token_key = pin_code

    # 1. New: token-keyed multi-recipient (fallback for session loss)
    if not entry and dl_token:
        # Check both common prefixes for metadata keys
        for prefix in ['__tok__', 'pin:']:
            tk = f'{prefix}{dl_token}'
            candidates = otp_storage.get(tk, [])
            if candidates:
                for e in candidates:
                    # Match if token is master or if it's a legacy PIN
                    if (e.get('token') == dl_token or e.get('pin') == dl_token) and any(f.get('file_id') == file_id for f in e.get('files', [])):
                        entry     = e
                        token_key = tk
                        is_multirecip = bool(e.get('recipients'))
                        break
            if entry: break

    # 2. Legacy: email-keyed lookup
    if not entry and email:
        otp = session.get('download_otp') or request.args.get('otp')
        for e in otp_storage.get(email, []):
            stored_otp = e.get('otp')
            matched = False
            if stored_otp is None:
                if e.get('token') == otp: matched = True
            else:
                try:
                    if check_password_hash(stored_otp, otp): matched = True
                except:
                    if stored_otp == otp: matched = True
            if matched and any(f.get('file_id') == file_id for f in e.get('files', [])):
                entry     = e
                token_key = email
                break

    if not entry:
        logging.warning(f"[DOWNLOAD DENIED] No entry for file_id={file_id}")
        abort(403)

    # ── JIT Self-Destruction: delete immediately if expired ───────────────────
    now = time.time()
    if now - entry.get('time', 0) > entry.get('expiry_seconds', 3600):
        logging.info(f"[JIT DELETE] Expired entry for file_id={file_id}, deleting now.")
        _smart_delete_entry(token_key, entry)
        if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
            return jsonify({'error': 'expired', 'message': 'This link has expired. Files have been deleted.'}), 410
        abort(410)

    file_obj = next((f for f in entry['files'] if f.get('file_id') == file_id), None)
    if not file_obj: abort(404)

    # ── Pre-Serve Limit Check ──────────────────────────────────────────────────
    if is_multirecip and email:
        recip_pre = entry.get('recipients', {}).get(email, {})
        if recip_pre.get('downloads', 0) >= entry['max_downloads']:
            if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
                return jsonify({'error': 'max_downloads', 'max_downloads': entry['max_downloads'],
                                'message': f'Access limit reached (max {entry["max_downloads"]}).'}), 429
            abort(429)
    else:
        if entry.get('downloads', 0) >= entry.get('max_downloads', 1):
            if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
                return jsonify({'error': 'max_downloads', 'max_downloads': entry.get('max_downloads', 1),
                                'message': f'Access limit reached (max {entry.get("max_downloads", 1)}).'}), 429
            abort(429)

    # ── Unified Access Tracking (counts both views AND downloads) ─────────────
    if is_multirecip and email:
        # Per-recipient tracking for Email mode
        recip = entry.get('recipients', {}).get(email, {})
        recip['downloads'] = recip.get('downloads', 0) + 1
        if recip['downloads'] >= entry['max_downloads']:
            recip['done'] = True
        entry['recipients'][email] = recip
        
        # Smart delete if all recipients are done
        if _all_recipients_done(entry):
            logging.info(f"[SMART DELETE] All recipients done for token={entry.get('token')}")
            _smart_delete_entry(token_key, entry)
        else:
            # Save updated state
            tk_entries = otp_storage.get(token_key, [])
            for i, e in enumerate(tk_entries):
                if e.get('token') == entry.get('token'):
                    tk_entries[i] = entry
                    break
            otp_storage[token_key] = tk_entries
    else:
        # Bundle-level tracking for QR, PIN, and single-access modes
        entry['downloads'] = entry.get('downloads', 0) + 1
        if entry['downloads'] >= entry['max_downloads']:
            logging.info(f"[SMART DELETE] Max access count reached for token={entry.get('token')}")
            _smart_delete_entry(token_key, entry)
        else:
            # Save updated state
            if token_key == session.get('pin_access') and token_key in pin_storage:
                pin_storage[token_key] = entry
            else:
                tk_entries = otp_storage.get(token_key, [])
                if isinstance(tk_entries, list):
                    for i, e in enumerate(tk_entries):
                        if e.get('token') == entry.get('token'):
                            tk_entries[i] = entry
                            break
                    otp_storage[token_key] = tk_entries
                else:
                    otp_storage[token_key] = [entry]

    # ── Serve file ────────────────────────────────────────────────────────────
    view_mode   = request.args.get('view', entry.get('view_option', 'download'))
    disposition = 'inline' if view_mode == 'open' else 'attachment'
    mime_type, _ = mimetypes.guess_type(file_obj['file_name'])
    if not mime_type: mime_type = 'application/octet-stream'

    if file_obj.get('is_text'):
        if file_obj.get('storage') == 'telegram':
            raw_data = _telegram_download_raw(file_obj['tg_file_id'])
            if raw_data is None: abort(500)
        else:
            raw_data = get_drive_service().files().get_media(fileId=file_obj.get('file_id', file_id)).execute()
        return Response(cipher.decrypt(raw_data), mimetype='text/plain',
                        headers={'Content-Disposition': f'{disposition}; filename={file_obj["file_name"]}'})

    serve_mime = mime_type if disposition == 'inline' else 'application/octet-stream'
    record_bandwidth(client_ip(), file_obj.get('size', 0), 'download')
    return Response(stream_with_context(smart_stream_decrypt(file_obj)),
                    headers={'Content-Disposition': f'{disposition}; filename={file_obj["file_name"]}'},
                    mimetype=serve_mime)



def _get_entry_and_file(file_id):
    """Helper: look up the OTP/PIN entry and file object from session."""
    # ── 1. PIN Access ──
    pin_session = session.get('pin_access')
    if pin_session and pin_session in pin_storage:
        pin_entry = pin_storage[pin_session]
        
        # Resolve Pointer for Multi-Channel
        if 'token_key' in pin_entry:
            master_key = pin_entry['token_key']
            master_entries = otp_storage.get(master_key, [])
            if master_entries:
                pin_entry = master_entries[0]
            else:
                pin_storage.pop(pin_session, None)
                abort(410)
        else:
            master_key = None

        if time.time() - pin_entry['time'] > pin_entry['expiry_seconds']:
            if master_key:
                _smart_delete_entry(master_key, pin_entry)
            else:
                for f in pin_entry.get('files', []):
                    try: smart_delete(f)
                    except: pass
                pin_storage.pop(pin_session, None)
            abort(410)
        file_obj = next((f for f in pin_entry.get('files', []) if f['file_id'] == file_id), None)
        if file_obj:
            return pin_entry, file_obj

    # ── 2. OTP Access (New Token Mode) ──
    email    = session.get('download_email')
    dl_token = session.get('download_token')
    entry    = None
    token_key = None

    if dl_token:
        tk = f'__tok__{dl_token}'
        for e in otp_storage.get(tk, []):
            if e.get('token') == dl_token and any(f.get('file_id') == file_id for f in e.get('files', [])):
                entry = e
                token_key = tk
                break
    
    # ── 3. OTP Access (Legacy Email/QR Mode) ──
    if not entry and email:
        otp = session.get('download_otp')
        for e in otp_storage.get(email, []):
            stored_otp = e.get('otp')
            matched = False
            if stored_otp is None:
                if e.get('token') == otp: matched = True
            else:
                try:
                    if check_password_hash(stored_otp, otp): matched = True
                except:
                    if stored_otp == otp: matched = True
            if matched and any(f.get('file_id') == file_id for f in e.get('files', [])):
                entry = e
                token_key = email
                break

    if not entry: abort(403)

    # ── JIT Self-Destruction ──
    if time.time() - entry.get('time', 0) > entry.get('expiry_seconds', 3600):
        _smart_delete_entry(token_key, entry)
        abort(410)

    file_obj = next((f for f in entry['files'] if f['file_id'] == file_id), None)
    if not file_obj: abort(404)
    return entry, file_obj


@upload_bp.route('/stream/<file_id>')
def stream_file(file_id):
    """Serve decrypted file inline for the embedded viewer (does NOT count downloads)."""
    entry, file_obj = _get_entry_and_file(file_id)
    mime_type, _ = mimetypes.guess_type(file_obj['file_name'])
    if not mime_type: mime_type = 'application/octet-stream'
    if file_obj.get('is_text'):
        if file_obj.get('storage') == 'telegram':
            raw_data = _telegram_download_raw(file_obj['tg_file_id'])
            if raw_data is None: abort(500)
        else:
            raw_data = get_drive_service().files().get_media(fileId=file_id).execute()
        return Response(cipher.decrypt(raw_data), mimetype='text/plain',
                        headers={"Content-Disposition": f"inline; filename={file_obj['file_name']}"})
    return Response(stream_with_context(smart_stream_decrypt(file_obj)),
                    mimetype=mime_type,
                    headers={"Content-Disposition": f"inline; filename={file_obj['file_name']}"})


@upload_bp.route('/view/<file_id>')
def view_file_route(file_id):
    """Redirect to download with inline view mode — React handles the viewer."""
    return redirect(url_for('upload_bp.download_single_file', file_id=file_id, view='open'))


# ─────────────────────────────────────────────────────────────────────────────
# LEGACY PIN-UPLOAD ROUTES (copypaste.me style)
# ─────────────────────────────────────────────────────────────────────────────
@upload_bp.route('/pin/upload', methods=['POST'])
def pin_upload():
    """Create a PIN-locked share. Returns {pin, expires_in, download_url}."""
    if not check_rate_limit(client_ip()):
        return jsonify({'status': 'error', 'message': 'Too many requests.'}), 429

    expiry_seconds = int(request.form.get('expiry_seconds', 600) or 600)
    max_d          = int(request.form.get('max_downloads', 3) or 3)
    view_opt       = request.form.get('view_option', 'download')
    block_ss       = request.form.get('block_screenshots', 'off') == 'on'
    files_payload  = []

    if request.form.get('upload_type') == 'text':
        text = request.form.get('text_content', '')
        text_hash = hashlib.sha256(text.encode()).hexdigest()
        fd, path = tempfile.mkstemp()
        os.write(fd, cipher.encrypt(text.encode()))
        os.close(fd)
        upload_result = smart_upload(path, 'pin_text.txt')
        os.remove(path)
        files_payload.append({'file_name': 'pin_text.txt', 'is_text': True, 'checksum': text_hash, 'downloads': 0, **upload_result})
    else:
        files = request.files.getlist('file[]')
        if not files or not files[0].filename:
            return jsonify({'status': 'error', 'message': 'No file provided.'})
        for file in files:
            filename = secure_filename(file.filename)
            if is_extension_blocked(filename):
                return jsonify({'status': 'error', 'message': f'File type .{filename.rsplit(".",1)[-1]} is not allowed.'})
            fd, path = tempfile.mkstemp()
            os.close(fd)
            chk           = stream_encrypt_to_temp(file, path)
            upload_result = smart_upload(path, filename)
            os.remove(path)
            ip = client_ip()
            record_upload_bytes(ip, upload_result.get('size', 0))
            record_bandwidth(ip, upload_result.get('size', 0), 'upload')
            files_payload.append({'file_name': filename, 'is_text': False, 'checksum': chk, 'downloads': 0, **upload_result})

    pin = generate_pin(4)
    now = time.time()
    
    # 1. Legacy storage (for the RECEIVE page validation)
    pin_storage[pin] = {
        'files': files_payload, 'time': now,
        'expiry_seconds': expiry_seconds, 'max_downloads': max_d,
        'view_option': view_opt, 'block_screenshots': block_ss,
    }

    # 2. Main OTP storage (for the DOWNLOAD route validation)
    # We use f'pin:{pin}' as the key to match what session['download_email'] is set to.
    otp_storage[f'pin:{pin}'] = [{
        'token': pin, 
        'otp': None, # Means we match against 'token' instead of a hash
        'files': files_payload,
        'time': now, 
        'max_downloads': max_d,
        'expiry_seconds': expiry_seconds, 
        'mode': 'pin'
    }]

    write_audit_log('pin_upload', client_ip(), 'pin', [f['file_name'] for f in files_payload], expiry_seconds)

    return jsonify({
        'status': 'success', 'pin': pin, 'expires_in': expiry_seconds,
        'receive_url': url_for('upload_bp.pin_receive_route', pin_code=pin, _external=True)
    })


@upload_bp.route('/pin/<pin_code>')
def pin_receive_route(pin_code):
    """Validate a PIN and return file metadata for Vite frontend."""
    if not check_rate_limit(client_ip()):
        return jsonify({'error': 'Too many requests.'}), 429
    
    entry = pin_storage.get(pin_code)
    if not entry:
        return jsonify({'valid': False, 'message': 'Invalid or expired PIN.'}), 404
        
    # Resolve Pointer/Alias for Multi-Channel
    if 'token_key' in entry:
        master_key = entry['token_key']
        master_entries = otp_storage.get(master_key, [])
        if not master_entries:
            pin_storage.pop(pin_code, None) # Cleanup stale pointer
            return jsonify({'valid': False, 'message': 'Invalid or expired PIN.'}), 404
        entry = master_entries[0] # Use the master entry
    else:
        master_key = None

    # JIT Expiry Check
    if time.time() - entry['time'] > entry['expiry_seconds']:
        # If it's a pointer, delete the master. Otherwise, delete the PIN entry.
        if master_key:
            _smart_delete_entry(master_key, entry)
        else:
            for f in entry.get('files', []):
                try: smart_delete(f)
                except: pass
            pin_storage.pop(pin_code, None)
        return jsonify({'valid': False, 'message': 'PIN has expired.'}), 410
    
    # Check if download limit reached for all files
    has_remaining = any(f.get('downloads', 0) < entry['max_downloads'] for f in entry['files'])
    if not has_remaining:
        return jsonify({'valid': False, 'message': 'Download limit reached.'}), 403

    session['pin_access']      = pin_code
    session['download_email']  = f'pin:{pin_code}'
    session['download_token']  = entry.get('token') # Critical for dl resolving
    session['download_otp']    = pin_code           # Fallback for matching in download_single_file
    
    return jsonify({
        'valid': True, 
        'files': entry['files'],
        'token': entry.get('token'),
        'email': f'pin:{pin_code}',
        'max_downloads': entry['max_downloads'],
        'block_screenshots': entry.get('block_screenshots', False),
        'view_option': entry.get('view_option', 'download')
    })


@upload_bp.route('/pin/text/<pin_code>')
def pin_text_content(pin_code):
    """Return decrypted text content for a PIN text entry."""
    entry = pin_storage.get(pin_code)
    if not entry or time.time() - entry['time'] > entry['expiry_seconds']:
        abort(410)
    text_files = [f for f in entry.get('files', []) if f.get('is_text')]
    if not text_files: abort(404)
    f_meta = text_files[0]
    if f_meta.get('storage') == 'telegram':
        raw_data = b''.join(stream_from_telegram(f_meta['tg_file_id']))
    else:
        raw_data = get_drive_service().files().get_media(fileId=f_meta['file_id']).execute()
    return Response(cipher.decrypt(raw_data), mimetype='text/plain')


@upload_bp.route('/set-view/<file_id>/<mode>')
def set_file_view(file_id, mode):
    email   = session.get('download_email')
    otp     = session.get('download_otp')
    entries = otp_storage.get(email, [])
    entry   = None
    for e in entries:
        stored = e.get('otp')
        if stored is None:
            if e.get('token') == otp: entry = e; break
        else:
            try:
                if check_password_hash(stored, otp): entry = e; break
            except:
                if stored == otp: entry = e; break
    if not entry: abort(403)
    for f in entry['files']:
        if f['file_id'] == file_id: f['view'] = mode; break
    return redirect(url_for('upload_bp.receive_file_route'))


@upload_bp.route('/qr/<file_id>')
def qr_code_route(file_id):
    email = session.get('download_email')
    if not email: abort(403)
    download_url = url_for('upload_bp.download_single_file', file_id=file_id, _external=True)
    qr = qrcode.make(download_url)
    buf = BytesIO()
    qr.save(buf, format='PNG')
    buf.seek(0)
    return send_file(buf, mimetype='image/png')
