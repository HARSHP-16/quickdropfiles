import hashlib
import hmac
import mimetypes
import re
from datetime import datetime, timezone
from pathlib import Path
from shutil import copyfileobj
from tempfile import TemporaryFile
from zipfile import ZipFile
from flask import Blueprint, Response, current_app, jsonify, request, send_file
from werkzeug.utils import secure_filename
from backend.extensions import db, limiter
from backend.models import Share, StoredFile
from backend.services.share_service import ShareUnavailable, create_share, get_active_share, remove_share

api = Blueprint("api", __name__, url_prefix="/api")
TOKEN_PATTERN = re.compile(r"^[A-Z2-9]{12}$")
CODE_PATTERN = re.compile(r"^[A-Z2-9]{4}-?[A-Z2-9]{4}-?[A-Z2-9]{4}$")


def _json(payload, status=200, no_store=True):
    response = jsonify(payload)
    response.status_code = status
    if no_store:
        response.headers["Cache-Control"] = "no-store"
        response.headers["Pragma"] = "no-cache"
    return response


def _valid_token(token):
    return bool(TOKEN_PATTERN.fullmatch((token or "").upper()))


def _share_data(share, include_text=True):
    frontend_url = current_app.config.get("PUBLIC_FRONTEND_URL", "").rstrip("/")
    share_url = f"{frontend_url}/s/{share.token}" if frontend_url else f"/s/{share.token}"
    return {
        "token": share.token, "code": share.code, "url": share_url,
        "share_type": share.share_type, "created_at": share.created_at.replace(tzinfo=timezone.utc).isoformat(),
        "expires_at": share.expires_at.replace(tzinfo=timezone.utc).isoformat(), "download_count": share.download_count,
        "delete_after_download": share.delete_after_download,
        "text_content": share.text_content if include_text and share.share_type == "text" else None,
        "files": [{"id": f.id, "name": f.original_filename, "size": f.file_size, "content_type": f.content_type,
                   "download_url": f"/api/download/{share.token}/{f.id}"} for f in share.files],
    }


@api.post("/upload")
@limiter.limit("10 per hour")
def upload():
    files = request.files.getlist("files")
    if not files or not any(f.filename for f in files):
        return jsonify(error="Choose at least one file."), 400
    if len(files) > current_app.config["MAX_FILES_PER_SHARE"]:
        return jsonify(error=f"Maximum {current_app.config['MAX_FILES_PER_SHARE']} files per share."), 400
    if request.content_length and request.content_length > current_app.config["MAX_FILE_SIZE_MB"] * 1024 * 1024 * len(files):
        return jsonify(error="The upload is too large."), 413
    expires_in = request.form.get("expires_in", current_app.config["DEFAULT_EXPIRATION_SECONDS"])
    delete_after = request.form.get("delete_after_download", "false").lower() == "true"
    try:
        share, delete_secret = create_share("file", expires_in, delete_after)
    except ValueError:
        return _json({"error": "Invalid expires_in value."}, 400)
    storage = current_app.extensions["storage"]
    try:
        for incoming in files:
            display_name = secure_filename(incoming.filename) or "download"
            incoming.stream.seek(0, 2)
            size = incoming.stream.tell()
            incoming.stream.seek(0)
            if size > current_app.config["MAX_FILE_SIZE_MB"] * 1024 * 1024:
                raise ValueError(f"{display_name} exceeds the {current_app.config['MAX_FILE_SIZE_MB']} MB limit.")
            blob_name = storage.save(incoming)
            content_type = mimetypes.guess_type(display_name)[0] or "application/octet-stream"
            db.session.add(StoredFile(share_id=share.id, original_filename=display_name, blob_name=blob_name,
                                      content_type=content_type, file_size=size))
        db.session.commit()
    except Exception as exc:
        db.session.rollback()
        current_app.logger.exception("Upload failed")
        return _json(
            {"error": "One or more files violate upload limits." if isinstance(exc, ValueError)
             else "Something went wrong while creating the share."},
            400 if isinstance(exc, ValueError) else 500
        )
    payload = _share_data(share, include_text=False)
    payload.update(success=True, delete_secret=delete_secret)
    return _json(payload, 201)


@api.post("/text")
@limiter.limit("20 per hour")
def text_share():
    data = request.get_json(silent=True) or {}
    content = data.get("content", "")
    if not isinstance(content, str) or not content.strip():
        return jsonify(error="Paste some text to share."), 400
    if len(content.encode("utf-8")) > current_app.config["MAX_TEXT_SIZE_MB"] * 1024 * 1024:
        return jsonify(error=f"Text exceeds the {current_app.config['MAX_TEXT_SIZE_MB']} MB limit."), 413
    try:
        share, delete_secret = create_share("text", data.get("expires_in", current_app.config["DEFAULT_EXPIRATION_SECONDS"]),
                                            bool(data.get("delete_after_download")), content)
    except ValueError:
        return _json({"error": "Invalid expires_in value."}, 400)
    db.session.commit()
    payload = _share_data(share)
    payload.update(success=True, delete_secret=delete_secret)
    return _json(payload, 201)


@api.get("/share/<token>")
@limiter.limit("60 per hour")
def get_share(token):
    if not _valid_token(token):
        return _json({"error": "Invalid share token."}, 404)
    try:
        share = get_active_share(token)
        return _json(_share_data(share, include_text=not share.delete_after_download))
    except ShareUnavailable as exc:
        is_expired = "expired" in str(exc).lower()
        return _json({"error": "This share has expired." if is_expired else "This share is no longer available.",
                      "expired": is_expired}, 410)


@api.get("/qr/<token>")
@limiter.limit("60 per hour")
def qr(token):
    if not _valid_token(token):
        return _json({"error": "Invalid share token."}, 404)
    try:
        get_active_share(token)
    except ShareUnavailable as exc:
        is_expired = "expired" in str(exc).lower()
        return _json({"error": "This share has expired." if is_expired else "This share is no longer available."}, 410)
    import qrcode
    import qrcode.image.svg
    frontend_url = current_app.config.get("PUBLIC_FRONTEND_URL", "").rstrip("/")
    base_url = frontend_url if frontend_url else request.url_root.rstrip("/")
    image = qrcode.make(f"{base_url}/s/{token.upper()}", image_factory=qrcode.image.svg.SvgPathImage)
    output = __import__('io').BytesIO()
    image.save(output)
    response = Response(output.getvalue(), mimetype="image/svg+xml")
    response.headers["Cache-Control"] = "no-store"
    return response


@api.get("/lookup/<code>")
@limiter.limit("30 per hour")
def lookup(code):
    if not CODE_PATTERN.fullmatch((code or "").upper()):
        return _json({"error": "Invalid or expired share code."}, 404)
    normalized = code.replace("-", "").upper()
    try:
        share = get_active_share(normalized)
        frontend_url = current_app.config.get("PUBLIC_FRONTEND_URL", "").rstrip("/")
        share_url = f"{frontend_url}/s/{share.token}" if frontend_url else f"/s/{share.token}"
        return _json({"token": share.token, "url": share_url})
    except ShareUnavailable:
        return _json({"error": "Invalid or expired share code."}, 404)


def _claim_once(share):
    # The conditional write arbitrates concurrent requests before any bytes are served.
    changed = Share.query.filter(
        Share.id == share.id, Share.status == "active",
        Share.expires_at > datetime.now(timezone.utc),
    ).update({
        Share.status: "deleted", Share.text_content: None,
        Share.download_count: Share.download_count + 1,
    }, synchronize_session=False)
    if not changed:
        db.session.rollback()
        return False
    db.session.commit()
    return True


def _bundle(files, storage):
    archive = TemporaryFile()
    names = set()
    try:
        with ZipFile(archive, "w") as zip_file:
            for file in files:
                name = file.original_filename
                path = Path(name)
                number = 2
                while name.casefold() in names:
                    name = f"{path.stem} ({number}){path.suffix}"
                    number += 1
                names.add(name.casefold())
                with storage.open(file.blob_name) as source, zip_file.open(name, "w") as member:
                    copyfileobj(source, member)
        archive.seek(0)
        return archive
    except Exception:
        archive.close()
        raise


@api.post("/download/<token>/all")
@api.route("/download/<token>/<int:file_id>", methods=["GET", "POST"])
@limiter.limit("60 per hour")
def download(token, file_id=None):
    if not _valid_token(token):
        return _json({"error": "Invalid share token."}, 404)
    try:
        share = get_active_share(token)
    except ShareUnavailable as exc:
        return _json({"error": str(exc)}, 410)
    if share.delete_after_download and request.method != "POST":
        return _json({"error": "Use POST for one-time downloads."}, 405)
    if share.share_type != "file":
        return _json({"error": "File not found."}, 404)
    files = share.files
    storage = current_app.extensions["storage"]
    if file_id is not None and share.delete_after_download and len(files) > 1:
        return _json({"error": "Download all files together for this one-time share."}, 409)
    handle = None
    try:
        if file_id is None:
            handle = _bundle(files, storage)
            name, mime = "QuickDrop.zip", "application/zip"
        else:
            file = next((f for f in files if f.id == file_id), None)
            if file is None:
                return _json({"error": "File not found."}, 404)
            handle = storage.open(file.blob_name)
            name, mime = file.original_filename, file.content_type
        response = send_file(handle, mimetype=mime, as_attachment=True, download_name=name)
        response.headers["Cache-Control"] = "no-store"
        if share.delete_after_download:
            if not _claim_once(share):
                handle.close()
                return _json({"error": "This share is no longer available."}, 410)
            remove_share(share, storage)
        elif request.method != "HEAD":
            share.download_count += 1
            db.session.commit()
        return response
    except Exception:
        if handle is not None:
            handle.close()
        current_app.logger.exception("Download failed")
        return _json({"error": "The file could not be downloaded."}, 500)


@api.post("/consume/<token>")
@limiter.limit("60 per hour")
def consume_text(token):
    if not _valid_token(token):
        return _json({"error": "Invalid share token."}, 404)
    try:
        share = get_active_share(token)
    except ShareUnavailable as exc:
        return _json({"error": str(exc)}, 410)
    if share.share_type != "text":
        return _json({"error": "This endpoint only handles text shares."}, 400)
    if share.delete_after_download:
        content = share.text_content
        if not _claim_once(share):
            return _json({"error": "This share is no longer available."}, 410)
        return _json({"success": True, "text_content": content})
    share.download_count += 1
    db.session.commit()
    return _json({"success": True})


@api.delete("/share/<token>")
@limiter.limit("20 per hour")
def delete_share(token):
    if not _valid_token(token):
        return _json({"error": "Invalid share token."}, 404)
    supplied = request.headers.get("X-Delete-Secret", "")
    try:
        share = get_active_share(token)
    except ShareUnavailable as exc:
        is_expired = "expired" in str(exc).lower()
        return _json({"error": "This share has expired." if is_expired else "This share is no longer available."}, 410)
    digest = hashlib.sha256(supplied.encode()).hexdigest() if supplied else ""
    if not supplied or not hmac.compare_digest(digest, share.delete_secret_hash):
        return _json({"error": "Not authorized to delete this share."}, 403)
    remove_share(share, current_app.extensions["storage"])
    return _json({"success": True})
