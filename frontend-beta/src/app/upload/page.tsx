"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { uploadFile, getStatus, saveUpload, ApiError } from "@/lib/api";
import { FileUpload } from "@/components/ui/file-upload";
import { useAuthGuard } from "@/hooks/useAuthGuard";
import { AppShell } from "@/components/AppShell";
import type { StatusValidation } from "@/lib/types";
import {
	type GmailToken,
	type GmailMessage,
	type MessagesPage,
	GmailAuthError,
	getGmailAuthUrl,
	saveGmailToken,
	loadGmailToken,
	clearGmailToken,
	listMessages,
	fetchRawEmail,
	formatGmailDate,
} from "@/lib/gmail";

const PIPELINE_GROUPS = [
	{
		label: "Ingestion",
		dot: "#60a5fa",
		stages: [{ key: "parse", label: "Parse Email", icon: "drafts" }],
	},
	{
		label: "Authentication",
		dot: "#a855f7",
		stages: [
			{ key: "header", label: "Header Analysis", icon: "policy" },
			{ key: "dkim", label: "DKIM Verification", icon: "verified" },
		],
	},
	{
		label: "Threat Intelligence",
		dot: "#ff9f00",
		stages: [
			{ key: "geo", label: "Geolocation", icon: "location_on" },
			{ key: "ip", label: "IP Reputation", icon: "dns" },
			{ key: "intel", label: "Threat Intel", icon: "security" },
		],
	},
	{
		label: "Content Analysis",
		dot: "#ff3d6b",
		stages: [
			{ key: "ioc", label: "IOC Extraction", icon: "search" },
			{ key: "body", label: "Body Analysis", icon: "phishing" },
		],
	},
	{
		label: "Sandbox",
		dot: "#ff9f00",
		stages: [
			{ key: "sandbox_url", label: "URL Sandbox", icon: "link" },
			{ key: "sandbox_file", label: "File Sandbox", icon: "attachment" },
			{ key: "sandbox_dynamic", label: "Dynamic Analysis", icon: "science" },
		],
	},
	{
		label: "Classification",
		dot: "#00e096",
		stages: [
			{ key: "hashdb", label: "Hash Lookup", icon: "fingerprint" },
			{ key: "scoring", label: "Threat Scoring", icon: "speed" },
			{ key: "ml", label: "ML Classification", icon: "psychology" },
		],
	},
	{
		label: "Reporting",
		dot: "#00e5ff",
		stages: [
			{ key: "graph", label: "Graph Building", icon: "hub" },
			{ key: "report", label: "Report Generation", icon: "summarize" },
		],
	},
];

function formatFileSize(bytes: number) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isOfflineError(msg: string) {
	const lower = msg.toLowerCase();
	return (
		lower.includes("failed to fetch") ||
		lower.includes("unable to reach") ||
		lower.includes("networkerror when") ||
		lower.includes("econnrefused") ||
		lower.includes("err_connection_refused")
	);
}

const VALIDATION_LABELS: Record<string, string> = {
	extension: "File Extension",
	size: "File Size",
	magic_bytes: "Magic Bytes",
	path_traversal: "Path Safety",
	mime_type: "MIME Type",
};

// ── Full-screen analysis loader ────────────────────────────────────────────────
function AnalysisLoader({ validations }: { validations: StatusValidation[] }) {
	const [visibleCount, setVisibleCount] = useState(0);

	useEffect(() => {
		if (validations.length === 0) return;
		const timers = validations.map((_, i) =>
			setTimeout(() => setVisibleCount(i + 1), 400 + i * 450),
		);
		return () => timers.forEach(clearTimeout);
	}, [validations.length]);

	const allDone = validations.length > 0 && visibleCount >= validations.length;
	const allPassed = validations.every((v) => v.passed);

	return (
		<motion.div
			initial={{ opacity: 0 }}
			animate={{ opacity: 1 }}
			className="fixed inset-0 z-50 flex flex-col items-center justify-center px-6"
			style={{ background: "rgba(2,2,7,0.97)", backdropFilter: "blur(24px)" }}
		>
			<div
				className="pointer-events-none absolute inset-0"
				style={{
					background:
						"radial-gradient(ellipse 600px 400px at 50% 45%, rgba(139,92,246,0.08), transparent 70%)",
				}}
			/>
			<div className="relative z-10 w-full max-w-sm space-y-6">
				<div className="flex flex-col items-center gap-4">
					<div className="relative w-16 h-16">
						<div className="absolute inset-0 rounded-full border border-white/[0.06]" />
						{allDone ? (
							<motion.div
								className={`absolute inset-0 rounded-full border-2 ${allPassed ? "border-emerald-400/50" : "border-red-400/50"}`}
								initial={{ scale: 0.85, opacity: 0 }}
								animate={{ scale: 1, opacity: 1 }}
								transition={{ type: "spring", stiffness: 260, damping: 22 }}
							/>
						) : (
							<motion.div
								className="absolute inset-0 rounded-full border-2 border-transparent border-t-violet-400"
								animate={{ rotate: 360 }}
								transition={{ duration: 1.1, ease: "linear", repeat: Infinity }}
							/>
						)}
						<div className="absolute inset-0 flex items-center justify-center">
							{allDone ? (
								<motion.span
									className={`material-symbols-outlined text-2xl ${allPassed ? "text-emerald-400" : "text-red-400"}`}
									initial={{ scale: 0 }}
									animate={{ scale: 1 }}
									transition={{ type: "spring", delay: 0.1 }}
								>
									{allPassed ? "check" : "close"}
								</motion.span>
							) : (
								<span className="material-symbols-outlined text-violet-400 text-2xl">
									shield_with_heart
								</span>
							)}
						</div>
					</div>
					<div className="text-center">
						<h3 className="text-lg font-semibold text-white font-display">
							{validations.length === 0
								? "Uploading…"
								: allDone
									? allPassed
										? "Validation Complete"
										: "Validation Failed"
									: "Running Security Checks"}
						</h3>
						<p className="text-sm text-white/35 mt-1">
							{validations.length === 0
								? "Sending file to analysis engine"
								: allDone
									? allPassed
										? "File queued for deep analysis"
										: "One or more checks failed"
									: `${visibleCount} of ${validations.length} checks complete`}
						</p>
					</div>
				</div>
				{validations.length > 0 && (
					<div className="space-y-2">
						{validations.slice(0, visibleCount).map((v) => (
							<motion.div
								key={v.step}
								initial={{ opacity: 0, y: 8 }}
								animate={{ opacity: 1, y: 0 }}
								transition={{ duration: 0.2 }}
								className={`flex items-center gap-3 px-4 py-2.5 rounded-xl border ${v.passed ? "bg-emerald-400/5 border-emerald-400/15" : "bg-red-400/5 border-red-400/15"}`}
							>
								<span
									className={`material-symbols-outlined text-base flex-shrink-0 ${v.passed ? "text-emerald-400" : "text-red-400"}`}
								>
									{v.passed ? "check_circle" : "cancel"}
								</span>
								<span className="text-sm text-white/70 flex-1">
									{VALIDATION_LABELS[v.step] ?? v.step}
								</span>
								{v.detail && (
									<span className="text-[10px] font-mono text-white/30">{v.detail}</span>
								)}
							</motion.div>
						))}
						{validations.slice(visibleCount).map((v) => (
							<div
								key={v.step}
								className="flex items-center gap-3 px-4 py-2.5 rounded-xl border border-white/[0.05] bg-white/[0.02]"
							>
								<div className="w-4 h-4 rounded-full border border-white/20 flex items-center justify-center flex-shrink-0">
									<div className="w-1 h-1 rounded-full bg-white/20" />
								</div>
								<span className="text-sm text-white/25 flex-1">
									{VALIDATION_LABELS[v.step] ?? v.step}
								</span>
							</div>
						))}
					</div>
				)}
				{allDone && (
					<motion.p
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						className="text-center text-[11px] text-white/25"
					>
						Redirecting to analysis…
					</motion.p>
				)}
			</div>
		</motion.div>
	);
}

// ── Gmail inbox panel ──────────────────────────────────────────────────────────

interface GmailPanelProps {
	onAnalyze: (file: File) => Promise<void>;
}

function GmailPanel({ onAnalyze }: GmailPanelProps) {
	const [token, setToken] = useState<GmailToken | null>(null);
	const [page, setPage] = useState<MessagesPage>({ messages: [] });
	const [pageHistory, setPageHistory] = useState<string[]>([]); // stack of pageTokens for "back"
	const [loading, setLoading] = useState(false);
	const [search, setSearch] = useState("");
	const [analyzingId, setAnalyzingId] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [exchanging, setExchanging] = useState(false);
	const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const clientConfigured = !!process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

	// On mount: check URL for OAuth callback, or load saved token
	useEffect(() => {
		const params = new URLSearchParams(window.location.search);
		const code = params.get("code");
		const state = params.get("state");

		if (code && state === "gmail") {
			window.history.replaceState({}, "", "/upload");
			setExchanging(true);

			fetch("/api/gmail/exchange", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					code,
					redirectUri: `${window.location.origin}/upload`,
				}),
			})
				.then((r) => r.json())
				.then((data: { access_token?: string; refresh_token?: string; expires_in?: number; error?: string }) => {
					if (data.error) throw new Error(data.error);
					const t: GmailToken = {
						access_token: data.access_token!,
						refresh_token: data.refresh_token,
						expires_at: Date.now() + (data.expires_in ?? 3600) * 1000,
					};
					saveGmailToken(t);
					setToken(t);
				})
				.catch((err: Error) => setError(err.message))
				.finally(() => setExchanging(false));
			return;
		}

		const saved = loadGmailToken();
		if (saved) setToken(saved);
	}, []);

	const fetchPage = useCallback(
		async (q: string, pageToken?: string) => {
			if (!token) return;
			setLoading(true);
			setError(null);
			try {
				const result = await listMessages(token.access_token, q || "in:inbox", pageToken);
				setPage(result);
			} catch (err) {
				if (err instanceof GmailAuthError) {
					clearGmailToken();
					setToken(null);
					setError("Session expired. Please reconnect Gmail.");
				} else {
					setError(err instanceof Error ? err.message : "Failed to load inbox");
				}
			} finally {
				setLoading(false);
			}
		},
		[token],
	);

	// Load first page when token appears
	useEffect(() => {
		if (token) fetchPage(search);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [token]);

	const handleSearchChange = (value: string) => {
		setSearch(value);
		if (searchTimer.current) clearTimeout(searchTimer.current);
		searchTimer.current = setTimeout(() => {
			setPageHistory([]);
			fetchPage(value);
		}, 400);
	};

	const handleNextPage = () => {
		if (!page.nextPageToken) return;
		setPageHistory((h) => [...h, ""]); // push current position
		fetchPage(search, page.nextPageToken);
	};

	const handlePrevPage = () => {
		const prev = pageHistory[pageHistory.length - 2];
		setPageHistory((h) => h.slice(0, -1));
		fetchPage(search, prev);
	};

	const handleAnalyze = async (msg: GmailMessage) => {
		if (!token) return;
		setAnalyzingId(msg.id);
		setError(null);
		try {
			const safe = msg.subject.replace(/[/\\:*?"<>|]/g, "_").slice(0, 80);
			const file = await fetchRawEmail(token.access_token, msg.id, `${safe}.eml`);
			await onAnalyze(file);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to fetch email");
		} finally {
			setAnalyzingId(null);
		}
	};

	const handleConnect = () => {
		try {
			const url = getGmailAuthUrl(`${window.location.origin}/upload`);
			window.location.href = url;
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to build auth URL");
		}
	};

	// ── Not configured ───────────────────────────────────────────────────────
	if (!clientConfigured) {
		return (
			<div
				style={{
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					gap: 12,
					padding: "32px 20px",
					textAlign: "center",
				}}
			>
				<span
					className="material-symbols-rounded"
					style={{ fontSize: 40, color: "var(--fg3)" }}
				>
					settings
				</span>
				<p style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 14, color: "var(--fg2)", fontWeight: 600 }}>
					Gmail integration not configured
				</p>
				<p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "var(--fg3)", lineHeight: 1.6, maxWidth: 280 }}>
					Set <code style={{ color: "var(--acid)" }}>NEXT_PUBLIC_GOOGLE_CLIENT_ID</code> and{" "}
					<code style={{ color: "var(--acid)" }}>GOOGLE_CLIENT_SECRET</code> in{" "}
					<code style={{ color: "var(--fg2)" }}>.env.local</code>
				</p>
			</div>
		);
	}

	// ── Exchanging code ──────────────────────────────────────────────────────
	if (exchanging) {
		return (
			<div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, padding: "32px 20px" }}>
				<motion.div
					className="w-10 h-10 rounded-full border-2 border-transparent border-t-[--acid]"
					animate={{ rotate: 360 }}
					transition={{ duration: 1, ease: "linear", repeat: Infinity }}
					style={{ borderTopColor: "var(--acid)" }}
				/>
				<p style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 13, color: "var(--fg2)" }}>
					Connecting Gmail…
				</p>
			</div>
		);
	}

	// ── Not connected ────────────────────────────────────────────────────────
	if (!token) {
		return (
			<div
				style={{
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					gap: 20,
					padding: "28px 16px",
					textAlign: "center",
				}}
			>
				{/* Gmail icon */}
				<div
					style={{
						width: 64,
						height: 64,
						borderRadius: 16,
						background: "var(--ink3)",
						border: "1px solid var(--wire)",
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
					}}
				>
					<span
						className="material-symbols-rounded"
						style={{ fontSize: 32, color: "var(--fg3)", fontVariationSettings: "'FILL' 1" }}
					>
						mail
					</span>
				</div>

				<div>
					<p style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 15, fontWeight: 600, color: "var(--fg)" }}>
						Connect Gmail
					</p>
					<p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "var(--fg3)", marginTop: 6, lineHeight: 1.6 }}>
						Browse your inbox and analyze emails
						<br />
						without downloading them first
					</p>
				</div>

				<button
					onClick={handleConnect}
					style={{
						display: "flex",
						alignItems: "center",
						gap: 8,
						padding: "10px 20px",
						background: "var(--ink3)",
						border: "1px solid var(--wire2)",
						borderRadius: 8,
						cursor: "pointer",
						fontFamily: "'Space Grotesk', sans-serif",
						fontSize: 13,
						fontWeight: 600,
						color: "var(--fg)",
						transition: "all 0.15s ease",
					}}
					onMouseEnter={(e) => {
						const el = e.currentTarget;
						el.style.background = "var(--ink4)";
						el.style.borderColor = "var(--wire3)";
					}}
					onMouseLeave={(e) => {
						const el = e.currentTarget;
						el.style.background = "var(--ink3)";
						el.style.borderColor = "var(--wire2)";
					}}
				>
					<svg width="16" height="16" viewBox="0 0 24 24" fill="none">
						<path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
						<path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
						<path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
						<path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
					</svg>
					Sign in with Google
				</button>

				<p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: "var(--fg3)" }}>
					Read-only access · No emails stored
				</p>

				{error && (
					<p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "var(--heat)", background: "rgba(255,61,107,0.08)", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,61,107,0.2)" }}>
						{error}
					</p>
				)}
			</div>
		);
	}

	// ── Connected inbox ──────────────────────────────────────────────────────
	return (
		<div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
			{/* Toolbar */}
			<div style={{ display: "flex", gap: 8, alignItems: "center" }}>
				{/* Search */}
				<div style={{ flex: 1, position: "relative" }}>
					<span
						className="material-symbols-rounded"
						style={{
							position: "absolute",
							left: 10,
							top: "50%",
							transform: "translateY(-50%)",
							fontSize: 15,
							color: "var(--fg3)",
							pointerEvents: "none",
						}}
					>
						search
					</span>
					<input
						type="text"
						placeholder="Search inbox…"
						value={search}
						onChange={(e) => handleSearchChange(e.target.value)}
						style={{
							width: "100%",
							paddingLeft: 32,
							paddingRight: 12,
							paddingTop: 8,
							paddingBottom: 8,
							background: "var(--ink3)",
							border: "1px solid var(--wire)",
							borderRadius: 8,
							color: "var(--fg)",
							fontFamily: "'IBM Plex Mono', monospace",
							fontSize: 12,
							outline: "none",
							boxSizing: "border-box",
							transition: "border-color 0.15s ease",
						}}
						onFocus={(e) => (e.target.style.borderColor = "rgba(0,229,255,0.4)")}
						onBlur={(e) => (e.target.style.borderColor = "var(--wire)")}
					/>
				</div>

				{/* Disconnect */}
				<button
					onClick={() => { clearGmailToken(); setToken(null); setPage({ messages: [] }); }}
					title="Disconnect Gmail"
					style={{
						padding: "8px 10px",
						background: "var(--ink3)",
						border: "1px solid var(--wire)",
						borderRadius: 8,
						cursor: "pointer",
						color: "var(--fg3)",
						display: "flex",
						alignItems: "center",
						transition: "all 0.15s ease",
					}}
					onMouseEnter={(e) => {
						const el = e.currentTarget;
						el.style.color = "var(--heat)";
						el.style.borderColor = "rgba(255,61,107,0.3)";
					}}
					onMouseLeave={(e) => {
						const el = e.currentTarget;
						el.style.color = "var(--fg3)";
						el.style.borderColor = "var(--wire)";
					}}
				>
					<span className="material-symbols-rounded" style={{ fontSize: 15 }}>logout</span>
				</button>
			</div>

			{/* Error */}
			{error && (
				<p style={{
					fontFamily: "'IBM Plex Mono', monospace",
					fontSize: 11,
					color: "var(--heat)",
					background: "rgba(255,61,107,0.08)",
					padding: "8px 12px",
					borderRadius: 6,
					border: "1px solid rgba(255,61,107,0.2)",
				}}>
					{error}
				</p>
			)}

			{/* Loading spinner */}
			{loading && (
				<div style={{ display: "flex", justifyContent: "center", padding: "24px 0" }}>
					<motion.div
						className="w-8 h-8 rounded-full border-2 border-transparent"
						style={{ borderTopColor: "var(--acid)" }}
						animate={{ rotate: 360 }}
						transition={{ duration: 1, ease: "linear", repeat: Infinity }}
					/>
				</div>
			)}

			{/* Empty state */}
			{!loading && page.messages.length === 0 && (
				<div style={{ textAlign: "center", padding: "24px 0", color: "var(--fg3)", fontFamily: "'IBM Plex Mono', monospace", fontSize: 12 }}>
					No emails found
				</div>
			)}

			{/* Email rows */}
			{!loading && page.messages.length > 0 && (
				<div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
					{page.messages.map((msg, i) => (
						<GmailRow
							key={msg.id}
							msg={msg}
							index={i}
							analyzing={analyzingId === msg.id}
							disabled={analyzingId !== null}
							onAnalyze={() => handleAnalyze(msg)}
						/>
					))}
				</div>
			)}

			{/* Pagination */}
			{!loading && (pageHistory.length > 0 || page.nextPageToken) && (
				<div style={{ display: "flex", gap: 8, justifyContent: "flex-end", paddingTop: 4 }}>
					{pageHistory.length > 0 && (
						<button onClick={handlePrevPage} style={paginationBtnStyle}>
							<span className="material-symbols-rounded" style={{ fontSize: 14 }}>chevron_left</span>
							Prev
						</button>
					)}
					{page.nextPageToken && (
						<button onClick={handleNextPage} style={paginationBtnStyle}>
							Next
							<span className="material-symbols-rounded" style={{ fontSize: 14 }}>chevron_right</span>
						</button>
					)}
				</div>
			)}
		</div>
	);
}

const paginationBtnStyle: React.CSSProperties = {
	display: "flex",
	alignItems: "center",
	gap: 4,
	padding: "5px 10px",
	background: "var(--ink3)",
	border: "1px solid var(--wire)",
	borderRadius: 6,
	cursor: "pointer",
	fontFamily: "'Space Grotesk', sans-serif",
	fontSize: 11,
	fontWeight: 600,
	color: "var(--fg3)",
};

// ── Single Gmail email row ─────────────────────────────────────────────────────

interface GmailRowProps {
	msg: GmailMessage;
	index: number;
	analyzing: boolean;
	disabled: boolean;
	onAnalyze: () => void;
}

function GmailRow({ msg, index, analyzing, disabled, onAnalyze }: GmailRowProps) {
	const [hovered, setHovered] = useState(false);

	return (
		<div
			onMouseEnter={() => setHovered(true)}
			onMouseLeave={() => setHovered(false)}
			style={{
				display: "grid",
				gridTemplateColumns: "1fr auto",
				alignItems: "center",
				gap: 8,
				padding: "9px 10px",
				background: hovered ? "var(--ink3)" : "transparent",
				border: "1px solid",
				borderColor: hovered ? "var(--wire2)" : "transparent",
				borderRadius: 8,
				transition: "all 0.12s ease",
				animation: `cardSlideIn 0.25s ease-out both`,
				animationDelay: `${index * 40}ms`,
				cursor: "default",
			}}
		>
			{/* Info */}
			<div style={{ minWidth: 0 }}>
				<div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
					{/* Sender avatar */}
					<div style={{
						width: 22,
						height: 22,
						borderRadius: "50%",
						background: "var(--ink4)",
						border: "1px solid var(--wire)",
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
						flexShrink: 0,
						fontFamily: "'Space Grotesk', sans-serif",
						fontSize: 9,
						fontWeight: 700,
						color: "var(--fg2)",
					}}>
						{msg.fromName.slice(0, 1).toUpperCase()}
					</div>
					<span style={{
						fontFamily: "'Space Grotesk', sans-serif",
						fontSize: 12,
						fontWeight: 600,
						color: "var(--fg)",
						overflow: "hidden",
						textOverflow: "ellipsis",
						whiteSpace: "nowrap",
						maxWidth: 160,
					}}>
						{msg.fromName}
					</span>
					<span style={{
						fontFamily: "'IBM Plex Mono', monospace",
						fontSize: 10,
						color: "var(--fg3)",
						marginLeft: "auto",
						flexShrink: 0,
					}}>
						{formatGmailDate(msg.date)}
					</span>
				</div>
				<p style={{
					fontFamily: "'Space Grotesk', sans-serif",
					fontSize: 11,
					color: "var(--fg2)",
					overflow: "hidden",
					textOverflow: "ellipsis",
					whiteSpace: "nowrap",
					paddingLeft: 30,
				}}>
					{msg.subject}
				</p>
				{msg.snippet && (
					<p style={{
						fontFamily: "'IBM Plex Mono', monospace",
						fontSize: 10,
						color: "var(--fg3)",
						overflow: "hidden",
						textOverflow: "ellipsis",
						whiteSpace: "nowrap",
						paddingLeft: 30,
						marginTop: 1,
					}}>
						{msg.snippet}
					</p>
				)}
			</div>

			{/* Analyze button */}
			<button
				onClick={onAnalyze}
				disabled={disabled}
				style={{
					display: "flex",
					alignItems: "center",
					gap: 4,
					padding: "5px 10px",
					background: analyzing ? "rgba(0,229,255,0.12)" : "var(--ink4)",
					border: "1px solid",
					borderColor: analyzing ? "rgba(0,229,255,0.4)" : "var(--wire2)",
					borderRadius: 6,
					cursor: disabled ? "not-allowed" : "pointer",
					fontFamily: "'Space Grotesk', sans-serif",
					fontSize: 11,
					fontWeight: 700,
					color: analyzing ? "var(--acid)" : "var(--fg2)",
					opacity: disabled && !analyzing ? 0.4 : 1,
					flexShrink: 0,
					transition: "all 0.15s ease",
					whiteSpace: "nowrap",
				}}
			>
				{analyzing ? (
					<>
						<motion.span
							className="material-symbols-rounded"
							style={{ fontSize: 13 }}
							animate={{ rotate: 360 }}
							transition={{ duration: 1, ease: "linear", repeat: Infinity }}
						>
							progress_activity
						</motion.span>
						Analyzing…
					</>
				) : (
					<>
						<span className="material-symbols-rounded" style={{ fontSize: 13 }}>
							rocket_launch
						</span>
						Analyze
					</>
				)}
			</button>
		</div>
	);
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function UploadPage() {
	const router = useRouter();
	useAuthGuard();
	const [activeTab, setActiveTab] = useState<"upload" | "gmail">("upload");
	const [file, setFile] = useState<File | null>(null);
	const [isUploading, setIsUploading] = useState(false);
	const [uploadProgress, setUploadProgress] = useState(0);
	const [error, setError] = useState<string | null>(null);
	const [emailId, setEmailId] = useState<string | null>(null);
	const [validations, setValidations] = useState<StatusValidation[]>([]);
	const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

	// Switch to Gmail tab if OAuth callback detected
	useEffect(() => {
		if (typeof window === "undefined") return;
		const params = new URLSearchParams(window.location.search);
		if (params.get("state") === "gmail" && params.get("code")) {
			setActiveTab("gmail");
		}
	}, []);

	useEffect(() => {
		if (!emailId) return;

		let redirectTimer: ReturnType<typeof setTimeout>;

		getStatus(emailId)
			.then((data) => {
				setValidations(data.validations);
				const displayTime = 600 + data.validations.length * 450 + 1800;
				redirectTimer = setTimeout(() => router.push(`/analysis/${emailId}`), displayTime);
			})
			.catch(() => {
				redirectTimer = setTimeout(() => router.push(`/analysis/${emailId}`), 2000);
			});

		pollRef.current = setInterval(async () => {
			try {
				const data = await getStatus(emailId);
				if (["completed", "failed"].includes(data.email.status)) {
					clearInterval(pollRef.current!);
					clearTimeout(redirectTimer);
					router.push(`/analysis/${emailId}`);
				}
			} catch { /* ignore */ }
		}, 3000);

		return () => {
			clearInterval(pollRef.current!);
			clearTimeout(redirectTimer);
		};
	}, [emailId, router]);

	const handleUpload = useCallback(
		async (fileOverride?: File) => {
			const targetFile = fileOverride ?? file;
			if (!targetFile) return;
			setIsUploading(true);
			setError(null);
			setUploadProgress(0);

			const ticker = setInterval(() => setUploadProgress((p) => Math.min(p + 12, 88)), 200);

			try {
				const response = await uploadFile(targetFile);
				clearInterval(ticker);
				setUploadProgress(100);
				saveUpload({
					email_id: response.email_id,
					original_filename: targetFile.name,
					sha256_hash: "",
					file_size_bytes: targetFile.size,
					uploaded_at: new Date().toISOString(),
					status: "queued",
				});
				setEmailId(response.email_id);
			} catch (err) {
				clearInterval(ticker);
				if (err instanceof ApiError && err.status === 401) {
					router.replace("/login");
					return;
				}
				const msg = err instanceof Error ? err.message : "Upload failed";
				setError(msg);
				setIsUploading(false);
			}
		},
		[file, router],
	);

	return (
		<AppShell>
			{emailId && <AnalysisLoader validations={validations} />}

			<div className="min-h-screen" style={{ background: "var(--ink)" }}>
				<div
					className="pointer-events-none fixed inset-0"
					style={{
						background:
							"radial-gradient(ellipse 800px 500px at 30% 20%, rgba(139,92,246,0.05), transparent 60%), radial-gradient(ellipse 600px 400px at 70% 80%, rgba(6,182,212,0.04), transparent 60%)",
					}}
				/>

				<div className="relative z-10 p-8 max-w-7xl mx-auto w-full">
					{/* Header */}
					<section className="mb-10">
						<div className="flex items-center gap-2 mb-3">
							<span
								className="w-1.5 h-1.5 rounded-full animate-pulse"
								style={{ background: "var(--violet)" }}
							/>
							<span
								className="text-[10px] uppercase tracking-[0.35em] font-medium"
								style={{ color: "var(--fg3)" }}
							>
								Threat Ingestion Protocol
							</span>
						</div>
						<h1
							className="text-4xl font-bold tracking-tight font-display"
							style={{ color: "var(--fg)" }}
						>
							Upload &amp; Sandbox
						</h1>
						<p className="mt-2 text-sm max-w-md" style={{ color: "var(--fg3)" }}>
							Detonate suspicious email payloads in our multi-layered synthetic environment.
						</p>
					</section>

					<div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
						{/* ── Left column ── */}
						<div className="col-span-1 lg:col-span-5">
							<div
								className="glass glass-shine rounded-2xl p-6 space-y-5 relative overflow-hidden"
							>
								{/* Corner glow */}
								<div
									className="pointer-events-none absolute -top-12 -left-12 w-48 h-48 rounded-full"
									style={{ background: "radial-gradient(circle, rgba(139,92,246,0.08), transparent 70%)" }}
								/>

								{/* Tab switcher */}
								<div
									style={{
										display: "flex",
										gap: 3,
										padding: "3px",
										background: "var(--ink3)",
										borderRadius: 10,
										border: "1px solid var(--wire)",
									}}
								>
									{(["upload", "gmail"] as const).map((tab) => (
										<button
											key={tab}
											onClick={() => setActiveTab(tab)}
											style={{
												flex: 1,
												display: "flex",
												alignItems: "center",
												justifyContent: "center",
												gap: 6,
												padding: "7px 12px",
												borderRadius: 8,
												border: "none",
												cursor: "pointer",
												fontFamily: "'Space Grotesk', sans-serif",
												fontSize: 12,
												fontWeight: 600,
												transition: "all 0.15s ease",
												background:
													activeTab === tab ? "var(--ink1)" : "transparent",
												color:
													activeTab === tab ? "var(--fg)" : "var(--fg3)",
												boxShadow:
													activeTab === tab
														? "0 1px 4px rgba(0,0,0,0.4)"
														: "none",
											}}
										>
											<span
												className="material-symbols-rounded"
												style={{
													fontSize: 15,
													fontVariationSettings:
														activeTab === tab ? "'FILL' 1" : "'FILL' 0",
												}}
											>
												{tab === "upload" ? "upload_file" : "mail"}
											</span>
											{tab === "upload" ? "File Upload" : "Gmail Import"}
										</button>
									))}
								</div>

								{/* ── File upload tab ── */}
								{activeTab === "upload" && (
									<>
										<div>
											<h2
												className="text-sm font-semibold font-display"
												style={{ color: "var(--fg2)" }}
											>
												Payload Upload
											</h2>
											<p
												className="text-xs mt-0.5"
												style={{ color: "var(--fg3)" }}
											>
												Drop a .eml or .msg file to begin detonation
											</p>
										</div>

										{!file && (
											<FileUpload
												onChange={(files) => {
													if (files.length > 0) {
														setFile(files[0]);
														setError(null);
													}
												}}
											/>
										)}

										<AnimatePresence>
											{file && (
												<motion.div
													initial={{ opacity: 0, y: 8 }}
													animate={{ opacity: 1, y: 0 }}
													exit={{ opacity: 0, y: -4 }}
													className="space-y-4"
												>
													{/* File chip */}
													<div
														style={{
															display: "flex",
															alignItems: "center",
															gap: 12,
															padding: "12px 16px",
															background: "var(--ink2)",
															border: "1px solid var(--wire)",
															borderLeft: "3px solid var(--acid)",
															borderRadius: 6,
														}}
													>
														<div
															style={{
																width: 36,
																height: 36,
																background: "var(--ink4)",
																borderRadius: 6,
																display: "flex",
																alignItems: "center",
																justifyContent: "center",
																fontFamily: "'IBM Plex Mono', monospace",
																fontSize: 9,
																color: "var(--acid)",
																fontWeight: 600,
																letterSpacing: "0.05em",
																flexShrink: 0,
															}}
														>
															{file.name.split(".").pop()?.toUpperCase() ?? "EML"}
														</div>
														<div style={{ flex: 1, minWidth: 0 }}>
															<p
																style={{
																	fontFamily: "'Space Grotesk', sans-serif",
																	fontSize: 13,
																	color: "var(--fg)",
																	fontWeight: 500,
																	overflow: "hidden",
																	textOverflow: "ellipsis",
																	whiteSpace: "nowrap",
																}}
															>
																{file.name}
															</p>
															<p
																style={{
																	fontFamily: "'IBM Plex Mono', monospace",
																	fontSize: 10,
																	color: "var(--fg3)",
																	marginTop: 2,
																}}
															>
																{formatFileSize(file.size)}
															</p>
														</div>
														{!isUploading && (
															<button
																onClick={() => {
																	setFile(null);
																	setError(null);
																}}
																style={{
																	background: "none",
																	border: "none",
																	color: "var(--fg3)",
																	cursor: "pointer",
																	padding: 4,
																	borderRadius: 4,
																	lineHeight: 1,
																	transition: "color 0.15s ease, background 0.15s ease",
																	display: "flex",
																	alignItems: "center",
																}}
																onMouseEnter={(e) => {
																	const el = e.currentTarget;
																	el.style.color = "var(--heat)";
																	el.style.background = "rgba(255,61,107,0.1)";
																}}
																onMouseLeave={(e) => {
																	const el = e.currentTarget;
																	el.style.color = "var(--fg3)";
																	el.style.background = "none";
																}}
															>
																<span
																	className="material-symbols-rounded"
																	style={{ fontSize: 16 }}
																>
																	close
																</span>
															</button>
														)}
													</div>

													{/* Progress bar */}
													{isUploading && (
														<div className="space-y-1.5">
															<div
																className="flex justify-between text-[11px]"
																style={{ color: "var(--fg3)" }}
															>
																<span>Uploading…</span>
																<span>{uploadProgress}%</span>
															</div>
															<div
																className="h-px rounded-full overflow-hidden"
																style={{ background: "var(--wire)" }}
															>
																<motion.div
																	className="h-full bg-gradient-to-r from-violet-500 to-cyan-400"
																	animate={{ width: `${uploadProgress}%` }}
																	transition={{ duration: 0.3 }}
																/>
															</div>
														</div>
													)}

													{/* Detonate button */}
													{!isUploading && (
														<button
															onClick={() => handleUpload()}
															className={`detonate-btn${isUploading ? " loading" : ""}`}
														>
															<span className="detonate-btn-icon material-symbols-rounded">
																rocket_launch
															</span>
															<span className="detonate-btn-text">
																Detonate &amp; Analyze
															</span>
															<span className="detonate-btn-glow" />
														</button>
													)}
												</motion.div>
											)}
										</AnimatePresence>
									</>
								)}

								{/* ── Gmail import tab ── */}
								{activeTab === "gmail" && (
									<GmailPanel onAnalyze={handleUpload} />
								)}

								{/* Error state (shared between tabs) */}
								<AnimatePresence>
									{error && activeTab === "upload" && (
										<motion.div
											initial={{ opacity: 0, y: 4 }}
											animate={{ opacity: 1, y: 0 }}
											exit={{ opacity: 0 }}
											className="rounded-xl border p-4 space-y-1"
											style={{
												borderColor: "rgba(255,61,107,0.2)",
												background: "rgba(255,80,80,0.05)",
											}}
										>
											<div className="flex items-center gap-2">
												<span
													className="material-symbols-outlined text-base"
													style={{ color: "var(--heat)" }}
												>
													error
												</span>
												<p
													className="text-sm font-medium"
													style={{ color: "rgba(255,100,130,0.9)" }}
												>
													{isOfflineError(error) ? "Backend offline" : "Upload failed"}
												</p>
											</div>
											{isOfflineError(error) ? (
												<p
													className="text-xs pl-6"
													style={{ color: "rgba(255,100,130,0.6)" }}
												>
													Start{" "}
													<code
														className="font-mono"
														style={{ color: "rgba(255,120,140,0.9)" }}
													>
														deepmail-ingest
													</code>{" "}
													on port 8082, then retry.
												</p>
											) : (
												<p
													className="text-xs pl-6"
													style={{ color: "rgba(255,100,130,0.6)" }}
												>
													{error}
												</p>
											)}
										</motion.div>
									)}
								</AnimatePresence>
							</div>

							{/* Security notice */}
							<div className="mt-4 flex items-start gap-3 px-1">
								<span
									className="material-symbols-outlined text-sm mt-0.5"
									style={{ color: "var(--fg3)", opacity: 0.5 }}
								>
									lock
								</span>
								<p className="text-xs leading-relaxed" style={{ color: "var(--fg3)", opacity: 0.6 }}>
									{activeTab === "gmail"
										? "Emails are fetched read-only and detonated in an isolated sandbox. Nothing is stored by DeepMail."
										: "Files are detonated in an isolated sandbox. No data leaves the analysis environment."}
								</p>
							</div>
						</div>

						{/* ── Pipeline Overview ── */}
						{!emailId && (
							<div className="col-span-1 lg:col-span-7">
								<div className="glass rounded-2xl overflow-hidden">
									<div
										className="px-6 py-4 border-b flex items-center justify-between"
										style={{ borderColor: "var(--wire)" }}
									>
										<div className="flex items-center gap-2.5">
											<span
												className="material-symbols-outlined text-lg"
												style={{ color: "var(--fg3)" }}
											>
												account_tree
											</span>
											<h2
												className="text-sm font-semibold font-display"
												style={{ color: "var(--fg2)" }}
											>
												Analysis Pipeline
											</h2>
										</div>
										<span
											className="text-[10px] font-medium px-2 py-0.5 rounded-full border"
											style={{
												color: "var(--fg3)",
												background: "var(--glass)",
												borderColor: "var(--wire)",
											}}
										>
											16 stages
										</span>
									</div>

									<div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
										{PIPELINE_GROUPS.map((group) => (
											<div
												key={group.label}
												className="rounded-xl overflow-hidden"
												style={{
													border: "1px solid var(--wire)",
													background: "var(--glass)",
												}}
											>
												<div
													className="flex items-center gap-2 px-3 py-2"
													style={{ borderBottom: "1px solid var(--wire)" }}
												>
													<div
														className="w-1.5 h-1.5 rounded-full"
														style={{ background: group.dot }}
													/>
													<span
														className="text-[11px] font-semibold uppercase tracking-wider"
														style={{ color: "var(--fg3)" }}
													>
														{group.label}
													</span>
												</div>
												<div style={{ borderTop: "none" }}>
													{group.stages.map((stage, si) => (
														<div
															key={stage.key}
															className="flex items-center gap-2.5 px-3 py-2.5"
															style={{
																borderTop:
																	si > 0 ? "1px solid var(--wire)" : "none",
															}}
														>
															<span
																className="material-symbols-outlined text-sm"
																style={{ color: "var(--fg3)", opacity: 0.6 }}
															>
																{stage.icon}
															</span>
															<span
																className="text-xs"
																style={{ color: "var(--fg3)" }}
															>
																{stage.label}
															</span>
														</div>
													))}
												</div>
											</div>
										))}
									</div>
								</div>
							</div>
						)}
					</div>
				</div>
			</div>
		</AppShell>
	);
}
