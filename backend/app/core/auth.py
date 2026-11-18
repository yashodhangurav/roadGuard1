from typing import Optional
from fastapi import Header, HTTPException, status, Depends
from pydantic import BaseModel

class AuthenticatedUser(BaseModel):
    user_id: str
    role: str = "citizen"  # "citizen", "maintainer", "admin"
    name: str = "Authenticated User"
    email: Optional[str] = None

def get_current_user(
    authorization: Optional[str] = Header(None, description="Bearer token or API authentication token"),
    x_user_id: Optional[str] = Header(None, description="Explicit user ID header"),
    x_auth_token: Optional[str] = Header(None, description="Alternate auth token header"),
) -> AuthenticatedUser:
    """
    Extracts and authenticates user identity from Authorization header or custom auth headers.
    Supports citizen tokens, maintainer session tokens (token_mnt_...), and admin tokens.
    """
    raw_token = None
    if authorization:
        if authorization.startswith("Bearer "):
            raw_token = authorization[7:].strip()
        else:
            raw_token = authorization.strip()
    elif x_auth_token:
        raw_token = x_auth_token.strip()
    elif x_user_id:
        raw_token = x_user_id.strip()

    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please provide a valid Authorization Bearer token or X-User-ID header.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Resolve role and user_id based on token semantics
    if raw_token.startswith("token_mnt_"):
        parts = raw_token.split("_")
        user_id = parts[2] if len(parts) >= 3 else raw_token
        return AuthenticatedUser(user_id=user_id, role="maintainer", name=f"Maintainer {user_id}")
    elif raw_token.startswith("token_admin_") or raw_token.lower() == "admin":
        parts = raw_token.split("_")
        user_id = parts[2] if len(parts) >= 3 else "ADMIN-01"
        return AuthenticatedUser(user_id=user_id, role="admin", name="Chief Engineer Sarah Lin")
    elif raw_token.startswith("token_citizen_"):
        parts = raw_token.split("_")
        user_id = parts[2] if len(parts) >= 3 else "CIT-2026-9041"
        return AuthenticatedUser(user_id=user_id, role="citizen", name=f"Citizen {user_id}")
    elif raw_token.startswith("CIT-"):
        return AuthenticatedUser(user_id=raw_token, role="citizen", name=f"Citizen {raw_token}")
    elif raw_token.startswith("MNT-"):
        return AuthenticatedUser(user_id=raw_token, role="maintainer", name=f"Maintainer {raw_token}")
    else:
        # Standard token or user id
        user_id = x_user_id if x_user_id else raw_token
        return AuthenticatedUser(user_id=user_id, role="citizen", name=f"User {user_id}")

def require_admin(current_user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
    """Enforces that the current authenticated user has an administrative role."""
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrative privileges required to access this resource or perform this action."
        )
    return current_user

def get_optional_user(
    authorization: Optional[str] = Header(None),
    x_user_id: Optional[str] = Header(None),
    x_auth_token: Optional[str] = Header(None),
) -> Optional[AuthenticatedUser]:
    """Optional authentication: returns AuthenticatedUser if credentials present, else None."""
    try:
        return get_current_user(authorization, x_user_id, x_auth_token)
    except HTTPException:
        return None
