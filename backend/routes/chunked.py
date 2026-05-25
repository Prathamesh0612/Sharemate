import os
import time
import base64
import shutil
from flask import Blueprint, request, jsonify, current_app
from core import (
    smart_upload, process_upload_metadata, check_rate_limit, client_ip,
    check_daily_limit, record_upload_bytes, record_bandwidth
)

chunked_bp = Blueprint('chunked_bp', __name__)

CHUNKS_DIR = os.path.join(tempfile.gettempdir(), 'sharemate_chunks') if 'tempfile' in globals() else os.path.join('/tmp', 'sharemate_chunks')
import tempfile
CHUNKS_DIR = os.path.join(tempfile.gettempdir(), 'sharemate_chunks')

@chunked_bp.route('/upload/chunk', methods=['POST'])
def upload_chunk():
    if not check_rate_limit(client_ip()):
        return jsonify({'status': 'error', 'message': 'Rate limit exceeded'}), 429

    file_id = request.form.get('fileId')
    chunk_index = request.form.get('chunkIndex')
    chunk_file = request.files.get('chunk')

    if not file_id or chunk_index is None or not chunk_file:
        return jsonify({'status': 'error', 'message': 'Missing chunk data'}), 400

    upload_dir = os.path.join(CHUNKS_DIR, file_id)
    os.makedirs(upload_dir, exist_ok=True)

    chunk_path = os.path.join(upload_dir, f"chunk_{chunk_index}")
    chunk_file.save(chunk_path)

    return jsonify({'status': 'success', 'message': f'Chunk {chunk_index} received'})

@chunked_bp.route('/upload/finalize', methods=['POST'])
def finalize_upload():
    file_id = request.form.get('fileId')
    filename = request.form.get('fileName')
    total_chunks = int(request.form.get('totalChunks', 0))

    if not file_id or not filename or total_chunks == 0:
        return jsonify({'status': 'error', 'message': 'Invalid finalization request'}), 400

    upload_dir = os.path.join(CHUNKS_DIR, file_id)
    if not os.path.exists(upload_dir):
        return jsonify({'status': 'error', 'message': 'Upload directory not found'}), 404

    # Reassemble chunks
    final_path = os.path.join(CHUNKS_DIR, f"{file_id}_final.zip")
    try:
        with open(final_path, 'wb') as final_file:
            for i in range(total_chunks):
                chunk_path = os.path.join(upload_dir, f"chunk_{i}")
                if not os.path.exists(chunk_path):
                    return jsonify({'status': 'error', 'message': f'Missing chunk {i}'}), 400
                with open(chunk_path, 'rb') as chunk_file:
                    final_file.write(chunk_file.read())

        # Cleanup chunks
        shutil.rmtree(upload_dir)

        # Process metadata similar to standard upload
        ip = client_ip()
        days = int(request.form.get('expiry-days', 0) or 0)
        hours = int(request.form.get('expiry-hours', 0) or 0)
        minutes = int(request.form.get('expiry-minutes', 10) or 10)
        seconds = int(request.form.get('expiry-seconds', 0) or 0)
        expiry_seconds = days * 86400 + hours * 3600 + minutes * 60 + seconds
        max_d = int(request.form.get('max-downloads', 1) or 1)
        view_opt = request.form.get('download', 'download')
        qr_mode = request.form.get('qr-mode', 'normal')
        block_screenshots = request.form.get('block-screenshots', 'off') == 'on'
        watermark = request.form.get('watermark', 'off') == 'on'
        recipient_modes = request.form.getlist('recipient_mode[]') or [request.form.get('recipient_mode', 'qr')]
        should_send_email = request.form.get('send_email') == 'on' and 'email' in recipient_modes
        
        emails_input = request.form.getlist('email[]') or request.form.getlist('email')
        tg_input = request.form.get('telegram_id', '').strip().lower()

        # Upload final file to storage
        upload_result = smart_upload(final_path, filename)
        if not upload_result:
            return jsonify({'status': 'error', 'message': 'Storage upload failed'}), 500

        os.remove(final_path)

        # Registry metadata
        token_raw = f"{time.time()}|{qr_mode}|{base64.b64encode(os.urandom(4)).decode()}"
        token = base64.urlsafe_b64encode(token_raw.encode()).decode()
        
        base_url = current_app.config.get('BASE_URL') or request.host_url.rstrip('/')
        
        files_payload = [{
            'file_name': filename,
            'is_text': False,
            'downloads': 0,
            'is_bundle': True,
            **upload_result
        }]

        result_data = process_upload_metadata(
            token=token, files=files_payload, expiry_seconds=expiry_seconds,
            max_d=max_d, view_opt=view_opt, qr_mode=qr_mode,
            recipient_modes=recipient_modes, should_send_email=should_send_email,
            download_url=f"{base_url}/receive?token={token}&mode={qr_mode}",
            emails=emails_input, tg_id=tg_input,
            block_screenshots=block_screenshots, watermark=watermark,
            otp_length=int(request.form.get('otp-length', 6)),
            otp_type=request.form.get('otp-type', 'numeric')
        )

        record_upload_bytes(ip, upload_result.get('size', 0))
        record_bandwidth(ip, upload_result.get('size', 0), 'upload')

        return jsonify({
            "status": "success",
            "token": token,
            "pin": result_data.get('pin'),
            "download_url": f"{base_url}/receive?token={token}&mode={qr_mode}"
        })

    except Exception as e:
        if os.path.exists(final_path): os.remove(final_path)
        return jsonify({'status': 'error', 'message': str(e)}), 500
