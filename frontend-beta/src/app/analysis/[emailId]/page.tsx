"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { AppShell } from "@/components/AppShell";
import { useAuthGuard } from "@/hooks/useAuthGuard";
import { getStatus, loadUploads, ApiError } from "@/lib/api";
import { formatUtcDateTime } from "@/lib/format";
import { MOCK_ANALYSIS } from "@/lib/mockAnalysis";
import DashboardSidebar from "@/components/dashboard/DashboardSidebar";
import OverviewTab from "@/components/dashboard/tabs/OverviewTab";
import HeadersTab from "@/components/dashboard/tabs/HeadersTab";
import NetworkTab from "@/components/dashboard/tabs/NetworkTab";
import SandboxTab from "@/components/dashboard/tabs/SandboxTab";
import GraphTab from "@/components/dashboard/tabs/GraphTab";
import ReportTab from "@/components/dashboard/tabs/ReportTab";
import ReasoningTab from "@/components/dashboard/tabs/ReasoningTab";
import type { StatusResponse, StatusStage, StatusValidation, StoredUpload } from "@/lib/types";

type TabId = "overview" | "headers" | "network" | "sandbox" | "graph" | "report" | "reasoning";

const TABS: { id: TabId; label: string }[] = [
  { id: "overview",  label: "Overview"  },
  { id: "headers",   label: "Headers"   },
  { id: "network",   label: "Network"   },
  { id: "sandbox",   label: "Sandbox"   },
  { id: "graph",     label: "Graph"     },
  { id: "report",    label: "Report"    },
  { id: "reasoning", label: "Reasoning" },
];

// ── Terminal component ─────────────────────────────────────────────────────────
interface TerminalProps {
  entries: typeof MOCK_ANALYSIS.terminal_log;
  onComplete: () => void;
}

const LEVEL_COLORS: Record<string, string> = {
  INFO:    "var(--acid)",
  WARN:    "var(--ember)",
  ERROR:   "var(--heat)",
  DEBUG:   "var(--fg3)",
  SUCCESS: "var(--leaf)",
};

function TerminalLog({ entries, onComplete }: TerminalProps) {
  const [displayedLines, setDisplayedLines] = useState<string[]>([]);
  const [currentLineIndex, setCurrentLineIndex] = useState(0);
  const [currentText, setCurrentText] = useState("");
  const [charIndex, setCharIndex]     = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const completedRef = useRef(false);

  const fullLines = entries.map(
    (e) => `[${e.ts}] [${e.level.padEnd(7)}] ${e.service.padEnd(12)} ${e.message}`
  );

  useEffect(() => {
    if (currentLineIndex >= fullLines.length) {
      if (!completedRef.current) {
        completedRef.current = true;
        setTimeout(onComplete, 800);
      }
      return;
    }

    const line  = fullLines[currentLineIndex];
    const timer = setTimeout(() => {
      if (charIndex < line.length) {
        setCurrentText(line.slice(0, charIndex + 1));
        setCharIndex((c) => c + 1);
      } else {
        setDisplayedLines((prev) => [...prev, line]);
        setCurrentText("");
        setCharIndex(0);
        setCurrentLineIndex((i) => i + 1);
      }
    }, charIndex === 0 ? 120 : 12);

    return () => clearTimeout(timer);
  }, [currentLineIndex, charIndex, fullLines, onComplete]);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [displayedLines, currentText]);

  const getLevelColor = (line: string): string => {
    for (const [lvl, color] of Object.entries(LEVEL_COLORS)) {
      if (line.includes(`[${lvl}`)) return color;
    }
    return "var(--fg2)";
  };

  return (
    <div style={{
      flex: 1,
      display: "flex",
      flexDirection: "column",
      background: "var(--ink1)",
      borderRadius: 10,
      border: "1px solid var(--wire)",
      overflow: "hidden",
    }}>
      {/* Terminal header bar */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "10px 14px",
        borderBottom: "1px solid var(--wire)",
        background: "var(--ink2)",
      }}>
        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#ff5f56" }} />
        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#ffbd2e" }} />
        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#27c93f" }} />
        <span style={{
          fontSize: 10,
          fontFamily: "'IBM Plex Mono', monospace",
          color: "var(--fg3)",
          marginLeft: 8,
        }}>
          DeepMail Analysis Engine — {MOCK_ANALYSIS.original_filename}
        </span>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6 }}>
          <motion.div
            animate={{ opacity: [1, 0.3, 1] }}
            transition={{ duration: 1, repeat: Infinity }}
            style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--acid)" }}
          />
          <span style={{ fontSize: 9, color: "var(--acid)", fontFamily: "'IBM Plex Mono', monospace" }}>
            ANALYZING
          </span>
        </div>
      </div>

      {/* Terminal output */}
      <div
        ref={containerRef}
        className="dm-scrollbar"
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "14px",
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11,
          lineHeight: 1.7,
        }}
      >
        {displayedLines.map((line, idx) => (
          <div key={idx} style={{ color: getLevelColor(line) }}>
            {line}
          </div>
        ))}

        {/* Current typing line */}
        {currentText && (
          <div style={{ color: getLevelColor(currentText) }}>
            {currentText}
            <motion.span
              animate={{ opacity: [1, 0] }}
              transition={{ duration: 0.5, repeat: Infinity }}
              style={{ color: "var(--acid)", marginLeft: 2 }}
            >
              ▋
            </motion.span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Scanning progress bar ──────────────────────────────────────────────────────
function ScanProgressBar({ progress }: { progress: number }) {
  return (
    <div style={{
      height: 2,
      background: "var(--wire)",
      position: "relative",
      overflow: "hidden",
    }}>
      <motion.div
        animate={{ width: `${progress}%` }}
        transition={{ duration: 0.4, ease: "easeOut" }}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          height: "100%",
          background: "var(--acid)",
          boxShadow: "0 0 8px var(--acid), 0 0 16px rgba(0,229,255,0.5)",
        }}
      />
    </div>
  );
}

// ── Top bar ───────────────────────────────────────────────────────────────────
function TopBar({
  real,
  mock,
  activeTab,
  onTabChange,
  showTabs,
}: {
  real: StatusResponse | null;
  mock: typeof MOCK_ANALYSIS;
  activeTab: TabId;
  onTabChange: (t: TabId) => void;
  showTabs: boolean;
}) {
  const filename = real?.email.original_filename ?? mock.original_filename;
  const uploadedAt = real?.email.uploaded_at ?? mock.uploaded_at;
  const hash = real?.email.sha256_hash ?? mock.sha256_hash;

  return (
    <div style={{
      position: "sticky",
      top: 0,
      zIndex: 20,
      background: "var(--ink1)",
      borderBottom: "1px solid var(--wire)",
    }}>
      {/* Email metadata strip */}
      <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 20px",
        flexWrap: "wrap",
        gap: 10,
      }}>
        {/* Left: file info */}
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: "var(--fg)" }}>
              {filename}
            </span>
            <span style={{ fontSize: 10, color: "var(--fg3)" }}>·</span>
            <span style={{
              fontSize: 10,
              fontFamily: "'IBM Plex Mono', monospace",
              color: "var(--fg3)",
            }}>
              From: <span style={{ color: "var(--fg2)" }}>{mock.from}</span>
            </span>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <span style={{ fontSize: 10, color: "var(--fg3)" }}>
              Subject: <span style={{ color: "var(--fg2)" }}>{mock.subject}</span>
            </span>
            <span style={{ fontSize: 10, color: "var(--fg3)", fontFamily: "'IBM Plex Mono', monospace" }}>
              {hash.slice(0, 16)}…
            </span>
          </div>
        </div>

        {/* Right: timestamp + score chip + verdict badge */}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 10,
            color: "var(--fg3)",
            letterSpacing: "0.04em",
          }}>
            {formatUtcDateTime(uploadedAt)}
          </span>
          {/* Score chip */}
          <span style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 13,
            fontWeight: 700,
            color: "var(--heat)",
            background: "rgba(255,61,107,0.10)",
            border: "1px solid rgba(255,61,107,0.30)",
            borderRadius: 6,
            padding: "4px 10px",
            letterSpacing: "0.04em",
          }}>
            {mock.threat_score}/100
          </span>
          {/* Verdict badge with pulse */}
          <span
            className={mock.verdict === "CRITICAL" ? "critical-pulse" : ""}
            style={{
              fontFamily: "'Space Grotesk', sans-serif",
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
              color: "var(--heat)",
              background: "rgba(255,61,107,0.12)",
              border: "1px solid var(--heat)",
              borderRadius: 4,
              padding: "5px 14px",
            }}
          >
            {mock.verdict}
          </span>
        </div>
      </div>

      {/* Tab bar */}
      {showTabs && (
        <div style={{
          display: "flex",
          alignItems: "center",
          borderTop: "1px solid var(--wire)",
          padding: "0 20px",
        }}>
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                style={{
                  padding: "10px 16px",
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  color: active ? "var(--fg)" : "var(--fg3)",
                  background: "none",
                  border: "none",
                  borderBottom: `2px solid ${active ? "var(--acid)" : "transparent"}`,
                  marginBottom: -1,
                  cursor: "pointer",
                  transition: "all 0.12s",
                }}
                onMouseEnter={(e) => {
                  if (!active) (e.currentTarget as HTMLButtonElement).style.color = "var(--fg2)";
                }}
                onMouseLeave={(e) => {
                  if (!active) (e.currentTarget as HTMLButtonElement).style.color = "var(--fg3)";
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Processing overlay ─────────────────────────────────────────────────────────
function ProcessingView({
  real,
  terminalEntries,
  progress,
  onComplete,
  onSkip,
}: {
  real: StatusResponse | null;
  terminalEntries: typeof MOCK_ANALYSIS.terminal_log;
  progress: number;
  onComplete: () => void;
  onSkip: () => void;
}) {
  return (
    <div style={{
      flex: 1,
      display: "flex",
      flexDirection: "column",
      position: "relative",
      overflow: "hidden",
    }}>
      {/* Scanning beam animation */}
      <div
        className="scan-beam"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          height: 2,
          background: "linear-gradient(90deg, transparent, var(--acid), transparent)",
          opacity: 0.03,
          pointerEvents: "none",
          zIndex: 1,
        }}
      />

      {/* Content */}
      <div style={{ flex: 1, padding: "20px", display: "flex", flexDirection: "column", gap: 16, position: "relative", zIndex: 2 }}>
        {/* Status header */}
        <div style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
        }}>
          <div>
            <p style={{ fontSize: 9, color: "var(--fg3)", letterSpacing: "0.2em", textTransform: "uppercase", marginBottom: 4 }}>
              Analysis In Progress
            </p>
            <p style={{ fontSize: 14, color: "var(--fg)", fontWeight: 600 }}>
              {real?.email.original_filename ?? MOCK_ANALYSIS.original_filename}
            </p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              background: "rgba(0,229,255,0.06)",
              border: "1px solid rgba(0,229,255,0.15)",
              borderRadius: 8,
              padding: "8px 14px",
            }}>
              <motion.div
                animate={{ scale: [1, 1.2, 1], opacity: [1, 0.6, 1] }}
                transition={{ duration: 1.2, repeat: Infinity }}
                style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--acid)" }}
              />
              <span style={{ fontSize: 11, color: "var(--acid)", fontFamily: "'IBM Plex Mono', monospace" }}>
                PROCESSING
              </span>
              <span style={{ fontSize: 14, fontWeight: 700, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg)" }}>
                {Math.round(progress)}%
              </span>
            </div>
            <button
              onClick={onSkip}
              style={{
                display: "flex", alignItems: "center", gap: 5,
                padding: "8px 12px",
                background: "var(--ink3)", border: "1px solid var(--wire2)",
                borderRadius: 8, cursor: "pointer",
                fontSize: 11, color: "var(--fg3)",
                fontFamily: "inherit",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLButtonElement).style.color = "var(--fg)";
                (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--wire3)";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLButtonElement).style.color = "var(--fg3)";
                (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--wire2)";
              }}
            >
              Skip
              <span
                className="material-symbols-rounded"
                style={{ fontSize: 14, fontVariationSettings: "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 24" }}
              >
                skip_next
              </span>
            </button>
          </div>
        </div>

        {/* Progress bar */}
        <div style={{ height: 4, background: "var(--wire)", borderRadius: 2, overflow: "hidden" }}>
          <motion.div
            animate={{ width: `${progress}%` }}
            transition={{ duration: 0.3 }}
            style={{
              height: "100%",
              background: "var(--acid)",
              borderRadius: 2,
              boxShadow: "0 0 10px rgba(0,229,255,0.5)",
            }}
          />
        </div>

        {/* Terminal */}
        <TerminalLog entries={terminalEntries} onComplete={onComplete} />
      </div>
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function AnalysisDetailPage() {
  useAuthGuard();

  const params  = useParams();
  const router  = useRouter();
  const emailId = params.emailId as string;

  const [realData, setRealData]         = useState<StatusResponse | null>(null);
  const [storedUpload, setStoredUpload] = useState<StoredUpload | undefined>(undefined);
  const [activeTab, setActiveTab]       = useState<TabId>("overview");
  const [showResults, setShowResults]   = useState(false);
  const [terminalProgress, setTerminalProgress] = useState(0);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Load from localStorage only on the client to avoid SSR/client hydration mismatch
  useEffect(() => {
    setStoredUpload(loadUploads().find((u) => u.email_id === emailId));
  }, [emailId]);

  const analysisData = {
    ...MOCK_ANALYSIS,
    original_filename: realData?.email.original_filename ?? storedUpload?.original_filename ?? MOCK_ANALYSIS.original_filename,
    sha256_hash:       realData?.email.sha256_hash       ?? storedUpload?.sha256_hash       ?? MOCK_ANALYSIS.sha256_hash,
    file_size_bytes:   realData?.email.file_size_bytes   ?? storedUpload?.file_size_bytes   ?? MOCK_ANALYSIS.file_size_bytes,
    uploaded_at:       realData?.email.uploaded_at       ?? storedUpload?.uploaded_at       ?? MOCK_ANALYSIS.uploaded_at,
  };

  const realStages: StatusStage[]           = realData?.stages      ?? [];
  const realValidations: StatusValidation[] = realData?.validations ?? [];
  const isProcessing = !showResults;

  const load = useCallback(async () => {
    try {
      const result = await getStatus(emailId);
      setRealData(result);
      return result;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        router.replace("/login");
        return null;
      }
      return null;
    }
  }, [emailId, router]);

  useEffect(() => {
    load();
    pollRef.current = setInterval(async () => {
      const r = await load();
      if (!r) return;
      if (["completed", "failed", "rejected"].includes(r.email.status)) {
        clearInterval(pollRef.current!);
      }
    }, 3000);
    return () => clearInterval(pollRef.current!);
  }, [load]);

  // Simulate progress while terminal runs
  useEffect(() => {
    if (showResults) return;
    const total = MOCK_ANALYSIS.terminal_log.length;
    // Progress advances relative to terminal completion
    // We'll animate it smoothly to ~95% while terminal runs
    const interval = setInterval(() => {
      setTerminalProgress(prev => {
        if (prev >= 95) { clearInterval(interval); return prev; }
        return prev + 100 / (total * 8);
      });
    }, 150);
    return () => clearInterval(interval);
  }, [showResults]);

  const handleTerminalComplete = useCallback(() => {
    setTerminalProgress(100);
    setTimeout(() => setShowResults(true), 400);
  }, []);

  const handleSkip = useCallback(() => {
    setTerminalProgress(100);
    setShowResults(true);
  }, []);

  return (
    <AppShell>
      <div
        className="dm-grid"
        style={{
          background: "var(--ink)",
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Scanning progress bar (top) */}
        {isProcessing && <ScanProgressBar progress={terminalProgress} />}

        {/* Top bar */}
        <TopBar
          real={realData}
          mock={analysisData}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          showTabs={showResults}
        />

        {/* Main layout */}
        <div style={{
          display: "flex",
          flex: 1,
          overflow: "hidden",
          height: "calc(100vh - 88px)",
        }}>

          {/* Left sidebar */}
          <DashboardSidebar
            data={analysisData}
            realStages={realStages}
            isProcessing={isProcessing}
          />

          {/* Main content */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1 }}
            className="dm-scrollbar"
            style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <AnimatePresence mode="wait">
              {isProcessing ? (
                <motion.div
                  key="processing"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  style={{ flex: 1, display: "flex", flexDirection: "column" }}
                >
                  <ProcessingView
                    real={realData}
                    terminalEntries={MOCK_ANALYSIS.terminal_log}
                    progress={terminalProgress}
                    onComplete={handleTerminalComplete}
                    onSkip={handleSkip}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="results"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  style={{ flex: 1 }}
                >
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeTab}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.15 }}
                      style={{ padding: "20px" }}
                    >
                      {activeTab === "overview" && (
                        <OverviewTab
                          data={analysisData}
                          realValidations={realValidations}
                        />
                      )}
                      {activeTab === "headers" && (
                        <HeadersTab rawHeaders={analysisData.raw_headers} />
                      )}
                      {activeTab === "network" && (
                        <NetworkTab ips={analysisData.ip_intelligence} />
                      )}
                      {activeTab === "sandbox" && (
                        <SandboxTab
                          urls={analysisData.url_results}
                          attachments={analysisData.attachments}
                        />
                      )}
                      {activeTab === "graph" && (
                        <GraphTab graphData={analysisData.graph_data} />
                      )}
                      {activeTab === "report" && (
                        <ReportTab data={analysisData} />
                      )}
                      {activeTab === "reasoning" && (
                        <ReasoningTab data={analysisData} />
                      )}
                    </motion.div>
                  </AnimatePresence>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      </div>
    </AppShell>
  );
}
