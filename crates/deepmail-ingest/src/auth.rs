//! JWT authentication for the upload endpoint.
//!
//! Tokens are signed with RS256. The public key is loaded once at startup
//! from `JWT_PUBLIC_KEY_PEM` and stored in `AppState` as a [`DecodingKey`].
//!
//! Every request to a protected route must carry:
//!
//!     Authorization: Bearer <jwt>
//!
//! The token's `sub` claim is the user UUID, `tenant_id` is the tenant UUID,
//! and `exp` is the Unix expiry timestamp. Expiration is enforced by
//! jsonwebtoken's default validator.

use axum::http::HeaderMap;
use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use uuid::Uuid;

use crate::error::AppError;

/// Minimal JWT claims required to authorize an upload.
#[derive(Debug, Clone, Deserialize)]
pub struct Claims {
    /// User UUID (JWT `sub`).
    pub sub: Uuid,
    /// Tenant UUID (custom claim).
    pub tenant_id: Uuid,
    /// Expiry in seconds since the Unix epoch.
    pub exp: i64,
}

impl Claims {
    /// Convenience accessor that mirrors the spec wording.
    pub fn user_id(&self) -> Uuid {
        self.sub
    }
}

/// Build a `DecodingKey` from a PEM-encoded RSA public key string.
///
/// Called once at startup; the resulting key is cheap to clone via
/// `Arc<DecodingKey>` (or by storing it inside `AppState`).
pub fn build_decoding_key(pem: &str) -> Result<DecodingKey, AppError> {
    DecodingKey::from_rsa_pem(pem.as_bytes())
        .map_err(|e| AppError::Internal(format!("invalid JWT public key PEM: {e}")))
}

/// Validation profile used for every incoming token.
fn validation() -> Validation {
    let mut v = Validation::new(Algorithm::RS256);
    // We don't issue tokens with an audience claim today.
    v.validate_aud = false;
    // Default: required_spec_claims = {"exp"} — enforce expiry.
    v.required_spec_claims = ["exp"].into_iter().map(String::from).collect();
    v
}

/// Extract and verify JWT claims from a request's `Authorization` header.
///
/// Returns:
/// - `Ok(Claims)` when the header is present, well-formed, signature valid,
///   and the token is unexpired.
/// - `Err(AppError::Unauthorized)` for any failure mode — missing header,
///   wrong scheme, malformed token, bad signature, expired token, or the
///   `sub` / `tenant_id` claims missing.
pub fn extract_claims(
    headers: &HeaderMap,
    public_key: &DecodingKey,
) -> Result<Claims, AppError> {
    let raw = headers
        .get(axum::http::header::AUTHORIZATION)
        .ok_or(AppError::Unauthorized)?
        .to_str()
        .map_err(|_| AppError::Unauthorized)?;

    let token = raw
        .strip_prefix("Bearer ")
        .or_else(|| raw.strip_prefix("bearer "))
        .ok_or(AppError::Unauthorized)?
        .trim();

    if token.is_empty() {
        return Err(AppError::Unauthorized);
    }

    let token_data = decode::<Claims>(token, public_key, &validation())
        .map_err(|e| {
            tracing::debug!(error = %e, "JWT decode failed");
            AppError::Unauthorized
        })?;

    Ok(token_data.claims)
}
