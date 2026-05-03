"use client";

import { useState } from "react";
import type { MockAnalysis, IOCEntry } from "@/lib/mockAnalysis";
import type { StatusValidation } from "@/lib/types";

interface OverviewTabProps {
  data: MockAnalysis;
  realValidations: StatusValidation[];
}

// ── Source dot color map ──────────────────────────────────────────────────────
const SOURCE_DOT: Record<string, string> = {
  "VirusTotal":          "#394eff",
  "AbuseIPDB":           "var(--heat)",
  "GreyNoise":           "var(--volt)",
  "Shodan":              "var(--ember)",
  "PhishTank":           "#ff6b6b",
  "URLhaus":             "var(--violet)",
  "MalwareBazaar":       "var(--heat)",
  "URLscan.io":          "var(--acid)",
  "GoogleSafeBrowsing":  "var(--leaf)",
};

// ── Risk badge (outlined, transparent bg) ─────────────────────────────────────
function RiskBadge({ risk }: { risk: IOCEntry["risk"] }) {
  const styles: Record<IOCEntry["risk"], { color: string; bg: string; border: string }> = {
    CRITICAL: {
      color:  "var(--heat)",
      bg:     "rgba(255,61,107,0.12)",
      border: "1px solid rgba(255,61,107,0.45)",
    },
    HIGH: {
      color:  "var(--ember)",
      bg:     "rgba(255,159,0,0.12)",
      border: "1px solid rgba(255,159,0,0.45)",
    },
    MEDIUM: {
      color:  "#f0c040",
      bg:     "rgba(240,192,64,0.10)",
      border: "1px solid rgba(240,192,64,0.35)",
    },
    LOW: {
      color:  "var(--ice)",
      bg:     "rgba(96,165,250,0.10)",
      border: "1px solid rgba(96,165,250,0.30)",
    },
    CLEAN: {
      color:  "var(--leaf)",
      bg:     "rgba(0,224,150,0.10)",
      border: "1px solid rgba(0,224,150,0.30)",
    },
  };
  const s = styles[risk] ?? styles.MEDIUM;
  return (
    <span style={{
      display: "inline-block",
      fontSize: 9,
      fontWeight: 700,
      letterSpacing: "0.1em",
      textTransform: "uppercase",
      padding: "3px 8px",
      borderRadius: 4,
      whiteSpace: "nowrap",
      fontFamily: "'IBM Plex Mono', monospace",
      color: s.color,
      background: s.bg,
      border: s.border,
    }}>
      {risk}
    </span>
  );
}

// ── IOC type pill ─────────────────────────────────────────────────────────────
function TypePill({ type }: { type: IOCEntry["type"] }) {
  const styles: Record<IOCEntry["type"], { bg: string; color: string; border: string }> = {
    URL:    { color: "var(--acid)",   bg: "rgba(0,229,255,0.08)",  border: "1px solid rgba(0,229,255,0.2)"  },
    IP:     { color: "var(--ember)",  bg: "rgba(255,159,0,0.08)",  border: "1px solid rgba(255,159,0,0.2)"  },
    HASH:   { color: "var(--violet)", bg: "rgba(168,85,247,0.08)", border: "1px solid rgba(168,85,247,0.2)" },
    DOMAIN: { color: "var(--volt)",   bg: "rgba(198,255,0,0.08)",  border: "1px solid rgba(198,255,0,0.2)"  },
    FILE:   { color: "var(--ice)",    bg: "rgba(96,165,250,0.08)", border: "1px solid rgba(96,165,250,0.2)" },
    EMAIL:  { color: "var(--leaf)",   bg: "rgba(0,224,150,0.08)",  border: "1px solid rgba(0,224,150,0.2)"  },
  };
  const s = styles[type] ?? styles.URL;
  return (
    <span style={{
      fontSize: 9,
      fontWeight: 700,
      letterSpacing: "0.08em",
      textTransform: "uppercase",
      padding: "2px 7px",
      borderRadius: 3,
      whiteSpace: "nowrap",
      fontFamily: "'IBM Plex Mono', monospace",
      color: s.color,
      background: s.bg,
      border: s.border,
    }}>
      {type}
    </span>
  );
}

// ── Source chip ───────────────────────────────────────────────────────────────
function SourceChip({ source }: { source: string }) {
  const dotColor = SOURCE_DOT[source] ?? "var(--fg3)";
  return (
    <span style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 4,
      fontSize: 8.5,
      fontWeight: 500,
      fontFamily: "'IBM Plex Mono', monospace",
      color: "var(--fg2)",
      background: "var(--ink3)",
      border: "1px solid var(--wire2)",
      borderRadius: 3,
      padding: "2px 6px",
      whiteSpace: "nowrap",
    }}>
      <span style={{
        width: 5,
        height: 5,
        borderRadius: "50%",
        background: dotColor,
        flexShrink: 0,
        display: "inline-block",
      }} />
      {source}
    </span>
  );
}

// ── Auth card ─────────────────────────────────────────────────────────────────
function AuthCard({ auth }: { auth: MockAnalysis["authentication"][number] }) {
  const resultLower = auth.result.toLowerCase() as "pass" | "fail" | "softfail" | "none";

  const topColor: Record<string, string> = {
    PASS:     "var(--leaf)",
    FAIL:     "var(--heat)",
    SOFTFAIL: "var(--ember)",
    NONE:     "var(--wire3)",
  };
  const statusColor: Record<string, string> = {
    PASS:     "var(--leaf)",
    FAIL:     "var(--heat)",
    SOFTFAIL: "var(--ember)",
    NONE:     "var(--fg3)",
  };

  const top   = topColor[auth.result]    ?? "var(--wire3)";
  const sClr  = statusColor[auth.result] ?? "var(--fg3)";

  return (
    <div style={{
      flex: 1,
      background: "var(--ink2)",
      border: "1px solid var(--wire)",
      borderTop: `2px solid ${top}`,
      borderRadius: 6,
      padding: "14px 14px 14px",
      position: "relative",
    }}>
      {/* Result — absolute top-right */}
      <span style={{
        position: "absolute",
        top: 12,
        right: 12,
        fontSize: 11,
        fontWeight: 700,
        fontFamily: "'IBM Plex Mono', monospace",
        letterSpacing: "0.08em",
        color: sClr,
      }}>
        {auth.result}
      </span>

      {/* Protocol name */}
      <div style={{
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: "0.1em",
        textTransform: "uppercase",
        color: "var(--fg2)",
        fontFamily: "'Space Grotesk', sans-serif",
        marginBottom: 12,
        paddingRight: 60,
      }}>
        {auth.protocol}
      </div>

      {/* Details */}
      <div style={{
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 10,
        color: "var(--fg3)",
        lineHeight: 1.8,
      }}>
        {auth.selector && (
          <div>
            <span style={{ color: "var(--fg2)" }}>selector</span>
            {`: ${auth.selector}`}
          </div>
        )}
        {auth.domain && (
          <div>
            <span style={{ color: "var(--fg2)" }}>d</span>
            {`=${auth.domain}`}
          </div>
        )}
        <div style={{ marginTop: 4, lineHeight: 1.5 }}>{auth.details}</div>
      </div>
    </div>
  );
}

// ── Threat timeline ───────────────────────────────────────────────────────────
function ThreatTimeline({ iocs }: { iocs: IOCEntry[] }) {
  const sorted = [...iocs].sort((a, b) =>
    new Date(a.first_seen).getTime() - new Date(b.first_seen).getTime()
  );

  const riskDotColor = (risk: IOCEntry["risk"]) => {
    if (risk === "CRITICAL") return "var(--heat)";
    if (risk === "HIGH")     return "var(--ember)";
    if (risk === "MEDIUM")   return "#f0c040";
    if (risk === "LOW")      return "var(--volt)";
    return "var(--leaf)";
  };

  return (
    <div style={{
      background: "var(--ink2)",
      border: "1px solid var(--wire)",
      borderRadius: 10,
      padding: "16px",
      overflow: "hidden",
    }}>
      <p style={{
        fontSize: 9,
        fontWeight: 700,
        letterSpacing: "0.2em",
        textTransform: "uppercase",
        color: "var(--fg3)",
        marginBottom: 16,
      }}>
        Threat Timeline — First Seen
      </p>

      <div style={{ overflowX: "auto" }}>
        <div style={{ minWidth: 500, position: "relative", paddingBottom: 8 }}>
          <div style={{
            position: "absolute",
            top: 22,
            left: 0,
            right: 0,
            height: 1,
            background: "var(--wire2)",
          }} />

          <div style={{ display: "flex", justifyContent: "space-between", position: "relative" }}>
            {sorted.map((ioc) => {
              const d       = new Date(ioc.first_seen);
              const dateStr = `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
              const color   = riskDotColor(ioc.risk);
              return (
                <div key={ioc.id} style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1 }}>
                  <div style={{
                    width: 12,
                    height: 12,
                    borderRadius: "50%",
                    background: color,
                    border: `2px solid var(--ink2)`,
                    boxShadow: `0 0 6px ${color}60`,
                    zIndex: 1,
                  }} />
                  <span style={{
                    fontSize: 9,
                    fontFamily: "'IBM Plex Mono', monospace",
                    color: "var(--fg3)",
                    marginTop: 6,
                    textAlign: "center",
                  }}>
                    {dateStr}
                  </span>
                  <span style={{
                    fontSize: 8,
                    color,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}>
                    {ioc.type}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── IOC Table ─────────────────────────────────────────────────────────────────
function IOCTable({ iocs }: { iocs: IOCEntry[] }) {
  const [showAll, setShowAll]       = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const displayed = showAll ? iocs : iocs.slice(0, 10);

  return (
    <div style={{
      background: "var(--ink2)",
      border: "1px solid var(--wire)",
      borderRadius: 10,
      overflow: "hidden",
    }}>
      {/* Header */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "80px 1fr 90px 180px 1fr",
        gap: 8,
        padding: "10px 16px",
        borderBottom: "1px solid var(--wire)",
        background: "var(--ink1)",
      }}>
        {["TYPE", "INDICATOR", "RISK", "SOURCES", "CONTEXT"].map((h) => (
          <span key={h} style={{
            fontSize: 9,
            fontWeight: 700,
            letterSpacing: "0.15em",
            textTransform: "uppercase",
            color: "var(--fg3)",
            fontFamily: "'IBM Plex Mono', monospace",
          }}>
            {h}
          </span>
        ))}
      </div>

      {/* Rows */}
      {displayed.map((ioc, idx) => {
        const isExpanded = expandedId === ioc.id;
        const indicator  = ioc.indicator.length > 50 && !isExpanded
          ? ioc.indicator.slice(0, 50) + "…"
          : ioc.indicator;

        return (
          <div
            key={ioc.id}
            style={{
              display: "grid",
              gridTemplateColumns: "80px 1fr 90px 180px 1fr",
              gap: 8,
              padding: "10px 16px",
              borderBottom: idx < displayed.length - 1 ? "1px solid var(--wire)" : "none",
              cursor: "pointer",
              animation: `rowSlideIn 0.3s ease-out both`,
              animationDelay: `${idx * 40}ms`,
              transition: "background 0.12s ease",
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLDivElement).style.background = "rgba(255,255,255,0.025)";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLDivElement).style.background = "transparent";
            }}
            onClick={() => setExpandedId(isExpanded ? null : ioc.id)}
          >
            <div style={{ display: "flex", alignItems: "center" }}>
              <TypePill type={ioc.type} />
            </div>
            <div style={{ display: "flex", alignItems: "center", minWidth: 0 }}>
              <span style={{
                fontSize: 11,
                fontFamily: "'IBM Plex Mono', monospace",
                color: "var(--fg)",
                wordBreak: "break-all",
                lineHeight: 1.4,
              }}>
                {indicator}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center" }}>
              <RiskBadge risk={ioc.risk} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
              {ioc.sources.map((src) => (
                <SourceChip key={src} source={src} />
              ))}
            </div>
            <div style={{ display: "flex", alignItems: "center" }}>
              <span style={{ fontSize: 10, color: "var(--fg3)", lineHeight: 1.4 }}>
                {ioc.context}
              </span>
            </div>
          </div>
        );
      })}

      {iocs.length > 10 && (
        <div style={{ padding: "10px 16px", borderTop: "1px solid var(--wire)" }}>
          <button
            onClick={() => setShowAll(!showAll)}
            style={{
              fontSize: 11,
              color: "var(--acid)",
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: 0,
              letterSpacing: "0.05em",
              fontFamily: "'IBM Plex Mono', monospace",
            }}
          >
            {showAll ? "Show less" : `Show ${iocs.length - 10} more indicators`}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function OverviewTab({ data, realValidations }: OverviewTabProps) {
  const fromDomain    = data.from.split("@")[1] ?? "";
  const replyToDomain = (data.reply_to ?? "").split("@")[1] ?? "";
  const replyMismatch = !!data.reply_to && replyToDomain !== fromDomain;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

      {/* ── Email Identity Card ── */}
      <div style={{
        background: "var(--ink2)",
        border: "1px solid var(--wire)",
        borderLeft: "3px solid var(--acid)",
        borderRadius: "0 6px 6px 0",
        padding: "20px 24px",
        position: "relative",
        overflow: "hidden",
      }}>
        {/* Top-right ambient glow */}
        <div style={{
          position: "absolute",
          top: -40,
          right: -40,
          width: 120,
          height: 120,
          background: "radial-gradient(circle, rgba(0,229,255,0.06) 0%, transparent 70%)",
          pointerEvents: "none",
        }} />

        <p style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.2em",
          textTransform: "uppercase",
          color: "var(--fg3)",
          marginBottom: 12,
        }}>
          Email Identity
        </p>

        {([
          { label: "From",       value: `${data.from_name} <${data.from}>`, mismatch: false },
          { label: "To",         value: data.to,                             mismatch: false },
          { label: "Subject",    value: data.subject,                        mismatch: false },
          { label: "Date",       value: data.date,                           mismatch: false },
          { label: "Message-ID", value: data.message_id,                     mismatch: false },
          { label: "Reply-To",   value: data.reply_to ?? "—",                mismatch: replyMismatch },
          { label: "Size",       value: `${(data.file_size_bytes / 1024).toFixed(1)} KB`, mismatch: false },
        ] as const).map(({ label, value, mismatch }) => (
          <div key={label} style={{
            display: "grid",
            gridTemplateColumns: "120px 1fr",
            gap: 8,
            paddingTop: 7,
            paddingBottom: 7,
            borderBottom: "1px solid var(--wire)",
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 12,
          }}>
            <span style={{
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--acid)",
              alignSelf: "center",
            }}>
              {label}
            </span>
            <span style={{
              color: mismatch ? "var(--heat)" : "var(--fg)",
              wordBreak: "break-all",
              lineHeight: 1.5,
            }}>
              {value}
              {mismatch && (
                <span style={{ fontSize: 9, color: "var(--ember)", marginLeft: 8 }}>
                  ⚠ Reply-To mismatch
                </span>
              )}
            </span>
          </div>
        ))}
      </div>

      {/* ── Email Authentication ── */}
      <div>
        <p style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.2em",
          textTransform: "uppercase",
          color: "var(--fg3)",
          marginBottom: 12,
        }}>
          Email Authentication
        </p>
        <div style={{ display: "flex", gap: 12 }}>
          {data.authentication.map((auth) => (
            <AuthCard key={auth.protocol} auth={auth} />
          ))}
        </div>
      </div>

      {/* ── IOC Table ── */}
      <div>
        <p style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.2em",
          textTransform: "uppercase",
          color: "var(--fg3)",
          marginBottom: 12,
        }}>
          Indicators of Compromise ({data.iocs.length})
        </p>
        <IOCTable iocs={data.iocs} />
      </div>

      {/* ── Threat Timeline ── */}
      <ThreatTimeline iocs={data.iocs} />

      {/* ── Real backend validations ── */}
      {realValidations.length > 0 && (
        <div>
          <p style={{
            fontSize: 9,
            fontWeight: 700,
            letterSpacing: "0.2em",
            textTransform: "uppercase",
            color: "var(--fg3)",
            marginBottom: 12,
          }}>
            File Validations ({realValidations.filter(v => v.passed).length}/{realValidations.length} passed)
          </p>
          <div style={{
            background: "var(--ink2)",
            border: "1px solid var(--wire)",
            borderRadius: 10,
            overflow: "hidden",
          }}>
            {realValidations.map((v, idx) => (
              <div key={v.step} style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "10px 16px",
                borderBottom: idx < realValidations.length - 1 ? "1px solid var(--wire)" : "none",
                borderLeft: `3px solid ${v.passed ? "var(--leaf)" : "var(--heat)"}`,
              }}>
                <span style={{
                  fontSize: 12,
                  color: v.passed ? "var(--leaf)" : "var(--heat)",
                  fontWeight: 700,
                }}>
                  {v.passed ? "✓" : "✗"}
                </span>
                <span style={{ fontSize: 12, color: "var(--fg2)", flex: 1 }}>{v.step}</span>
                {v.detail && (
                  <span style={{ fontSize: 10, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg3)" }}>
                    {v.detail}
                  </span>
                )}
                <span style={{
                  fontSize: 9,
                  fontWeight: 700,
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  fontFamily: "'IBM Plex Mono', monospace",
                  color: v.passed ? "var(--leaf)" : "var(--heat)",
                  background: v.passed ? "rgba(0,224,150,0.08)" : "rgba(255,61,107,0.08)",
                  border: `1px solid ${v.passed ? "rgba(0,224,150,0.30)" : "rgba(255,61,107,0.35)"}`,
                  borderRadius: 4,
                  padding: "2px 6px",
                }}>
                  {v.passed ? "PASS" : "FAIL"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
