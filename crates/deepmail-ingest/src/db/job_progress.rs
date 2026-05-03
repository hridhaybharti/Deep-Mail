//! CRUD for the `job_progress` table.
//!
//! On upload we pre-create one row per pipeline stage with status
//! `'pending'` so the UI can render the full pipeline immediately.
//! Each downstream worker updates its own row as it processes.

use sqlx::PgPool;
use uuid::Uuid;

use crate::{config::PIPELINE_STAGES, error::AppError};

/// Insert one `job_progress` row per pipeline stage in a single statement.
///
/// `UNNEST` over a `TEXT[]` of stage names keeps the query a single
/// prepared statement with parallel parameter arrays.
pub async fn create_pipeline_stages(
    pool: &PgPool,
    email_id: Uuid,
    tenant_id: Uuid,
) -> Result<(), AppError> {
    let stages: Vec<String> = PIPELINE_STAGES.iter().map(|s| s.to_string()).collect();

    sqlx::query!(
        r#"
        INSERT INTO job_progress (email_id, tenant_id, stage)
        SELECT $1, $2, stage
        FROM UNNEST($3::TEXT[]) AS t(stage)
        "#,
        email_id,
        tenant_id,
        &stages,
    )
    .execute(pool)
    .await
    .map_err(|e| AppError::Internal(format!("create_pipeline_stages: {e}")))?;

    Ok(())
}
