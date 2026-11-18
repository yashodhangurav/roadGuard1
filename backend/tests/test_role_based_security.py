import uuid
import pytest
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_01_citizen_cannot_verify_or_close_report():
    rep_id = f"test-sec-{uuid.uuid4().hex[:6]}"

    # Citizen tries to mark report as "Admin verified" with a citizen token
    resp = client.post(
        f"/api/reports/{rep_id}/progress-stage",
        json={
            "stage": "Admin verified",
            "actor_name": "Marcus Vance",
            "actor_role": "Citizen"
        },
        headers={"Authorization": "Bearer token_citizen_9041"}
    )
    assert resp.status_code == 403
    assert "Citizen role cannot verify" in resp.json()["detail"]

def test_02_citizen_cannot_close_report():
    rep_id = f"test-sec-{uuid.uuid4().hex[:6]}"

    # Citizen tries to mark report as "Closed" with a citizen token
    resp = client.post(
        f"/api/reports/{rep_id}/progress-stage",
        json={
            "stage": "Closed",
            "actor_name": "Marcus Vance",
            "actor_role": "Citizen"
        },
        headers={"Authorization": "Bearer token_citizen_9041"}
    )
    assert resp.status_code == 403
    assert "Citizen role cannot verify" in resp.json()["detail"]

def test_03_require_admin_guard_enforcement():
    from app.core.auth import require_admin, AuthenticatedUser
    from fastapi import HTTPException

    citizen_user = AuthenticatedUser(user_id="CIT-9041", role="citizen", name="Marcus")
    with pytest.raises(HTTPException) as exc_info:
        require_admin(citizen_user)
    assert exc_info.value.status_code == 403

    admin_user = AuthenticatedUser(user_id="ADM-001", role="admin", name="Chief Engineer")
    valid = require_admin(admin_user)
    assert valid.role == "admin"
