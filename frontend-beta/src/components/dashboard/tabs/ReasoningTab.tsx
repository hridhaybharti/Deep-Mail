"use client";

import type { MockAnalysis } from "@/lib/mockAnalysis";

interface ReasoningTabProps {
  data: MockAnalysis;
}

// ── Color helpers ─────────────────────────────────────────────────────────────

type StepStatus = "nominal" | "warning" | "critical" | "passed";
type FindingLevel = "critical" | "warning" | "info" | "success";

function stepTheme(status: StepStatus) {
  if (status === "critical") return {
    dot: "var(--heat)", dotBg: "rgba(255,61,107,0.14)", dotBorder: "rgba(255,61,107,0.45)",
    card: "rgba(255,61,107,0.03)", cardBorder: "rgba(255,61,107,0.14)",
    badge: "FLAGGED", badgeColor: "var(--heat)", badgeBg: "rgba(255,61,107,0.10)", badgeBorder: "rgba(255,61,107,0.28)",
  };
  if (status === "warning") return {
    dot: "var(--ember)", dotBg: "rgba(255,159,0,0.12)", dotBorder: "rgba(255,159,0,0.40)",
    card: "rgba(255,159,0,0.02)", cardBorder: "rgba(255,159,0,0.12)",
    badge: "WARN", badgeColor: "var(--ember)", badgeBg: "rgba(255,159,0,0.08)", badgeBorder: "rgba(255,159,0,0.25)",
  };
  if (status === "passed") return {
    dot: "var(--leaf)", dotBg: "rgba(0,224,150,0.12)", dotBorder: "rgba(0,224,150,0.40)",
    card: "rgba(0,224,150,0.02)", cardBorder: "rgba(0,224,150,0.12)",
    badge: "PASS", badgeColor: "var(--leaf)", badgeBg: "rgba(0,224,150,0.08)", badgeBorder: "rgba(0,224,150,0.25)",
  };
  return {
    dot: "var(--acid)", dotBg: "rgba(0,229,255,0.08)", dotBorder: "rgba(0,229,255,0.30)",
    card: "var(--ink2)", cardBorder: "var(--wire)",
    badge: "INFO", badgeColor: "var(--acid)", badgeBg: "rgba(0,229,255,0.06)", badgeBorder: "rgba(0,229,255,0.20)",
  };
}

function findingTheme(level: FindingLevel) {
  if (level === "critical") return { color: "var(--heat)", icon: "error",         bg: "rgba(255,61,107,0.06)", border: "rgba(255,61,107,0.15)" };
  if (level === "warning")  return { color: "var(--ember)", icon: "warning",       bg: "rgba(255,159,0,0.06)", border: "rgba(255,159,0,0.15)" };
  if (level === "success")  return { color: "var(--leaf)", icon: "check_circle",   bg: "rgba(0,224,150,0.06)", border: "rgba(0,224,150,0.15)" };
  return                           { color: "var(--acid)", icon: "info",            bg: "rgba(0,229,255,0.04)", border: "rgba(0,229,255,0.12)" };
}

function authResultTheme(result: string) {
  if (result === "PASS")     return { color: "var(--leaf)",  bg: "rgba(0,224,150,0.08)", border: "rgba(0,224,150,0.22)" };
  if (result === "FAIL")     return { color: "var(--heat)",  bg: "rgba(255,61,107,0.08)", border: "rgba(255,61,107,0.22)" };
  if (result === "SOFTFAIL") return { color: "var(--ember)", bg: "rgba(255,159,0,0.08)", border: "rgba(255,159,0,0.22)" };
  return                            { color: "var(--fg3)",   bg: "rgba(74,96,128,0.08)", border: "rgba(74,96,128,0.18)" };
}

// ── Small primitives ──────────────────────────────────────────────────────────

function EvidenceChip({ label, value, color, bg, border }: {
  label: string; value: string; color?: string; bg?: string; border?: string;
}) {
  return (
    <div style={{
      display: "flex", flexDirection: "column", gap: 3,
      padding: "6px 11px",
      background: bg ?? "var(--ink3)",
      border: `1px solid ${border ?? "var(--wire)"}`,
      borderRadius: 6, minWidth: 0,
    }}>
      <span style={{ fontSize: 8, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.12em", whiteSpace: "nowrap" }}>
        {label}
      </span>
      <span style={{
        fontSize: 11, fontFamily: "'IBM Plex Mono', monospace",
        color: color ?? "var(--fg2)", fontWeight: 600, whiteSpace: "nowrap",
      }}>
        {value}
      </span>
    </div>
  );
}

function SubLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 9, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.14em", marginBottom: 8 }}>
      {children}
    </div>
  );
}

function BodyText({ children }: { children: React.ReactNode }) {
  return (
    <p style={{ fontSize: 12, color: "var(--fg2)", lineHeight: 1.65 }}>
      {children}
    </p>
  );
}

function AuthResultRow({ protocol, result, detail }: {
  protocol: string; result: string; detail: string;
}) {
  const t = authResultTheme(result);
  return (
    <div style={{
      display: "grid", gridTemplateColumns: "56px 80px 1fr",
      gap: 10, alignItems: "flex-start",
      padding: "8px 10px",
      background: "var(--ink3)", border: "1px solid var(--wire)",
      borderRadius: 6, marginBottom: 5,
    }}>
      <span style={{
        fontSize: 10, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace",
        color: "var(--fg2)",
      }}>
        {protocol}
      </span>
      <span style={{
        fontSize: 9, fontWeight: 700, letterSpacing: "0.08em",
        textTransform: "uppercase", color: t.color,
        background: t.bg, border: `1px solid ${t.border}`,
        borderRadius: 3, padding: "2px 7px",
        display: "inline-block",
      }}>
        {result}
      </span>
      <span style={{
        fontSize: 10, color: "var(--fg3)",
        fontFamily: "'IBM Plex Mono', monospace",
        lineHeight: 1.5,
      }}>
        {detail}
      </span>
    </div>
  );
}

// ── Reasoning step card ───────────────────────────────────────────────────────

function ReasoningStep({
  number, icon, title, phase, status,
  duration, provider, isLast,
  finding, findingLevel, children,
}: {
  number: number;
  icon: string;
  title: string;
  phase: string;
  status: StepStatus;
  duration: number;
  provider?: string;
  isLast?: boolean;
  finding: string;
  findingLevel: FindingLevel;
  children: React.ReactNode;
}) {
  const st = stepTheme(status);
  const ft = findingTheme(findingLevel);
  const dur = duration >= 1000 ? `${(duration / 1000).toFixed(2)}s` : `${duration}ms`;

  return (
    <div style={{ display: "flex", gap: 0 }}>
      {/* Timeline column */}
      <div style={{ width: 52, flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center" }}>
        <div style={{
          width: 34, height: 34, borderRadius: "50%", flexShrink: 0, zIndex: 1,
          background: st.dotBg, border: `2px solid ${st.dotBorder}`,
          display: "flex", alignItems: "center", justifyContent: "center",
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11, fontWeight: 700, color: st.dot,
        }}>
          {number}
        </div>
        {!isLast && (
          <div style={{ width: 1, flex: 1, background: "var(--wire2)", minHeight: 24 }} />
        )}
      </div>

      {/* Card */}
      <div style={{ flex: 1, paddingLeft: 14, paddingBottom: isLast ? 0 : 20, minWidth: 0 }}>
        <div style={{
          background: st.card, border: `1px solid ${st.cardBorder}`,
          borderRadius: 10, overflow: "hidden",
        }}>
          {/* Header */}
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            padding: "11px 16px", borderBottom: "1px solid var(--wire)",
            flexWrap: "wrap", gap: 8,
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <span
                className="material-symbols-rounded"
                style={{
                  fontSize: 17, color: st.dot, flexShrink: 0,
                  fontVariationSettings: "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24",
                }}
              >
                {icon}
              </span>
              <div>
                <div style={{
                  fontSize: 13, fontWeight: 700, color: "var(--fg)",
                  fontFamily: "'Space Grotesk', sans-serif", lineHeight: 1.2,
                }}>
                  {title}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3 }}>
                  <span style={{ fontSize: 9, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
                    {phase}
                  </span>
                  {provider && (
                    <>
                      <span style={{ color: "var(--wire3)", fontSize: 9 }}>·</span>
                      <span style={{ fontSize: 9, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg3)" }}>
                        {provider}
                      </span>
                    </>
                  )}
                  <span style={{ color: "var(--wire3)", fontSize: 9 }}>·</span>
                  <span style={{ fontSize: 9, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg3)" }}>
                    {dur}
                  </span>
                </div>
              </div>
            </div>
            <span style={{
              fontSize: 9, fontWeight: 700, letterSpacing: "0.1em",
              textTransform: "uppercase", color: st.badgeColor,
              background: st.badgeBg, border: `1px solid ${st.badgeBorder}`,
              borderRadius: 4, padding: "3px 9px", flexShrink: 0,
            }}>
              {st.badge}
            </span>
          </div>

          {/* Body */}
          <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 14 }}>
            {children}
          </div>

          {/* Finding */}
          <div style={{
            margin: "0 16px 14px",
            padding: "8px 12px",
            background: ft.bg, border: `1px solid ${ft.border}`,
            borderRadius: 6, display: "flex", alignItems: "flex-start", gap: 8,
          }}>
            <span
              className="material-symbols-rounded"
              style={{
                fontSize: 14, color: ft.color, flexShrink: 0, marginTop: 1,
                fontVariationSettings: "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24",
              }}
            >
              {ft.icon}
            </span>
            <span style={{ fontSize: 11, color: ft.color, lineHeight: 1.6 }}>
              {finding}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Verdict threshold bar ─────────────────────────────────────────────────────

function VerdictThresholdBar({ score }: { score: number }) {
  const segments = [
    { label: "CLEAN",      start: 0,  end: 30,  color: "var(--leaf)",  bg: "rgba(0,224,150,0.15)" },
    { label: "SUSPICIOUS", start: 30, end: 60,  color: "var(--ember)", bg: "rgba(255,159,0,0.18)" },
    { label: "MALICIOUS",  start: 60, end: 90,  color: "var(--heat)",  bg: "rgba(255,61,107,0.18)" },
    { label: "CRITICAL",   start: 90, end: 100, color: "var(--heat)",  bg: "rgba(255,61,107,0.35)" },
  ];

  const pct = (score / 100) * 100;

  return (
    <div>
      <SubLabel>Verdict Threshold Scale</SubLabel>
      <div style={{ position: "relative", height: 32, borderRadius: 6, overflow: "hidden", display: "flex" }}>
        {segments.map((seg) => (
          <div
            key={seg.label}
            style={{
              flex: seg.end - seg.start,
              background: seg.bg,
              display: "flex", alignItems: "center", justifyContent: "center",
              borderRight: seg.end < 100 ? "1px solid var(--wire2)" : "none",
            }}
          >
            <span style={{ fontSize: 8, fontWeight: 700, letterSpacing: "0.1em", color: seg.color, textTransform: "uppercase" }}>
              {seg.label}
            </span>
          </div>
        ))}
        {/* Score marker */}
        <div style={{
          position: "absolute",
          left: `${pct}%`,
          top: 0, bottom: 0,
          width: 2,
          background: "var(--fg)",
          transform: "translateX(-50%)",
          boxShadow: "0 0 8px rgba(255,255,255,0.6)",
        }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
        {["0", "30", "60", "90", "100"].map((n) => (
          <span key={n} style={{ fontSize: 8, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg3)" }}>{n}</span>
        ))}
      </div>
      <p style={{ fontSize: 11, color: "var(--fg2)", marginTop: 8 }}>
        Score <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontWeight: 700, color: "var(--heat)", fontSize: 13 }}>{score}</span> falls in the{" "}
        <span style={{ color: "var(--heat)", fontWeight: 600 }}>CRITICAL</span> band (≥ 90).
      </p>
    </div>
  );
}

// ── Sub-score breakdown ───────────────────────────────────────────────────────

function SubScoreRow({ label, score, weight, contribution }: {
  label: string; score: number; weight: string; contribution: number;
}) {
  const color =
    score >= 90 ? "var(--heat)" :
    score >= 75 ? "var(--ember)" :
    score >= 50 ? "var(--volt)" : "var(--leaf)";

  return (
    <div style={{ display: "grid", gridTemplateColumns: "110px 1fr 50px 60px", gap: 10, alignItems: "center", marginBottom: 8 }}>
      <span style={{ fontSize: 10, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
        {label}
      </span>
      <div style={{ height: 6, background: "var(--wire)", borderRadius: 3, overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${score}%`, background: color, borderRadius: 3, transition: "width 1s ease" }} />
      </div>
      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, fontWeight: 700, color, textAlign: "right" }}>
        {score}
      </span>
      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: "var(--fg3)", textAlign: "right" }}>
        ×{weight}
      </span>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function ReasoningTab({ data }: ReasoningTabProps) {
  // Extract pipeline stage durations
  const stageMs = (stageName: string) =>
    data.pipeline_stages.find((s) => s.stage === stageName)?.duration_ms ?? 0;

  const authDuration = stageMs("dkim") + stageMs("spf") + stageMs("dmarc");
  const sandboxDuration = stageMs("sandbox_url") + stageMs("sandbox_file") + stageMs("sandbox_dynamic");

  const criticalIOCs = data.iocs.filter((i) => i.risk === "CRITICAL").length;
  const highIOCs     = data.iocs.filter((i) => i.risk === "HIGH").length;
  const phishingURLs = data.url_results.filter((u) => u.status === "PHISHING" || u.status === "MALWARE").length;
  const maliciousFiles = data.attachments.filter((a) => a.is_malicious).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>

      {/* ── Page header ── */}
      <div style={{
        background: "var(--ink2)", border: "1px solid var(--wire)",
        borderRadius: 10, padding: "16px 20px", marginBottom: 24,
        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12,
      }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span
              className="material-symbols-rounded"
              style={{ fontSize: 16, color: "var(--violet)", fontVariationSettings: "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24" }}
            >
              psychology
            </span>
            <span style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.18em", color: "var(--fg3)", fontWeight: 600 }}>
              Analysis Reasoning Chain
            </span>
          </div>
          <p style={{ fontSize: 12, color: "var(--fg3)", lineHeight: 1.5 }}>
            Step-by-step walkthrough of how each analysis phase processed this email and contributed to the final verdict.
          </p>
        </div>
        <div style={{
          display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flexShrink: 0,
        }}>
          <span style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 22, fontWeight: 700,
            color: "var(--heat)",
          }}>
            {data.threat_score}<span style={{ fontSize: 12, color: "var(--fg3)", fontWeight: 400 }}>/100</span>
          </span>
          <span style={{
            fontSize: 9, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase",
            color: "var(--heat)", background: "rgba(255,61,107,0.10)",
            border: "1px solid rgba(255,61,107,0.30)", borderRadius: 4, padding: "3px 10px",
          }}>
            {data.verdict}
          </span>
        </div>
      </div>

      {/* ── Reasoning steps ── */}

      {/* STEP 1 — Ingestion & Parsing */}
      <ReasoningStep
        number={1}
        icon="upload_file"
        title="File Ingestion & MIME Parsing"
        phase="Ingestion"
        status="nominal"
        duration={stageMs("parse")}
        finding="Email validated as RFC 5322 compliant. MIME tree decomposed: 2 body parts and 2 attachments detected and queued for downstream analysis."
        findingLevel="info"
      >
        <BodyText>
          The submitted <strong style={{ color: "var(--fg)" }}>.eml</strong> file was received by the ingestion worker and validated against RFC 5322 formatting rules. The MIME boundary was located, and the body was decomposed into parts. File integrity was confirmed via SHA-256 hash before entering the analysis pipeline.
        </BodyText>
        <div>
          <SubLabel>File Metadata</SubLabel>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <EvidenceChip label="Filename"   value={data.original_filename} />
            <EvidenceChip label="File Size"  value={`${(data.file_size_bytes / 1024).toFixed(1)} KB`} />
            <EvidenceChip label="MIME Parts" value="2" />
            <EvidenceChip label="Attachments" value={String(data.attachments.length)} />
            <EvidenceChip
              label="SHA-256 (truncated)"
              value={`${data.sha256_hash.slice(0, 20)}…`}
              color="var(--acid)"
            />
          </div>
        </div>
      </ReasoningStep>

      {/* STEP 2 — Authentication */}
      <ReasoningStep
        number={2}
        icon="verified_user"
        title="Email Authentication Chain"
        phase="Authentication"
        status="critical"
        duration={authDuration}
        provider="OpenDKIM · pyspf · OpenDMARC"
        finding={`All 3 authentication checks FAILED. DKIM signature was forged (key mismatch for d=paypal.com), SPF softfailed because the sending IP is not authorized, and DMARC rejected because neither alignment passed. Authentication sub-score: ${data.sub_scores.authentication}/100.`}
        findingLevel="critical"
      >
        <BodyText>
          Three independent protocols verify whether an email legitimately comes from the domain it claims. A single failure is suspicious; all three failing simultaneously is a strong indicator of spoofing or forgery.
        </BodyText>
        <div>
          <SubLabel>Protocol Results</SubLabel>
          {data.authentication.map((auth) => (
            <AuthResultRow
              key={auth.protocol}
              protocol={auth.protocol}
              result={auth.result}
              detail={auth.details}
            />
          ))}
        </div>
        <div>
          <SubLabel>Why This Matters</SubLabel>
          <BodyText>
            The <strong style={{ color: "var(--fg)" }}>DKIM</strong> signature references selector{" "}
            <code style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--acid)", fontSize: 11 }}>pp2026</code> at{" "}
            <code style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--acid)", fontSize: 11 }}>paypal.com</code> — a legitimate selector — but the cryptographic signature does not match that public key. This is a textbook header-injection forgery where the attacker sets{" "}
            <code style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--acid)", fontSize: 11 }}>d=paypal.com</code> in the DKIM header without possessing the private key. SPF additionally softfailed because the sending IP{" "}
            <code style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--heat)", fontSize: 11 }}>185.220.101.42</code> is not in the authorized sender list for{" "}
            <code style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--heat)", fontSize: 11 }}>paypal-secure-login.ru</code>.
          </BodyText>
        </div>
      </ReasoningStep>

      {/* STEP 3 — Identity & Spoofing */}
      <ReasoningStep
        number={3}
        icon="person_off"
        title="Sender Identity & Brand Spoofing"
        phase="Content Analysis"
        status="critical"
        duration={stageMs("header")}
        finding={`Brand impersonation confirmed. Display name "${data.from_name}" spoofs PayPal from a typosquatted domain. reply-to redirects responses to a separate phishing domain. Subject uses urgency manipulation.`}
        findingLevel="critical"
      >
        <BodyText>
          The identity analysis compares the visible sender name against the actual sending domain, checks for typosquatting against known brands, and flags reply-to address anomalies where responses would be sent to a different domain than the claimed sender.
        </BodyText>
        <div>
          <SubLabel>Identity Fields</SubLabel>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <EvidenceChip label="Display Name" value={data.from_name} color="var(--ember)" />
            <EvidenceChip label="From Address" value={data.from} color="var(--heat)" />
            <EvidenceChip label="Sending Domain" value={data.from_domain} color="var(--heat)" />
            {data.reply_to && <EvidenceChip label="Reply-To" value={data.reply_to} color="var(--heat)" />}
          </div>
        </div>
        <div>
          <SubLabel>Anomalies Detected</SubLabel>
          {[
            {
              label: "Typosquatting",
              text: `"${data.from_domain}" impersonates "paypal.com" by inserting "-secure-login.ru" to appear legitimate in quick glance.`,
              color: "var(--heat)",
            },
            {
              label: "Display Name Spoofing",
              text: `From name "${data.from_name}" references a trusted brand but the actual sending domain is unrelated.`,
              color: "var(--ember)",
            },
            {
              label: "Reply-To Mismatch",
              text: data.reply_to
                ? `Reply-to domain "${data.reply_to.split("@")[1]}" differs from the sending domain — replies would be harvested by a separate phishing infrastructure.`
                : "No reply-to anomaly.",
              color: "var(--ember)",
            },
            {
              label: "Subject Urgency",
              text: `"${data.subject}" uses [URGENT] and account compromise framing — a classic social engineering pressure tactic.`,
              color: "var(--fg3)",
            },
          ].map(({ label, text, color }) => (
            <div key={label} style={{
              display: "grid", gridTemplateColumns: "100px 1fr",
              gap: 10, padding: "7px 10px",
              background: "var(--ink3)", border: "1px solid var(--wire)",
              borderRadius: 6, marginBottom: 5,
            }}>
              <span style={{ fontSize: 9, fontWeight: 700, color, textTransform: "uppercase", letterSpacing: "0.07em" }}>
                {label}
              </span>
              <span style={{ fontSize: 11, color: "var(--fg3)", lineHeight: 1.5 }}>{text}</span>
            </div>
          ))}
        </div>
      </ReasoningStep>

      {/* STEP 4 — IOC Extraction */}
      <ReasoningStep
        number={4}
        icon="policy"
        title="IOC Extraction & Classification"
        phase="Content Analysis"
        status="critical"
        duration={stageMs("ioc") + stageMs("body")}
        finding={`${data.iocs.length} indicators of compromise extracted. ${criticalIOCs} CRITICAL, ${highIOCs} HIGH. All critical IOCs confirmed malicious by ≥2 external threat intelligence sources.`}
        findingLevel="critical"
      >
        <BodyText>
          The IOC extractor parses the email body, headers, and attachment metadata to identify URLs, IP addresses, domain names, and cryptographic hashes. Each IOC is normalized and cross-referenced against threat intelligence feeds.
        </BodyText>
        <div>
          <SubLabel>Extracted Indicators</SubLabel>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
            {(["URL", "IP", "DOMAIN", "HASH", "FILE", "EMAIL"] as const).map((type) => {
              const count = data.iocs.filter((i) => i.type === type).length;
              if (count === 0) return null;
              return (
                <EvidenceChip key={type} label={type} value={String(count)} />
              );
            })}
          </div>
          {data.iocs.slice(0, 5).map((ioc) => {
            const riskColor =
              ioc.risk === "CRITICAL" ? "var(--heat)" :
              ioc.risk === "HIGH"     ? "var(--ember)" :
              ioc.risk === "MEDIUM"   ? "var(--volt)" : "var(--fg3)";
            return (
              <div key={ioc.id} style={{
                display: "grid", gridTemplateColumns: "60px 1fr auto",
                gap: 8, padding: "7px 10px",
                background: "var(--ink3)", border: "1px solid var(--wire)",
                borderRadius: 6, marginBottom: 4, alignItems: "flex-start",
              }}>
                <span style={{ fontSize: 9, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.07em", paddingTop: 1 }}>
                  {ioc.type}
                </span>
                <span style={{
                  fontSize: 10, fontFamily: "'IBM Plex Mono', monospace",
                  color: "var(--fg2)", wordBreak: "break-all", lineHeight: 1.4,
                }}>
                  {ioc.indicator.length > 60 ? `${ioc.indicator.slice(0, 60)}…` : ioc.indicator}
                </span>
                <span style={{
                  fontSize: 9, fontWeight: 700, color: riskColor,
                  background: `${riskColor}18`,
                  border: `1px solid ${riskColor}44`,
                  borderRadius: 3, padding: "2px 6px",
                  whiteSpace: "nowrap",
                }}>
                  {ioc.risk}
                </span>
              </div>
            );
          })}
          {data.iocs.length > 5 && (
            <p style={{ fontSize: 10, color: "var(--fg3)", marginTop: 4 }}>
              +{data.iocs.length - 5} more indicators — see Overview tab for full list.
            </p>
          )}
        </div>
      </ReasoningStep>

      {/* STEP 5 — Threat Intelligence */}
      <ReasoningStep
        number={5}
        icon="travel_explore"
        title="Threat Intelligence Correlation"
        phase="Threat Intelligence"
        status="critical"
        duration={stageMs("geo") + stageMs("ip") + stageMs("intel")}
        provider="MaxMind · AbuseIPDB · VirusTotal"
        finding={`Primary infrastructure IP flagged as a Tor exit node with 87% abuse confidence and 54/94 antivirus detections. Network context confirms this is dedicated phishing infrastructure. Network sub-score: ${data.sub_scores.network}/100.`}
        findingLevel="critical"
      >
        <BodyText>
          Identified IP addresses are geo-located, checked against abuse databases, and queried against VirusTotal's engine aggregation. The geographic location and ASN ownership provide context about the hosting infrastructure.
        </BodyText>
        {data.ip_intelligence.map((ip) => {
          const lvlColor =
            ip.threat_level === "CRITICAL" ? "var(--heat)" :
            ip.threat_level === "HIGH"     ? "var(--ember)" : "var(--volt)";
          return (
            <div key={ip.ip} style={{
              background: "var(--ink3)", border: "1px solid var(--wire)",
              borderRadius: 8, overflow: "hidden", marginBottom: 8,
            }}>
              <div style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                padding: "8px 12px", borderBottom: "1px solid var(--wire)",
                background: ip.threat_level === "CRITICAL" ? "rgba(255,61,107,0.04)" : "transparent",
              }}>
                <span style={{
                  fontFamily: "'IBM Plex Mono', monospace", fontSize: 12,
                  fontWeight: 700, color: lvlColor,
                }}>
                  {ip.ip}
                </span>
                <div style={{ display: "flex", gap: 6 }}>
                  {ip.is_tor && (
                    <span style={{
                      fontSize: 9, fontWeight: 700, color: "var(--heat)",
                      background: "rgba(255,61,107,0.08)", border: "1px solid rgba(255,61,107,0.20)",
                      borderRadius: 3, padding: "2px 6px",
                    }}>TOR EXIT</span>
                  )}
                  {ip.is_proxy && (
                    <span style={{
                      fontSize: 9, fontWeight: 700, color: "var(--ember)",
                      background: "rgba(255,159,0,0.08)", border: "1px solid rgba(255,159,0,0.20)",
                      borderRadius: 3, padding: "2px 6px",
                    }}>PROXY</span>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "10px 12px" }}>
                <EvidenceChip label="Location"   value={`${ip.city}, ${ip.country}`} />
                <EvidenceChip label="ASN / Org"  value={ip.asn} />
                <EvidenceChip
                  label="AbuseIPDB"
                  value={`${ip.abuse_confidence}% confidence`}
                  color={ip.abuse_confidence > 70 ? "var(--heat)" : "var(--ember)"}
                  border={ip.abuse_confidence > 70 ? "rgba(255,61,107,0.22)" : undefined}
                />
                <EvidenceChip
                  label="VirusTotal"
                  value={`${ip.virustotal_detections}/${ip.virustotal_total} engines`}
                  color={ip.virustotal_detections > 20 ? "var(--heat)" : "var(--ember)"}
                  border={ip.virustotal_detections > 20 ? "rgba(255,61,107,0.22)" : undefined}
                />
                <EvidenceChip label="GreyNoise"  value={ip.greynoise_classification} />
              </div>
              {ip.tags.length > 0 && (
                <div style={{ padding: "0 12px 10px", display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {ip.tags.map((tag) => (
                    <span key={tag} style={{
                      fontSize: 9, color: "var(--fg3)",
                      background: "var(--ink2)", border: "1px solid var(--wire)",
                      borderRadius: 3, padding: "2px 6px",
                      fontFamily: "'IBM Plex Mono', monospace",
                    }}>
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </ReasoningStep>

      {/* STEP 6 — Sandbox Detonation */}
      <ReasoningStep
        number={6}
        icon="science"
        title="Sandbox Detonation & Behavioral Analysis"
        phase="Sandbox"
        status="critical"
        duration={sandboxDuration}
        provider="Firecracker VM · Cuckoo"
        finding={`Live detonation confirmed ${phishingURLs}/${data.url_results.length} URLs as active PHISHING or MALWARE. ${maliciousFiles} attachment detonated as FormBook stealer dropper with C2 beacon and persistence via Windows Run key. Sandbox sub-score: ${data.sub_scores.sandbox}/100.`}
        findingLevel="critical"
      >
        <BodyText>
          Each URL is visited in an isolated Firecracker VM with a full browser environment. Network traffic, JavaScript execution, and form interactions are recorded. Attachments are executed in a monitored Cuckoo sandbox where process tree, file system changes, and network calls are captured.
        </BodyText>

        {/* URL results */}
        <div>
          <SubLabel>URL Detonation Results ({data.url_results.length} URLs)</SubLabel>
          {data.url_results.map((url, i) => {
            const statusColor =
              url.status === "PHISHING" || url.status === "MALWARE" ? "var(--heat)" :
              url.status === "SUSPICIOUS" ? "var(--ember)" : "var(--leaf)";
            return (
              <div key={i} style={{
                display: "grid", gridTemplateColumns: "90px 1fr",
                gap: 8, padding: "6px 10px",
                background: "var(--ink3)", border: "1px solid var(--wire)",
                borderRadius: 6, marginBottom: 4, alignItems: "flex-start",
              }}>
                <span style={{
                  fontSize: 9, fontWeight: 700, color: statusColor,
                  background: `${statusColor}14`, border: `1px solid ${statusColor}33`,
                  borderRadius: 3, padding: "2px 5px",
                  textTransform: "uppercase", letterSpacing: "0.07em",
                  whiteSpace: "nowrap",
                }}>
                  {url.status_label}
                </span>
                <span style={{
                  fontSize: 10, fontFamily: "'IBM Plex Mono', monospace",
                  color: "var(--fg3)", wordBreak: "break-all", lineHeight: 1.4,
                }}>
                  {url.url.length > 70 ? `${url.url.slice(0, 70)}…` : url.url}
                </span>
              </div>
            );
          })}
        </div>

        {/* Malicious attachment behavior */}
        {data.attachments.filter((a) => a.is_malicious).map((att) => (
          <div key={att.filename}>
            <SubLabel>Malicious Attachment — {att.filename}</SubLabel>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              <EvidenceChip label="Verdict"    value="MALICIOUS" color="var(--heat)" border="rgba(255,61,107,0.22)" />
              <EvidenceChip label="Threat"     value={att.threat_name ?? "Unknown"} color="var(--heat)" />
              <EvidenceChip label="VT Engines" value={`${att.vt_detections}/${att.vt_total}`} color="var(--heat)" border="rgba(255,61,107,0.22)" />
            </div>
            {[
              { label: "Process Tree",       items: att.behavior.processes,          icon: "terminal",   color: "var(--acid)" },
              { label: "Network Calls",      items: att.behavior.network_calls,      icon: "wifi",       color: "var(--ember)" },
              { label: "File Modifications", items: att.behavior.file_modifications, icon: "folder_open",color: "var(--volt)" },
            ].map(({ label, items, icon, color }) => items.length > 0 && (
              <div key={label} style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 5 }}>
                  <span className="material-symbols-rounded" style={{ fontSize: 11, color, fontVariationSettings: "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 24" }}>
                    {icon}
                  </span>
                  <span style={{ fontSize: 9, color, textTransform: "uppercase", letterSpacing: "0.1em" }}>
                    {label}
                  </span>
                </div>
                {items.map((item, i) => (
                  <div key={i} style={{
                    fontSize: 10, fontFamily: "'IBM Plex Mono', monospace",
                    color: "var(--fg3)", padding: "3px 0",
                    borderBottom: i < items.length - 1 ? "1px solid var(--wire)" : "none",
                    lineHeight: 1.5, wordBreak: "break-all",
                  }}>
                    {item}
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
      </ReasoningStep>

      {/* STEP 7 — ML Classification */}
      <ReasoningStep
        number={7}
        icon="psychology"
        title="ML Model Classification"
        phase="Classification"
        status="critical"
        duration={stageMs("ml")}
        provider={data.ml_result.model_version}
        finding={`DeepMail BERT classifier output: ${data.ml_result.label} with ${data.ml_result.confidence}% confidence. All 7 high-weight features activated. ML result corroborates findings from authentication, sandbox, and threat intelligence phases.`}
        findingLevel="critical"
      >
        <BodyText>
          The ML pipeline feeds extracted features — authentication flags, header anomaly scores, IOC counts, sandbox behavioral indicators, and content analysis scores — into a fine-tuned BERT model trained on labeled phishing and benign email corpora.
        </BodyText>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <EvidenceChip
            label="Model"
            value={data.ml_result.model_version}
            color="var(--violet)"
          />
          <EvidenceChip
            label="Label"
            value={data.ml_result.label}
            color="var(--heat)"
            border="rgba(255,61,107,0.22)"
          />
          <EvidenceChip
            label="Confidence"
            value={`${data.ml_result.confidence}%`}
            color="var(--heat)"
            border="rgba(255,61,107,0.22)"
          />
        </div>
        <div>
          <SubLabel>Activated Feature Signals</SubLabel>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {data.ml_result.features_used.map((feat) => (
              <span key={feat} style={{
                fontSize: 10, fontFamily: "'IBM Plex Mono', monospace",
                color: "var(--violet)",
                background: "rgba(168,85,247,0.08)",
                border: "1px solid rgba(168,85,247,0.22)",
                borderRadius: 4, padding: "3px 9px",
              }}>
                {feat}
              </span>
            ))}
          </div>
        </div>
      </ReasoningStep>

      {/* STEP 8 — Score Aggregation & Verdict */}
      <ReasoningStep
        number={8}
        icon="score"
        title="Score Aggregation & Verdict Derivation"
        phase="Scoring"
        status="critical"
        duration={stageMs("scoring") + stageMs("hashdb")}
        isLast
        finding={`Final composite threat score: ${data.threat_score}/100. This exceeds the CRITICAL threshold of ≥90. Verdict: CRITICAL. All 4 analysis dimensions independently returned high-risk signals, and their convergence confirms a high-confidence phishing attack with active malware delivery.`}
        findingLevel="critical"
      >
        <BodyText>
          The scoring engine combines the four domain sub-scores using a weighted model. Each sub-score is independently derived from its analysis phase; the composite score represents the overall risk across authentication, content, network, and behavioral dimensions.
        </BodyText>

        <div>
          <SubLabel>Sub-Score Breakdown</SubLabel>
          <SubScoreRow label="Authentication" score={data.sub_scores.authentication} weight="0.25" contribution={data.sub_scores.authentication * 0.25} />
          <SubScoreRow label="Content"        score={data.sub_scores.content}        weight="0.25" contribution={data.sub_scores.content * 0.25} />
          <SubScoreRow label="Network"        score={data.sub_scores.network}        weight="0.25" contribution={data.sub_scores.network * 0.25} />
          <SubScoreRow label="Sandbox"        score={data.sub_scores.sandbox}        weight="0.25" contribution={data.sub_scores.sandbox * 0.25} />

          <div style={{
            display: "flex", alignItems: "center", justifyContent: "flex-end",
            gap: 10, marginTop: 12, paddingTop: 10,
            borderTop: "1px solid var(--wire)",
          }}>
            <span style={{ fontSize: 10, color: "var(--fg3)", textTransform: "uppercase", letterSpacing: "0.1em" }}>
              Composite Score
            </span>
            <span style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 22,
              fontWeight: 700, color: "var(--heat)",
            }}>
              {data.threat_score}
              <span style={{ fontSize: 12, color: "var(--fg3)", fontWeight: 400 }}>/100</span>
            </span>
          </div>
        </div>

        <VerdictThresholdBar score={data.threat_score} />

        {/* Verdict bands legend */}
        <div>
          <SubLabel>Verdict Decision Thresholds</SubLabel>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {[
              { label: "CLEAN",      range: "0 – 30",   color: "var(--leaf)",  bg: "rgba(0,224,150,0.08)",  border: "rgba(0,224,150,0.20)" },
              { label: "SUSPICIOUS", range: "31 – 60",  color: "var(--ember)", bg: "rgba(255,159,0,0.08)",  border: "rgba(255,159,0,0.20)" },
              { label: "MALICIOUS",  range: "61 – 89",  color: "var(--heat)",  bg: "rgba(255,61,107,0.08)", border: "rgba(255,61,107,0.20)" },
              { label: "CRITICAL",   range: "90 – 100", color: "var(--heat)",  bg: "rgba(255,61,107,0.15)", border: "rgba(255,61,107,0.35)" },
            ].map(({ label, range, color, bg, border }) => (
              <div key={label} style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                gap: 12, padding: "6px 12px",
                background: bg, border: `1px solid ${border}`,
                borderRadius: 6, flex: "1 1 120px",
              }}>
                <span style={{ fontSize: 10, fontWeight: 700, color, letterSpacing: "0.08em", textTransform: "uppercase" }}>
                  {label}
                </span>
                <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color }}>
                  {range}
                </span>
              </div>
            ))}
          </div>
        </div>
      </ReasoningStep>
    </div>
  );
}
