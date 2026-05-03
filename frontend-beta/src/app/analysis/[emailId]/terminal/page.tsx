"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getStatus } from "@/lib/api";
import { AppShell } from "@/components/AppShell";
import type { StatusResponse } from "@/lib/types";

const STAGE_LABELS: Record<string, string> = {
	parse:          "Parse Email",
	header:         "Header Analysis",
	dkim:           "DKIM Verification",
	geo:            "Geolocation",
	ip:             "IP Reputation",
	intel:          "Threat Intel",
	ioc:            "IOC Extraction",
	body:           "Body Analysis",
	sandbox_url:    "URL Sandbox",
	sandbox_file:   "File Sandbox",
	sandbox_dynamic:"Dynamic Analysis",
	hashdb:         "Hash Lookup",
	scoring:        "Threat Scoring",
	ml:             "ML Classification",
	graph:          "Graph Building",
	report:         "Report Generation",
};

type LogLine = { time: string; level: "info" | "ok" | "warn" | "error"; module: string; text: string };

function fmtBytes(b: number) {
	if (b < 1024) return `${b} B`;
	if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
	return `${(b / 1048576).toFixed(1)} MB`;
}

function fmtTs(iso: string | null) {
	if (!iso) return "--:--:--.---";
	const d = new Date(iso);
	const hh = String(d.getUTCHours()).padStart(2, "0");
	const mm = String(d.getUTCMinutes()).padStart(2, "0");
	const ss = String(d.getUTCSeconds()).padStart(2, "0");
	const ms = String(d.getUTCMilliseconds()).padStart(3, "0");
	return `${hh}:${mm}:${ss}.${ms}`;
}

function buildLog(data: StatusResponse): LogLine[] {
	const lines: LogLine[] = [];
	const t0 = fmtTs(data.email.uploaded_at);

	lines.push({ time: t0, level: "info", module: "pipeline", text: `Initializing analysis pipeline  email_id=${data.email.email_id}` });
	lines.push({ time: t0, level: "info", module: "ingress",  text: `File received: ${data.email.original_filename}  size=${fmtBytes(data.email.file_size_bytes)}` });
	lines.push({ time: t0, level: "info", module: "ingress",  text: `SHA-256: ${data.email.sha256_hash || "(computing…)"}` });

	const completedCount = data.stages.filter(s => s.status === "completed").length;
	const failedCount    = data.stages.filter(s => s.status === "failed").length;

	for (const stage of data.stages) {
		const label = STAGE_LABELS[stage.stage] ?? stage.stage;
		if (stage.status === "completed") {
			lines.push({ time: fmtTs(stage.started_at),   level: "info", module: stage.stage, text: `Starting ${label}…` });
			lines.push({ time: fmtTs(stage.completed_at), level: "ok",   module: stage.stage, text: `${label} completed  duration=${stage.duration_ms ?? "?"}ms` });
		} else if (stage.status === "failed") {
			lines.push({ time: fmtTs(stage.started_at), level: "info",  module: stage.stage, text: `Starting ${label}…` });
			lines.push({ time: fmtTs(stage.completed_at), level: "error", module: stage.stage, text: `FAILED: ${stage.error_message ?? "unknown error"}` });
		} else if (stage.status === "started") {
			lines.push({ time: fmtTs(stage.started_at), level: "info", module: stage.stage, text: `${label} in progress…` });
		}
	}

	const allPending = data.stages.every(s => s.status === "pending");
	if (allPending) {
		lines.push({ time: "...", level: "warn", module: "pipeline", text: "Pipeline queued — awaiting worker assignment" });
		lines.push({ time: "...", level: "info", module: "pipeline", text: `${data.stages.length} stages registered and ready` });
		for (const stage of data.stages) {
			const label = STAGE_LABELS[stage.stage] ?? stage.stage;
			lines.push({ time: "...", level: "info", module: stage.stage, text: `Stage registered: ${label}  status=PENDING` });
		}
	} else if (data.email.status === "completed") {
		lines.push({ time: fmtTs(data.email.completed_at), level: "ok", module: "pipeline", text: `Analysis complete  ${completedCount} stages passed  ${failedCount} failed` });
	}

	return lines;
}

const LEVEL_COLOR: Record<string, string> = {
	info:  "text-sky-400",
	ok:    "text-emerald-400",
	warn:  "text-amber-400",
	error: "text-red-400",
};

export default function TerminalPage() {
	const params  = useParams();
	const emailId = params.emailId as string;
	const [data, setData]     = useState<StatusResponse | null>(null);
	const [loading, setLoading] = useState(true);
	const [copied, setCopied]  = useState(false);
	const bottomRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		getStatus(emailId)
			.then(setData)
			.catch(() => {})
			.finally(() => setLoading(false));
	}, [emailId]);

	useEffect(() => {
		bottomRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [data]);

	const lines = data ? buildLog(data) : [];
	const completedCount = data?.stages.filter(s => s.status === "completed").length ?? 0;
	const failedCount    = data?.stages.filter(s => s.status === "failed").length ?? 0;
	const warnCount      = lines.filter(l => l.level === "warn").length;
	const errorCount     = lines.filter(l => l.level === "error").length;

	const copyLog = () => {
		const text = lines.map(l => `${l.time}  ${l.level.toUpperCase().padEnd(5)}  [${l.module}]  ${l.text}`).join("\n");
		navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
	};

	return (
		<AppShell>
			<div className="min-h-screen" style={{ background: "#020207" }}>
				{/* Header */}
				<div className="border-b border-white/[0.06] px-6 py-4 flex items-center justify-between"
					style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(20px)" }}>
					<nav className="flex items-center gap-1.5 text-xs text-white/25">
						<Link href="/analysis" className="hover:text-white/50 transition-colors">Archive</Link>
						<span className="material-symbols-outlined text-xs">chevron_right</span>
						<Link href={`/analysis/${emailId}`} className="hover:text-white/50 transition-colors">Analysis</Link>
						<span className="material-symbols-outlined text-xs">chevron_right</span>
						<span className="text-white/50">Terminal</span>
					</nav>
					<div className="flex items-center gap-2">
						<button onClick={copyLog}
							className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.08] text-[11px] text-white/40 hover:text-white/70 transition-all">
							<span className="material-symbols-outlined text-sm">{copied ? "check" : "content_copy"}</span>
							{copied ? "Copied" : "Copy"}
						</button>
						<Link href={`/analysis/${emailId}`}
							className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.08] text-[11px] text-white/40 hover:text-white/70 transition-all">
							<span className="material-symbols-outlined text-sm">arrow_back</span> Back
						</Link>
					</div>
				</div>

				<div className="p-6 space-y-5 max-w-6xl mx-auto">
					{/* Page title */}
					<div>
						<div className="flex items-center gap-2 mb-1.5">
							<span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
							<span className="text-[10px] uppercase tracking-[0.3em] text-white/30 font-medium">Pipeline Log</span>
						</div>
						<h1 className="text-2xl font-bold text-white tracking-tight font-display">Terminal Output</h1>
						<p className="text-white/30 text-xs mt-1 font-mono">{emailId}</p>
					</div>

					{/* Terminal window */}
					<div className="glass rounded-2xl overflow-hidden">
						{/* Window chrome */}
						<div className="px-5 py-3 border-b border-white/[0.06] flex items-center justify-between"
							style={{ background: "rgba(0,0,0,0.4)" }}>
							<div className="flex items-center gap-3">
								<div className="flex gap-1.5">
									<div className="w-3 h-3 rounded-full bg-red-500/60" />
									<div className="w-3 h-3 rounded-full bg-amber-500/60" />
									<div className="w-3 h-3 rounded-full bg-emerald-500/60" />
								</div>
								<span className="text-[10px] font-mono text-white/25">deepmail-worker — pipeline-output</span>
							</div>
							<span className="text-[10px] font-mono text-white/20">{lines.length} lines</span>
						</div>

						{/* Log content */}
						<div className="p-5 font-mono text-[11px] leading-relaxed overflow-x-auto max-h-[520px] overflow-y-auto"
							style={{ background: "rgba(0,0,0,0.5)" }}>
							{loading ? (
								<div className="flex items-center gap-2 text-white/30 py-4">
									<div className="w-3 h-3 rounded-full border border-white/20 border-t-violet-400 animate-spin" />
									<span>Loading pipeline log…</span>
								</div>
							) : lines.length === 0 ? (
								<div className="text-white/25 py-4">No log data available.</div>
							) : (
								lines.map((line, i) => (
									<div key={i} className="flex gap-3 py-0.5 hover:bg-white/[0.03] px-2 -mx-2 rounded transition-colors group">
										<span className="text-white/20 select-none w-6 text-right shrink-0 tabular-nums">{i + 1}</span>
										<span className="text-white/30 shrink-0 tabular-nums">{line.time}</span>
										<span className={`uppercase font-bold shrink-0 w-10 ${LEVEL_COLOR[line.level]}`}>
											{line.level === "ok" ? " OK " : line.level.slice(0, 4).toUpperCase()}
										</span>
										<span className="text-violet-400/50 shrink-0">[{line.module}]</span>
										<span className={line.level === "error" ? "text-red-300" : line.level === "warn" ? "text-amber-300" : line.level === "ok" ? "text-emerald-300/80" : "text-white/60"}>
											{line.text}
										</span>
									</div>
								))
							)}
							{/* blinking cursor */}
							{!loading && (
								<div className="flex gap-3 py-0.5 px-2">
									<span className="text-white/20 select-none w-6 text-right">{lines.length + 1}</span>
									<span className="text-emerald-400 animate-pulse">▊</span>
								</div>
							)}
							<div ref={bottomRef} />
						</div>
					</div>

					{/* Stats */}
					<div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
						{[
							{ icon: "timer",        label: "Duration",  value: data?.email.completed_at && data?.email.uploaded_at
								? `${((new Date(data.email.completed_at).getTime() - new Date(data.email.uploaded_at).getTime()) / 1000).toFixed(2)}s`
								: "—",
								color: "text-sky-400" },
							{ icon: "check_circle", label: "Completed", value: String(completedCount), color: "text-emerald-400" },
							{ icon: "warning",      label: "Warnings",  value: String(warnCount),      color: "text-amber-400"   },
							{ icon: "error",        label: "Errors",    value: String(errorCount + failedCount), color: "text-red-400" },
						].map(({ icon, label, value, color }) => (
							<div key={label} className="glass rounded-xl p-4 flex items-center gap-3">
								<span className={`material-symbols-outlined text-2xl ${color}`}>{icon}</span>
								<div>
									<p className={`text-xl font-bold font-display tabular-nums ${color}`}>{value}</p>
									<p className="text-[10px] uppercase tracking-wider text-white/25 font-bold">{label}</p>
								</div>
							</div>
						))}
					</div>
				</div>
			</div>
		</AppShell>
	);
}
