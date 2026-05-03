"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import type { MockAnalysis } from "@/lib/mockAnalysis";
import type { StatusStage } from "@/lib/types";

interface DashboardSidebarProps {
  data: MockAnalysis;
  realStages: StatusStage[];
  isProcessing: boolean;
}

// ── Gauge arc color by score zone ────────────────────────────────────────────
function gaugeColor(score: number): string {
  if (score <= 25) return "var(--leaf)";
  if (score <= 50) return "var(--ember)";
  if (score <= 75) return "var(--heat)";
  return "var(--heat)";
}

// ── Sub-score bar color (inverted: high = good) ──────────────────────────────
function subScoreColor(value: number): string {
  if (value <= 40) return "var(--heat)";
  if (value <= 65) return "var(--ember)";
  if (value <= 85) return "var(--volt)";
  return "var(--leaf)";
}

function verdictBorderColor(verdict: string): string {
  switch (verdict) {
    case "CRITICAL":
    case "MALICIOUS":  return "rgba(255,61,107,0.45)";
    case "SUSPICIOUS": return "rgba(255,159,0,0.45)";
    default:           return "rgba(0,224,150,0.35)";
  }
}

function verdictTextColor(verdict: string): string {
  switch (verdict) {
    case "CRITICAL":
    case "MALICIOUS":  return "var(--heat)";
    case "SUSPICIOUS": return "var(--ember)";
    default:           return "var(--leaf)";
  }
}

function verdictBg(verdict: string): string {
  switch (verdict) {
    case "CRITICAL":   return "rgba(255,61,107,0.15)";
    case "MALICIOUS":  return "rgba(255,61,107,0.12)";
    case "SUSPICIOUS": return "rgba(255,159,0,0.15)";
    default:           return "rgba(0,224,150,0.12)";
  }
}

// ── Stage group configuration ─────────────────────────────────────────────────
const GROUP_CONFIG: Record<string, { label: string }> = {
  "INGESTION":           { label: "INGESTION" },
  "AUTHENTICATION":      { label: "AUTH" },
  "THREAT INTELLIGENCE": { label: "THREAT INTEL" },
  "CONTENT ANALYSIS":    { label: "CONTENT" },
  "SANDBOX":             { label: "SANDBOX" },
  "CLASSIFICATION":      { label: "CLASSIFICATION" },
  "REPORTING":           { label: "REPORTING" },
};

const GROUP_ORDER = [
  "INGESTION",
  "AUTHENTICATION",
  "THREAT INTELLIGENCE",
  "CONTENT ANALYSIS",
  "SANDBOX",
  "CLASSIFICATION",
  "REPORTING",
];

// ── Simple 7×7 stage status dot ───────────────────────────────────────────────
function StageDot({ status }: { status: string }) {
  if (status === "completed") {
    return (
      <div style={{
        width: 7, height: 7, borderRadius: "50%",
        background: "var(--leaf)",
        flexShrink: 0, marginTop: 2,
      }} />
    );
  }
  if (status === "running") {
    return (
      <div
        className="dot-pulse"
        style={{
          width: 7, height: 7, borderRadius: "50%",
          background: "var(--acid)",
          flexShrink: 0, marginTop: 2,
        }}
      />
    );
  }
  if (status === "failed") {
    return (
      <div style={{
        width: 7, height: 7, borderRadius: "50%",
        background: "var(--heat)",
        flexShrink: 0, marginTop: 2,
      }} />
    );
  }
  if (status === "warning") {
    return (
      <div style={{
        width: 7, height: 7, borderRadius: "50%",
        background: "var(--ember)",
        flexShrink: 0, marginTop: 2,
      }} />
    );
  }
  // Pending
  return (
    <div style={{
      width: 7, height: 7, borderRadius: "50%",
      background: "var(--wire3)",
      flexShrink: 0, marginTop: 2,
    }} />
  );
}

// ── Gauge component ───────────────────────────────────────────────────────────
function ThreatScoreGauge({ score, verdict, subScores }: {
  score: number;
  verdict: MockAnalysis["verdict"];
  subScores: MockAnalysis["sub_scores"];
}) {
  const r             = 90;
  const circumference = 2 * Math.PI * r;
  const dashOffset    = circumference * (1 - score / 100);
  const color         = gaugeColor(score);
  const isCritical    = score >= 76;
  const [animated, setAnimated] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setAnimated(true), 100);
    return () => clearTimeout(t);
  }, []);

  const subScoreItems = [
    { label: "Authentication", value: subScores.authentication, delay: 0.2 },
    { label: "Content",        value: subScores.content,        delay: 0.35 },
    { label: "Network",        value: subScores.network,        delay: 0.5 },
    { label: "Sandbox",        value: subScores.sandbox,        delay: 0.65 },
  ];

  return (
    <div style={{ padding: "20px 16px 16px" }}>
      {/* ── Threat Score heading ── */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        marginBottom: 16,
        paddingBottom: 8,
        borderBottom: "1px solid var(--wire)",
      }}>
        <span style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          color: "var(--fg3)",
          flex: 1,
        }}>
          Threat Score
        </span>
        <div style={{ flex: 1, height: 1, background: "var(--wire)" }} />
      </div>

      {/* ── SVG Gauge ── */}
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
        <div style={{ position: "relative", width: 220, height: 220 }}>
          <svg
            viewBox="0 0 220 220"
            width={220}
            height={220}
            style={{ transform: "rotate(-90deg)" }}
          >
            {/* Background track */}
            <circle
              cx={110} cy={110} r={r}
              fill="none"
              stroke="var(--wire2)"
              strokeWidth={10}
            />
            {/* Foreground arc */}
            <motion.circle
              cx={110} cy={110} r={r}
              fill="none"
              stroke={color}
              strokeWidth={10}
              strokeLinecap="round"
              strokeDasharray={circumference}
              initial={{ strokeDashoffset: circumference }}
              animate={{ strokeDashoffset: animated ? dashOffset : circumference }}
              transition={{ duration: 1.4, ease: [0.34, 1.56, 0.64, 1] }}
              className={isCritical ? "score-pulse" : ""}
            />
          </svg>

          {/* Centered score text */}
          <div style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
          }}>
            <motion.span
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, delay: 0.4 }}
              style={{
                fontSize: 64,
                fontWeight: 700,
                lineHeight: 1,
                color,
                fontFamily: "'IBM Plex Mono', monospace",
                letterSpacing: "-2px",
              }}
            >
              {score}
            </motion.span>
            <span style={{
              fontSize: 14,
              fontFamily: "'IBM Plex Mono', monospace",
              color: "var(--fg3)",
              marginTop: 4,
            }}>
              /100
            </span>
          </div>
        </div>
      </div>

      {/* ── Verdict pill ── */}
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 20 }}>
        <span
          className={verdict === "CRITICAL" ? "critical-pulse" : ""}
          style={{
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: verdictTextColor(verdict),
            background: verdictBg(verdict),
            border: `1px solid ${verdictBorderColor(verdict)}`,
            borderRadius: 4,
            padding: "4px 16px",
            fontFamily: "'Space Grotesk', sans-serif",
          }}
        >
          {verdict}
        </span>
      </div>

      {/* ── Sub-score bars ── */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {subScoreItems.map(({ label, value, delay }) => (
          <div key={label}>
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              marginBottom: 4,
            }}>
              <span style={{
                fontSize: 10,
                fontFamily: "'IBM Plex Mono', monospace",
                color: "var(--fg3)",
                letterSpacing: "0.06em",
                textTransform: "uppercase",
              }}>
                {label}
              </span>
              <span style={{
                fontSize: 10,
                fontFamily: "'IBM Plex Mono', monospace",
                color: "var(--fg2)",
                fontWeight: 600,
              }}>
                {value}
              </span>
            </div>
            <div style={{
              height: 3,
              background: "var(--wire2)",
              borderRadius: 2,
              overflow: "hidden",
            }}>
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${value}%` }}
                transition={{ duration: 1.0, delay, ease: "easeOut" }}
                style={{
                  height: "100%",
                  background: subScoreColor(value),
                  borderRadius: 2,
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Pipeline Timeline ──────────────────────────────────────────────────────────
function PipelineTimeline({ stages }: { stages: MockAnalysis["pipeline_stages"] }) {
  const grouped: Record<string, typeof stages> = {};
  for (const s of stages) {
    (grouped[s.group] ??= []).push(s);
  }

  return (
    <div style={{ padding: "16px 16px 8px" }}>
      {/* ── Section title with extending line ── */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        marginBottom: 12,
        paddingTop: 4,
        borderTop: "1px solid var(--wire)",
      }}>
        <span style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          color: "var(--fg3)",
          whiteSpace: "nowrap",
        }}>
          Pipeline
        </span>
        <div style={{ flex: 1, height: 1, background: "var(--wire)" }} />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
        {GROUP_ORDER.map((groupKey) => {
          const groupStages = grouped[groupKey];
          if (!groupStages?.length) return null;
          const cfg = GROUP_CONFIG[groupKey] ?? { label: groupKey };

          return (
            <div key={groupKey} style={{ marginBottom: 6 }}>
              {/* Group header — electric cyan, muted */}
              <div style={{
                fontSize: 8,
                fontWeight: 500,
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                color: "rgba(0,229,255,0.7)",
                fontFamily: "'IBM Plex Mono', monospace",
                margin: "10px 0 4px 15px",
              }}>
                {cfg.label}
              </div>

              {/* Stage rows with vertical connector line */}
              <div style={{ paddingLeft: 8, position: "relative" }}>
                <div style={{
                  position: "absolute",
                  left: 11,
                  top: 0,
                  bottom: 0,
                  width: 1,
                  background: groupStages.every(s => s.status === "completed")
                    ? "linear-gradient(to bottom, var(--wire2), var(--wire))"
                    : "linear-gradient(to bottom, var(--wire2), var(--wire))",
                  opacity: 0.45,
                }} />

                {groupStages.map((stage) => (
                  <div key={stage.stage} style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 8,
                    paddingLeft: 8,
                    paddingTop: 3,
                    paddingBottom: 3,
                    position: "relative",
                  }}>
                    <StageDot status={stage.status} />

                    <span style={{
                      fontSize: 10.5,
                      fontFamily: "'IBM Plex Mono', monospace",
                      color: stage.status === "completed" ? "var(--fg2)" : "var(--fg3)",
                      flex: 1,
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}>
                      {stage.label}
                    </span>

                    {stage.provider && (
                      <span style={{
                        fontSize: 8.5,
                        color: "var(--acid)",
                        background: "rgba(0,229,255,0.08)",
                        border: "1px solid rgba(0,229,255,0.2)",
                        borderRadius: 3,
                        padding: "1px 5px",
                        flexShrink: 0,
                        letterSpacing: "0.04em",
                        whiteSpace: "nowrap",
                      }}>
                        {stage.provider}
                      </span>
                    )}

                    {stage.duration_ms > 0 && (
                      <span style={{
                        fontSize: 9.5,
                        fontFamily: "'IBM Plex Mono', monospace",
                        color: "var(--fg3)",
                        flexShrink: 0,
                        minWidth: 42,
                        textAlign: "right",
                        whiteSpace: "nowrap",
                      }}>
                        {stage.duration_ms >= 1000
                          ? `${(stage.duration_ms / 1000).toFixed(1)}s`
                          : `${stage.duration_ms}ms`}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Quick Stats ───────────────────────────────────────────────────────────────
function QuickStats({ stats }: { stats: MockAnalysis["stats"] }) {
  const items = [
    { label: "URLs",        value: String(stats.urls_extracted) },
    { label: "Attachments", value: String(stats.attachments) },
    { label: "IPs Found",   value: String(stats.ips_found) },
    { label: "Domains",     value: String(stats.domains_found) },
    { label: "IOC Count",   value: String(stats.ioc_count) },
    { label: "Proc Time",   value: `${stats.processing_time_s}s` },
  ];

  return (
    <div style={{ padding: "16px" }}>
      {/* Section title with extending line */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        marginBottom: 12,
        paddingTop: 4,
        borderTop: "1px solid var(--wire)",
      }}>
        <span style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          color: "var(--fg3)",
          whiteSpace: "nowrap",
        }}>
          Quick Stats
        </span>
        <div style={{ flex: 1, height: 1, background: "var(--wire)" }} />
      </div>

      <div style={{
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: 8,
      }}>
        {items.map(({ label, value }) => (
          <div key={label} style={{
            background: "var(--ink3)",
            border: "1px solid var(--wire)",
            borderRadius: 6,
            padding: "10px",
          }}>
            <p style={{
              fontSize: 9,
              fontWeight: 600,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              color: "var(--fg3)",
              marginBottom: 4,
              fontFamily: "'IBM Plex Mono', monospace",
            }}>
              {label}
            </p>
            <p style={{
              fontSize: 22,
              fontWeight: 700,
              fontFamily: "'IBM Plex Mono', monospace",
              color: "var(--acid)",
              lineHeight: 1,
            }}>
              {value}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Main sidebar ──────────────────────────────────────────────────────────────
export default function DashboardSidebar({ data, realStages: _realStages, isProcessing: _isProcessing }: DashboardSidebarProps) {
  const sidebarRef = useRef<HTMLDivElement>(null);

  return (
    <motion.div
      ref={sidebarRef}
      initial={{ x: -20, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className="dm-scrollbar"
      style={{
        width: 320,
        flexShrink: 0,
        height: "100%",
        overflowY: "auto",
        background: "var(--ink2)",
        borderRight: "1px solid var(--wire)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <ThreatScoreGauge
        score={data.threat_score}
        verdict={data.verdict}
        subScores={data.sub_scores}
      />

      <PipelineTimeline stages={data.pipeline_stages} />

      <QuickStats stats={data.stats} />
    </motion.div>
  );
}
