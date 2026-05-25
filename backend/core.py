# core.py — Shared state, config, helpers, crypto, storage backends
# All blueprints import from here. No Flask routes in this file.
# ─────────────────────────────────────────────────────────────────────────────

import os, random, string, time, tempfile, base64, json, re, threading, hashlib, logging, io
from collections import defaultdict, deque
import queue as _queue
import zipfile
from datetime import datetime, timedelta

from dotenv import load_dotenv
from models import db, ConfigEntry, AuditLog, IPBlacklist, TelegramUser, DailyBandwidth
from werkzeug.security import generate_password_hash, check_password_hash
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.backends import default_backend
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload, MediaIoBaseDownload
import requests
import pytz

# ---------------- LOGGING ----------------
logging.basicConfig(level=logging.DEBUG)

# ---------------- ENV ----------------
load_dotenv()

# ---------------- CONSTANTS ----------------
# JSON stores replaced by PostgreSQL

CONFIG_DEFAULTS = {
    'rate_limit_max': 500,
    'rate_limit_window': 60,
    'default_expiry_hours': 0,
    'default_expiry_minutes': 10,
    'default_expiry_seconds': 0,
    'default_max_downloads': 3,
    'default_otp_length': 6,
    'default_otp_type': 'numeric',
    'otp_resend_max': 3,
    'otp_resend_cooldown': 60,
    'blocked_extensions': ['exe','bat','sh','cmd','ps1','vbs','msi','jar'],
    'daily_upload_limit_bytes': 1073741824,
    'telegram_size_threshold_bytes': 31457280,
    'max_file_size_bytes': 2147483648,
    'geo_logging': True,
    'pin_session_expiry_seconds': 600,
    'telegram_file_expiry_seconds': 3600,
    'maintenance_mode': False,
    'system_frozen': False,
    'global_announcement': "",
    'disable_telegram': False,
    'disable_email': False,
    'allow_anonymous_uploads': True,
    'max_files_per_upload': 10,
    'require_otp_for_download': True,
}

# ---------------- QUOTA CONFIG (Daily Free-Tier Limits) ----------------
# We proactively switch to secondary providers once 95% of these are reached.
QUOTA_CONFIG = {
    'upstash_redis_reqs': 10000,
    'brevo_emails': 300,
    'resend_emails': 100,
    'google_drive_upload_count': 10000,
    'telegram_msg_count': 20000,
}

_config_lock = threading.Lock()
_quota_lock = threading.Lock()
_cfg = {}

# ── Local In-Memory Cache (Tier 1) for Quota-Saving ──────────────────────────
class SimpleLocalCache:
    """A minimal, thread-safe in-memory cache with TTL to save Redis API requests."""
    def __init__(self):
        self._store = {}
        self._lock = threading.Lock()

    def set(self, key, value, ttl=60):
        with self._lock:
            self._store[key] = (value, time.time() + ttl)

    def get(self, key, default=None):
        with self._lock:
            if key not in self._store:
                return default
            val, expiry = self._store[key]
            if time.time() > expiry:
                del self._store[key]
                return default
            return val

    def pop(self, key, default=None):
        with self._lock:
            val, _ = self._store.pop(key, (default, 0))
            return val

_local_mem_cache = SimpleLocalCache()

def load_config(app=None):
    """Tiered Loading: Local Memory -> Redis -> Neon Postgres."""
    global _cfg
    
    # 1. Tier 1: Local In-Memory (Zero API hits)
    from_local = _local_mem_cache.get("system:config")
    if from_local:
        with _config_lock:
            _cfg = from_local
        return from_local
        
    # 2. Tier 2: Redis (Counts toward 10k/day limit)
    raw = {}
    try:
        cached = usage_cache.get("system:config")
        if cached:
            _local_mem_cache.set("system:config", cached, ttl=300) # Cache locally for 5 mins
            with _config_lock:
                _cfg = cached
            return cached
    except: pass

    # 3. Tier 3: Neon Postgres (Counts toward CU-hours)
    try:
        if app:
            with app.app_context():
                for c in ConfigEntry.query.all():
                    raw[c.key] = json.loads(c.value_json)
        else:
            from flask import current_app
            with current_app.app_context():
                    raw[c.key] = json.loads(c.value_json)
                    
        # Persist to Tier 2 (Redis) and Tier 1 (Memory)
        if raw:
            usage_cache["system:config"] = raw
            _local_mem_cache.set("system:config", raw, ttl=300)
    except Exception as e:
        print("Config DB load failed, halting or using defaults:", e)

    merged = dict(CONFIG_DEFAULTS)
    merged.update(raw)
    with _config_lock:
        _cfg = merged
    return merged

def cfg(key):
    """Read a live config value."""
    with _config_lock:
        return _cfg.get(key, CONFIG_DEFAULTS.get(key))

def save_config(data):
    """Persist config strictly to DB and Clear Redis Cache."""
    from flask import current_app
    import json
    
    # Save to DB
    try:
        with current_app.app_context():
            ConfigEntry.query.delete()
            for k, v in data.items():
                db.session.add(ConfigEntry(key=k, value_json=json.dumps(v)))
            db.session.commit()
        # Invalidate both caches
        usage_cache.pop("system:config", None)
        _local_mem_cache.pop("system:config", None)
    except Exception as e:
        print(f"Error saving config to DB (limit exceeded?): {e}")

# Init with defaults until app starts
_cfg.update(CONFIG_DEFAULTS)

# Alias for backward-compat constants
OTP_RESEND_MAX      = cfg('otp_resend_max')
OTP_RESEND_COOLDOWN = cfg('otp_resend_cooldown')

# ---------------- STORES ----------------
# On Vercel (Serverless), in-memory dicts are wiped when the app goes idle.
# HA-Enhanced: Supports primary Upstash REST and secondary standard Redis URI.
import redis # standard redis-py for secondary
class RedisProxy:
    def __init__(self, prefix, rest_url=None, rest_token=None, redis_uri=None):
        self.prefix = prefix
        self.r_url = rest_url.rstrip('/') if rest_url and "your-upstash-url" not in rest_url else None
        self.r_tok = rest_token if rest_token and "your-token" not in rest_token else None
        self.redis_uri = redis_uri if redis_uri and "redis://" in redis_uri else None
        
        self._standard_r = None
        if self.redis_uri:
            try:
                self._standard_r = redis.from_url(self.redis_uri, decode_responses=True)
                logging.info(f"✅ Standard Redis (Secondary) enabled for prefix: {prefix}")
            except: pass
            
        if not self.r_url and not self._standard_r:
            logging.critical(f"🚫 CRITICAL ERROR: No Redis backends (Rest or Standard) configured for prefix: {prefix}.")
        else:
            logging.info(f"✅ Redis Proxy (HA) enabled for prefix: {prefix}")

    def _k(self, key): return f"{self.prefix}:{key}"

    def _cmd(self, *args):
        # 1. Try Primary (Upstash REST)
        if self.r_url and self.r_tok:
            try:
                resp = requests.post(self.r_url, 
                                     headers={"Authorization": f"Bearer {self.r_tok}"},
                                     json=args, timeout=5)
                # Check for quota-related status codes
                if resp.status_code not in [403, 429]:
                    return resp.json().get('result')
                logging.warning(f"⚠️ Primary Redis Quota Reached (Status {resp.status_code}). Trying Secondary...")
            except Exception: pass
            
        # 2. Try Secondary (Standard Redis URI - e.g. Redis Cloud)
        if self._standard_r:
            try:
                if self.r_url: # Only log if we have a primary that failed or was busy
                    logging.info(f"⚠️ [HA] Primary Redis ({self.prefix}) quota reached or unavailable. Trying Secondary...")
                cmd = args[0].lower()
                # Simplified mapping: args[1] already contains prefix if called via get/set helpers
                if cmd == 'get': return self._standard_r.get(args[1])
                if cmd == 'set': 
                    # args: SET, key, value, [EX, seconds]
                    ex = args[4] if len(args) > 4 and args[3].upper() == 'EX' else 86400
                    return self._standard_r.set(args[1], args[2], ex=ex)
                if cmd == 'del': return self._standard_r.delete(args[1])
                if cmd == 'exists': return self._standard_r.exists(args[1])
                if cmd == 'incr': return self._standard_r.incr(args[1])
                if cmd == 'expire': return self._standard_r.expire(args[1], args[2])
                if cmd == 'keys': return self._standard_r.keys(args[1])
                if cmd == 'rpush': return self._standard_r.rpush(args[1], args[2]) 
                if cmd == 'lpop': return self._standard_r.lpop(args[1])
            except Exception as e:
                logging.error(f"❌ Secondary Redis Error: {e}")
        return None

    def get(self, key, default=None):
        val = self._cmd("GET", self._k(key))
        return json.loads(val) if val is not None else default

    def incr(self, key):
        return self._cmd("INCR", self._k(key))

    def __setitem__(self, key, value):
        # Fallback-aware set using _cmd
        self._cmd("SET", self._k(key), json.dumps(value), "EX", 31536000) # 1 year

    def __contains__(self, key):
        if not self.r_url: return False
        return self._cmd("EXISTS", self._k(key)) > 0

    def pop(self, key, default=None):
        val = self.get(key, default)
        self._cmd("DEL", self._k(key))
        return val

    def keys(self):
        ks = self._cmd("KEYS", f"{self.prefix}:*") or []
        return [k.split(':', 1)[1] for k in ks]
    
    def items(self):
        return [(k, self.get(k)) for k in self.keys()]

    def setdefault(self, key, default):
        val = self.get(key)
        if val is None:
            self[key] = default
            return default
        return val

    def __contains__(self, key):
        result = self._cmd("EXISTS", self._k(key))
        return bool(result) and result > 0

    def __getitem__(self, key):
        val = self.get(key)
        if val is None:
            raise KeyError(key)
        return val

REDIS_REST_URL = os.getenv('UPSTASH_REDIS_REST_URL')
REDIS_REST_TOKEN = os.getenv('UPSTASH_REDIS_REST_TOKEN')
REDIS_URI = os.getenv('REDIS_URL')

otp_storage        = RedisProxy("otp", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI)
pin_storage        = RedisProxy("pin", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI)
pin_sessions       = RedisProxy("sess", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI) 
bandwidth_stats    = RedisProxy("bw_stats", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI)
daily_upload_bytes = RedisProxy("up_bytes", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI)
rate_limit_storage = RedisProxy("rate", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI)
geo_cache          = RedisProxy("geo", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI)
blacklist_cache    = RedisProxy("blk", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI)
tg_user_states     = RedisProxy("tg_state", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI)
usage_cache        = RedisProxy("usage", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI)
delete_monitor     = RedisProxy("dm", REDIS_REST_URL, REDIS_REST_TOKEN, REDIS_URI)

# No TCP connection aliases needed — REST mode is connectionless.

# ---------------- RATE LIMITING ----------------
def check_rate_limit(ip):
    """
    Industry-Ready Rate Limiter. Uses Upstash REST exclusively.
    """
    limit = cfg('rate_limit_max')
    window = cfg('rate_limit_window')
    now = int(time.time())
    
    if not rate_limit_storage.r_url:
        raise RuntimeError("Redis Rate Limiter not connected.")
        
    try:
        key = f"rate:{ip}:{now // window}"
        count = rate_limit_storage._cmd("INCR", key)
        rate_limit_storage._cmd("EXPIRE", key, window * 2)
        return count <= limit
    except Exception as e:
        logging.error(f"Rate limit Redis error: {e}")
        return False

RATE_LIMIT_MAX    = cfg('rate_limit_max')
RATE_LIMIT_WINDOW = cfg('rate_limit_window')

# ---------------- GOOGLE DRIVE ----------------
GOOGLE_CLIENT_ID     = os.getenv('GOOGLE_CLIENT_ID')
GOOGLE_CLIENT_SECRET = os.getenv('GOOGLE_CLIENT_SECRET')
GOOGLE_REFRESH_TOKEN = os.getenv('GOOGLE_REFRESH_TOKEN')
DRIVE_FOLDER_ID      = os.getenv('GOOGLE_DRIVE_FOLDER_ID') or os.getenv('DRIVE_FOLDER_ID')

# ---------------- TELEGRAM ----------------
TELEGRAM_BOT_TOKEN = os.getenv('TELEGRAM_BOT_TOKEN')
TELEGRAM_CHANNEL_ID = os.getenv('TELEGRAM_CHANNEL_ID')
ADMIN_PASSWORD = os.getenv('ADMIN_PASSWORD', 'admin123')

# Derive a stable 32-byte AES key from FERNET_KEY env var (or a random one)
def _derive_aes_key():
    raw = os.getenv('FERNET_KEY', '')
    # SHA-256 of the key string gives us a stable 32-byte key
    return hashlib.sha256(raw.encode() if raw else os.urandom(32)).digest()

_AES_KEY = _derive_aes_key()

def get_cipher_engine(iv):
    """AES-CTR cipher engine — used for both file and text encryption."""
    return Cipher(algorithms.AES(_AES_KEY), modes.CTR(iv), backend=default_backend())

# ── Lightweight text helpers (replaces slow Fernet for text uploads) ──────────
def aes_encrypt_text(plaintext: str) -> bytes:
    """Encrypt text to bytes using AES-CTR. Format: [16-byte IV][ciphertext]"""
    iv = os.urandom(16)
    enc = get_cipher_engine(iv).encryptor()
    ct = enc.update(plaintext.encode('utf-8')) + enc.finalize()
    return iv + ct

def aes_decrypt_text(data: bytes) -> str:
    """Decrypt bytes encrypted with aes_encrypt_text. Returns plaintext string."""
    iv, ct = data[:16], data[16:]
    dec = get_cipher_engine(iv).decryptor()
    return (dec.update(ct) + dec.finalize()).decode('utf-8')

# Legacy alias so any old code referencing `cipher` still works during transition
class _LegacyCipher:
    """Shim — drop-in replacement for Fernet API using AES-CTR."""
    def encrypt(self, data: bytes) -> bytes:
        return aes_encrypt_text(data.decode('utf-8', errors='replace'))
    def decrypt(self, data: bytes) -> bytes:
        return aes_decrypt_text(data).encode('utf-8')

cipher = _LegacyCipher()

# ---------------- UTILS ----------------
def load_json(path, default):
    try:
        if not os.path.exists(path):
            return default
        with open(path, 'r') as f:
            return json.load(f)
    except:
        return default

def save_json(path, data):
    try:
        with open(path, 'w') as f:
            json.dump(data, f, indent=2)
    except:
        pass

def is_email_valid(email):
    return bool(re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email))

def check_rate_limit_legacy(ip):
    # This function is now deprecated in favor of the new check_rate_limit above
    return check_rate_limit(ip)

def generate_pin(length=4):
    """Generate a unique numeric PIN not already in pin_storage."""
    for _ in range(200):
        pin = ''.join(random.choices(string.digits, k=length))
        if pin not in pin_storage:
            return pin
    return ''.join(random.choices(string.digits, k=length))

# ---------------- USAGE MONITORING ----------------
def get_usage(service):
    """Get today's usage count for a service from Redis."""
    try:
        today = _today()
        key = f"{service}:{today}"
        return usage_cache.get(key, 0)
    except: return 0

def increment_usage(service, amount=1):
    """Increment today's usage count for a service."""
    try:
        today = _today()
        key = f"{service}:{today}"
        current = usage_cache.get(key, 0)
        usage_cache[key] = current + amount
    except: pass

def is_quota_near_limit(service):
    """Return True if service is at or above 95% of its free-tier quota."""
    limit = QUOTA_CONFIG.get(service)
    if not limit: return False
    usage = get_usage(service)
    return usage >= (limit * 0.95)
# This legacy DB version is removed to avoid duplicate/conflicting definitions.


# ---------------- DRIVE & CRYPTO HELPERS ----------------
def get_drive_service():
    creds = Credentials(
        None,
        refresh_token=GOOGLE_REFRESH_TOKEN,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=GOOGLE_CLIENT_ID,
        client_secret=GOOGLE_CLIENT_SECRET
    )
    return build('drive', 'v3', credentials=creds)

def upload_to_drive(path, name):
    service = get_drive_service()
    media = MediaFileUpload(path, resumable=True, chunksize=10485760)
    meta = {'name': name, 'parents': [DRIVE_FOLDER_ID]}
    return service.files().create(body=meta, media_body=media, fields='id').execute()['id']

def delete_from_drive(file_id):
    try:
        get_drive_service().files().delete(fileId=file_id).execute()
    except:
        pass

def stream_encrypt_to_temp(input_file, temp_path):
    """Encrypt file to temp_path with AES-CTR. Returns SHA-256 hex digest of plaintext."""
    iv = os.urandom(16)
    encryptor = get_cipher_engine(iv).encryptor()
    sha = hashlib.sha256()
    with open(temp_path, 'wb') as f:
        f.write(iv)
        while True:
            # Increased from 1MB to 8MB for significantly faster processing
            chunk = input_file.read(8 * 1024 * 1024)
            if not chunk: break
            sha.update(chunk)
            f.write(encryptor.update(chunk))
        f.write(encryptor.finalize())
    return sha.hexdigest()

def stream_decrypt_generator(file_id):
    """Stream and decrypt a file from Google Drive using TemporaryFile (no named temp files)."""
    service = get_drive_service()
    request_media = service.files().get_media(fileId=file_id)
    try:
        with tempfile.TemporaryFile() as f:
            downloader = MediaIoBaseDownload(f, request_media)
            done = False
            while not done:
                _, done = downloader.next_chunk()
            f.seek(0)
            iv = f.read(16)
            if len(iv) < 16:
                logging.error("Drive file too short (corrupt IV)")
                return
            decryptor = get_cipher_engine(iv).decryptor()
            while True:
                # Optimized buffer size (8MB)
                chunk = f.read(8 * 1024 * 1024)
                if not chunk:
                    break
                yield decryptor.update(chunk)
            yield decryptor.finalize()
    except Exception as e:
        logging.error(f"Drive stream error: {e}")

def decrypt_to_local_file(file_meta, is_text):
    """Decrypt a file (Drive or Telegram-stored) to a local temp file. Returns path or None."""
    fd, temp_path = tempfile.mkstemp()
    os.close(fd)
    storage = file_meta.get('storage', 'drive') if isinstance(file_meta, dict) else 'drive'
    file_id = file_meta.get('file_id', file_meta) if isinstance(file_meta, dict) else file_meta

    try:
        if storage == 'telegram':
            tg_file_id = file_meta.get('tg_file_id', file_id)
            raw_enc = _telegram_download_raw(tg_file_id)
            if raw_enc is None:
                return None
            if is_text:
                decrypted = cipher.decrypt(raw_enc)
                with open(temp_path, 'wb') as f:
                    f.write(decrypted)
            else:
                buf = io.BytesIO(raw_enc)
                iv = buf.read(16)
                decryptor = get_cipher_engine(iv).decryptor()
                with open(temp_path, 'wb') as f_out:
                    while True:
                        # 8MB Optimized Chunk
                        chunk = buf.read(8 * 1024 * 1024)
                        if not chunk: break
                        f_out.write(decryptor.update(chunk))
                    f_out.write(decryptor.finalize())
        else:
            service = get_drive_service()
            request_media = service.files().get_media(fileId=file_id)
            enc_fd, enc_path = tempfile.mkstemp()
            os.close(enc_fd)
            try:
                with open(enc_path, 'wb') as f:
                    downloader = MediaIoBaseDownload(f, request_media)
                    done = False
                    while not done: _, done = downloader.next_chunk()
                if is_text:
                    with open(enc_path, 'rb') as f:
                        data = f.read()
                    decrypted = cipher.decrypt(data)
                    with open(temp_path, 'wb') as f:
                        f.write(decrypted)
                else:
                    with open(enc_path, 'rb') as f_in, open(temp_path, 'wb') as f_out:
                        iv = f_in.read(16)
                        decryptor = get_cipher_engine(iv).decryptor()
                        while True:
                            # 8MB Buffered Streaming
                            chunk = f_in.read(8 * 1024 * 1024)
                            if not chunk: break
                            f_out.write(decryptor.update(chunk))
                        f_out.write(decryptor.finalize())
            finally:
                if os.path.exists(enc_path): os.remove(enc_path)
        return temp_path
    except Exception as e:
        logging.exception("decrypt_to_local_file error: %s", e)
        if os.path.exists(temp_path): os.remove(temp_path)
        return None

# ─── WEBHOOK HELPERS ─────────────────────────────────────────────────────────

# State is managed by RedisProxy `tg_user_states` defined above.

def process_telegram_update(app, result):
    """
    Handle ONE Telegram update dict (the value of result["message"]).

    Called from:
    - poll_telegram_updates()  — long-polling loop (local dev)
    - POST /api/telegram-webhook  — serverless / Render webhook route
    """
    user_states = tg_user_states

    msg      = result.get("message", {})
    chat_id  = str(msg.get("chat", {}).get("id", ""))
    username = msg.get("from", {}).get("username", "").lower()
    text     = msg.get("text", "").strip()

    if not chat_id:
        return  # ignore non-message updates (edited_message, etc.)

    with app.app_context():
        from models import TelegramUser
        from models import db as sql_db

        u = TelegramUser.query.filter_by(chat_id=chat_id).first()
        if not u:
            u = TelegramUser(chat_id=chat_id, username=username)
            sql_db.session.add(u)
        elif username and u.username != username:
            u.username = username

        # ── /start ───────────────────────────────────────────────────────────
        if text == "/start":
            if username:
                key = f"@{username}"
                buffered = otp_storage.pop(key, None)
                if buffered:
                    entries = otp_storage.get(chat_id, [])
                    entries.extend(buffered)
                    otp_storage[chat_id] = entries
                    send_telegram_msg(chat_id, f"📦 **You have {len(buffered)} pending transfer(s) waiting!**")
            if not u.password_hash:
                user_states[chat_id] = "SETTING_PASSWORD"
                send_telegram_msg(chat_id,
                    "👋 Welcome to Sharemate!\n\n"
                    "To securely receive files you must first set a static password.\n\n"
                    "**Please reply with your desired password now:**")
            else:
                send_telegram_msg(chat_id, "👋 Welcome back!\nUse `/receive` to download pending files.")

        # ── /close ───────────────────────────────────────────────────────────
        elif text == "/close":
            sql_db.session.delete(u)
            user_states.pop(chat_id, None)
            sql_db.session.commit()
            send_telegram_msg(chat_id,
                "🛑 Session Closed. You have been removed.\n\nSend `/start` to receive files again.")
            return

        # ── Setting password ──────────────────────────────────────────────────
        elif user_states.get(chat_id) == "SETTING_PASSWORD":
            if not text.startswith("/"):
                u.password_hash = generate_password_hash(text)
                u.attempts      = 0
                u.blocked_until = 0
                user_states.pop(chat_id, None)
                send_telegram_msg(chat_id,
                    "✅ Password set! Use `/receive` to download pending files.")
            else:
                send_telegram_msg(chat_id, "⚠️ Please reply with plain text, not a command.")

        # ── /receive ─────────────────────────────────────────────────────────
        elif text == "/receive":
            if (u.blocked_until or 0) > time.time():
                mins = int(((u.blocked_until or 0) - time.time()) / 60)
                send_telegram_msg(chat_id, f"⛔ Blocked for {mins} more min(s).")
            else:
                pending = otp_storage.get(chat_id, [])
                if not pending:
                    send_telegram_msg(chat_id, "📭 No pending files.")
                elif not u.password_hash:
                    send_telegram_msg(chat_id, "⚠️ Set your password first with `/start`.")
                else:
                    user_states[chat_id] = "WAITING_PASSWORD"
                    send_telegram_msg(chat_id, "🔒 Enter your static password to download:")

        # ── Password verification ────────────────────────────────────────────
        elif user_states.get(chat_id) == "WAITING_PASSWORD" or (not text.startswith("/") and u.password_hash and otp_storage.get(chat_id, [])):
            if (u.blocked_until or 0) > time.time():
                user_states.pop(chat_id, None)
                send_telegram_msg(chat_id, "⛔ Blocked.")
            elif check_password_hash(u.password_hash or "", text):
                u.attempts = 0
                user_states.pop(chat_id, None)
                pending = otp_storage.get(chat_id, [])
                if not pending:
                    send_telegram_msg(chat_id, "📭 Files have expired.")
                else:
                    send_telegram_msg(chat_id, "✅ Correct! Fetching your files...")
                    sent = 0
                    for entry in pending:
                        for f_meta in entry.get("files", []):
                            local_path = decrypt_to_local_file(f_meta, f_meta.get("is_text", False))
                            if local_path:
                                f_size = os.path.getsize(local_path)
                                if f_size > 45 * 1024 * 1024:
                                    from flask import url_for
                                    dl = url_for("upload_bp.receive_file_route",
                                                 token=entry["token"], mode="normal", _external=True)
                                    send_telegram_msg(chat_id, f"⚠️ File >45 MB — download link:\n{dl}")
                                else:
                                    try:
                                        with open(local_path, "rb") as fh:
                                            requests.post(
                                                f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendDocument",
                                                data={"chat_id": chat_id},
                                                files={"document": (f_meta["file_name"], fh,
                                                                    "application/octet-stream")},
                                                timeout=120,
                                            )
                                        sent += 1
                                    except Exception as exc:
                                        logging.exception("sendDocument failed: %s", exc)
                                if os.path.exists(local_path):
                                    os.remove(local_path)
                    otp_storage[chat_id] = []
                    send_telegram_msg(chat_id, f"🎉 Sent {sent} file(s). Queue is now empty.")
            else:
                u.attempts = (u.attempts or 0) + 1
                if u.attempts >= 7:
                    u.blocked_until = time.time() + 600
                    user_states.pop(chat_id, None)
                    send_telegram_msg(chat_id, "⛔ Too many wrong attempts. Blocked for 10 minutes.")
                else:
                    send_telegram_msg(chat_id, f"❌ Wrong password. {7 - u.attempts} attempts left.")

        try:
            sql_db.session.commit()
        except Exception as exc:
            logging.error("DB commit error in Telegram handler: %s", exc)
            sql_db.session.rollback()


def set_telegram_webhook(base_url):
    """
    Register the webhook URL with Telegram.

    Args:
        base_url: Public root URL of the app, e.g. https://sharemate.onrender.com
                  (no trailing slash)

    Returns:
        True if Telegram accepted the webhook, False otherwise.

    Should be called once on app startup when running on Render / Vercel.
    The webhook secret token is derived from the bot token so rogue requests
    are rejected before they reach any application code.
    """
    if not TELEGRAM_BOT_TOKEN:
        return False

    # The secret token is the first 32 chars of the bot token (letters/digits/dash/underscore only).
    secret = "".join(c for c in TELEGRAM_BOT_TOKEN if c.isalnum() or c in "-_")[:32]
    webhook_url = f"{base_url.rstrip('/')}/api/telegram-webhook"

    try:
        resp = requests.get(
            f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/setWebhook",
            params={"url": webhook_url, "secret_token": secret, "drop_pending_updates": True},
            timeout=10,
        )
        result = resp.json()
        if result.get("ok"):
            logging.info("✅ Telegram webhook set: %s", webhook_url)
            return True
        logging.warning("⚠️  setWebhook failed: %s", result.get("description"))
        return False
    except Exception as exc:
        logging.error("set_telegram_webhook error: %s", exc)
        return False

def send_telegram_msg(chat_id, text):
    try:
        requests.post(
            f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage",
            json={"chat_id": chat_id, "text": text, "parse_mode": "Markdown"}
        )
    except: pass

def resolve_telegram_user(input_str):
    from flask import current_app
    with current_app.app_context():
        clean_input = input_str.strip()
        if clean_input.isdigit(): return clean_input
        uname = clean_input.replace('@', '').lower()
        u = TelegramUser.query.filter(db.func.lower(TelegramUser.username) == uname).first()
        return u.chat_id if u else None

# ─────────────────────────────────────────────────────────────────────────────
# OTP & MAIL
# ─────────────────────────────────────────────────────────────────────────────
def generate_otp(length=6, otp_type="numeric"):
    chars = string.digits if otp_type == "numeric" else string.ascii_letters + string.digits
    return ''.join(random.choices(chars, k=length))

def send_otp_email(email, otp, minutes):
    """
    Send OTP email with HA failover.
    Primary: Brevo (limit 300/day) -> Secondary: Resend (limit 100/day).
    """
    # 1. Try Brevo (Primary)
    if not is_quota_near_limit('brevo_emails'):
        try:
            resp = requests.post(
                "https://email-service-six-xi.vercel.app/api/send_email",
                json={"receiver_email": email, "otp": otp, "expiry_minutes": minutes},
                timeout=10
            )
            if resp.status_code in (200, 201):
                increment_usage('brevo_emails')
                return True
        except: pass

    # 2. Try Resend (Secondary) - Requires RESEND_API_KEY
    resend_key = os.getenv('RESEND_API_KEY')
    if resend_key and not is_quota_near_limit('resend_emails'):
        try:
            logging.warning(f"⚠️ [HA] Primary Email (Brevo) quota reached or unavailable. Falling back to Resend for {email}")
            res = requests.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {resend_key}",
                    "Content-Type": "application/json"
                },
                json={
                    "from": "Sharemate <onboarding@resend.dev>",
                    "to": [email],
                    "subject": "Your Sharemate OTP",
                    "html": f"""
                        <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 10px;">
                            <h2 style="color: #4F46E5;">Sharemate OTP</h2>
                            <p>Your one-time password for the file transfer is:</p>
                            <h1 style="letter-spacing: 5px; color: #111;">{otp}</h1>
                            <p style="color: #666; font-size: 14px;">This OTP will expire in <strong>{minutes} minutes</strong>.</p>
                            <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
                            <p style="font-size: 12px; color: #999;">If you didn't request this, you can ignore this email.</p>
                        </div>
                    """,
                },
                timeout=10
            )
            if res.status_code in (200, 201, 202):
                increment_usage('resend_emails')
                return True
            else:
                logging.error(f"❌ Resend API Error ({res.status_code}): {res.text}")
        except Exception as e:
            logging.error(f"❌ Resend Exception: {e}")
    return False

# ─────────────────────────────────────────────────────────────────────────────
# TELEGRAM FILE STORAGE
# ─────────────────────────────────────────────────────────────────────────────
def upload_to_telegram_storage(local_path, filename):
    """Upload an encrypted file to the TELEGRAM_CHANNEL_ID for storage."""
    if not TELEGRAM_BOT_TOKEN or not TELEGRAM_CHANNEL_ID:
        return None
    url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendDocument"
    try:
        with open(local_path, 'rb') as f:
            resp = requests.post(url, data={'chat_id': TELEGRAM_CHANNEL_ID},
                                 files={'document': (filename, f, 'application/octet-stream')},
                                 timeout=120)
        data = resp.json()
        if data.get('ok'):
            return {
                'file_id': data['result']['document']['file_id'],
                'message_id': data['result']['message_id']
            }
    except Exception as e:
        logging.exception("Telegram upload error: %s", e)
    return None

def _telegram_download_stream(tg_file_id):
    """Download encrypted bytes from Telegram storage as a stream."""
    url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/getFile?file_id={tg_file_id}"
    try:
        resp = requests.get(url, timeout=30)
        data = resp.json()
        if not data.get('ok'):
            return None
        tg_path = data['result']['file_path']
        download_url = f"https://api.telegram.org/file/bot{TELEGRAM_BOT_TOKEN}/{tg_path}"
        return requests.get(download_url, stream=True, timeout=120)
    except Exception as e:
        logging.exception("Telegram stream download error: %s", e)
        return None

def _telegram_download_raw(tg_file_id):
    """Download raw encrypted bytes (legacy, used for small text files)."""
    resp = _telegram_download_stream(tg_file_id)
    if resp:
        return resp.content
    return None

def stream_from_telegram(tg_file_id):
    """TRUE streaming decryption from Telegram storage."""
    resp = _telegram_download_stream(tg_file_id)
    if not resp:
        return
        
    try:
        iterator = resp.iter_content(1048576)
        # Read IV (first 16 bytes)
        first_chunk = next(iterator, None)
        if not first_chunk:
            return
            
        if len(first_chunk) < 16:
            # Should not happen for valid files
            return
            
        iv = first_chunk[:16]
        decryptor = get_cipher_engine(iv).decryptor()
        
        # Process the rest of the first chunk
        if len(first_chunk) > 16:
            yield decryptor.update(first_chunk[16:])
            
        # Process remaining chunks
        for chunk in iterator:
            if chunk:
                yield decryptor.update(chunk)
                
        yield decryptor.finalize()
    except Exception as e:
        logging.error(f"Telegram true stream error: {e}")
    finally:
        resp.close()

def delete_from_telegram(tg_message_id):
    """Delete the message from the backend channel to purge storage."""
    if not TELEGRAM_BOT_TOKEN or not TELEGRAM_CHANNEL_ID or not tg_message_id:
        return
    url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/deleteMessage"
    try:
        requests.post(url, json={'chat_id': TELEGRAM_CHANNEL_ID, 'message_id': tg_message_id}, timeout=10)
    except: pass

# ─────────────────────────────────────────────────────────────────────────────
# SMART UPLOAD ROUTER (30MB Rule + HA)
# ─────────────────────────────────────────────────────────────────────────────
def smart_upload(local_path, filename):
    """
    The 30MB Rule: 
    - Small (<30MB) -> Preferred Telegram.
    - Large (>30MB) -> Preferred GDrive.
    - Automatic failover for both.
    """
    size = os.path.getsize(local_path)
    is_small = size < 30 * 1024 * 1024 # 30MB Threshold
    
    if is_small:
        # 1. Try Telegram (Secondary) first for small files
        if TELEGRAM_CHANNEL_ID and not is_quota_near_limit('telegram_msg_count'):
            tg_info = upload_to_telegram_storage(local_path, filename)
            if tg_info:
                increment_usage('telegram_msg_count')
                return {'storage': 'telegram', 'tg_file_id': tg_info['file_id'], 'tg_message_id': tg_info['message_id'], 'file_id': tg_info['file_id'], 'size': size}
        
        # 2. Fallback to GDrive
        if not is_quota_near_limit('google_drive_upload_count'):
            try:
                drive_id = upload_to_drive(local_path, filename)
                if drive_id:
                    increment_usage('google_drive_upload_count')
                    return {'storage': 'drive', 'file_id': drive_id, 'size': size}
            except Exception as e:
                logging.warning(f"⚠️ Small-file fallback to GDrive failed: {e}")
    else:
        # 1. Try GDrive (Primary) first for large files
        if not is_quota_near_limit('google_drive_upload_count'):
            try:
                drive_id = upload_to_drive(local_path, filename)
                if drive_id:
                    increment_usage('google_drive_upload_count')
                    return {'storage': 'drive', 'file_id': drive_id, 'size': size}
                else:
                    logging.warning(f"⚠️ GDrive upload returned no ID for '{filename}'")
            except Exception as e:
                logging.error(f"❌ Primary GDrive upload failed for large file '{filename}': {e}")
        
        # 2. Fallback to Telegram (within 2GB bot limit)
        if TELEGRAM_CHANNEL_ID and size < 2000 * 1024 * 1024 and not is_quota_near_limit('telegram_msg_count'):
            logging.info(f"🔄 Large-file FAILOVER to Telegram for '{filename}'")
            tg_info = upload_to_telegram_storage(local_path, filename)
            if tg_info:
                increment_usage('telegram_msg_count')
                return {'storage': 'telegram', 'tg_file_id': tg_info['file_id'], 'tg_message_id': tg_info['message_id'], 'file_id': tg_info['file_id'], 'size': size}

    logging.critical(f"🚨 STORAGE FAIL: All services exhausted or file too large for '{filename}'.")
    return None

def smart_stream_decrypt(file_meta):
    """Universal decryption generator."""
    storage = file_meta.get('storage', 'drive')
    if storage == 'telegram':
        return stream_from_telegram(file_meta['tg_file_id'])
    else:
        return stream_decrypt_generator(file_meta['file_id'])

def smart_delete(file_meta):
    """Delete from appropriate storage backend."""
    if file_meta.get('storage') == 'telegram':
        delete_from_telegram(file_meta.get('tg_message_id'))
    else:
        try: delete_from_drive(file_meta.get('file_id'))
        except: pass

# ─────────────────────────────────────────────────────────────────────────────
# MAGIC-BYTE MIME SNIFFING
# ─────────────────────────────────────────────────────────────────────────────
_MAGIC = [
    (b'\xff\xd8\xff', 'image/jpeg'),
    (b'\x89PNG\r\n\x1a\n', 'image/png'),
    (b'GIF87a', 'image/gif'),
    (b'GIF89a', 'image/gif'),
    (b'%PDF', 'application/pdf'),
    (b'PK\x03\x04', 'application/zip'),
    (b'\x1f\x8b', 'application/gzip'),
    (b'BM', 'image/bmp'),
    (b'RIFF', 'video/avi'),
    (b'\x00\x00\x00\x18ftyp', 'video/mp4'),
    (b'\x00\x00\x00\x20ftyp', 'video/mp4'),
    (b'ID3', 'audio/mpeg'),
    (b'\xff\xfb', 'audio/mpeg'),
    (b'OggS', 'audio/ogg'),
    (b'\x37\x7a\xbc\xaf\x27\x1c', 'application/x-7z-compressed'),
    (b'Rar!', 'application/x-rar-compressed'),
    (b'\xd0\xcf\x11\xe0', 'application/msword'),
]

def sniff_mime(local_path):
    """Read first 32 bytes and return detected MIME or 'application/octet-stream'."""
    try:
        with open(local_path, 'rb') as f:
            header = f.read(32)
        for magic, mime in _MAGIC:
            if header.startswith(magic):
                return mime
    except: pass
    return 'application/octet-stream'

# ─────────────────────────────────────────────────────────────────────────────
# GEO METADATA LOOKUP
# ─────────────────────────────────────────────────────────────────────────────
def get_geo(ip):
    """Return {country, city} for an IP using ip-api.com, with Redis caching."""
    if not cfg('geo_logging') or ip in ('127.0.0.1', 'localhost', '::1'):
        return {}
        
    cached = geo_cache.get(ip)
    if cached:
        return cached

    try:
        r = requests.get(f"http://ip-api.com/json/{ip}?fields=country,city,status", timeout=3)
        data = r.json()
        if data.get('status') == 'success':
            geo = {'country': data.get('country',''), 'city': data.get('city','')}
            geo_cache[ip] = geo # Default 24h expiry in RedisProxy
            return geo
    except: pass
    return {}

# ─────────────────────────────────────────────────────────────────────────────
# BLACKLIST CACHE HELPER
# ─────────────────────────────────────────────────────────────────────────────
def is_ip_blacklisted(ip):
    """
    Tiered Check: Local Memory -> Redis -> Neon Postgres.
    """
    # 1. Tier 1: Local In-Memory (Saves Upstash Credits)
    local_status = _local_mem_cache.get(f"blk:{ip}")
    if local_status == "blocked": return True
    if local_status == "clear": return False

    # 2. Tier 2: Redis (Quota: 10k/day)
    cached_status = blacklist_cache.get(ip)
    if cached_status == "blocked":
        _local_mem_cache.set(f"blk:{ip}", "blocked", ttl=60) # Cache locally for 60s
        return True
    if cached_status == "clear":
        _local_mem_cache.set(f"blk:{ip}", "clear", ttl=60)
        return False
        
    # 3. Tier 3: Neon Postgres (Quota: CU-Hours)
    from flask import current_app
    try:
        with current_app.app_context():
            b = IPBlacklist.query.filter_by(ip=ip).first()
            if b:
                if b.blocked_until and time.time() > b.blocked_until:
                    db.session.delete(b)
                    db.session.commit()
                    blacklist_cache[ip] = "clear"
                    return False
                blacklist_cache[ip] = "blocked"
                return True
            else:
                # Cache clear IPs for 1 hour to prevent repeated DB hits from bots/scrapers
                # Standard RedisProxy.__setitem__ uses 24h by default, which is perfect.
                blacklist_cache[ip] = "clear"
                _local_mem_cache.set(f"blk:{ip}", "clear", ttl=60)
                return False
    except:
        return False

def block_ip(ip, reason="Abuse"):
    """Permanently blacklist an IP in DB and Redis."""
    from flask import current_app
    with current_app.app_context():
        # 1. Update DB
        existing = IPBlacklist.query.filter_by(ip=ip).first()
        if not existing:
            db.session.add(IPBlacklist(ip=ip, reason=reason))
            db.session.commit()
        # 2. Update Redis Cache
        blacklist_cache[ip] = "blocked"
    logging.warning(f"🚫 IP BLOCKED: {ip} Reason: {reason}")

def increment_delete_count(ip):
    """Track frequency of deletions per IP (window: 60s)."""
    key = f"del_cnt:{ip}"
    current = delete_monitor.get(key) or 0
    new_val = current + 1
    
    # Use raw command to set value and expiry in one go for atomicity and to avoid AttributeError
    delete_monitor._cmd("SET", delete_monitor._k(key), new_val, "EX", 60)
    return new_val

# ─────────────────────────────────────────────────────────────────────────────
# DAILY UPLOAD LIMIT
# ─────────────────────────────────────────────────────────────────────────────
_daily_lock = threading.Lock()

def _today():
    return datetime.now(pytz.utc).strftime('%Y-%m-%d')

def check_daily_limit(ip, extra_bytes=0):
    """Return True if IP is under the daily upload limit."""
    limit = cfg('daily_upload_limit_bytes')
    today = _today()
    with _daily_lock:
        data = daily_upload_bytes.get(today, {})
    used = data.get(ip, 0)
    return (used + extra_bytes) <= limit

def record_upload_bytes(ip, num_bytes):
    """Record uploaded bytes for today's IP quota — Redis only, no DB write."""
    today = _today()
    with _daily_lock:
        day = daily_upload_bytes.setdefault(today, {})
        day[ip] = day.get(ip, 0) + num_bytes
        daily_upload_bytes[today] = day  # re-persist to Redis

def _today_minus(days):
    from datetime import timezone
    return (datetime.now(timezone.utc) - timedelta(days=days)).strftime('%Y-%m-%d')

def load_daily_from_disk(app=None):
    """On startup, load persisted daily stats back into memory if Redis is empty."""
    try:
        today = _today()
        # Optimization: Only hit Postgres if Redis is actually empty for today.
        # This prevents 100% of startup DB hits during Vercel cold starts if the app is active.
        if daily_upload_bytes.get(today):
            return

        if app:
            with app.app_context():
                recs = DailyBandwidth.query.filter_by(date_str=today).all()
                if recs:
                    daily_upload_bytes[today] = {r.ip: r.upload_bytes for r in recs}
    except: pass

# ─────────────────────────────────────────────────────────────────────────────
# BANDWIDTH TRACKING
# ─────────────────────────────────────────────────────────────────────────────
def record_bandwidth(ip, num_bytes, direction='download'):
    today = _today()
    stats = bandwidth_stats.get(today, {})
    entry = stats.get(ip, {'upload': 0, 'download': 0})
    entry[direction] = entry.get(direction, 0) + num_bytes
    stats[ip] = entry
    bandwidth_stats[today] = stats

# ─────────────────────────────────────────────────────────────────────────────
# FILE EXTENSION BLOCKER
# ─────────────────────────────────────────────────────────────────────────────
def is_extension_blocked(filename):
    """Return True if this file's extension is blocked."""
    blocked = [e.lower().lstrip('.') for e in (cfg('blocked_extensions') or [])]
    if not blocked:
        return False
    if '.' in filename:
        ext = filename.rsplit('.', 1)[-1].lower()
    else:
        ext = filename.lower()
    return ext in blocked

# ─────────────────────────────────────────────────────────────────────────────
# ENTRY STATUS API HELPER
# ─────────────────────────────────────────────────────────────────────────────
def get_entry_status_data(token):
    """Return status dict for a given upload token with ZERO loops (O(1) lookup)."""
    now = time.time()
    token_key = f'__tok__{token}'
    
    entries = otp_storage.get(token_key)
    if not entries or not isinstance(entries, list):
        return {'found': False, 'token': token}
        
    e = entries[0]
    elapsed = now - e.get('time', 0)
    remaining = e.get('expiry_seconds', 3600) - elapsed
    
    # Notice: we don't handle self-destruct here anymore, 
    # because the background Timer worker handles it! No more blocking/API waste.
    if remaining <= 0:
        return {'found': False, 'expired': True, 'token': token}
        
    total_dl = sum(f.get('downloads', 0) for f in e.get('files', []))
    
    return {
        'found': True,
        'token': token,
        'remaining_seconds': int(remaining),
        'max_downloads': e.get('max_downloads', 3),
        'downloads_so_far': total_dl,
        'files': len(e.get('files', [])),
        'mode': e.get('mode', 'email'),
    }

# ─────────────────────────────────────────────────────────────────────────────
# PIN SESSION HELPERS
# ─────────────────────────────────────────────────────────────────────────────
def create_pin_session(expiry=None):
    """Create a new multi-participant PIN session. Returns (code, session_dict)."""
    if expiry is None:
        expiry = cfg('pin_session_expiry_seconds')
    for _ in range(200):
        code = ''.join(random.choices(string.digits, k=4))
        if code not in pin_sessions:
            sess = {
                'created': time.time(),
                'expiry_seconds': expiry,
                'creator': None,
                'participants': {},
                'history': [],
            }
            pin_sessions[code] = sess
            return code, sess
    raise RuntimeError("Could not allocate PIN session code")

def _broadcast_to_all(sess, msg, exclude_node_id=None):
    """
    Broadcast a message to all participants via Redis REST.
    Each participant gets their own Redis list as a message queue.
    Falls back to local queue.Queue objects if Redis is not configured.
    """
    participants = sess.get('participants', {})
    for nid in list(participants):
        if nid == exclude_node_id:
            continue
        if pin_sessions.r_url:
            # Redis REST: push to per-participant queue key
            try:
                q_key = f"sess_q:{nid}"
                pin_sessions._cmd("RPUSH", q_key, json.dumps(msg))
                pin_sessions._cmd("EXPIRE", q_key, 600)
            except Exception:
                pass
        else:
            # Local fallback: use queue.Queue stored in participant dict
            try:
                pdata = participants.get(nid, {})
                q = pdata.get('queue')
                if q:
                    q.put_nowait(msg)
            except Exception:
                pass


def _get_from_queue(node_id, timeout=3):
    """Get next message for a participant from Redis REST queue (non-blocking check)."""
    if not pin_sessions.r_url:
        return None  # local queue.Queue is handled directly in SSE route
    try:
        # LMPOP not available everywhere — use LPOP with a short poll
        q_key = f"sess_q:{node_id}"
        val = pin_sessions._cmd("LPOP", q_key)
        return json.loads(val) if val is not None else None
    except Exception:
        return None

def _clean_pin_sessions():
    """Remove expired pin sessions (called from cleanup thread)."""
    now = time.time()
    for code in list(pin_sessions.keys()):
        s = pin_sessions.get(code)
        if s and now - s['created'] > s['expiry_seconds']:
            _broadcast_to_all(s, {'type': 'expired'})
            pin_sessions.pop(code, None)

# ─────────────────────────────────────────────────────────────────────────────
# ADMIN AUTH DECORATOR
# ─────────────────────────────────────────────────────────────────────────────
def require_admin(f):
    """Decorator: redirect to login if not admin session."""
    from functools import wraps
    from flask import session, redirect, url_for
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get('admin_logged_in'):
            return redirect(url_for('auth_bp.admin_login'))
        return f(*args, **kwargs)
    return decorated

# ─────────────────────────────────────────────────────────────────────────────
# i18n helper (needs app context – import lazily in routes)
# ─────────────────────────────────────────────────────────────────────────────
def get_msg(key):
    from flask import session, current_app
    lang = session.get('lang', 'en')
    try:
        json_path = os.path.join(current_app.root_path, 'static', 'js', 'lang.json')
        with open(json_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        return data.get(lang, {}).get('msg', {}).get(key, key)
    except:
        return key

def client_ip():
    from flask import request
    return request.headers.get('X-Forwarded-For', request.remote_addr)

def write_audit_log(event, ip=None, mode=None, files=None, expiry_seconds=None):
    """
    Privacy-First Logging (BetterStack Logs).
    Anonymizes sensitive data to keep Sharemate users safe.
    """
    try:
        if os.getenv('PRIVACY_MODE') == 'true':
            # Mask full IP (keep prefix for geo-stats)
            ip_val = ip or client_ip()
            if '.' in ip_val:
                ip_val = '.'.join(ip_val.split('.')[:2]) + '.x.x'
            
            # Anonymize filenames
            filenames = "MASKED_PRIVACY"
        else:
            ip_val = ip or client_ip()
            filenames = files

        log_payload = {
            "dt": datetime.now(pytz.utc).isoformat(),
            "event": event,
            "ctx": {
                "ip_masked": ip_val,
                "geo": get_geo(ip or client_ip()),
                "mode": mode,
                "file_count": len(files) if isinstance(files, list) else 1,
                "expiry": expiry_seconds
            }
        }

        # Send to BetterStack (High-Availability Failover)
        token = os.getenv('LOGGING_SOURCE_TOKEN')
        token_alt = os.getenv('LOGGING_SOURCE_TOKEN_2')
        
        def _fire(t):
            try:
                requests.post("https://in.logs.betterstack.com", 
                              headers={"Authorization": f"Bearer {t}", "Content-Type": "application/json"},
                              json=log_payload, timeout=2)
                return True
            except: return False

        def _fire_all():
            if token and _fire(token): return
            if token_alt: _fire(token_alt)

        # Fire and forget (optional thread for speed)
        threading.Thread(target=_fire_all, daemon=True).start()
    except: pass

# ─────────────────────────────────────────────────────────────────────────────
# AUTONOMOUS STORAGE CLEANUP (CRON)
# ─────────────────────────────────────────────────────────────────────────────
def purge_expired_data():
    """
    Identify and DELETE expired files from all storage types:
    - otp_storage (Email/QR/Telegram transfers)
    - pin_storage (PIN-locked files)
    - pin_sessions (Real-time Connect sessions)
    
    Wipes both storage (Drive/Telegram) and metadata permanently.
    Returns (num_files_deleted).
    """
    deleted_count = 0
    now = time.time()
    
    # 1. Clean OTP/Transfer Storage
    for key, entries in list(otp_storage.items()):
        if not isinstance(entries, list): continue
        if key.startswith('__idx__'): continue # Skipping indices
        remaining_entries = []
        changed = False
        for e in entries:
            if not isinstance(e, dict): continue
            elapsed = now - e.get('time', 0)
            expired = elapsed > e.get('expiry_seconds', 3600)
            
            if expired:
                # Self-destruct storage
                for f_meta in e.get('files', []):
                    try: smart_delete(f_meta)
                    except: pass
                deleted_count += 1
                changed = True
            else:
                remaining_entries.append(e)
        
        if changed:
            if remaining_entries:
                otp_storage[key] = remaining_entries
            else:
                try: otp_storage.pop(key, None)
                except: pass

    # 2. Clean PIN Storage (Wait mode)
    for pin, entry in list(pin_storage.items()):
        elapsed = now - entry.get('time', 0)
        expired = elapsed > entry.get('expiry_seconds', 3600)
        if expired:
            try:
                for f_meta in entry.get('files', []):
                    try: smart_delete(f_meta)
                    except: pass
                deleted_count += 1
            except: pass
            pin_storage.pop(pin, None)

    # 3. Clean Real-time Connect Sessions
    for code, sess in list(pin_sessions.items()):
        elapsed = now - sess.get('created', 0)
        if elapsed > sess.get('expiry_seconds', 600):
            # Notify participants before closing
            _broadcast_to_all(sess, {'type': 'session_expired', 'message': 'Session expired.'})
            pin_sessions.pop(code, None)

    # 4. Prune Stagnant Indices (__idx__<email>)
    # This prevents the metadata memory leak identified by identifying tokens that no longer exist.
    for key, token_list in list(otp_storage.items()):
        if not key.startswith('__idx__'): continue
        if not isinstance(token_list, list): continue
        
        original_len = len(token_list)
        # Only keep tokens that actually exist in the storage
        valid_tokens = [t for t in token_list if t in otp_storage]
        
        if len(valid_tokens) != original_len:
            if not valid_tokens:
                try: otp_storage.pop(key, None)
                except: pass
            else:
                otp_storage[key] = valid_tokens
    
    # 5. Prune Stagnant PIN Aliases (Multi-Channel)
    for pin, entry in list(pin_storage.items()):
        if isinstance(entry, dict) and 'token_key' in entry:
            master_key = entry['token_key']
            if master_key not in otp_storage:
                pin_storage.pop(pin, None)
            
    return deleted_count


# ─────────────────────────────────────────────────────────────────────────────
# TIMER-BASED AUTO-DELETE (Zero polling, zero Redis scans)
# One-shot worker per upload. Fires once after expiry. No cron needed.
# ─────────────────────────────────────────────────────────────────────────────
_expiry_timers = {}  # token -> Timer (so we can cancel if needed)

def schedule_expiry_delete(token, expiry_seconds, files_meta, pin_code=None):
    """Schedule a one-shot background delete after expiry_seconds. Zero API calls until then."""
    token_key = f'__tok__{token}'

    def _do_delete():
        logging.info(f"[AUTO-DELETE] Timer fired for token={token[:20]}")
        try:
            # 1. Delete files from Drive/Telegram
            for f_meta in files_meta:
                try:
                    smart_delete(f_meta)
                except Exception as e:
                    logging.warning(f"[AUTO-DELETE] File delete error: {e}")

            # 2. Remove from otp_storage
            try:
                entries = otp_storage.get(token_key, [])
                if isinstance(entries, list):
                    remaining = [e for e in entries if e.get('token') != token]
                    if remaining:
                        otp_storage[token_key] = remaining
                    else:
                        otp_storage.pop(token_key, None)
                else:
                    otp_storage.pop(token_key, None)
            except:
                pass

            # 3. Remove PIN alias
            if pin_code:
                try:
                    pin_storage.pop(pin_code, None)
                except:
                    pass

            # 4. Clean from index
            for key in list(otp_storage.keys()):
                if key.startswith('__idx__'):
                    try:
                        idx = otp_storage.get(key, [])
                        if token_key in idx:
                            idx = [t for t in idx if t != token_key]
                            if idx:
                                otp_storage[key] = idx
                            else:
                                otp_storage.pop(key, None)
                    except:
                        pass

            logging.info(f"[AUTO-DELETE] Done. token={token[:20]}")
        except Exception as e:
            logging.error(f"[AUTO-DELETE] Fatal error: {e}")
        finally:
            _expiry_timers.pop(token, None)

    # Cancel old timer if exists (re-upload same token edge case)
    old = _expiry_timers.pop(token, None)
    if old:
        old.cancel()

    t = threading.Timer(expiry_seconds, _do_delete)
    t.daemon = True
    t.name = f"expiry-{token[:12]}"
    t.start()
    _expiry_timers[token] = t
    logging.info(f"[AUTO-DELETE] Scheduled delete in {expiry_seconds}s for token={token[:20]}")


def process_upload_metadata(token, files, expiry_seconds, max_d, view_opt, qr_mode,
                          recipient_modes, should_send_email, download_url,
                          emails=None, tg_id=None,
                          block_screenshots=False, watermark=False,
                          otp_length=6, otp_type='numeric'):
    """
    Shared logic for processing upload metadata across standard and chunked routes.
    Handles PIN generation, Email OTPs, and Telegram dispatching.
    """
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
    if 'email' in recipient_modes and emails:
        email_list = [e.strip() for e in emails if is_email_valid(e.strip())]
        if email_list:
            for email in email_list:
                otp_plain = generate_otp(otp_length, otp_type)
                entry['recipients'][email] = {
                    'otp_hash': generate_password_hash(otp_plain),
                    'downloads': 0,
                    'done': False,
                    '_otp_plain': otp_plain
                }
            # 3. Store Master Entry (including PIN if generated) - DO THIS BEFORE SENDING EMAILS
            otp_storage[token_key] = [entry]
            
            # Send Emails
            if should_send_email:
                for email, rdata in entry['recipients'].items():
                    send_otp_email(email, rdata['_otp_plain'], expiry_seconds // 60)
            
            # Remove plain OTPs from entry
            for email in entry['recipients']:
                entry['recipients'][email].pop('_otp_plain', None)
            
            # Update Redis with the sanitized entry
            otp_storage[token_key] = [entry]

    # 4. Handle PIN Alias
    gen_pin = None
    if 'pin' in recipient_modes:
        gen_pin = generate_pin()
        entry['pin'] = gen_pin
        pin_storage[gen_pin] = {
            'token_key': token_key,
            'time': entry['time'],
            'expiry_seconds': entry['expiry_seconds']
        }
        logging.info(f"[PIN] Created alias {gen_pin} -> {token_key}")

    # Final persistent store if not already stored in email step
    if 'email' not in recipient_modes or not emails:
        otp_storage[token_key] = [entry]

    # 5. Handle Email Reverse Index
    if 'email' in recipient_modes and emails:
        for email in entry['recipients']:
            idx = otp_storage.get(f'__idx__{email}', [])
            if token_key not in idx:
                idx.append(token_key)
                otp_storage[f'__idx__{email}'] = idx

    # 6. Handle Telegram Dispatch
    if 'telegram' in recipient_modes and tg_id:
        tg_input = tg_id.strip().lower()
        if not tg_input.startswith('@') and not tg_input.isdigit():
            tg_input = f"@{tg_input}"
        chat_id = resolve_telegram_user(tg_input)
        if chat_id:
            send_telegram_msg(chat_id, f"📦 **You have a new shared file bundle!**\nAccess it here: {download_url}")
            # Start background file push for small files
            # Note: threading and other imports should be at top level, but keeping it here for minimal diff risk
            import threading
            threading.Thread(target=_bg_push_telegram, args=(chat_id, files, download_url)).start()

    # ── Schedule auto-delete worker (one-shot timer, zero polling) ──
    schedule_expiry_delete(token, expiry_seconds, files, pin_code=gen_pin)

    try:
        write_audit_log('upload', client_ip(), str(recipient_modes), filenames, expiry_seconds)
    except:
        pass

    return {'status': 'success', 'pin': gen_pin}

def _bg_push_telegram(chat_id, files_meta, fallback_url):
    """Background helper for process_upload_metadata to send small files to Telegram."""
    for fm in files_meta:
        if fm.get('size', 0) > 49 * 1024 * 1024:
            continue
        fd, temp_path = tempfile.mkstemp()
        os.close(fd)
        try:
            with open(temp_path, 'wb') as t:
                for chunk in smart_stream_decrypt(fm):
                    t.write(chunk)
            url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendDocument"
            with open(temp_path, 'rb') as t:
                requests.post(url, data={'chat_id': chat_id}, files={'document': (fm['file_name'], t, 'application/octet-stream')}, timeout=120)
        except: pass
        finally:
            if os.path.exists(temp_path): os.remove(temp_path)
