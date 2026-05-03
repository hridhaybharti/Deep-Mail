"use client";

import { useState, useEffect } from "react";
import { AppShell } from "@/components/AppShell";
import { useAuthGuard } from "@/hooks/useAuthGuard";

function getClockTime(): string {
	const now = new Date();
	const ms  = String(now.getMilliseconds()).padStart(3, "0");
	return `${now.toLocaleTimeString("en-US", { hour12: false })}.${ms}`;
}

const BOOT_LOGS = [
	"[SYS]  Initializing Sentinel Sandbox Environment v2.4.1",
	"[SYS]  Allocating isolated memory pool…",
	"[OK]   Memory pool allocated: 4096 MB",
	"[SYS]  Loading Windows 11 API stubs…",
	"[OK]   API hooks injected successfully",
	"[NET]  Disabling external network routing…",
	"[OK]   Network isolated — loopback only",
	"[SCAN] Standing by for detonation payload (awaiting queue…)",
];

export default function SandboxPage() {
	useAuthGuard();
	const [logs, setLogs]           = useState<string[]>([]);
	const [clockTime, setClockTime] = useState("00:00:00.000");

	useEffect(() => {
		setClockTime(getClockTime());
		const id = setInterval(() => setClockTime(getClockTime()), 200);
		return () => clearInterval(id);
	}, []);

	useEffect(() => {
		setLogs([]);
		let k = 0;
		const id = setInterval(() => {
			if (k < BOOT_LOGS.length) {
				setLogs(prev => [...prev, BOOT_LOGS[k++]]);
			} else {
				clearInterval(id);
			}
		}, 750);
		return () => clearInterval(id);
	}, []);

	const logColor = (line: string) => {
		if (line.startsWith("[OK]"))   return "text-emerald-400";
		if (line.startsWith("[NET]"))  return "text-cyan-400";
		if (line.startsWith("[SCAN]")) return "text-amber-400";
		return "text-white/55";
	};

	return (
		<AppShell>
			<div className="min-h-screen" style={{ background: "#020207" }}>
				<div className="pointer-events-none fixed inset-0" style={{ background: "radial-gradient(ellipse 600px 400px at 70% 20%, rgba(6,182,212,0.04), transparent 60%)" }} />

				<div className="relative z-10 p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
					{/* Header */}
					<div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
						<div>
							<div className="flex items-center gap-2 mb-2">
								<span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
								<span className="text-[10px] uppercase tracking-[0.3em] text-white/30 font-medium">Dynamic Analysis</span>
							</div>
							<h1 className="text-3xl font-bold text-white tracking-tight font-display">
								Sandbox <span className="text-cyan-400">Environment</span>
							</h1>
							<p className="text-white/30 mt-1 text-sm">Real-time isolated environment for analyzing execution behavior.</p>
						</div>
						<div className="flex items-center gap-3">
							<div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-white/[0.08] bg-white/[0.03]">
								<span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
								<span className="text-[10px] uppercase tracking-wider font-bold text-white/50">Cluster Online</span>
							</div>
							<button className="h-9 px-4 rounded-xl border border-white/[0.08] bg-white/[0.03] text-xs font-semibold text-white/40 hover:text-white/70 transition-all">
								Force Reset
							</button>
						</div>
					</div>

					<div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
						{/* Terminal */}
						<div className="lg:col-span-2 glass rounded-2xl overflow-hidden flex flex-col h-[480px]">
							{/* Window chrome */}
							<div className="px-5 py-3 border-b border-white/[0.06] flex items-center justify-between"
								style={{ background: "rgba(0,0,0,0.4)" }}>
								<div className="flex items-center gap-3">
									<div className="flex gap-1.5">
										<div className="w-3 h-3 rounded-full bg-red-500/60" />
										<div className="w-3 h-3 rounded-full bg-amber-500/60" />
										<div className="w-3 h-3 rounded-full bg-emerald-500/60" />
									</div>
									<span className="text-[10px] font-mono text-white/25">sentinel_tty1</span>
								</div>
							</div>

							{/* Log content */}
							<div className="p-5 flex-1 overflow-y-auto font-mono text-[11px] space-y-1.5"
								style={{ background: "rgba(0,0,0,0.6)" }}>
								{logs.map((log, i) => (
									<div key={i} className="flex gap-4">
										<span className="text-white/20 shrink-0 tabular-nums">{clockTime}</span>
										<span className={logColor(log)}>{log}</span>
									</div>
								))}
								<div className="flex gap-4">
									<span className="text-white/20 shrink-0 tabular-nums">{clockTime}</span>
									<span className="text-emerald-400 animate-pulse">▊</span>
								</div>
							</div>
						</div>

						{/* Side panels */}
						<div className="space-y-4">
							{/* VM metrics */}
							<div className="glass rounded-2xl p-5 space-y-4">
								<h3 className="text-xs font-semibold text-white/40 uppercase tracking-wider">VM Metrics</h3>
								{[
									{ label: "CPU Usage",  value: "12%",           pct: 12, color: "from-sky-500 to-cyan-400"       },
									{ label: "RAM Usage",  value: "1.2 GB / 4 GB", pct: 30, color: "from-violet-500 to-purple-400"  },
									{ label: "Disk I/O",   value: "0 MB/s",         pct: 0,  color: "from-emerald-500 to-teal-400"  },
								].map(({ label, value, pct, color }) => (
									<div key={label}>
										<div className="flex justify-between text-xs mb-1.5">
											<span className="text-white/35">{label}</span>
											<span className="text-white/60 font-mono tabular-nums">{value}</span>
										</div>
										<div className="h-1 bg-white/10 rounded-full overflow-hidden">
											<div className={`h-full bg-gradient-to-r ${color} rounded-full`} style={{ width: `${pct}%` }} />
										</div>
									</div>
								))}
							</div>

							{/* Active modules */}
							<div className="glass rounded-2xl p-5 space-y-3">
								<h3 className="text-xs font-semibold text-white/40 uppercase tracking-wider">Active Modules</h3>
								<div className="space-y-2">
									{["Filesystem Hooks", "Registry Monitor", "Network Pcap"].map((mod) => (
										<div key={mod} className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.03] border border-white/[0.06]">
											<span className="text-xs text-white/55">{mod}</span>
											<span className="material-symbols-outlined text-emerald-400 text-sm">check_circle</span>
										</div>
									))}
								</div>
							</div>
						</div>
					</div>
				</div>
			</div>
		</AppShell>
	);
}
