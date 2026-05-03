"use client";

import { useState, useCallback } from "react";
import type { MockAnalysis } from "@/lib/mockAnalysis";

interface ReportTabProps {
  data: MockAnalysis;
}

// ── JSON value types ──────────────────────────────────────────────────────────
type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [k: string]: JsonValue };

// ── Collapsible JSON node ─────────────────────────────────────────────────────
function JsonNode({
  value,
  keyName,
  depth = 0,
  isLast = true,
}: {
  value: JsonValue;
  keyName?: string;
  depth?: number;
  isLast?: boolean;
}) {
  const [expanded, setExpanded] = useState(depth < 2);

  const isObject     = value !== null && typeof value === "object" && !Array.isArray(value);
  const isArray      = Array.isArray(value);
  const isExpandable = isObject || isArray;
  const indent       = depth * 16;

  const renderScalar = (v: JsonValue) => {
    if (v === null) return <span style={{ color: "var(--fg3)" }}>null</span>;
    if (typeof v === "string")  return <span style={{ color: "var(--leaf)" }}>"{v}"</span>;
    if (typeof v === "number")  return <span style={{ color: "var(--ember)" }}>{v}</span>;
    if (typeof v === "boolean") return <span style={{ color: "var(--violet)" }}>{String(v)}</span>;
    return null;
  };

  if (isExpandable) {
    const entries = isArray
      ? (value as JsonValue[]).map((v, i) => [String(i), v] as [string, JsonValue])
      : Object.entries(value as Record<string, JsonValue>);
    const bracket = isArray ? ["[", "]"] : ["{", "}"];
    const summary = isArray
      ? `${entries.length} items`
      : `${entries.length} keys`;

    return (
      <div>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 4,
            cursor: "pointer",
            paddingLeft: indent,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          }}
          onClick={() => setExpanded(!expanded)}
        >
          <button style={{
            background: "none",
            border: "none",
            color: "var(--fg3)",
            cursor: "pointer",
            fontSize: 8,
            padding: "0 4px",
            marginRight: 2,
            fontFamily: "'IBM Plex Mono', monospace",
            verticalAlign: "middle",
            transition: "color 0.12s",
          }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.color = "var(--acid)"; }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.color = "var(--fg3)"; }}
          >
            {expanded ? "▼" : "▶"}
          </button>

          {keyName !== undefined && (
            <>
              <span style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", color: "var(--ice)" }}>
                "{keyName}"
              </span>
              <span style={{ fontSize: 11, color: "var(--wire3)" }}>: </span>
            </>
          )}

          <span style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg2)" }}>
            {expanded ? bracket[0] : (
              <span>
                {bracket[0]}
                <span
                  style={{
                    fontSize: 9.5,
                    color: "var(--wire3)",
                    background: "var(--ink3)",
                    border: "1px solid var(--wire)",
                    borderRadius: 3,
                    padding: "1px 6px",
                    margin: "0 4px",
                    cursor: "pointer",
                  }}
                >
                  {summary}
                </span>
                {bracket[1]}
                {!isLast && <span style={{ color: "var(--wire3)" }}>,</span>}
              </span>
            )}
          </span>
        </div>

        {expanded && (
          <>
            <div style={{ borderLeft: "1px solid var(--wire)", marginLeft: indent + 4 }}>
              {entries.map(([k, v], idx) => (
                <JsonNode
                  key={k}
                  value={v}
                  keyName={isArray ? undefined : k}
                  depth={depth + 1}
                  isLast={idx === entries.length - 1}
                />
              ))}
            </div>
            <div style={{ paddingLeft: indent }}>
              <span style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg2)", paddingLeft: 14 }}>
                {bracket[1]}{!isLast && <span style={{ color: "var(--wire3)" }}>,</span>}
              </span>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div style={{
      display: "flex",
      alignItems: "baseline",
      gap: 4,
      paddingLeft: indent + 14,
      paddingTop: 2,
      paddingBottom: 2,
    }}>
      {keyName !== undefined && (
        <>
          <span style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", color: "var(--ice)" }}>
            "{keyName}"
          </span>
          <span style={{ fontSize: 11, color: "var(--wire3)" }}>: </span>
        </>
      )}
      <span style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace" }}>
        {renderScalar(value)}
      </span>
      {!isLast && <span style={{ fontSize: 11, color: "var(--wire3)" }}>,</span>}
    </div>
  );
}

// ── MITRE tactic badge color ───────────────────────────────────────────────────
function tacticStyle(tactic: string): { color: string; bg: string; border: string } {
  const t = tactic.toLowerCase().replace(" ", "-");
  if (t.includes("initial"))    return { color: "#ff9f00", bg: "rgba(255,159,0,0.10)", border: "1px solid rgba(255,159,0,0.30)"  };
  if (t.includes("execution"))  return { color: "#ff3d6b", bg: "rgba(255,61,107,0.10)", border: "1px solid rgba(255,61,107,0.30)" };
  if (t.includes("exfil"))      return { color: "#a855f7", bg: "rgba(168,85,247,0.10)", border: "1px solid rgba(168,85,247,0.30)" };
  if (t.includes("persist"))    return { color: "#60a5fa", bg: "rgba(96,165,250,0.10)", border: "1px solid rgba(96,165,250,0.30)" };
  if (t.includes("credential")) return { color: "#00e096", bg: "rgba(0,224,150,0.10)",  border: "1px solid rgba(0,224,150,0.30)"  };
  return { color: "#a855f7", bg: "rgba(168,85,247,0.10)", border: "1px solid rgba(168,85,247,0.30)" };
}

// ── MITRE card ────────────────────────────────────────────────────────────────
function MITRECard({ tech }: { tech: MockAnalysis["mitre_techniques"][number] }) {
  const ts = tacticStyle(tech.tactic);
  return (
    <div
      style={{
        background: "var(--ink2)",
        border: "1px solid var(--wire)",
        borderLeft: "3px solid #a855f7",
        borderRadius: "0 6px 6px 0",
        padding: "16px 20px",
        display: "grid",
        gridTemplateColumns: "1fr auto",
        gap: 12,
        transition: "background 0.15s ease",
      }}
      onMouseEnter={(e) => { (e.currentTarget as HTMLDivElement).style.background = "var(--ink3)"; }}
      onMouseLeave={(e) => { (e.currentTarget as HTMLDivElement).style.background = "var(--ink2)"; }}
    >
      <div>
        <div style={{
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11,
          fontWeight: 600,
          color: "#a855f7",
          marginBottom: 4,
        }}>
          {tech.technique_id}
        </div>
        <div style={{
          fontFamily: "'Space Grotesk', sans-serif",
          fontSize: 15,
          fontWeight: 700,
          color: "var(--fg)",
          marginBottom: 6,
        }}>
          {tech.name}
        </div>
        <p style={{
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11,
          color: "var(--fg3)",
          lineHeight: 1.7,
        }}>
          {tech.description}
        </p>
      </div>
      <div style={{ height: "fit-content" }}>
        <span style={{
          fontFamily: "'Space Grotesk', sans-serif",
          fontSize: 8.5,
          fontWeight: 700,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          padding: "4px 10px",
          borderRadius: 4,
          whiteSpace: "nowrap",
          display: "inline-block",
          color: ts.color,
          background: ts.bg,
          border: ts.border,
        }}>
          {tech.tactic}
        </span>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function ReportTab({ data }: ReportTabProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyId = useCallback(() => {
    navigator.clipboard.writeText(data.email_id).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [data.email_id]);

  const handleJSONExport = useCallback(() => {
    const exportData = {
      analysis_id:      data.email_id,
      generated_at:     new Date().toISOString(),
      model_version:    data.model_version,
      verdict:          data.verdict,
      threat_score:     data.threat_score,
      sub_scores:       data.sub_scores,
      email: {
        from:       data.from,
        to:         data.to,
        subject:    data.subject,
        date:       data.date,
        message_id: data.message_id,
      },
      authentication:   data.authentication,
      iocs:             data.iocs,
      ip_intelligence:  data.ip_intelligence,
      ml_result:        data.ml_result,
      mitre_techniques: data.mitre_techniques,
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    a.download = `deepmail-report-${data.email_id.slice(0, 8)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [data]);

  const explorerData = {
    analysis_id:      data.email_id,
    model_version:    data.model_version,
    verdict:          data.verdict,
    threat_score:     data.threat_score,
    sub_scores:       data.sub_scores as unknown as JsonValue,
    email: {
      from:    data.from,
      to:      data.to,
      subject: data.subject,
      date:    data.date,
    } as unknown as JsonValue,
    authentication:   data.authentication as unknown as JsonValue,
    iocs: data.iocs.map(ioc => ({
      type:      ioc.type,
      indicator: ioc.indicator,
      risk:      ioc.risk,
      sources:   ioc.sources,
    })) as unknown as JsonValue,
    ml_result:        data.ml_result as unknown as JsonValue,
    mitre_techniques: data.mitre_techniques.map(t => ({
      id:     t.technique_id,
      name:   t.name,
      tactic: t.tactic,
    })) as unknown as JsonValue,
  } satisfies Record<string, JsonValue>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>

      {/* ── Report header ── */}
      <div style={{
        background: "var(--ink2)",
        border: "1px solid var(--wire)",
        borderRadius: 10,
        padding: "20px",
      }}>
        {/* Copyable analysis ID */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <span style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 8.5,
            fontWeight: 700,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: "var(--fg3)",
            whiteSpace: "nowrap",
          }}>
            Analysis ID
          </span>
          <code
            onClick={handleCopyId}
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 13,
              fontWeight: 500,
              color: "var(--acid)",
              cursor: "pointer",
              padding: "4px 8px",
              background: "rgba(0,229,255,0.06)",
              border: "1px solid rgba(0,229,255,0.15)",
              borderRadius: 4,
              transition: "background 0.15s ease",
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "rgba(0,229,255,0.12)"; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "rgba(0,229,255,0.06)"; }}
          >
            {data.email_id}
          </code>
          <button
            onClick={handleCopyId}
            style={{
              background: "none",
              border: "none",
              color: copied ? "var(--leaf)" : "var(--fg3)",
              cursor: "pointer",
              fontSize: 16,
              padding: 4,
              borderRadius: 4,
              transition: "color 0.15s, background 0.15s",
              display: "flex",
              alignItems: "center",
            }}
            onMouseEnter={(e) => {
              if (!copied) {
                const el = e.currentTarget as HTMLButtonElement;
                el.style.color = "var(--acid)";
                el.style.background = "rgba(0,229,255,0.08)";
              }
            }}
            onMouseLeave={(e) => {
              if (!copied) {
                const el = e.currentTarget as HTMLButtonElement;
                el.style.color = "var(--fg3)";
                el.style.background = "none";
              }
            }}
          >
            <span className="material-symbols-rounded" style={{ fontSize: 16 }}>
              {copied ? "check" : "content_copy"}
            </span>
          </button>
        </div>

        {/* Meta row */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
            {[
              { label: "Generated",     value: new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC" },
              { label: "Model Version", value: data.model_version },
              { label: "Verdict",       value: `${data.verdict} (${data.threat_score}/100)`, heat: true },
            ].map(({ label, value, heat }) => (
              <div key={label}>
                <p style={{ fontSize: 9, color: "var(--fg3)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4 }}>
                  {label}
                </p>
                <p style={{
                  fontSize: 11,
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontWeight: heat ? 700 : 400,
                  color: heat ? "var(--heat)" : "var(--fg2)",
                }}>
                  {value}
                </p>
              </div>
            ))}
          </div>

          {/* Export buttons */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "flex-start" }}>
            {[
              { label: "PDF",     onClick: () => alert("PDF export coming soon"), active: false },
              { label: "JSON",    onClick: handleJSONExport,                      active: true  },
              { label: "STIX 2.1", onClick: () => alert("STIX export coming soon"), active: false },
              { label: "MISP",    onClick: () => alert("MISP export coming soon"), active: false },
              { label: "CSV",     onClick: () => alert("CSV export coming soon"),  active: false },
            ].map(({ label, onClick, active }) => (
              <button
                key={label}
                onClick={onClick}
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: "0.08em",
                  padding: "6px 14px",
                  borderRadius: 5,
                  border: active ? "1px solid rgba(0,229,255,0.4)" : "1px solid var(--wire)",
                  background: active ? "rgba(0,229,255,0.07)" : "var(--ink2)",
                  color: active ? "var(--acid)" : "var(--fg3)",
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                }}
                onMouseEnter={(e) => {
                  const el = e.currentTarget as HTMLButtonElement;
                  if (active) {
                    el.style.background = "rgba(0,229,255,0.13)";
                    el.style.boxShadow  = "0 0 12px rgba(0,229,255,0.1)";
                  } else {
                    el.style.borderColor = "var(--wire3)";
                    el.style.color       = "var(--fg2)";
                    el.style.background  = "var(--ink3)";
                  }
                }}
                onMouseLeave={(e) => {
                  const el = e.currentTarget as HTMLButtonElement;
                  if (active) {
                    el.style.background = "rgba(0,229,255,0.07)";
                    el.style.boxShadow  = "none";
                  } else {
                    el.style.borderColor = "var(--wire)";
                    el.style.color       = "var(--fg3)";
                    el.style.background  = "var(--ink2)";
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── ML Classification ── */}
      <div style={{
        background: "var(--ink2)",
        border: "1px solid var(--wire)",
        borderTop: "2px solid #a855f7",
        borderRadius: 6,
        padding: "20px",
      }}>
        <p style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.2em",
          textTransform: "uppercase",
          color: "var(--fg3)",
          marginBottom: 16,
        }}>
          Machine Learning Classification
        </p>

        <div style={{
          display: "grid",
          gridTemplateColumns: "auto auto 1fr",
          gap: "0 32px",
          alignItems: "center",
          marginBottom: 16,
          paddingBottom: 16,
          borderBottom: "1px solid var(--wire)",
        }}>
          <div>
            <p style={{ fontSize: 9, color: "var(--fg3)", marginBottom: 4, letterSpacing: "0.1em", textTransform: "uppercase" }}>Label</p>
            <span style={{
              fontFamily: "'Space Grotesk', sans-serif",
              fontSize: 28,
              fontWeight: 800,
              color: "var(--heat)",
              letterSpacing: "-0.02em",
            }}>
              {data.ml_result.label}
            </span>
          </div>
          <div>
            <p style={{ fontSize: 9, color: "var(--fg3)", marginBottom: 4, letterSpacing: "0.1em", textTransform: "uppercase" }}>Confidence</p>
            <span style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 28,
              fontWeight: 700,
              color: "var(--acid)",
            }}>
              {data.ml_result.confidence}%
            </span>
          </div>
          <div style={{ textAlign: "right" }}>
            <p style={{ fontSize: 9, color: "var(--fg3)", marginBottom: 4, letterSpacing: "0.1em", textTransform: "uppercase" }}>Model</p>
            <span style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color: "var(--fg3)",
            }}>
              {data.ml_result.model_version}
            </span>
          </div>
        </div>

        <div>
          <p style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 8.5,
            fontWeight: 700,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: "var(--fg3)",
            marginBottom: 8,
          }}>
            Feature Signals
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 6px" }}>
            {data.ml_result.features_used.map((f) => (
              <span key={f} style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 9.5,
                padding: "3px 10px",
                borderRadius: 3,
                background: "rgba(168,85,247,0.08)",
                border: "1px solid rgba(168,85,247,0.2)",
                color: "var(--fg2)",
              }}>
                {f}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ── MITRE ATT&CK ── */}
      <div>
        <p style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.2em",
          textTransform: "uppercase",
          color: "var(--fg3)",
          marginBottom: 12,
        }}>
          MITRE ATT&amp;CK Techniques ({data.mitre_techniques.length} matched)
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {data.mitre_techniques.map((tech) => (
            <MITRECard key={tech.technique_id} tech={tech} />
          ))}
        </div>
      </div>

      {/* ── JSON Explorer ── */}
      <div style={{
        background: "var(--ink1)",
        border: "1px solid var(--wire)",
        borderRadius: 10,
        overflow: "hidden",
      }}>
        <div style={{
          padding: "10px 16px",
          borderBottom: "1px solid var(--wire)",
          background: "var(--ink2)",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}>
          <span style={{
            fontSize: 9,
            fontWeight: 700,
            letterSpacing: "0.15em",
            textTransform: "uppercase",
            color: "var(--fg3)",
            fontFamily: "'Space Grotesk', sans-serif",
          }}>
            Analysis JSON Explorer
          </span>
          <span style={{
            fontSize: 9,
            color: "var(--acid)",
            fontFamily: "'IBM Plex Mono', monospace",
            background: "rgba(0,229,255,0.06)",
            border: "1px solid rgba(0,229,255,0.15)",
            borderRadius: 3,
            padding: "1px 6px",
          }}>
            Interactive
          </span>
        </div>
        <div
          className="dm-scrollbar"
          style={{
            maxHeight: 500,
            overflowY: "auto",
            padding: "12px 16px",
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11.5,
            lineHeight: 1.9,
          }}
        >
          <JsonNode value={explorerData as unknown as JsonValue} depth={0} />
        </div>
      </div>
    </div>
  );
}
