# models.py — SQLAlchemy models for PostgreSQL state persistence on Render
from flask_sqlalchemy import SQLAlchemy
from datetime import datetime, timezone

db = SQLAlchemy()

class ConfigEntry(db.Model):
    __tablename__ = 'configs'
    key = db.Column(db.String(100), primary_key=True)
    value_json = db.Column(db.Text, nullable=False)

class AuditLog(db.Model):
    __tablename__ = 'audit_log'
    id = db.Column(db.Integer, primary_key=True)
    event = db.Column(db.String(50))
    time = db.Column(db.DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    ip = db.Column(db.String(50))
    country = db.Column(db.String(100))
    city = db.Column(db.String(100))
    mode = db.Column(db.String(50))
    files = db.Column(db.Text)  # JSON list of filename strings
    expiry_seconds = db.Column(db.Integer)

class IPBlacklist(db.Model):
    __tablename__ = 'ip_blacklist'
    ip = db.Column(db.String(50), primary_key=True)
    blocked_until = db.Column(db.Float, nullable=True)  # Unix timestamp for temporary blocks; Null for permanent

class TelegramUser(db.Model):
    __tablename__ = 'telegram_users'
    chat_id = db.Column(db.String(50), primary_key=True)
    username = db.Column(db.String(100), nullable=True)
    password_hash = db.Column(db.String(255), nullable=True)
    attempts = db.Column(db.Integer, default=0)
    blocked_until = db.Column(db.Float, default=0)

class DailyBandwidth(db.Model):
    __tablename__ = 'daily_bandwidth'
    id = db.Column(db.Integer, primary_key=True)
    date_str = db.Column(db.String(20), index=True) # YYYY-MM-DD
    ip = db.Column(db.String(50), index=True)
    upload_bytes = db.Column(db.BigInteger, default=0)
    download_bytes = db.Column(db.BigInteger, default=0)

    __table_args__ = (
        db.UniqueConstraint('date_str', 'ip', name='uix_date_ip'),
    )
