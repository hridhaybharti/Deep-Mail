//! Shared graceful-shutdown signal for all DeepMail services.
//!
//! Resolves once on Ctrl-C **or** SIGTERM (Unix), whichever arrives first.
//!
//! # Usage
//!
//! ```ignore
//! // axum graceful-shutdown:
//! axum::serve(listener, app)
//!     .with_graceful_shutdown(deepmail_common::shutdown::shutdown_signal())
//!     .await?;
//!
//! // NATS consumer loop:
//! consumer::run_consumer(pool, js, config, deepmail_common::shutdown::shutdown_signal()).await?;
//! ```

use tokio::signal;

/// Resolves once a shutdown signal is received (Ctrl-C or SIGTERM on Unix).
///
/// Mirrors the per-service implementations in `deepmail-ingest`, `deepmail-parser`,
/// and `deepmail-header`.  Kept in one place so behaviour is consistent.
pub async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(e) = signal::ctrl_c().await {
            tracing::error!(error = %e, "failed to listen for ctrl-c");
            std::future::pending::<()>().await;
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match signal::unix::signal(signal::unix::SignalKind::terminate()) {
            Ok(mut s) => {
                s.recv().await;
            }
            Err(e) => {
                tracing::error!(error = %e, "failed to install SIGTERM handler");
                std::future::pending::<()>().await;
            }
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }

    tracing::info!("shutdown signal received — draining");
}
