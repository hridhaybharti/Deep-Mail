"use client";

import { useState, useEffect } from "react";
import type { URLResult, AttachmentResult } from "@/lib/mockAnalysis";

interface SandboxTabProps {
  urls: URLResult[];
  attachments: AttachmentResult[];
}

// ── Severity helpers ──────────────────────────────────────────────────────────

function getJSTagSeverity(action: string): { color: string; bg: string; border: string } {
  const critical = ["form_submit_capture", "keylogger_attach", "credential_post", "anti_debug"];
  const high = ["redirect_on_submit", "iframe_overlay", "beacon_fire", "user_id_exfil"];
  if (critical.includes(action))
    return { color: "var(--heat)", bg: "rgba(255,61,107,0.10)", border: "rgba(255,61,107,0.30)" };
  if (high.includes(action))
    return { color: "var(--ember)", bg: "rgba(255,159,0,0.10)", border: "rgba(255,159,0,0.30)" };
  return { color: "var(--fg2)", bg: "rgba(255,255,255,0.04)", border: "rgba(255,255,255,0.12)" };
}

function getURLSeverity(status: URLResult["status"]) {
  if (status === "PHISHING" || status === "MALWARE")
    return {
      borderLeft: "3px solid var(--heat)",
      headerBg: "rgba(255,61,107,0.04)",
      cardBorder: "rgba(255,61,107,0.22)",
      badgeColor: "var(--heat)", badgeBg: "rgba(255,61,107,0.12)", badgeBorder: "rgba(255,61,107,0.35)",
    };
  if (status === "SUSPICIOUS")
    return {
      borderLeft: "3px solid var(--ember)",
      headerBg: "rgba(255,159,0,0.04)",
      cardBorder: "rgba(255,159,0,0.20)",
      badgeColor: "var(--ember)", badgeBg: "rgba(255,159,0,0.10)", badgeBorder: "rgba(255,159,0,0.30)",
    };
  return {
    borderLeft: "3px solid var(--leaf)",
    headerBg: "transparent",
    cardBorder: "var(--wire)",
    badgeColor: "var(--leaf)", badgeBg: "rgba(0,224,150,0.08)", badgeBorder: "rgba(0,224,150,0.25)",
  };
}

function parseNetworkCall(call: string): { method: string; target: string; note: string } {
  if (call.startsWith("DNS")) {
    return { method: "DNS", target: call.replace("DNS resolve: ", ""), note: "" };
  }
  const m = call.match(/^(POST|GET|PUT|DELETE|HEAD)\s+(\S+)\s*(.*)/);
  if (m) return { method: m[1], target: m[2], note: m[3].replace(/^\(|\)$/g, "") };
  return { method: "REQ", target: call, note: "" };
}

function getMethodStyle(method: string): { color: string; bg: string; border: string } {
  if (method === "POST") return { color: "var(--heat)",  bg: "rgba(255,61,107,0.10)", border: "rgba(255,61,107,0.30)" };
  if (method === "GET")  return { color: "var(--acid)",  bg: "rgba(0,229,255,0.08)",  border: "rgba(0,229,255,0.25)" };
  if (method === "DNS")  return { color: "var(--volt)",  bg: "rgba(198,255,0,0.08)",  border: "rgba(198,255,0,0.25)" };
  return { color: "var(--fg2)", bg: "rgba(255,255,255,0.04)", border: "rgba(255,255,255,0.12)" };
}

function parseFileModAction(mod: string): { badge: string; color: string; bg: string; border: string } {
  if (mod.includes("(dropped)") || mod.toLowerCase().includes("drop"))
    return { badge: "DROP", color: "var(--ember)", bg: "rgba(255,159,0,0.10)", border: "rgba(255,159,0,0.30)" };
  if (mod.includes("(persistence)") || mod.toLowerCase().includes("persist") || mod.toLowerCase().includes("startup"))
    return { badge: "PERSIST", color: "var(--heat)", bg: "rgba(255,61,107,0.10)", border: "rgba(255,61,107,0.30)" };
  if (mod.startsWith("HKCU") || mod.startsWith("HKLM") || mod.toLowerCase().includes("\\run"))
    return { badge: "REGISTRY", color: "var(--violet)", bg: "rgba(168,85,247,0.10)", border: "rgba(168,85,247,0.30)" };
  return { badge: "WRITE", color: "var(--fg2)", bg: "rgba(255,255,255,0.04)", border: "rgba(255,255,255,0.12)" };
}

// ── Stat counter with count-up ────────────────────────────────────────────────

function StatCounter({ end, label, color }: { end: number; label: string; color: string }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (end === 0) { setCount(0); return; }
    const duration = 1100;
    const steps = 50;
    const increment = end / steps;
    let current = 0;
    const id = setInterval(() => {
      current += increment;
      if (current >= end) { setCount(end); clearInterval(id); }
      else setCount(Math.floor(current));
    }, duration / steps);
    return () => clearInterval(id);
  }, [end]);

  return (
    <div style={{ textAlign: "center", padding: "0 18px" }}>
      <div style={{
        fontSize: 22,
        fontFamily: "'IBM Plex Mono', monospace",
        fontWeight: 700,
        color,
        lineHeight: 1.1,
      }}>
        {count}
      </div>
      <div style={{
        fontSize: 9,
        color: "var(--fg3)",
        textTransform: "uppercase",
        letterSpacing: "0.12em",
        marginTop: 4,
        whiteSpace: "nowrap",
      }}>
        {label}
      </div>
    </div>
  );
}

// ── Section header with extending rule ───────────────────────────────────────

function SectionHeader({ icon, label, count }: { icon: string; label: string; count: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
      <span
        className="material-symbols-rounded"
        style={{
          fontSize: 16,
          color: "var(--fg3)",
          fontVariationSettings: "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 24",
          flexShrink: 0,
        }}
      >
        {icon}
      </span>
      <span style={{
        fontSize: 10,
        fontWeight: 700,
        color: "var(--fg3)",
        textTransform: "uppercase",
        letterSpacing: "0.18em",
        whiteSpace: "nowrap",
      }}>
        {label}
      </span>
      <span style={{
        fontSize: 9,
        color: "var(--fg3)",
        background: "var(--ink3)",
        border: "1px solid var(--wire)",
        borderRadius: 3,
        padding: "1px 7px",
        fontFamily: "'IBM Plex Mono', monospace",
        flexShrink: 0,
      }}>
        {count}
      </span>
      <div style={{ flex: 1, height: 1, background: "var(--wire)" }} />
    </div>
  );
}

// ── VT engine matrix (20 columns) ─────────────────────────────────────────────

function VTEngineMatrix({ detected, total }: { detected: number; total: number }) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <span style={{ fontSize: 10, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
          Detection Matrix
        </span>
        <span style={{
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 13,
          fontWeight: 700,
          color: detected > 0 ? "var(--heat)" : "var(--leaf)",
        }}>
          {detected}<span style={{ color: "var(--fg3)", fontWeight: 400, fontSize: 11 }}>/{total} engines</span>
        </span>
      </div>

      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(20, 1fr)",
        gap: 2,
      }}>
        {Array.from({ length: total }).map((_, idx) => {
          const isDetected = idx < detected;
          return (
            <div
              key={idx}
              title={isDetected ? `Engine ${idx + 1}: DETECTED` : `Engine ${idx + 1}: CLEAN`}
              style={{
                height: 8,
                borderRadius: 1,
                background: isDetected ? "var(--heat)" : "var(--wire2)",
                opacity: isDetected ? 1 : 0.45,
                cursor: "default",
              }}
            />
          );
        })}
      </div>

      <div style={{ display: "flex", gap: 14, marginTop: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <div style={{ width: 8, height: 8, borderRadius: 1, background: "var(--heat)" }} />
          <span style={{ fontSize: 9, color: "var(--fg3)" }}>Detected ({detected})</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <div style={{ width: 8, height: 8, borderRadius: 1, background: "var(--wire2)", opacity: 0.45 }} />
          <span style={{ fontSize: 9, color: "var(--fg3)" }}>Clean ({total - detected})</span>
        </div>
      </div>
    </div>
  );
}

// ── Hash row with clipboard copy ──────────────────────────────────────────────

function HashRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div style={{
      display: "grid",
      gridTemplateColumns: "48px 1fr 28px",
      gap: 8,
      alignItems: "center",
      padding: "6px 0",
      borderBottom: "1px solid var(--wire)",
    }}>
      <span style={{
        fontSize: 9,
        fontWeight: 700,
        color: "var(--fg3)",
        textTransform: "uppercase",
        letterSpacing: "0.08em",
      }}>
        {label}
      </span>
      <span style={{
        fontSize: 10,
        fontFamily: "'IBM Plex Mono', monospace",
        color: "var(--fg2)",
        wordBreak: "break-all",
        lineHeight: 1.5,
      }}>
        {value}
      </span>
      <button
        onClick={handleCopy}
        style={{
          width: 24,
          height: 24,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: copied ? "rgba(0,224,150,0.10)" : "transparent",
          border: `1px solid ${copied ? "rgba(0,224,150,0.30)" : "var(--wire2)"}`,
          borderRadius: 4,
          cursor: "pointer",
          transition: "all 0.15s ease",
          flexShrink: 0,
        }}
      >
        <span
          className="material-symbols-rounded"
          style={{
            fontSize: 12,
            color: copied ? "var(--leaf)" : "var(--fg3)",
            fontVariationSettings: "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24",
          }}
        >
          {copied ? "check" : "content_copy"}
        </span>
      </button>
    </div>
  );
}

// ── Process tree ──────────────────────────────────────────────────────────────

function ProcessTree({ processes }: { processes: string[] }) {
  return (
    <div>
      {processes.map((proc, idx) => {
        const isRoot = idx === 0;
        const isLast = idx === processes.length - 1;
        return (
          <div key={idx} style={{ display: "flex", alignItems: "stretch", minHeight: 28 }}>
            {/* Timeline column */}
            <div style={{
              width: 20,
              flexShrink: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
            }}>
              {!isRoot && (
                <div style={{ width: 1, height: 8, background: "var(--wire2)", flexShrink: 0 }} />
              )}
              <div style={{
                width: isRoot ? 8 : 7,
                height: isRoot ? 8 : 7,
                borderRadius: "50%",
                background: isRoot ? "var(--fg3)" : "var(--acid)",
                flexShrink: 0,
                marginTop: isRoot ? 6 : 0,
              }} />
              {!isLast && (
                <div style={{ width: 1, flex: 1, background: "var(--wire2)", minHeight: 4 }} />
              )}
            </div>

            {/* Text */}
            <div style={{ paddingLeft: 8, paddingTop: 4, paddingBottom: 4, flex: 1, minWidth: 0 }}>
              <span style={{
                fontSize: 10,
                fontFamily: "'IBM Plex Mono', monospace",
                color: isRoot ? "var(--fg2)" : "var(--fg)",
                lineHeight: 1.5,
                wordBreak: "break-all",
              }}>
                {proc}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Network call row with method badge ────────────────────────────────────────

function NetworkCallRow({ call }: { call: string }) {
  const { method, target, note } = parseNetworkCall(call);
  const ms = getMethodStyle(method);
  return (
    <div style={{
      display: "flex",
      alignItems: "flex-start",
      gap: 8,
      padding: "5px 0",
      borderBottom: "1px solid var(--wire)",
    }}>
      <span style={{
        fontSize: 9,
        fontWeight: 700,
        letterSpacing: "0.05em",
        color: ms.color,
        background: ms.bg,
        border: `1px solid ${ms.border}`,
        borderRadius: 3,
        padding: "2px 6px",
        flexShrink: 0,
        fontFamily: "'IBM Plex Mono', monospace",
        marginTop: 1,
      }}>
        {method}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontSize: 10,
          fontFamily: "'IBM Plex Mono', monospace",
          color: "var(--fg2)",
          wordBreak: "break-all",
          lineHeight: 1.5,
        }}>
          {target}
        </div>
        {note && (
          <div style={{ fontSize: 9, color: "var(--fg3)", marginTop: 2 }}>{note}</div>
        )}
      </div>
    </div>
  );
}

// ── File modification row with action badge ───────────────────────────────────

function FileModRow({ mod }: { mod: string }) {
  const { badge, color, bg, border } = parseFileModAction(mod);
  return (
    <div style={{
      display: "flex",
      alignItems: "flex-start",
      gap: 8,
      padding: "5px 0",
      borderBottom: "1px solid var(--wire)",
    }}>
      <span style={{
        fontSize: 9,
        fontWeight: 700,
        letterSpacing: "0.05em",
        color,
        background: bg,
        border: `1px solid ${border}`,
        borderRadius: 3,
        padding: "2px 6px",
        flexShrink: 0,
        fontFamily: "'IBM Plex Mono', monospace",
        marginTop: 1,
      }}>
        {badge}
      </span>
      <span style={{
        fontSize: 10,
        fontFamily: "'IBM Plex Mono', monospace",
        color: "var(--fg2)",
        wordBreak: "break-all",
        lineHeight: 1.5,
      }}>
        {mod}
      </span>
    </div>
  );
}

// ── URL detonation card (expand/collapse) ─────────────────────────────────────

function URLCard({ url, index }: { url: URLResult; index: number }) {
  const [expanded, setExpanded] = useState(index === 0);
  const sev = getURLSeverity(url.status);

  return (
    <div style={{
      background: "var(--ink2)",
      border: `1px solid ${sev.cardBorder}`,
      borderLeft: sev.borderLeft,
      borderRadius: 10,
      overflow: "hidden",
      animation: "cardSlideIn 0.35s ease-out both",
      animationDelay: `${index * 80}ms`,
    }}>
      {/* Header — always visible, clickable */}
      <button
        onClick={() => setExpanded(p => !p)}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 16px",
          background: sev.headerBg,
          border: "none",
          cursor: "pointer",
          gap: 12,
          textAlign: "left",
        }}
      >
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          {/* URL */}
          <span style={{
            fontSize: 11,
            fontFamily: "'IBM Plex Mono', monospace",
            color: "var(--fg)",
            wordBreak: "break-all",
            lineHeight: 1.4,
          }}>
            {url.url}
          </span>

          {/* Meta chips */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            <span style={{
              fontSize: 9,
              fontWeight: 700,
              letterSpacing: "0.1em",
              color: sev.badgeColor,
              background: sev.badgeBg,
              border: `1px solid ${sev.badgeBorder}`,
              borderRadius: 4,
              padding: "2px 8px",
            }}>
              {url.status_label}
            </span>

            <span style={{
              fontSize: 9,
              color: "var(--fg3)",
              background: "var(--ink3)",
              border: "1px solid var(--wire)",
              borderRadius: 4,
              padding: "2px 7px",
              fontFamily: "'IBM Plex Mono', monospace",
            }}>
              HTTP {url.response_code}
            </span>

            {url.redirect_count > 0 && (
              <span style={{
                fontSize: 9,
                color: "var(--ember)",
                background: "rgba(255,159,0,0.07)",
                border: "1px solid rgba(255,159,0,0.20)",
                borderRadius: 4,
                padding: "2px 7px",
                fontFamily: "'IBM Plex Mono', monospace",
              }}>
                {url.redirect_count} redirect{url.redirect_count !== 1 ? "s" : ""}
              </span>
            )}

            {url.forms_detected > 0 && (
              <span style={{
                fontSize: 9,
                color: "var(--heat)",
                background: "rgba(255,61,107,0.07)",
                border: "1px solid rgba(255,61,107,0.20)",
                borderRadius: 4,
                padding: "2px 7px",
                fontFamily: "'IBM Plex Mono', monospace",
              }}>
                {url.forms_detected} form{url.forms_detected !== 1 ? "s" : ""}
              </span>
            )}

            {url.js_actions.length > 0 && (
              <span style={{
                fontSize: 9,
                color: "var(--fg3)",
                background: "var(--ink3)",
                border: "1px solid var(--wire)",
                borderRadius: 4,
                padding: "2px 7px",
              }}>
                {url.js_actions.length} JS action{url.js_actions.length !== 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>

        <span
          className="material-symbols-rounded"
          style={{
            fontSize: 18,
            color: "var(--fg3)",
            flexShrink: 0,
            fontVariationSettings: "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 24",
            transition: "transform 0.2s ease",
            transform: expanded ? "rotate(180deg)" : "rotate(0deg)",
          }}
        >
          expand_more
        </span>
      </button>

      {/* Expanded body */}
      {expanded && (
        <div style={{
          borderTop: "1px solid var(--wire)",
          padding: "14px 16px",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}>
          {/* Redirect chain */}
          {url.redirect_count > 0 && url.final_url !== url.url && (
            <div>
              <div style={{ fontSize: 9, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>
                Redirect Chain
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                {/* Origin */}
                <div style={{ display: "flex", alignItems: "flex-start", minHeight: 24 }}>
                  <div style={{ width: 20, flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--wire3)", marginTop: 3 }} />
                    <div style={{ width: 1, flex: 1, background: "var(--wire2)", minHeight: 6 }} />
                  </div>
                  <span style={{ fontSize: 10, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg3)", paddingLeft: 8, paddingTop: 2, wordBreak: "break-all", lineHeight: 1.4 }}>
                    {url.url}
                  </span>
                </div>

                {/* Intermediate hops */}
                {Array.from({ length: url.redirect_count - 1 }).map((_, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "flex-start", minHeight: 24 }}>
                    <div style={{ width: 20, flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
                      <div style={{ width: 1, background: "var(--wire2)", height: 4 }} />
                      <div style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--wire3)" }} />
                      <div style={{ width: 1, flex: 1, background: "var(--wire2)", minHeight: 4 }} />
                    </div>
                    <span style={{ fontSize: 10, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg3)", paddingLeft: 8, paddingTop: 2 }}>
                      redirect {i + 1}...
                    </span>
                  </div>
                ))}

                {/* Final destination */}
                <div style={{ display: "flex", alignItems: "flex-start", minHeight: 24 }}>
                  <div style={{ width: 20, flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <div style={{ width: 1, background: "var(--wire2)", height: 4 }} />
                    <div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--heat)" }} />
                  </div>
                  <span style={{ fontSize: 10, fontFamily: "'IBM Plex Mono', monospace", color: "var(--heat)", paddingLeft: 8, paddingTop: 2, wordBreak: "break-all", lineHeight: 1.4 }}>
                    {url.final_url}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Page title */}
          {url.page_title && (
            <div>
              <div style={{ fontSize: 9, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 5 }}>
                Page Title
              </div>
              <span style={{ fontSize: 11, color: "var(--fg2)" }}>{url.page_title}</span>
            </div>
          )}

          {/* JS actions */}
          {url.js_actions.length > 0 && (
            <div>
              <div style={{ fontSize: 9, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>
                JavaScript Actions
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {url.js_actions.map((action) => {
                  const s = getJSTagSeverity(action);
                  return (
                    <span key={action} style={{
                      fontSize: 10,
                      fontFamily: "'IBM Plex Mono', monospace",
                      color: s.color,
                      background: s.bg,
                      border: `1px solid ${s.border}`,
                      borderRadius: 4,
                      padding: "3px 9px",
                    }}>
                      {action}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── File sandbox card with tabbed sections ────────────────────────────────────

type FileSection = "hashes" | "virustotal" | "behavior" | "network" | "files";

function AttachmentCard({ attachment, index }: { attachment: AttachmentResult; index: number }) {
  const [activeSection, setActiveSection] = useState<FileSection>("hashes");

  const { behavior } = attachment;
  const tabs: { id: FileSection; label: string; icon: string; available: boolean }[] = [
    { id: "hashes",     label: "Hashes",    icon: "tag",          available: true },
    { id: "virustotal", label: "VirusTotal", icon: "bug_report",   available: true },
    { id: "behavior",   label: "Behavior",   icon: "account_tree", available: behavior.processes.length > 0 },
    { id: "network",    label: "Network",    icon: "wifi",         available: behavior.network_calls.length > 0 },
    { id: "files",      label: "Files",      icon: "folder_open",  available: behavior.file_modifications.length > 0 },
  ];

  const visibleTabs = tabs.filter(t => t.available);
  const threatBorder = attachment.is_malicious ? "rgba(255,61,107,0.25)" : "var(--wire)";
  const threatLeft   = attachment.is_malicious ? "3px solid var(--heat)" : "3px solid var(--wire2)";

  const fileTypeIcon =
    attachment.type.startsWith("image/") ? "image" :
    attachment.type === "application/pdf" ? "picture_as_pdf" : "attach_file";

  return (
    <div style={{
      background: "var(--ink2)",
      border: `1px solid ${threatBorder}`,
      borderLeft: threatLeft,
      borderRadius: 10,
      overflow: "hidden",
      animation: "cardSlideIn 0.35s ease-out both",
      animationDelay: `${index * 80}ms`,
    }}>
      {/* Card header */}
      <div style={{
        padding: "14px 16px",
        borderBottom: "1px solid var(--wire)",
        background: attachment.is_malicious ? "rgba(255,61,107,0.04)" : "transparent",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span
            className="material-symbols-rounded"
            style={{
              fontSize: 22,
              color: attachment.is_malicious ? "var(--heat)" : "var(--fg3)",
              fontVariationSettings: "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 24",
              flexShrink: 0,
            }}
          >
            {fileTypeIcon}
          </span>
          <div>
            <div style={{
              fontSize: 13,
              fontWeight: 600,
              color: "var(--fg)",
              fontFamily: "'Space Grotesk', sans-serif",
              marginBottom: 4,
            }}>
              {attachment.filename}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{
                fontSize: 9,
                color: "var(--fg3)",
                background: "var(--ink3)",
                border: "1px solid var(--wire)",
                borderRadius: 3,
                padding: "1px 5px",
              }}>
                {attachment.type}
              </span>
              <span style={{
                fontSize: 9,
                fontFamily: "'IBM Plex Mono', monospace",
                color: "var(--fg3)",
              }}>
                {(attachment.size_bytes / 1024).toFixed(1)} KB
              </span>
            </div>
          </div>
        </div>

        {/* Verdict badge */}
        {attachment.is_malicious ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 5, flexShrink: 0 }}>
            <span style={{
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: "0.10em",
              color: "var(--heat)",
              background: "rgba(255,61,107,0.12)",
              border: "1px solid rgba(255,61,107,0.30)",
              borderRadius: 4,
              padding: "4px 10px",
              textTransform: "uppercase",
            }}>
              MALICIOUS
            </span>
            {attachment.threat_name && (
              <span style={{
                fontSize: 9,
                fontFamily: "'IBM Plex Mono', monospace",
                color: "var(--heat)",
                opacity: 0.8,
              }}>
                {attachment.threat_name}
              </span>
            )}
          </div>
        ) : (
          <span style={{
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: "0.10em",
            color: "var(--leaf)",
            background: "rgba(0,224,150,0.08)",
            border: "1px solid rgba(0,224,150,0.25)",
            borderRadius: 4,
            padding: "4px 10px",
            textTransform: "uppercase",
            flexShrink: 0,
          }}>
            CLEAN
          </span>
        )}
      </div>

      {/* Tab bar */}
      <div style={{
        display: "flex",
        borderBottom: "1px solid var(--wire)",
        background: "var(--ink1)",
        overflowX: "auto",
      }}>
        {visibleTabs.map((tab) => {
          const isActive = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveSection(tab.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 5,
                padding: "9px 14px",
                background: "transparent",
                border: "none",
                borderBottom: isActive ? "2px solid var(--acid)" : "2px solid transparent",
                cursor: "pointer",
                color: isActive ? "var(--acid)" : "var(--fg3)",
                fontSize: 10,
                fontWeight: isActive ? 600 : 400,
                letterSpacing: "0.05em",
                whiteSpace: "nowrap",
                transition: "color 0.15s ease, border-color 0.15s ease",
              }}
            >
              <span
                className="material-symbols-rounded"
                style={{
                  fontSize: 13,
                  fontVariationSettings: `'FILL' ${isActive ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 24`,
                }}
              >
                {tab.icon}
              </span>
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab body */}
      <div style={{ padding: "14px 16px" }}>
        {activeSection === "hashes" && (
          <div>
            <HashRow label="MD5"    value={attachment.md5} />
            <HashRow label="SHA1"   value={attachment.sha1} />
            <HashRow label="SHA256" value={attachment.sha256} />
          </div>
        )}

        {activeSection === "virustotal" && (
          <VTEngineMatrix detected={attachment.vt_detections} total={attachment.vt_total} />
        )}

        {activeSection === "behavior" && behavior.processes.length > 0 && (
          <div>
            <div style={{ fontSize: 9, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 10 }}>
              Process Tree
            </div>
            <ProcessTree processes={behavior.processes} />
          </div>
        )}

        {activeSection === "network" && behavior.network_calls.length > 0 && (
          <div>
            <div style={{ fontSize: 9, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>
              Network Calls
            </div>
            {behavior.network_calls.map((call, i) => (
              <NetworkCallRow key={i} call={call} />
            ))}
          </div>
        )}

        {activeSection === "files" && behavior.file_modifications.length > 0 && (
          <div>
            <div style={{ fontSize: 9, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>
              File Modifications
            </div>
            {behavior.file_modifications.map((mod, i) => (
              <FileModRow key={i} mod={mod} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

export default function SandboxTab({ urls, attachments }: SandboxTabProps) {
  const urlThreats = urls.filter(u =>
    u.status === "PHISHING" || u.status === "MALWARE" || u.status === "SUSPICIOUS"
  ).length;
  const fileThreats = attachments.filter(a => a.is_malicious).length;
  const totalThreats = urlThreats + fileThreats;
  const totalProcesses = attachments.reduce((sum, a) => sum + a.behavior.processes.length, 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>

      {/* ── Environment Status Bar ── */}
      <div style={{
        background: "var(--ink2)",
        border: "1px solid var(--wire)",
        borderRadius: 10,
        padding: "14px 20px",
        display: "flex",
        alignItems: "center",
        gap: 0,
        flexWrap: "wrap",
        rowGap: 12,
      }}>
        {/* Environment badges */}
        <div style={{ display: "flex", gap: 8, flex: 1, flexWrap: "wrap" }}>
          <div style={{
            display: "flex", alignItems: "center", gap: 6,
            padding: "6px 12px",
            background: "rgba(0,229,255,0.06)",
            border: "1px solid rgba(0,229,255,0.15)",
            borderRadius: 6,
          }}>
            <span
              className="material-symbols-rounded"
              style={{ fontSize: 13, color: "var(--acid)", fontVariationSettings: "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24" }}
            >
              local_fire_department
            </span>
            <span style={{ fontSize: 9, fontWeight: 700, color: "var(--acid)", letterSpacing: "0.1em", textTransform: "uppercase" }}>
              Firecracker VM
            </span>
          </div>

          <div style={{
            display: "flex", alignItems: "center", gap: 6,
            padding: "6px 12px",
            background: "rgba(198,255,0,0.05)",
            border: "1px solid rgba(198,255,0,0.15)",
            borderRadius: 6,
          }}>
            <span
              className="material-symbols-rounded"
              style={{ fontSize: 13, color: "var(--volt)", fontVariationSettings: "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24" }}
            >
              lock
            </span>
            <span style={{ fontSize: 9, fontWeight: 700, color: "var(--volt)", letterSpacing: "0.1em", textTransform: "uppercase" }}>
              Isolated Network
            </span>
          </div>

          <div style={{
            display: "flex", alignItems: "center", gap: 6,
            padding: "6px 12px",
            background: "rgba(255,61,107,0.06)",
            border: "1px solid rgba(255,61,107,0.15)",
            borderRadius: 6,
          }}>
            <div className="stage-dot-running" style={{
              width: 7, height: 7, borderRadius: "50%",
              background: "var(--heat)", flexShrink: 0,
            }} />
            <span style={{ fontSize: 9, fontWeight: 700, color: "var(--heat)", letterSpacing: "0.1em", textTransform: "uppercase" }}>
              Recording
            </span>
          </div>
        </div>

        {/* Divider */}
        <div style={{ width: 1, height: 40, background: "var(--wire)", margin: "0 16px", flexShrink: 0 }} />

        {/* Stat counters */}
        <div style={{ display: "flex", alignItems: "center" }}>
          <StatCounter end={urls.length}     label="URLs"      color="var(--acid)"  />
          <div style={{ width: 1, height: 32, background: "var(--wire)" }} />
          <StatCounter end={attachments.length} label="Files"   color="var(--volt)"  />
          <div style={{ width: 1, height: 32, background: "var(--wire)" }} />
          <StatCounter end={totalThreats}    label="Threats"   color="var(--heat)"  />
          <div style={{ width: 1, height: 32, background: "var(--wire)" }} />
          <StatCounter end={totalProcesses}  label="Processes" color="var(--ember)" />
        </div>
      </div>

      {/* ── URL Detonation ── */}
      <div>
        <SectionHeader icon="link" label="URL Detonation" count={urls.length} />
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {urls.map((url, idx) => (
            <URLCard key={idx} url={url} index={idx} />
          ))}
        </div>
      </div>

      {/* ── File Sandbox ── */}
      {attachments.length > 0 && (
        <div>
          <SectionHeader icon="folder_zip" label="File Sandbox" count={attachments.length} />
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {attachments.map((att, idx) => (
              <AttachmentCard key={idx} attachment={att} index={idx} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
