# app.py — Thin application factory
# All business logic lives in core.py and routes/*.py
# ─────────────────────────────────────────────────────────────────────────────
from gevent import monkey
monkey.patch_all()

import os, threading, logging
from flask import Flask, session, request, abort, jsonify, send_from_directory, redirect
from dotenv import load_dotenv

# Load environment variables from common directory
env_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'common', '.env')
if os.path.exists(env_path):
    load_dotenv(env_path)

from core import (
    set_telegram_webhook, _cfg, cfg, client_ip, is_ip_blacklisted
)
from models import db
from routes.auth   import auth_bp
from routes.upload import upload_bp
from routes.chunked import chunked_bp
# from routes.admin  import admin_bp
from routes.api    import api_bp
from flask_cors import CORS

# ── Environment variables (set in Render / Vercel dashboard) ──────────────────
# BASE_URL   : Public URL of this app, e.g. https://sharemate.live
#              Used to register the Telegram webhook and for frontend redirects.
BASE_URL = os.environ.get('BASE_URL', 'http://localhost:5173').rstrip('/')

# Path to the compiled Vite frontend
FRONTEND_DIST = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'frontend', 'dist')


def create_app():
    app = Flask(__name__)

    # <--- 2. YAHAN CORS ADD KIYA HAI --->
    # Frontend URL ko allow kiya aur credentials (cookies/sessions) ko True kiya
    CORS(app, supports_credentials=True, origins=[
        "https://www.sharemate.live", 
        "https://sharemate.live", 
        "http://localhost:5173"
    ])
    app.secret_key = os.getenv('SECRET_KEY', 'dev-secret-key')
    app.config['BASE_URL'] = BASE_URL
    app.config['SESSION_COOKIE_SAMESITE'] = 'None'
    app.config['SESSION_COOKIE_SECURE'] = True
    app.config['SESSION_COOKIE_HTTPONLY'] = True
    
    # ── Environment Validation ──────────────────────────────────────────────
    required_vars = ['DATABASE_URL', 'UPSTASH_REDIS_REST_URL', 'FERNET_KEY']
    missing = [v for v in required_vars if not os.getenv(v)]
    if missing and not app.debug:
        import logging
        logging.error(f"❌ Missing critical environment variables: {', '.join(missing)}")
    
    app.config['DEBUG'] = os.getenv('FLASK_DEBUG', 'false').lower() == 'true'
    app.config['MAX_CONTENT_LENGTH'] = 2 * 1024 * 1024 * 1024

    # ── Database HA Setup ───────────────────────────────────────────────────
    primary_db = os.environ.get('DATABASE_URL')
    secondary_db = os.environ.get('DATABASE_URL_SECONDARY')
    
    # Priority: Primary -> Secondary
    db_uri = primary_db or secondary_db
    
    if not db_uri:
        import logging
        logging.critical("🚫 CRITICAL ERROR: No DATABASE_URL or DATABASE_URL_SECONDARY set.")
        raise ValueError("A Database URL must be provided.")
    
    # Normalize legacy postgres:// to postgresql:// (common for Render/Vercel)
    if db_uri.startswith("postgres://"):
        db_uri = db_uri.replace("postgres://", "postgresql://", 1)
    
    app.config['SQLALCHEMY_DATABASE_URI'] = db_uri
    app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False

    # ── DB Pool: start with common options ──────────────────────────────────
    # pool_size=1 and pool_recycle help Neon auto-suspend.
    # On Vercel (Serverless), pool_size=1 is crucial.
    app.config['SQLALCHEMY_ENGINE_OPTIONS'] = {
        'pool_size': 1,
        'max_overflow': 0,      # Disable overflow to keep connections minimal
        'pool_recycle': 120,    # Reduced from 300 to allow Neon to sleep faster
        'pool_pre_ping': True,
        'connect_args': {}      # Filled conditionally below
    }

    # ── DB Pre-flight: test if the configured DB is reachable ─────────────────
    # If Neon (Postgres) is down or quota-exceeded, fall back to SQLite automatically.
    # IMPORTANT: On Vercel, SQLite is read-only/temporary. On Render, it persists.
    if db_uri.startswith('postgresql'):
        # Postgres-specific timeout
        app.config['SQLALCHEMY_ENGINE_OPTIONS']['connect_args']['connect_timeout'] = 10
        
        def try_connect(uri):
            try:
                import psycopg2
                from urllib.parse import urlparse
                # Clean URI for testing
                clean_uri = uri.replace('postgresql+psycopg2://', 'postgresql://')
                u = urlparse(clean_uri)
                conn = psycopg2.connect(
                    host=u.hostname, port=u.port or 5432,
                    dbname=u.path.lstrip('/'), user=u.username,
                    password=u.password, connect_timeout=5
                )
                conn.close()
                return True
            except Exception as e:
                logging.warning(f"⚠️ DB Connection Failed for {uri.split('@')[-1]}: {e}")
                return False

        if not try_connect(db_uri):
             if primary_db and secondary_db and db_uri == primary_db:
                 logging.warning("🚨 Primary DB failed. Retrying with Secondary...")
                 if try_connect(secondary_db):
                     app.config['SQLALCHEMY_DATABASE_URI'] = secondary_db
                 else:
                     logging.critical("🚫 ALL DATABASES (Primary & Secondary) are unreachable.")
                     raise RuntimeError("No working database found.")
             else:
                 logging.critical("🚫 Database is unreachable.")
                 raise RuntimeError("Database connection failed.")

    db.init_app(app)

    with app.app_context():
        # Only create tables in debug/dev mode. In production, tables must exist.
        if app.debug:
            db.create_all()
        
        from core import load_config, load_daily_from_disk
        load_config(app)
        load_daily_from_disk(app)


    # Register blueprints
    app.register_blueprint(auth_bp)
    app.register_blueprint(upload_bp)
    app.register_blueprint(chunked_bp)
    # app.register_blueprint(admin_bp)
    app.register_blueprint(api_bp)

    # ── Non-API redirects to custom domain ──────────────────────────────────
    @app.route('/', defaults={'path': ''})
    @app.route('/<path:path>')
    def serve_react(path):
        # Allow /api/ routes to miss and return 404, but redirect everything else to the custom domain
        if path.startswith('api/'):
            abort(404)

        # Do not redirect if running on localhost or 127.0.0.1
        if 'localhost' in request.host or '127.0.0.1' in request.host:
             return f"Local access to /{path} (Redirection disabled)", 404

        return redirect(app.config['BASE_URL'] + '/' + path)


    # ── Global middleware ──────────────────────────────────────────────────
    @app.before_request
    def block_blacklisted_ips():
        # FAST PATH: Skip for ping/health checks to prevent DB/Redis 
        if request.path == '/api/ping':
            return
            
        if is_ip_blacklisted(client_ip()):
            abort(403)

    @app.route('/api/ping', methods=['GET'])
    def ping():
        """Ultra-fast endpoint to keep Render awake without hitting databases."""
        return "pong", 200

    @app.after_request
    def add_header(response):
        """Prevent browser from caching sensitive pages."""
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        response.headers["Pragma"]  = "no-cache"
        response.headers["Expires"] = "0"
        return response

    # NOTE: Admin & Language contexts disabled for lean Vercel deploy (next patch will re-enable)
    """
    @app.context_processor
    def inject_globals():
        return {
            'global_announcement': cfg('global_announcement') or '',
            'site_config': dict(_cfg),
        }

    @app.context_processor
    def inject_language():
        import json as _json
        current_lang = session.get('lang', 'en')
        try:
            json_path = os.path.join(app.root_path, 'static', 'js', 'lang.json')
            with open(json_path, 'r', encoding='utf-8') as f:
                all_languages = _json.load(f)
            return dict(t=all_languages.get(current_lang, {}), lang=current_lang)
        except:
            return dict(t={}, lang='en')
    """

    # ── Telegram: Webhook ONLY (Prod) ──────────────
    if not app.debug or os.environ.get("WERKZEUG_RUN_MAIN") == "true":
        from core import TELEGRAM_BOT_TOKEN
        if TELEGRAM_BOT_TOKEN:
            if BASE_URL:
                ok = set_telegram_webhook(BASE_URL)
                import logging
                logging.info(f"✅ Telegram webhook registered: {BASE_URL}/api/telegram-webhook" if ok
                             else "⚠️  Telegram webhook registration failed.")
            else:
                import logging
                logging.error("🚫 BASE_URL is NOT set. Telegram webhook cannot be registered. Polling has been permanently removed.")

    # ── CORS headers for Vite dev server (localhost:5173) ─────────────────────
    @app.after_request
    def add_cors(response):
        origin = request.headers.get('Origin', '')
        if origin:
            response.headers['Access-Control-Allow-Origin'] = origin
            response.headers['Access-Control-Allow-Credentials'] = 'true'
            response.headers['Access-Control-Allow-Headers'] = 'Content-Type, X-Requested-With, Authorization'
            response.headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS'
        return response

    @app.route('/options-check', methods=['OPTIONS'])
    def options_check():
        return '', 204

    return app


app = create_app()

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, threaded=True)
