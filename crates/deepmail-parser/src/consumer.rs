//! NATS JetStream consumer for `deepmail.jobs.ingest`.
//!
//! Processes messages concurrently up to `config.concurrency`. Acks on
//! success, NAKs with delay on recoverable errors, acks (discards) on
//! permanent parse failures.
//!
//! The consumer loop honours a shutdown signal: when triggered we stop
//! pulling new messages and wait for outstanding tasks (semaphore) to drain
//! before returning.

use std::sync::Arc;

use async_nats::jetstream::{
    self,
    consumer::{
        pull::Config as ConsumerConfig,
        AckPolicy, DeliverPolicy,
    },
};
use futures::StreamExt;
use tokio::sync::Semaphore;
use uuid::Uuid;

use deepmail_common::{
    metrics::names as metric_names,
    nats::{ensure_stream, publish_dlq, publish_job, subjects, JobEnvelope},
};

/// Once a message has been delivered this many times, route it to the DLQ
/// instead of NAKing again. Mirrors the consumer's `max_deliver`.
const MAX_DELIVER: i64 = 5;
const DLQ_SHORT_NAME: &str = "parser";
const SERVICE_LABEL: &str = "parser";

use crate::{config::Config, error::ParserError, pipeline::run_pipeline};

/// Start the NATS consumer loop.
///
/// Runs until `shutdown` resolves OR the inner stream errors out. After
/// shutdown we wait for in-flight tasks (held by the semaphore) to release
/// before returning, so no message is acked half-processed.
pub async fn run_consumer(
    pool: Arc<sqlx::PgPool>,
    ingest_pool: Arc<sqlx::PgPool>,
    s3: Arc<aws_sdk_s3::Client>,
    js: Arc<jetstream::Context>,
    config: Arc<Config>,
    shutdown: impl std::future::Future<Output = ()> + Send + 'static,
) -> Result<(), ParserError> {
    let stream = ensure_stream(&js)
        .await
        .map_err(|e| ParserError::Nats(format!("ensure_stream: {e}")))?;

    let consumer = stream
        .get_or_create_consumer(
            "parser-consumer",
            ConsumerConfig {
                durable_name: Some("parser-consumer".to_string()),
                ack_policy: AckPolicy::Explicit,
                deliver_policy: DeliverPolicy::All,
                max_deliver: 5,
                ack_wait: std::time::Duration::from_secs(60),
                filter_subject: subjects::JOBS_INGEST.to_string(),
                ..Default::default()
            },
        )
        .await
        .map_err(|e| ParserError::Nats(format!("get/create consumer: {e}")))?;

    let semaphore = Arc::new(Semaphore::new(config.concurrency));

    tracing::info!(
        concurrency = config.concurrency,
        "parser consumer started"
    );

    // Box the shutdown future so we can `tokio::select!` on it across loop
    // iterations.
    let mut shutdown = Box::pin(shutdown);

    'outer: loop {
        let mut messages = consumer
            .messages()
            .await
            .map_err(|e| ParserError::Nats(format!("consumer messages: {e}")))?;

        loop {
            tokio::select! {
                biased;
                _ = &mut shutdown => {
                    tracing::info!("parser consumer received shutdown — draining");
                    break 'outer;
                }
                next = messages.next() => {
                    let Some(msg_result) = next else {
                        // Stream ended — re-subscribe.
                        break;
                    };
                    let msg = match msg_result {
                        Ok(m) => m,
                        Err(e) => {
                            tracing::error!(error = %e, "NATS message receive error");
                            continue;
                        }
                    };

                    let permit = Arc::clone(&semaphore)
                        .acquire_owned()
                        .await
                        .map_err(|e| ParserError::Internal(e.to_string()))?;

                    let pool = Arc::clone(&pool);
                    let ingest_pool = Arc::clone(&ingest_pool);
                    let s3 = Arc::clone(&s3);
                    let js = Arc::clone(&js);
                    let config = Arc::clone(&config);

                    tokio::spawn(async move {
                        let _permit = permit;
                        process_message(pool, ingest_pool, s3, js, config, msg).await;
                    });
                }
            }
        }
    }

    // Drain in-flight tasks before returning.
    tracing::info!(
        in_flight = config.concurrency - semaphore.available_permits(),
        "waiting for in-flight parse tasks to complete"
    );
    let _all_permits = semaphore
        .acquire_many_owned(config.concurrency as u32)
        .await
        .map_err(|e| ParserError::Internal(format!("drain semaphore: {e}")))?;
    tracing::info!("parser consumer drained");

    Ok(())
}

/// Process a single NATS message.
async fn process_message(
    pool: Arc<sqlx::PgPool>,
    ingest_pool: Arc<sqlx::PgPool>,
    s3: Arc<aws_sdk_s3::Client>,
    js: Arc<jetstream::Context>,
    config: Arc<Config>,
    msg: async_nats::jetstream::Message,
) {
    let started = std::time::Instant::now();

    // Decode the canonical JobEnvelope (with legacy fallback inside).
    let envelope = match JobEnvelope::from_bytes(&msg.payload) {
        Ok(e) => e,
        Err(e) => {
            tracing::error!(error = %e, "malformed NATS envelope — acking to discard");
            metrics::counter!(metric_names::PIPELINE_MESSAGES,
                "service" => SERVICE_LABEL, "outcome" => "malformed").increment(1);
            let _ = msg.ack().await;
            return;
        }
    };

    let email_id = envelope.email_id;
    let tenant_id = envelope.tenant_id;
    let trace_id = envelope.trace_id;

    let s3_bucket = envelope.s3_bucket.clone().unwrap_or_default();
    let s3_key = envelope.s3_key.clone().unwrap_or_default();

    if s3_bucket.is_empty() || s3_key.is_empty() {
        tracing::error!(
            email_id = %email_id,
            "missing s3_bucket or s3_key in envelope — discarding"
        );
        metrics::counter!(metric_names::PIPELINE_MESSAGES,
            "service" => SERVICE_LABEL, "outcome" => "bad_envelope").increment(1);
        let _ = msg.ack().await;
        return;
    }

    tracing::info!(
        trace_id = %trace_id,
        email_id = %email_id,
        tenant_id = %tenant_id,
        "processing parse job"
    );

    update_job_progress(&ingest_pool, email_id, "running", None).await;

    match run_pipeline(
        &pool,
        &s3,
        &config,
        email_id,
        tenant_id,
        &s3_bucket,
        &s3_key,
    )
    .await
    {
        Ok(output) => {
            // Forward the envelope onto deepmail.jobs.analysis with parser
            // outputs filled in.
            let mut next = envelope.forward();
            next.parsed_email_id = Some(output.parsed_email_id);
            next.attachment_ids = Some(output.attachment_ids.clone());
            next.hop_count = Some(output.hop_count);

            if let Err(e) = publish_job(&js, subjects::JOBS_ANALYSIS, &next).await {
                tracing::error!(
                    email_id = %email_id,
                    error = %e,
                    "failed to publish to analysis — NAKing for retry"
                );
                let _ = msg
                    .ack_with(async_nats::jetstream::AckKind::Nak(Some(
                        std::time::Duration::from_secs(30),
                    )))
                    .await;
                update_job_progress(
                    &ingest_pool,
                    email_id,
                    "failed",
                    Some(&e.to_string()),
                )
                .await;
                return;
            }

            update_job_progress(&ingest_pool, email_id, "completed", None).await;

            tracing::info!(
                trace_id = %trace_id,
                email_id = %email_id,
                parsed_email_id = %output.parsed_email_id,
                attachment_count = output.attachment_ids.len(),
                hop_count = output.hop_count,
                "parse completed successfully"
            );

            metrics::counter!(metric_names::PIPELINE_MESSAGES,
                "service" => SERVICE_LABEL, "outcome" => "completed").increment(1);
            metrics::histogram!(metric_names::PIPELINE_DURATION,
                "service" => SERVICE_LABEL).record(started.elapsed().as_secs_f64());

            let _ = msg.ack().await;
        }
        Err(e) if e.is_recoverable() => {
            // Look up how many deliveries this message has had. If we're at
            // (or past) the cap, route it to the DLQ instead of NAKing into
            // an infinite loop.
            let delivered = msg.info().ok().map(|i| i.delivered as i64).unwrap_or(0);

            if delivered >= MAX_DELIVER {
                tracing::error!(
                    trace_id = %trace_id,
                    email_id = %email_id,
                    error = %e,
                    delivered,
                    "recoverable error exhausted max_deliver — routing to DLQ"
                );
                let dlq_res = publish_dlq(
                    &js,
                    DLQ_SHORT_NAME,
                    &envelope,
                    e.to_string(),
                    delivered,
                )
                .await;
                if let Err(dlq_err) = dlq_res {
                    tracing::error!(
                        trace_id = %trace_id,
                        email_id = %email_id,
                        error = %dlq_err,
                        "DLQ publish failed — leaving message NAK'd for retry"
                    );
                    metrics::counter!(metric_names::PIPELINE_MESSAGES,
                        "service" => SERVICE_LABEL, "outcome" => "dlq_failed").increment(1);
                    let _ = msg
                        .ack_with(async_nats::jetstream::AckKind::Nak(Some(
                            std::time::Duration::from_secs(30),
                        )))
                        .await;
                } else {
                    update_job_progress(
                        &ingest_pool,
                        email_id,
                        "failed",
                        Some(&format!("DLQ: {e}")),
                    )
                    .await;
                    metrics::counter!(metric_names::DLQ_MESSAGES,
                        "service" => SERVICE_LABEL).increment(1);
                    metrics::counter!(metric_names::PIPELINE_MESSAGES,
                        "service" => SERVICE_LABEL, "outcome" => "dlq").increment(1);
                    let _ = msg.ack().await;
                }
                return;
            }

            tracing::warn!(
                trace_id = %trace_id,
                email_id = %email_id,
                error = %e,
                delivered,
                "recoverable parse error — NAKing for retry"
            );
            metrics::counter!(metric_names::PIPELINE_MESSAGES,
                "service" => SERVICE_LABEL, "outcome" => "nak").increment(1);
            let _ = msg
                .ack_with(async_nats::jetstream::AckKind::Nak(Some(
                    std::time::Duration::from_secs(30),
                )))
                .await;
            update_job_progress(
                &ingest_pool,
                email_id,
                "failed",
                Some(&e.to_string()),
            )
            .await;
        }
        Err(e) => {
            tracing::error!(
                trace_id = %trace_id,
                email_id = %email_id,
                error = %e,
                "permanent parse error — acking to discard"
            );
            metrics::counter!(metric_names::PIPELINE_MESSAGES,
                "service" => SERVICE_LABEL, "outcome" => "permanent_failure").increment(1);
            update_job_progress(
                &ingest_pool,
                email_id,
                "failed",
                Some(&e.to_string()),
            )
            .await;
            let _ = msg.ack().await;
        }
    }
}

/// Update the `job_progress` row for stage='parse' in the ingest database.
/// Fire-and-forget — log errors but do not fail the main flow.
async fn update_job_progress(
    ingest_pool: &sqlx::PgPool,
    email_id: Uuid,
    status: &str,
    error_message: Option<&str>,
) {
    let result = sqlx::query!(
        r#"
        UPDATE job_progress
        SET status        = $2,
            error_message = $3,
            started_at    = CASE WHEN $2 = 'running' THEN now() ELSE started_at END,
            completed_at  = CASE WHEN $2 IN ('completed','failed') THEN now() ELSE completed_at END,
            duration_ms   = CASE
                              WHEN $2 IN ('completed','failed') AND started_at IS NOT NULL
                              THEN (EXTRACT(EPOCH FROM (now() - started_at)) * 1000)::INTEGER
                              ELSE duration_ms
                            END
        WHERE email_id = $1
          AND stage = 'parse'
        "#,
        email_id,
        status,
        error_message,
    )
    .execute(ingest_pool)
    .await;

    if let Err(e) = result {
        tracing::warn!(
            email_id = %email_id,
            error = %e,
            "failed to update job_progress for parse stage"
        );
    }
}
