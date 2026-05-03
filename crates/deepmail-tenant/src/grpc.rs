//! Tonic gRPC service implementation for deepmail-tenant.
//!
//! Wraps [`TenantServiceHandler`] so the generated `TenantService` trait
//! from deepmail-common's tenant.proto is fulfilled.

use tonic::{Request, Response, Status};

use deepmail_common::proto::tenant::{
    tenant_service_server::TenantService, ValidateMemberRequest, ValidateMemberResponse,
};

use crate::service::TenantServiceHandler;

/// Tonic service that delegates to [`TenantServiceHandler`].
pub struct TenantGrpcServer {
    pub handler: TenantServiceHandler,
}

#[tonic::async_trait]
impl TenantService for TenantGrpcServer {
    async fn validate_member(
        &self,
        request: Request<ValidateMemberRequest>,
    ) -> Result<Response<ValidateMemberResponse>, Status> {
        let req = request.into_inner();

        // Both tenant_id and user_id arrive as UUID strings from the client.
        // validate_member() will reject malformed UUIDs via the handler's
        // internal Uuid::parse_str checks.

        // Check tenant is active.
        let tenant_active = match self.handler.get_tenant(&req.tenant_id).await {
            Ok(t) => t.status == "active",
            Err(_) => false,
        };

        if !tenant_active {
            return Ok(Response::new(ValidateMemberResponse {
                valid: false,
                error_message: "tenant not found or not active".into(),
            }));
        }

        // Check user is a current member (role is Some).
        let is_member = match self
            .handler
            .get_member_role(&req.tenant_id, &req.user_id)
            .await
        {
            Ok(Some(_)) => true,
            Ok(None) | Err(_) => false,
        };

        Ok(Response::new(ValidateMemberResponse {
            valid: is_member,
            error_message: if is_member {
                String::new()
            } else {
                "user is not a member of this tenant".into()
            },
        }))
    }
}
