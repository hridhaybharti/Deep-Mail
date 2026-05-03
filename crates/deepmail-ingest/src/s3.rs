//! S3 / MinIO upload helpers.
//!
//! Quarantined files are stored under the key:
//!
//!     quarantine/{tenant_id}/{quarantine_name}
//!
//! with private ACL (default) and the original filename / tenant / uploader
//! UUIDs / SHA-256 attached as object metadata.

use std::collections::HashMap;

use aws_config::Region;
use aws_credential_types::Credentials;
use aws_sdk_s3::{
    config::{Builder as S3ConfigBuilder, SharedCredentialsProvider},
    primitives::ByteStream,
    Client as S3Client,
};

use crate::{config::Config, error::AppError};

/// Build an S3 client from `Config`. Works with both AWS S3 and MinIO
/// (path-style URLs).
pub async fn create_s3_client(config: &Config) -> S3Client {
    let creds = Credentials::new(
        &config.s3_access_key,
        &config.s3_secret_key,
        None,
        None,
        "deepmail-ingest-static",
    );

    let s3_config = S3ConfigBuilder::new()
        .region(Region::new(config.s3_region.clone()))
        .endpoint_url(&config.s3_endpoint)
        .credentials_provider(SharedCredentialsProvider::new(creds))
        .force_path_style(config.s3_force_path_style)
        .behavior_version_latest()
        .build();

    S3Client::from_conf(s3_config)
}

/// Upload `bytes` to `s3://{bucket}/{key}` with the supplied metadata.
///
/// Sets:
/// - `content_length` from the supplied bytes
/// - `content_type` to `application/octet-stream` (sniffed type lives in DB)
/// - object metadata for every entry in `metadata`
pub async fn upload_quarantine(
    client: &S3Client,
    bucket: &str,
    key: &str,
    bytes: Vec<u8>,
    metadata: HashMap<String, String>,
) -> Result<(), AppError> {
    let content_length = bytes.len() as i64;
    let body = ByteStream::from(bytes);

    let mut req = client
        .put_object()
        .bucket(bucket)
        .key(key)
        .body(body)
        .content_length(content_length)
        .content_type("application/octet-stream");

    for (k, v) in metadata.iter() {
        req = req.metadata(k, v);
    }

    req.send()
        .await
        .map_err(|e| AppError::Internal(format!("S3 put_object: {e}")))?;

    Ok(())
}

/// Build the canonical S3 key for a quarantined upload.
pub fn quarantine_key(tenant_id: uuid::Uuid, quarantine_name: &str) -> String {
    format!("quarantine/{tenant_id}/{quarantine_name}")
}
