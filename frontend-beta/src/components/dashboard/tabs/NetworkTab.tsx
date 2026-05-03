"use client";

import type { IPIntelligence } from "@/lib/mockAnalysis";

interface NetworkTabProps {
  ips: IPIntelligence[];
}

// ── Color helpers ─────────────────────────────────────────────────────────────
function threatColor(level: IPIntelligence["threat_level"]): string {
  switch (level) {
    case "CRITICAL": return "var(--heat)";
    case "HIGH":     return "var(--ember)";
    case "MEDIUM":   return "#f0c040";
    case "LOW":      return "var(--volt)";
  }
}

function threatTopBorder(level: IPIntelligence["threat_level"]): string {
  switch (level) {
    case "CRITICAL": return "#ff3d6b";
    case "HIGH":     return "#ff9f00";
    case "MEDIUM":   return "#f0c040";
    case "LOW":      return "#00e096";
  }
}

function verdictStyle(level: IPIntelligence["threat_level"]): { color: string; bg: string; border: string } {
  switch (level) {
    case "CRITICAL": return { color: "#ff3d6b", bg: "rgba(255,61,107,0.12)",  border: "1px solid rgba(255,61,107,0.4)"  };
    case "HIGH":     return { color: "#ff9f00", bg: "rgba(255,159,0,0.12)",   border: "1px solid rgba(255,159,0,0.4)"   };
    case "MEDIUM":   return { color: "#f0c040", bg: "rgba(240,192,64,0.10)",  border: "1px solid rgba(240,192,64,0.35)" };
    case "LOW":      return { color: "#00e096", bg: "rgba(0,224,150,0.10)",   border: "1px solid rgba(0,224,150,0.30)"  };
  }
}

// ── Country flag ──────────────────────────────────────────────────────────────
function countryFlag(code: string): string {
  return code
    .toUpperCase()
    .split("")
    .map((c) => String.fromCodePoint(127397 + c.charCodeAt(0)))
    .join("");
}

// ── VT engine detection matrix ────────────────────────────────────────────────
function VTEngineGrid({ detected, total }: { detected: number; total: number }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
      {Array.from({ length: total }).map((_, i) => (
        <div
          key={i}
          style={{
            width: 8,
            height: 8,
            borderRadius: 1,
            background: i < detected ? "var(--heat)" : "var(--wire)",
          }}
        />
      ))}
    </div>
  );
}

// ── AbuseIPDB confidence bar ──────────────────────────────────────────────────
function AbuseBar({ value }: { value: number }) {
  return (
    <div>
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 9,
        color: "var(--fg3)",
        marginBottom: 6,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
      }}>
        <span>AbuseIPDB Confidence</span>
        <span style={{ color: "var(--heat)", fontWeight: 700 }}>{value}%</span>
      </div>
      <div style={{ height: 4, background: "var(--wire)", borderRadius: 2, overflow: "hidden" }}>
        <div style={{
          height: "100%",
          width: `${value}%`,
          background: "linear-gradient(90deg, #ff9f00, #ff3d6b)",
          borderRadius: 2,
          boxShadow: "0 0 6px rgba(255,61,107,0.4)",
        }} />
      </div>
    </div>
  );
}

// ── World map ─────────────────────────────────────────────────────────────────
function WorldMap({ ips }: { ips: IPIntelligence[] }) {
  function latLonToXY(lat: number, lon: number): [number, number] {
    return [((lon + 180) / 360) * 800, ((90 - lat) / 180) * 400];
  }

  return (
    <div style={{
      background: "var(--ink2)",
      border: "1px solid var(--wire)",
      borderRadius: 10,
      padding: "16px",
      marginBottom: 20,
    }}>
      <p style={{
        fontSize: 9,
        fontWeight: 700,
        letterSpacing: "0.2em",
        textTransform: "uppercase",
        color: "var(--fg3)",
        marginBottom: 12,
      }}>
        Geographic Distribution
      </p>

      <div style={{ position: "relative", width: "100%", paddingBottom: "50%" }}>
        <svg viewBox="0 0 800 400" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} fill="none">
          <rect width="800" height="400" fill="var(--ink1)" rx="6" />
          <path d="M60,60 L170,55 L190,80 L210,90 L220,130 L200,160 L185,195 L165,210 L140,200 L110,195 L85,180 L65,150 L55,120 Z" fill="var(--wire2)" opacity="0.7" />
          <path d="M145,215 L185,215 L195,240 L200,270 L190,310 L170,340 L150,345 L130,320 L120,290 L125,255 Z" fill="var(--wire2)" opacity="0.7" />
          <path d="M350,55 L420,50 L440,70 L450,90 L430,110 L400,120 L370,115 L345,105 L340,80 Z" fill="var(--wire2)" opacity="0.7" />
          <path d="M350,125 L415,120 L440,140 L455,180 L450,230 L430,260 L400,280 L370,270 L345,245 L335,200 L340,160 Z" fill="var(--wire2)" opacity="0.7" />
          <path d="M450,45 L640,40 L680,65 L700,90 L710,120 L680,150 L640,160 L590,155 L550,170 L510,160 L480,140 L455,120 L445,90 Z" fill="var(--wire2)" opacity="0.7" />
          <path d="M610,230 L680,225 L720,250 L730,280 L710,310 L670,320 L630,310 L605,285 L600,260 Z" fill="var(--wire2)" opacity="0.7" />
          {[0, 200, 400, 600, 800].map(x => (
            <line key={`v${x}`} x1={x} y1={0} x2={x} y2={400} stroke="var(--wire)" strokeWidth={0.5} opacity={0.5} />
          ))}
          {[0, 100, 200, 300, 400].map(y => (
            <line key={`h${y}`} x1={0} y1={y} x2={800} y2={y} stroke="var(--wire)" strokeWidth={0.5} opacity={0.5} />
          ))}
          {ips.map((ip) => {
            const [x, y] = latLonToXY(ip.lat, ip.lon);
            const color  = threatColor(ip.threat_level);
            return (
              <g key={ip.ip}>
                <circle cx={x} cy={y} r={12} fill="none" stroke={color} strokeWidth={1} opacity={0.25} />
                <circle cx={x} cy={y} r={8}  fill="none" stroke={color} strokeWidth={1} opacity={0.35} />
                <circle cx={x} cy={y} r={5}  fill={color} opacity={0.9}>
                  <title>{ip.ip} — {ip.country}</title>
                </circle>
                <text x={x + 8} y={y + 4} fontSize={8} fill={color} fontFamily="'IBM Plex Mono', monospace">{ip.ip}</text>
              </g>
            );
          })}
        </svg>
      </div>

      <div style={{ display: "flex", gap: 16, marginTop: 10 }}>
        {(["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const).map((level) => (
          <div key={level} style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <div style={{ width: 8, height: 8, borderRadius: "50%", background: threatColor(level) }} />
            <span style={{ fontSize: 10, color: "var(--fg3)", fontFamily: "'IBM Plex Mono', monospace" }}>{level}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── IP Card ───────────────────────────────────────────────────────────────────
function IPCard({ ip }: { ip: IPIntelligence }) {
  const topBorder = threatTopBorder(ip.threat_level);
  const vStyle    = verdictStyle(ip.threat_level);
  const torPorts  = [9001, 9050];
  const sshPorts  = [22];

  return (
    <div
      style={{
        background: "var(--ink2)",
        border: "1px solid var(--wire)",
        borderTop: `2px solid ${topBorder}`,
        borderRadius: 10,
        overflow: "hidden",
        transition: "transform 0.15s ease, box-shadow 0.15s ease",
      }}
      onMouseEnter={(e) => {
        const el = e.currentTarget as HTMLDivElement;
        el.style.transform = "translateY(-2px)";
        el.style.boxShadow = `0 4px 24px rgba(0,0,0,0.4)`;
      }}
      onMouseLeave={(e) => {
        const el = e.currentTarget as HTMLDivElement;
        el.style.transform = "translateY(0)";
        el.style.boxShadow = "none";
      }}
    >
      {/* Header */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "14px 18px",
        borderBottom: "1px solid var(--wire)",
        background: "var(--ink3)",
      }}>
        {ip.is_tor && (
          <span style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 8.5,
            fontWeight: 700,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            padding: "3px 8px",
            borderRadius: 3,
            color: "#ff3d6b",
            background: "rgba(255,61,107,0.1)",
            border: "1px solid rgba(255,61,107,0.3)",
            flexShrink: 0,
          }}>
            TOR EXIT
          </span>
        )}
        <span style={{
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 18,
          fontWeight: 600,
          color: "var(--fg)",
          flex: 1,
        }}>
          {ip.ip}
        </span>
        <span style={{
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: "0.1em",
          padding: "4px 10px",
          borderRadius: 4,
          color: vStyle.color,
          background: vStyle.bg,
          border: vStyle.border,
        }}>
          {ip.threat_level}
        </span>
      </div>

      {/* Meta grid */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "auto auto 1fr",
        gap: "12px 24px",
        padding: "14px 18px",
        borderBottom: "1px solid var(--wire)",
      }}>
        {[
          { label: "Location",     value: `${countryFlag(ip.country_code)} ${ip.city}, ${ip.country}`, mono: false },
          { label: "ASN",          value: ip.asn,  mono: true },
          { label: "Organization", value: ip.org,  mono: false },
        ].map(({ label, value, mono }) => (
          <div key={label}>
            <p style={{
              fontFamily: "'Space Grotesk', sans-serif",
              fontSize: 8,
              fontWeight: 700,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "var(--fg3)",
              marginBottom: 4,
            }}>
              {label}
            </p>
            <p style={{
              fontFamily: mono ? "'IBM Plex Mono', monospace" : "'Space Grotesk', sans-serif",
              fontSize: 12,
              color: "var(--fg)",
            }}>
              {value}
            </p>
          </div>
        ))}
      </div>

      {/* AbuseIPDB bar */}
      <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--wire)" }}>
        <AbuseBar value={ip.abuse_confidence} />
      </div>

      {/* VirusTotal engine grid */}
      <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--wire)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <span style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 8,
            fontWeight: 700,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: "var(--fg3)",
          }}>
            VirusTotal
          </span>
          <span style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 12,
            fontWeight: 700,
            color: ip.virustotal_detections > 0 ? "var(--heat)" : "var(--leaf)",
          }}>
            {ip.virustotal_detections}
            <span style={{ color: "var(--fg3)", fontWeight: 400 }}>/{ip.virustotal_total} engines</span>
          </span>
        </div>
        <VTEngineGrid detected={ip.virustotal_detections} total={ip.virustotal_total} />
      </div>

      {/* GreyNoise */}
      <div style={{ padding: "10px 18px", borderBottom: "1px solid var(--wire)" }}>
        <span style={{
          fontFamily: "'Space Grotesk', sans-serif",
          fontSize: 8,
          fontWeight: 700,
          letterSpacing: "0.14em",
          textTransform: "uppercase",
          color: "var(--fg3)",
          marginRight: 12,
        }}>
          GreyNoise
        </span>
        <span style={{
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11,
          fontWeight: 700,
          textTransform: "uppercase",
          color: ip.greynoise_classification === "malicious" ? "var(--heat)"
               : ip.greynoise_classification === "suspicious" ? "var(--ember)"
               : "var(--leaf)",
        }}>
          {ip.greynoise_classification}
        </span>
      </div>

      {/* Open ports */}
      {ip.shodan_ports.length > 0 && (
        <div style={{ padding: "12px 18px", borderBottom: ip.tags.length > 0 ? "1px solid var(--wire)" : "none" }}>
          <p style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 8,
            fontWeight: 700,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: "var(--fg3)",
            marginBottom: 8,
          }}>
            Open Ports
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 6px" }}>
            {ip.shodan_ports.map((port) => {
              const isTor = torPorts.includes(port);
              const isSsh = sshPorts.includes(port);
              return (
                <span key={port} style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 10,
                  fontWeight: 600,
                  padding: "3px 8px",
                  borderRadius: 4,
                  background: "var(--ink3)",
                  border: `1px solid ${isTor ? "rgba(255,61,107,0.3)" : isSsh ? "rgba(255,159,0,0.3)" : "var(--wire2)"}`,
                  color: isTor ? "var(--heat)" : isSsh ? "var(--ember)" : "var(--fg2)",
                }}>
                  {port}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Tags */}
      {ip.tags.length > 0 && (
        <div style={{ padding: "12px 18px" }}>
          <p style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 8,
            fontWeight: 700,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: "var(--fg3)",
            marginBottom: 8,
          }}>
            Tags
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 6px" }}>
            {ip.tags.map((tag) => (
              <span key={tag} style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 9,
                padding: "3px 8px",
                borderRadius: 3,
                background: "rgba(0,229,255,0.06)",
                border: "1px solid rgba(0,229,255,0.15)",
                color: "var(--fg2)",
              }}>
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function NetworkTab({ ips }: NetworkTabProps) {
  return (
    <div>
      <WorldMap ips={ips} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {ips.map((ip) => (
          <IPCard key={ip.ip} ip={ip} />
        ))}
      </div>
    </div>
  );
}
