//! S3 helpers: fetch quarantined email, upload attachment blobs.

use aws_config::Region;
use aws_credential_types::Credentials;
use aws_sdk_s3::{
    config::{Builder as S3ConfigBuilder, SharedCredentialsProvider},
    primitives::ByteStream,
    Client as S3Client,
};

use crate::{config::Config, error::ParserError};

/// Create S3 client from config.
pub async fn create_s3_client(config: &Config) -> S3Client {
    let creds = Credentials::new(
        &config.s3_access_key_id,
        &config.s3_secret_access_key,
        None,
        None,
        "deepmail-parser-static",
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

/// Fetch raw email bytes from S3.
pub async fn fetch_email_bytes(
    client: &S3Client,
    bucket: &str,
    key: &str,
) -> Result<Vec<u8>, ParserError> {
    let resp = client
        .get_object()
        .bucket(bucket)
        .key(key)
        .send()
        .await
        .map_err(|e| ParserError::S3Fetch(format!("{e}")))?;

    let data = resp
        .body
        .collect()
        .await
        .map_err(|e| ParserError::S3Fetch(format!("body collect: {e}")))?;

    Ok(data.into_bytes().to_vec())
}

/// Upload an attachment to S3 and return the S3 key.
///
/// Key format: attachments/{tenant_id}/{email_id}/{attachment_uuid}_{filename}
#[allow(clippy::too_many_arguments)]
pub async fn upload_attachment(
    client: &S3Client,
    bucket: &str,
    tenant_id: uuid::Uuid,
    email_id: uuid::Uuid,
    attachment_uuid: uuid::Uuid,
    filename: &str,
    content_type: &str,
    data: Vec<u8>,
) -> Result<String, ParserError> {
    // Sanitize filename for S3 key (replace spaces and slashes)
    let safe_filename = filename
        .replace(['/', '\\', ' '], "_")
        .replace("..", "_");

    let key = format!(
        "attachments/{tenant_id}/{email_id}/{attachment_uuid}_{safe_filename}"
    );

    client
        .put_object()
        .bucket(bucket)
        .key(&key)
        .body(ByteStream::from(data))
        .content_type(content_type)
        .server_side_encryption(aws_sdk_s3::types::ServerSideEncryption::Aes256)
        .metadata("email-id", email_id.to_string())
        .metadata("tenant-id", tenant_id.to_string())
        .send()
        .await
        .map_err(|e| ParserError::S3Upload(format!("{e}")))?;

    Ok(key)
}
