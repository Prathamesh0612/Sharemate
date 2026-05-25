# routes/auth.py — Admin login / logout blueprint
from flask import Blueprint, render_template, request, redirect, url_for, session
import os

auth_bp = Blueprint('auth_bp', __name__)

@auth_bp.route('/admin', methods=['GET', 'POST'])
def admin_login():
    if session.get('admin_logged_in'):
        return redirect(url_for('admin_bp.admin_dashboard'))
    error = None
    if request.method == 'POST':
        pw = request.form.get('password', '')
        expected_pw = os.getenv('ADMIN_PASSWORD', 'admin123')
        if pw == expected_pw:
            session['admin_logged_in'] = True
            session.permanent = True
            return redirect(url_for('admin_bp.admin_dashboard'))
        error = 'Wrong password. Check your .env ADMIN_PASSWORD value.'
    return render_template('admin.html', page='login', error=error)

@auth_bp.route('/admin/logout')
def admin_logout():
    session.pop('admin_logged_in', None)
    return redirect(url_for('auth_bp.admin_login'))
