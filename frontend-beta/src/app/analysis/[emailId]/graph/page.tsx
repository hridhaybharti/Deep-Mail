"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getStatus } from "@/lib/api";
import { AppShell } from "@/components/AppShell";
import type { StatusResponse } from "@/lib/types";

const NODE_COLORS: Record<string, string> = {
	email:  "#8b5cf6",
	domain: "#34d399",
	ip:     "#22d3ee",
	url:    "#f59e0b",
	hash:   "#f87171",
};

export default function GraphPage() {
	const params = useParams();
	const emailId = params.emailId as string;
	const [data, setData] = useState<StatusResponse | null>(null);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		getStatus(emailId)
			.then(setData)
			.catch(() => {/* graceful */ })
			.finally(() => setLoading(false));
	}, [emailId]);

	const filename = data?.email.original_filename ?? "email";

	return (
		<AppShell>
			<div className="min-h-screen flex flex-col" style={{ background: "#020207" }}>
				{/* Header bar */}
				<div className="border-b border-white/[0.06] px-6 py-4 flex items-center justify-between"
					style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(20px)" }}>
					<nav className="flex items-center gap-1.5 text-xs text-white/25">
						<Link href="/analysis" className="hover:text-white/50 transition-colors">Archive</Link>
						<span className="material-symbols-outlined text-xs">chevron_right</span>
						<Link href={`/analysis/${emailId}`} className="hover:text-white/50 transition-colors">Analysis</Link>
						<span className="material-symbols-outlined text-xs">chevron_right</span>
						<span className="text-white/50">Graph View</span>
					</nav>
					<Link href={`/analysis/${emailId}`}
						className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.08] text-[11px] text-white/40 hover:text-white/70 transition-all">
						<span className="material-symbols-outlined text-sm">arrow_back</span> Back
					</Link>
				</div>

				{/* Main canvas */}
				<div className="flex-1 relative flex items-center justify-center p-8">
					{/* Ambient glow */}
					<div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 600px 400px at 50% 50%, rgba(139,92,246,0.06), transparent 70%)" }} />

					{loading ? (
						<div className="flex flex-col items-center gap-4">
							<div className="w-8 h-8 rounded-full border border-white/10 border-t-violet-400 animate-spin" />
							<p className="text-sm text-white/30">Loading graph data…</p>
						</div>
					) : (
						<div className="relative z-10 flex flex-col items-center gap-8 max-w-2xl w-full">

							{/* Central email node */}
							<div className="relative flex flex-col items-center gap-3">
								<div className="w-20 h-20 rounded-full border-2 flex items-center justify-center shadow-[0_0_40px_rgba(139,92,246,0.3)]"
									style={{ background: "rgba(139,92,246,0.15)", borderColor: NODE_COLORS.email }}>
									<span className="material-symbols-outlined text-3xl" style={{ color: NODE_COLORS.email }}>drafts</span>
								</div>
								<div className="text-center">
									<p className="text-sm font-semibold text-white/80 max-w-[200px] truncate">{filename}</p>
									<p className="text-[10px] text-white/30 font-mono mt-0.5">{emailId.slice(0, 12)}…</p>
								</div>
							</div>

							{/* Connecting lines visual */}
							<div className="grid grid-cols-3 gap-5 w-full">
								{[
									{ icon: "policy",      label: "Header Auth",  type: "domain", status: "pending" },
									{ icon: "dns",         label: "IP Addresses", type: "ip",     status: "pending" },
									{ icon: "link",        label: "URLs Found",   type: "url",    status: "pending" },
									{ icon: "fingerprint", label: "File Hashes",  type: "hash",   status: "pending" },
									{ icon: "search",      label: "IOC Network",  type: "email",  status: "pending" },
									{ icon: "hub",         label: "Threat Graph", type: "domain", status: "pending" },
								].map(({ icon, label, type, status }) => (
									<div key={label} className="flex flex-col items-center gap-2 p-4 rounded-2xl border border-white/[0.06] bg-white/[0.02]">
										<div className="w-10 h-10 rounded-full border flex items-center justify-center"
											style={{ borderColor: `${NODE_COLORS[type]}40`, background: `${NODE_COLORS[type]}12` }}>
											<span className="material-symbols-outlined text-lg" style={{ color: NODE_COLORS[type] }}>{icon}</span>
										</div>
										<p className="text-[11px] text-white/45 text-center">{label}</p>
										<span className="text-[9px] font-bold uppercase tracking-wider text-white/20 bg-white/[0.04] border border-white/[0.06] px-2 py-0.5 rounded-full">
											{status}
										</span>
									</div>
								))}
							</div>

							{/* Info panel */}
							<div className="w-full glass rounded-2xl p-5 flex items-start gap-4">
								<span className="material-symbols-outlined text-violet-400 text-xl flex-shrink-0 mt-0.5">info</span>
								<div>
									<p className="text-sm font-medium text-white/60">Graph data requires analysis completion</p>
									<p className="text-xs text-white/30 mt-1 leading-relaxed">
										Once the IOC extraction, IP reputation, and URL sandbox pipeline stages complete,
										the full threat relationship graph will be rendered here with interactive nodes.
									</p>
									<Link href={`/analysis/${emailId}`}
										className="inline-flex items-center gap-1.5 mt-3 text-xs text-violet-400 hover:text-violet-300 transition-colors">
										<span className="material-symbols-outlined text-sm">account_tree</span>
										View pipeline status
									</Link>
								</div>
							</div>

							{/* Legend */}
							<div className="flex items-center gap-5 flex-wrap justify-center">
								{Object.entries(NODE_COLORS).map(([type, color]) => (
									<div key={type} className="flex items-center gap-1.5">
										<div className="w-2 h-2 rounded-full" style={{ background: color }} />
										<span className="text-[10px] text-white/30 uppercase tracking-wider capitalize">{type}</span>
									</div>
								))}
							</div>
						</div>
					)}
				</div>
			</div>
		</AppShell>
	);
}
