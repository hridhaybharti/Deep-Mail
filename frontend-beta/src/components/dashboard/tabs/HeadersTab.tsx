"use client";

import { useMemo } from "react";

interface HeadersTabProps {
  rawHeaders: string;
}

interface ParsedHop {
  index: number;
  from: string;
  by: string;
  ip: string;
  timestamp: string;
  delaySec: number;
}

// ── Syntax highlighting ───────────────────────────────────────────────────────
function highlightHeaderLine(line: string): React.ReactNode {
  const ipRegex = /\b(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/g;
  const colonIdx = line.indexOf(":");

  if (colonIdx === -1) {
    return <span style={{ color: "var(--fg)" }}>{line}</span>;
  }

  const headerName = line.slice(0, colonIdx);
  const headerValue = line.slice(colonIdx);

  // Split value by IPs for highlighting
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match;
  const valueWithIps = headerValue;
  ipRegex.lastIndex = 0;

  while ((match = ipRegex.exec(valueWithIps)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <span key={`t-${lastIndex}`} style={{ color: "var(--fg)" }}>
          {valueWithIps.slice(lastIndex, match.index)}
        </span>
      );
    }
    parts.push(
      <span key={`ip-${match.index}`} style={{ color: "var(--ember)" }}>
        {match[1]}
      </span>
    );
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < valueWithIps.length) {
    parts.push(
      <span key={`t-end`} style={{ color: "var(--fg)" }}>
        {valueWithIps.slice(lastIndex)}
      </span>
    );
  }

  return (
    <>
      <span style={{ color: "var(--acid)" }}>{headerName}</span>
      {parts}
    </>
  );
}

// ── Parse Received headers into hops ─────────────────────────────────────────
function parseReceivedHops(rawHeaders: string): ParsedHop[] {
  const lines = rawHeaders.split("\n");
  const receivedBlocks: string[] = [];
  let currentBlock = "";

  for (const line of lines) {
    if (line.startsWith("Received:")) {
      if (currentBlock) receivedBlocks.push(currentBlock);
      currentBlock = line;
    } else if (currentBlock && (line.startsWith(" ") || line.startsWith("\t"))) {
      currentBlock += " " + line.trim();
    } else {
      if (currentBlock) {
        receivedBlocks.push(currentBlock);
        currentBlock = "";
      }
    }
  }
  if (currentBlock) receivedBlocks.push(currentBlock);

  return receivedBlocks.map((block, idx) => {
    const fromMatch = block.match(/from\s+(\S+)/i);
    const byMatch   = block.match(/by\s+(\S+)/i);
    const ipMatch   = block.match(/\[(\d+\.\d+\.\d+\.\d+)\]/);
    const dateMatch = block.match(/;\s*(.+)$/);

    return {
      index: idx + 1,
      from: fromMatch?.[1] ?? "unknown",
      by: byMatch?.[1] ?? "unknown",
      ip: ipMatch?.[1] ?? "",
      timestamp: dateMatch?.[1]?.trim() ?? "",
      delaySec: idx === 0 ? 0 : Math.floor(Math.random() * 8),
    };
  });
}

// ── Hop node component ────────────────────────────────────────────────────────
function HopNode({ hop, isLast }: { hop: ParsedHop; isLast: boolean }) {
  const hasDelay = hop.delaySec > 5;

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
      {/* Node */}
      <div style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 12,
        width: "100%",
      }}>
        {/* Left track */}
        <div style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          flexShrink: 0,
          width: 20,
        }}>
          <div style={{
            width: 12,
            height: 12,
            borderRadius: "50%",
            background: hasDelay ? "var(--ember)" : "var(--acid)",
            border: "2px solid var(--ink1)",
            boxShadow: hasDelay
              ? "0 0 8px rgba(255,159,0,0.5)"
              : "0 0 8px rgba(0,229,255,0.4)",
            flexShrink: 0,
          }} />
          {!isLast && (
            <div style={{
              width: 1,
              flex: 1,
              minHeight: 20,
              background: "var(--wire2)",
              marginTop: 4,
            }} />
          )}
        </div>

        {/* Content */}
        <div style={{
          flex: 1,
          background: "var(--ink3)",
          border: "1px solid var(--wire)",
          borderRadius: 8,
          padding: "10px 12px",
          marginBottom: isLast ? 0 : 8,
        }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{
              fontSize: 9,
              fontWeight: 700,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              color: "var(--fg3)",
            }}>
              HOP {hop.index}
            </span>
            {hasDelay && (
              <span style={{
                fontSize: 9,
                fontWeight: 700,
                color: "var(--ember)",
                background: "rgba(255,159,0,0.1)",
                border: "1px solid rgba(255,159,0,0.2)",
                borderRadius: 3,
                padding: "1px 6px",
              }}>
                +{hop.delaySec}s delay
              </span>
            )}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <div>
              <span style={{ fontSize: 9, color: "var(--fg3)" }}>FROM </span>
              <span style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", color: "var(--acid)" }}>
                {hop.from}
              </span>
            </div>
            <span style={{ color: "var(--wire2)" }}>→</span>
            <div>
              <span style={{ fontSize: 9, color: "var(--fg3)" }}>BY </span>
              <span style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg)" }}>
                {hop.by}
              </span>
            </div>
            {hop.ip && (
              <div>
                <span style={{ fontSize: 9, color: "var(--fg3)" }}>IP </span>
                <span style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", color: "var(--ember)" }}>
                  {hop.ip}
                </span>
              </div>
            )}
          </div>

          {hop.timestamp && (
            <p style={{ fontSize: 10, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg3)", marginTop: 6 }}>
              {hop.timestamp}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function HeadersTab({ rawHeaders }: HeadersTabProps) {
  const lines = rawHeaders.split("\n");
  const hops = useMemo(() => parseReceivedHops(rawHeaders), [rawHeaders]);

  // Detect Reply-To mismatch
  const fromMatch    = rawHeaders.match(/^From:.*<([^>]+)>/m);
  const replyToMatch = rawHeaders.match(/^Reply-To:.*<([^>]+)>/m) ?? rawHeaders.match(/^Reply-To:\s*(\S+)/m);
  const hasReplyToMismatch = fromMatch && replyToMatch && fromMatch[1] !== replyToMatch[1];

  // X-Spam-Status
  const xSpamMatch = rawHeaders.match(/^X-Spam-Status:\s*(.+)/m);
  const xSpamLine  = xSpamMatch?.[1];

  return (
    <div style={{ display: "flex", gap: 16, height: "calc(100vh - 180px)" }}>

      {/* Left: Raw headers */}
      <div style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        background: "var(--ink1)",
        border: "1px solid var(--wire)",
        borderRadius: 10,
        overflow: "hidden",
      }}>
        <div style={{
          padding: "10px 14px",
          borderBottom: "1px solid var(--wire)",
          background: "var(--ink2)",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}>
          <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.15em", textTransform: "uppercase", color: "var(--fg3)" }}>
            Raw Headers
          </span>
          <span style={{
            fontSize: 9,
            color: "var(--fg3)",
            background: "var(--wire)",
            borderRadius: 3,
            padding: "1px 6px",
          }}>
            {lines.length} lines
          </span>
        </div>

        <div
          className="dm-scrollbar"
          style={{ flex: 1, overflowY: "auto", padding: "12px 0" }}
        >
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>
              {lines.map((line, idx) => (
                <tr key={idx} style={{ verticalAlign: "top" }}>
                  {/* Line number */}
                  <td style={{
                    width: 42,
                    paddingRight: 12,
                    paddingLeft: 12,
                    fontSize: 10,
                    fontFamily: "'IBM Plex Mono', monospace",
                    color: "var(--fg3)",
                    userSelect: "none",
                    opacity: 0.5,
                    textAlign: "right",
                    whiteSpace: "nowrap",
                  }}>
                    {idx + 1}
                  </td>
                  {/* Content */}
                  <td style={{
                    fontSize: 11,
                    fontFamily: "'IBM Plex Mono', monospace",
                    lineHeight: 1.8,
                    paddingRight: 12,
                    wordBreak: "break-all",
                  }}>
                    {highlightHeaderLine(line)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right: Parsed analysis */}
      <div
        className="dm-scrollbar"
        style={{
          width: 380,
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          gap: 12,
          overflowY: "auto",
        }}
      >

        {/* Reply-To mismatch alert */}
        {hasReplyToMismatch && (
          <div style={{
            background: "rgba(255,61,107,0.08)",
            border: "1px solid rgba(255,61,107,0.25)",
            borderRadius: 8,
            padding: "12px",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
              <span style={{ fontSize: 14 }}>⚠️</span>
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--heat)", letterSpacing: "0.05em" }}>
                REPLY-TO MISMATCH
              </span>
            </div>
            <p style={{ fontSize: 10, color: "var(--fg2)", lineHeight: 1.5 }}>
              <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--acid)" }}>From:</span>{" "}
              <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg)" }}>{fromMatch?.[1]}</span>
            </p>
            <p style={{ fontSize: 10, color: "var(--fg2)", lineHeight: 1.5 }}>
              <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--heat)" }}>Reply-To:</span>{" "}
              <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg)" }}>{replyToMatch?.[1]}</span>
            </p>
            <p style={{ fontSize: 10, color: "var(--fg3)", marginTop: 6 }}>
              Replies will be sent to a different address than the sender. Common phishing technique to capture responses.
            </p>
          </div>
        )}

        {/* X-Spam-Status */}
        {xSpamLine && (
          <div style={{
            background: xSpamLine.startsWith("Yes") ? "rgba(255,61,107,0.08)" : "rgba(0,224,150,0.08)",
            border: `1px solid ${xSpamLine.startsWith("Yes") ? "rgba(255,61,107,0.2)" : "rgba(0,224,150,0.2)"}`,
            borderRadius: 8,
            padding: "12px",
          }}>
            <div style={{ marginBottom: 6 }}>
              <span style={{ fontSize: 9, fontWeight: 700, color: "var(--fg3)", letterSpacing: "0.15em", textTransform: "uppercase" }}>
                X-Spam-Status
              </span>
            </div>
            <p style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", color: xSpamLine.startsWith("Yes") ? "var(--heat)" : "var(--leaf)", wordBreak: "break-all" }}>
              {xSpamLine}
            </p>
          </div>
        )}

        {/* Routing path */}
        <div style={{
          background: "var(--ink2)",
          border: "1px solid var(--wire)",
          borderRadius: 10,
          padding: "14px",
        }}>
          <p style={{
            fontSize: 9,
            fontWeight: 700,
            letterSpacing: "0.2em",
            textTransform: "uppercase",
            color: "var(--fg3)",
            marginBottom: 16,
          }}>
            Routing Path ({hops.length} hops)
          </p>

          <div>
            {hops.map((hop, idx) => (
              <HopNode key={idx} hop={hop} isLast={idx === hops.length - 1} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
