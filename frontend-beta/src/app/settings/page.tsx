"use client";

import { useMemo, useState } from "react";
import { clearToken, getStoredToken, setToken } from "@/lib/api";
import { AppShell } from "@/components/AppShell";
import { useAuthGuard } from "@/hooks/useAuthGuard";

const TABS = ["Authentication", "API Keys", "Sandbox", "Notifications"] as const;
type Tab = typeof TABS[number];

export default function SettingsPage() {
	useAuthGuard();
	const [activeTab, setActiveTab] = useState<Tab>("Authentication");
	const [tokenInput, setTokenInput] = useState(() => getStoredToken() || "");
	const [saved, setSaved]   = useState(false);
	const [cleared, setCleared] = useState(false);
	const [showToken, setShowToken] = useState(false);

	const hasToken = useMemo(() => tokenInput.trim().length > 0, [tokenInput]);

	const onSave = () => {
		const trimmed = tokenInput.trim();
		if (!trimmed) return;
		setToken(trimmed);
		setSaved(true);
		setCleared(false);
		setTimeout(() => setSaved(false), 2500);
	};

	const onClear = () => {
		clearToken();
		setTokenInput("");
		setCleared(true);
		setSaved(false);
		setTimeout(() => setCleared(false), 2500);
	};

	return (
		<AppShell>
			<div className="min-h-screen" style={{ background: "#020207" }}>
				<div className="pointer-events-none fixed inset-0" style={{ background: "radial-gradient(ellipse 600px 400px at 80% 10%, rgba(139,92,246,0.04), transparent 60%)" }} />

				<div className="relative z-10 p-6 lg:p-8 max-w-5xl mx-auto space-y-6">

					{/* Header */}
					<div>
						<div className="flex items-center gap-2 mb-2">
							<span className="w-1.5 h-1.5 rounded-full bg-white/30" />
							<span className="text-[10px] uppercase tracking-[0.3em] text-white/30 font-medium">Configuration</span>
						</div>
						<h1 className="text-3xl font-bold text-white tracking-tight font-display">Settings</h1>
						<p className="text-white/30 mt-1 text-sm">Manage authentication and system preferences.</p>
					</div>

					<div className="grid grid-cols-1 md:grid-cols-4 gap-5">
						{/* Sidebar tabs */}
						<div className="md:col-span-1 space-y-1">
							{TABS.map((tab) => (
								<button
									key={tab}
									onClick={() => setActiveTab(tab)}
									className={`w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium transition-all ${
										activeTab === tab
											? "bg-white/[0.08] text-white border border-white/[0.12]"
											: "text-white/40 hover:text-white/70 hover:bg-white/[0.04]"
									}`}
								>
									{tab}
								</button>
							))}
						</div>

						{/* Content */}
						<div className="md:col-span-3">
							{activeTab === "Authentication" && (
								<div className="glass rounded-2xl p-6 space-y-6">
									<div>
										<h2 className="text-base font-semibold text-white/80 font-display">Bearer Token</h2>
										<p className="text-xs text-white/35 mt-1">
											JWT used for all API requests. Auto-injected in dev mode via{" "}
											<code className="text-violet-400 font-mono text-[11px]">NEXT_PUBLIC_DEV_JWT_TOKEN</code>.
										</p>
									</div>

									{/* Token status */}
									<div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/[0.07] bg-white/[0.03]">
										<div className={`w-2 h-2 rounded-full flex-shrink-0 ${hasToken ? "bg-emerald-400" : "bg-red-400"}`} />
										<span className="text-xs text-white/50">
											{hasToken ? "Token configured" : "No token — will redirect to login"}
										</span>
										{hasToken && (
											<span className="ml-auto text-[10px] font-mono text-white/25 truncate max-w-[140px]">
												{tokenInput.slice(0, 20)}…
											</span>
										)}
									</div>

									{/* Textarea */}
									<div className="space-y-2">
										<div className="flex items-center justify-between">
											<label className="text-[11px] font-semibold uppercase tracking-widest text-white/35">
												Token Value
											</label>
											<button
												onClick={() => setShowToken(v => !v)}
												className="text-[11px] text-white/30 hover:text-white/60 transition-colors flex items-center gap-1">
												<span className="material-symbols-outlined text-xs">{showToken ? "visibility_off" : "visibility"}</span>
												{showToken ? "Hide" : "Show"}
											</button>
										</div>
										<textarea
											value={showToken ? tokenInput : (tokenInput ? "•".repeat(Math.min(tokenInput.length, 60)) : "")}
											onChange={(e) => { if (showToken) setTokenInput(e.target.value); }}
											readOnly={!showToken}
											placeholder="eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9…"
											rows={4}
											className="w-full rounded-xl bg-black/40 border border-white/[0.08] px-4 py-3 text-xs text-white/70 font-mono placeholder-white/20 focus:outline-none focus:border-white/20 resize-none transition-colors"
										/>
									</div>

									{/* Actions */}
									<div className="flex flex-wrap items-center gap-3">
										<button
											onClick={onSave}
											disabled={!hasToken}
											className="px-5 py-2 rounded-xl bg-violet-500/20 border border-violet-400/30 text-violet-300 text-xs font-semibold uppercase tracking-wide hover:bg-violet-500/30 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
										>
											Save Token
										</button>
										<button
											onClick={onClear}
											className="px-5 py-2 rounded-xl bg-red-500/10 border border-red-400/20 text-red-300 text-xs font-semibold uppercase tracking-wide hover:bg-red-500/20 transition-all"
										>
											Clear Token
										</button>
										{saved && (
											<span className="flex items-center gap-1.5 text-xs text-emerald-400">
												<span className="material-symbols-outlined text-sm">check_circle</span>
												Saved successfully
											</span>
										)}
										{cleared && (
											<span className="flex items-center gap-1.5 text-xs text-red-400">
												<span className="material-symbols-outlined text-sm">delete</span>
												Token cleared
											</span>
										)}
									</div>
								</div>
							)}

							{activeTab !== "Authentication" && (
								<div className="glass rounded-2xl p-6 flex flex-col items-center gap-4 py-16">
									<div className="w-12 h-12 rounded-2xl border border-white/[0.06] bg-white/[0.02] flex items-center justify-center">
										<span className="material-symbols-outlined text-2xl text-white/15">construction</span>
									</div>
									<div className="text-center">
										<p className="text-sm text-white/35">{activeTab} settings</p>
										<p className="text-xs text-white/20 mt-1">Not yet configured for this deployment</p>
									</div>
								</div>
							)}
						</div>
					</div>

					{/* Environment info */}
					<div className="glass rounded-2xl p-5">
						<h3 className="text-xs font-semibold text-white/40 uppercase tracking-wider mb-4">Environment</h3>
						<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
							{[
								{ label: "API Endpoint", value: process.env.NEXT_PUBLIC_API_URL ?? "auto-detect" },
								{ label: "Dev Token",    value: process.env.NEXT_PUBLIC_DEV_JWT_TOKEN ? "Configured" : "Not set" },
								{ label: "Build",        value: process.env.NODE_ENV ?? "development" },
							].map(({ label, value }) => (
								<div key={label} className="px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.05]">
									<p className="text-[10px] uppercase tracking-wider text-white/25 mb-1">{label}</p>
									<p className="text-xs text-white/60 font-mono truncate">{value}</p>
								</div>
							))}
						</div>
					</div>
				</div>
			</div>
		</AppShell>
	);
}
