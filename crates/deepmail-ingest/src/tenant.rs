//! Tenant membership validation with a 60-second Redis cache.
//!
//! On every upload we must confirm that the JWT's `tenant_id` is an active
//! tenant AND that the uploading user is a current member. A gRPC call to
//! deepmail-tenant answers both questions; results are cached in Redis so
//! a healthy tenant / user pair costs one round-trip per minute rather than
//! one per upload.

use redis::aio::ConnectionManager;
use tonic::transport::Channel;
use uuid::Uuid;

use deepmail_common::proto::tenant::{
    tenant_service_client::TenantServiceClient, ValidateMemberRequest,
};

use crate::error::AppError;

/// Thin client around the deepmail-tenant gRPC service with Redis caching.
pub struct TenantClient {
    grpc: TenantServiceClient<Channel>,
    /// ConnectionManager is internally reference-counted; no Arc wrapper needed.
    redis: ConnectionManager,
}

impl TenantClient {
    /// Connect to deepmail-tenant gRPC and Redis. Retried by the caller.
    pub async fn connect(grpc_addr: &str, redis_url: &str) -> Result<Self, anyhow::Error> {
        // Lazy connect: the TCP handshake happens on the first RPC call, not
        // here, so startup doesn't depend on deepmail-tenant being reachable.
        let channel = Channel::from_shared(grpc_addr.to_string())?
            .connect_lazy();
        let grpc = TenantServiceClient::new(channel);

        let client = redis::Client::open(redis_url)?;
        let redis = ConnectionManager::new(client).await?;

        Ok(Self { grpc, redis })
    }

    /// Returns `true` iff the tenant is active and the user is a member.
    ///
    /// Caches positive AND negative results for 60 seconds. Cache misses
    /// fall through to a synchronous gRPC call to deepmail-tenant.
    pub async fn validate_member(
        &self,
        tenant_id: Uuid,
        user_id: Uuid,
    ) -> Result<bool, AppError> {
        let key = format!("deepmail:tenant:member:{}:{}", tenant_id, user_id);
        // Clone is cheap — ConnectionManager is internally reference-counted.
        let mut conn = self.redis.clone();

        // Check cache first.
        let cached: Option<u8> = redis::cmd("GET")
            .arg(&key)
            .query_async(&mut conn)
            .await
            .unwrap_or(None);
        if let Some(v) = cached {
            return Ok(v == 1);
        }

        // Cache miss — call deepmail-tenant.
        let mut grpc = self.grpc.clone();
        let resp = grpc
            .validate_member(ValidateMemberRequest {
                tenant_id: tenant_id.to_string(),
                user_id: user_id.to_string(),
            })
            .await
            .map_err(|e| AppError::Internal(format!("tenant-grpc: {e}")))?
            .into_inner();

        // Cache result for 60 s (both valid and invalid — stale membership
        // is handled by the 60-second TTL).
        let _: Result<(), _> = redis::cmd("SETEX")
            .arg(&key)
            .arg(60u64)
            .arg(u8::from(resp.valid))
            .query_async(&mut conn)
            .await;

        Ok(resp.valid)
    }

    /// Expose a cloned Redis connection manager for the per-tenant rate limiter.
    pub fn redis(&self) -> ConnectionManager {
        self.redis.clone()
    }
}
