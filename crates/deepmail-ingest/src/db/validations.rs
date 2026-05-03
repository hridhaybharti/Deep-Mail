//! CRUD for the `file_validations` table.
//!
//! Each upload contributes one row per validation step that ran. Steps
//! are inserted in a single multi-row VALUES expression so a partial
//! failure mid-batch leaves nothing behind.

use sqlx::PgPool;
use uuid::Uuid;

use crate::{error::AppError, validation::ValidationStep};

/// Bulk-insert every step from a [`ValidationStep`] slice for one email.
///
/// Builds a single `INSERT ... VALUES (..), (..), ..` statement with
/// parallel parameter arrays — `UNNEST` keeps the query parameterised
/// without dynamically constructing SQL.
pub async fn insert_validation_steps(
    pool: &PgPool,
    email_id: Uuid,
    steps: &[ValidationStep],
) -> Result<(), AppError> {
    if steps.is_empty() {
        return Ok(());
    }

    let step_names: Vec<String> = steps.iter().map(|s| s.step.to_string()).collect();
    let passed: Vec<bool> = steps.iter().map(|s| s.passed).collect();
    let details: Vec<Option<String>> = steps.iter().map(|s| s.detail.clone()).collect();

    sqlx::query!(
        r#"
        INSERT INTO file_validations (email_id, step, passed, detail)
        SELECT $1, step, passed, detail
        FROM UNNEST($2::TEXT[], $3::BOOL[], $4::TEXT[])
          AS t(step, passed, detail)
        "#,
        email_id,
        &step_names,
        &passed,
        &details as &[Option<String>],
    )
    .execute(pool)
    .await
    .map_err(|e| AppError::Internal(format!("insert_validation_steps: {e}")))?;

    Ok(())
}
