//! NATS JetStream **pull** consumer for `deepmail.jobs.analysis`.
//!
//! Pull (rather than push) so multiple replicas of deepmail-header can
//! load-balance message consumption across the same durable consumer.
//! With a push consumer JetStream delivers to a single deliver-subject
//! subscriber and other replicas sit idle.
//!
//! After the analysis pipeline persists header verdicts, we forward the
//! envelope (now carrying `analysis_id`, `overall_risk_score`, and
//! `sender_spoofing_likely`) to `deepmail.events.results` so downstream
//! consumers — scoring, graph, report — can fan out from one canonical
//! signal stream.
//!
//! Honours a shutdown signal: when triggered we stop pulling new messages
//! and let in-flight processing complete before returning.

use std::sync::Arc;

use async_nats::jetstream::{
    self,
    consumer::{pull::Config as PullConfig, AckPolicy, DeliverPolicy},
    AckKind,
};
use futures::StreamExt;
use hickory_resolver::TokioAsyncResolver;
use sqlx::PgPool;

use deepmail_common::{
    metrics::names as metric_names,
    nats::{ensure_stream, publish_dlq, publish_job, subjects::EVENTS_RESULTS, JobEnvelope},
};

const MAX_DELIVER: i64 = 5;
const DLQ_SHORT_NAME: &str = "header";
const SERVICE_LABEL: &str = "header";

use crate::{
    config::{Config, NATS_SUBJECT_ANALYSIS},
    error::AppError,
    pipeline,
};

/// Run the consumer until `shutdown` resolves OR the underlying stream
/// errors out.
pub async fn run_consumer(
    pool: Arc<PgPool>,
    parser_pool: Arc<PgPool>,
    nats_client: async_nats::Client,
    config: Arc<Config>,
    resolver: Arc<TokioAsyncResolver>,
    shutdown: impl std::future::Future<Output = ()> + Send + 'static,
) -> Result<(), AppError> {
    let js = Arc::new(jetstream::new(nats_client));

    let stream = ensure_stream(&js)
        .await
        .map_err(|e| AppError::Nats(format!("ensure_stream: {e}")))?;

    let consumer = stream
        .get_or_create_consumer(
            &config.nats_durable_name,
            PullConfig {
                durable_name: Some(config.nats_durable_name.clone()),
                ack_policy: AckPolicy::Explicit,
                deliver_policy: DeliverPolicy::All,
                max_deliver: 5,
                ack_wait: std::time::Duration::from_secs(30),
                filter_subject: NATS_SUBJECT_ANALYSIS.to_string(),
                ..Default::default()
            },
        )
        .await
        .map_err(|e| AppError::Nats(format!("get/create consumer: {e}")))?;

    tracing::info!(
        durable = %config.nats_durable_name,
        filter = NATS_SUBJECT_ANALYSIS,
        "header pull consumer subscribed (replica-safe)"
    );

    let mut messages = consumer
        .messages()
        .await
        .map_err(|e| AppError::Nats(format!("consumer messages: {e}")))?;

    let mut shutdown = Box::pin(shutdown);

    loop {
        tokio::select! {
            biased;
            _ = &mut shutdown => {
                tracing::info!("header consumer received shutdown — exiting loop");
                break;
            }
            next = messages.next() => {
                let Some(msg_result) = next else {
                    tracing::warn!("messages stream ended — exiting loop");
                    break;
                };
                let msg = match msg_result {
                    Ok(m) => m,
                    Err(e) => {
                        tracing::error!(error = %e, "NATS message receive error");
                        continue;
                    }
                };
                process_message(&pool, &parser_pool, &resolver, &js, &msg).await;
            }
        }
    }

    Ok(())
}

async fn process_message(
    pool: &Arc<PgPool>,
    parser_pool: &Arc<PgPool>,
    resolver: &Arc<TokioAsyncResolver>,
    js: &Arc<jetstream::Context>,
    msg: &async_nats::jetstream::Message,
) {
    let started = std::time::Instant::now();

    let envelope: JobEnvelope = match JobEnvelope::from_bytes(&msg.payload) {
        Ok(e) => e,
        Err(e) => {
            tracing::error!(error = %e, "malformed NATS envelope — acking to discard");
            metrics::counter!(metric_names::PIPELINE_MESSAGES,
                "service" => SERVICE_LABEL, "outcome" => "malformed").increment(1);
            let _ = msg.ack().await;
            return;
        }
    };

    tracing::info!(
        trace_id = %envelope.trace_id,
        email_id = %envelope.email_id,
        tenant_id = %envelope.tenant_id,
        "received analysis job"
    );

    match pipeline::process(
        envelope.email_id,
        envelope.tenant_id,
        pool,
        parser_pool,
        resolver,
    )
    .await
    {
        Ok(outcome) => {
            tracing::info!(
                trace_id = %envelope.trace_id,
                email_id = %envelope.email_id,
                analysis_id = %outcome.analysis_id,
                spoof = outcome.sender_spoofing_likely,
                risk = outcome.overall_risk_score,
                "header analysis complete"
            );

            // Forward verdict to deepmail.events.results for scoring/graph/report.
            let mut next = envelope.forward();
            next.analysis_id = Some(outcome.analysis_id);
            next.overall_risk_score = Some(outcome.overall_risk_score);
            next.sender_spoofing_likely = Some(outcome.sender_spoofing_likely);

            if let Err(e) = publish_job(js, EVENTS_RESULTS, &next).await {
                tracing::error!(
                    trace_id = %envelope.trace_id,
                    email_id = %envelope.email_id,
                    error = %e,
                    "failed to publish events.results — NAKing for retry"
                );
                let _ = msg
                    .ack_with(AckKind::Nak(Some(std::time::Duration::from_secs(30))))
                    .await;
                return;
            }

            metrics::counter!(metric_names::PIPELINE_MESSAGES,
                "service" => SERVICE_LABEL, "outcome" => "completed").increment(1);
            metrics::histogram!(metric_names::PIPELINE_DURATION,
                "service" => SERVICE_LABEL).record(started.elapsed().as_secs_f64());

            if let Err(e) = msg.ack().await {
                tracing::error!(error = %e, "ack failed");
            }
        }
        Err(err) if err.is_recoverable() => {
            let delivered = msg.info().ok().map(|i| i.delivered as i64).unwrap_or(0);

            if delivered >= MAX_DELIVER {
                tracing::error!(
                    trace_id = %envelope.trace_id,
                    email_id = %envelope.email_id,
                    error = %err,
                    delivered,
                    "recoverable error exhausted max_deliver — routing to DLQ"
                );
                let dlq_res = publish_dlq(
                    js,
                    DLQ_SHORT_NAME,
                    &envelope,
                    err.to_string(),
                    delivered,
                )
                .await;
                if let Err(dlq_err) = dlq_res {
                    tracing::error!(
                        trace_id = %envelope.trace_id,
                        email_id = %envelope.email_id,
                        error = %dlq_err,
                        "DLQ publish failed — leaving message NAK'd for retry"
                    );
                    metrics::counter!(metric_names::PIPELINE_MESSAGES,
                        "service" => SERVICE_LABEL, "outcome" => "dlq_failed").increment(1);
                    let _ = msg
                        .ack_with(AckKind::Nak(Some(std::time::Duration::from_secs(30))))
                        .await;
                } else {
                    metrics::counter!(metric_names::DLQ_MESSAGES,
                        "service" => SERVICE_LABEL).increment(1);
                    metrics::counter!(metric_names::PIPELINE_MESSAGES,
                        "service" => SERVICE_LABEL, "outcome" => "dlq").increment(1);
                    let _ = msg.ack().await;
                }
                return;
            }

            tracing::warn!(
                trace_id = %envelope.trace_id,
                email_id = %envelope.email_id,
                error = %err,
                delivered,
                "recoverable error — NAKing for retry in 30s"
            );
            metrics::counter!(metric_names::PIPELINE_MESSAGES,
                "service" => SERVICE_LABEL, "outcome" => "nak").increment(1);
            let _ = msg
                .ack_with(AckKind::Nak(Some(std::time::Duration::from_secs(30))))
                .await;
        }
        Err(err) => {
            tracing::error!(
                trace_id = %envelope.trace_id,
                email_id = %envelope.email_id,
                error = %err,
                "permanent error — acking to discard"
            );
            metrics::counter!(metric_names::PIPELINE_MESSAGES,
                "service" => SERVICE_LABEL, "outcome" => "permanent_failure").increment(1);
            let _ = msg.ack().await;
        }
    }
}
