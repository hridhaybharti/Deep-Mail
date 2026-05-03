"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { loadUploads } from "@/lib/api";
import { formatUtcDateTime } from "@/lib/format";
import { useAuthGuard } from "@/hooks/useAuthGuard";
import { AppShell } from "@/components/AppShell";
import type { StoredUpload } from "@/lib/types";

function fmtBytes(b: number) {
	if (b < 1024) return `${b} B`;
	if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
	return `${(b / 1048576).toFixed(1)} MB`;
}

function statusInfo(status: string): {
	color: string; bg: string; border: string; dot: string; label: string; pulse: boolean;
} {
	switch (status) {
		case "completed":
			return { color: "var(--leaf)", bg: "rgba(0,224,150,0.08)", border: "rgba(0,224,150,0.20)", dot: "var(--leaf)", label: "Completed", pulse: false };
		case "failed":
			return { color: "var(--heat)", bg: "rgba(255,61,107,0.08)", border: "rgba(255,61,107,0.20)", dot: "var(--heat)", label: "Failed", pulse: false };
		case "rejected":
			return { color: "var(--ember)", bg: "rgba(255,159,0,0.08)", border: "rgba(255,159,0,0.20)", dot: "var(--ember)", label: "Rejected", pulse: false };
		case "processing": case "analyzing_headers": case "extracting_iocs":
		case "url_analysis": case "attachment_analysis": case "scoring":
			return { color: "var(--acid)", bg: "rgba(0,229,255,0.06)", border: "rgba(0,229,255,0.15)", dot: "var(--acid)", label: "Processing", pulse: true };
		default:
			return { color: "var(--fg3)", bg: "rgba(74,96,128,0.08)", border: "rgba(74,96,128,0.15)", dot: "var(--wire3)", label: "Queued", pulse: false };
	}
}

export default function AnalysisIndexPage() {
	useAuthGuard();
	const [uploads, setUploads] = useState<StoredUpload[]>([]);
	const [search, setSearch] = useState("");
	const [mounted, setMounted] = useState(false);

	useEffect(() => {
		setUploads(loadUploads());
		setMounted(true);
	}, []);

	const filtered = !search
		? uploads
		: uploads.filter((u) =>
				u.original_filename.toLowerCase().includes(search.toLowerCase()) ||
				u.email_id.toLowerCase().includes(search.toLowerCase()) ||
				u.sha256_hash.toLowerCase().includes(search.toLowerCase()),
		);

	const counts = {
		total:     uploads.length,
		completed: uploads.filter((u) => u.status === "completed").length,
		pending:   uploads.filter((u) =>
			["queued", "processing", "analyzing_headers", "extracting_iocs",
			 "url_analysis", "attachment_analysis", "scoring"].includes(u.status)
		).length,
		failed:    uploads.filter((u) => u.status === "failed" || u.status === "rejected").length,
	};

	return (
		<AppShell>
			{/* Background glow */}
			<div style={{
				position: "fixed", inset: 0, pointerEvents: "none", zIndex: 0,
				background: "radial-gradient(ellipse 600px 300px at 70% 0%, rgba(0,229,255,0.025), transparent 60%)",
			}} />

			<div style={{
				position: "relative", zIndex: 1,
				padding: "32px",
				maxWidth: 1100, margin: "0 auto",
				display: "flex", flexDirection: "column", gap: 24,
			}}>

				{/* ── Header ── */}
				<div style={{
					display: "flex", alignItems: "flex-end",
					justifyContent: "space-between",
					gap: 16, flexWrap: "wrap",
				}}>
					<div>
						<div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
							<div style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--acid)" }} />
							<span style={{
								fontSize: 9, textTransform: "uppercase",
								letterSpacing: "0.30em", color: "var(--fg3)", fontWeight: 500,
							}}>
								Analysis Archive
							</span>
						</div>
						<h1 style={{
							fontSize: 28, fontWeight: 700, color: "var(--fg)",
							fontFamily: "'Space Grotesk', sans-serif",
							letterSpacing: "-0.02em", lineHeight: 1.2, marginBottom: 4,
						}}>
							Email Records
						</h1>
						<p style={{ fontSize: 13, color: "var(--fg3)" }}>
							{uploads.length} submission{uploads.length !== 1 ? "s" : ""} stored locally
						</p>
					</div>

					<div style={{ display: "flex", alignItems: "center", gap: 8 }}>
						{/* Search */}
						<div style={{ position: "relative" }}>
							<span
								className="material-symbols-rounded"
								style={{
									position: "absolute", left: 10, top: "50%",
									transform: "translateY(-50%)", fontSize: 14,
									color: "var(--fg3)", pointerEvents: "none",
									fontVariationSettings: "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 24",
								}}
							>
								search
							</span>
							<input
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder="Search filename or ID…"
								style={{
									width: 220,
									paddingLeft: 34, paddingRight: 14,
									paddingTop: 8, paddingBottom: 8,
									fontSize: 12, color: "var(--fg2)",
									background: "var(--ink2)",
									border: "1px solid var(--wire)",
									borderRadius: 8, outline: "none",
									fontFamily: "inherit",
									transition: "border-color 0.15s ease",
								}}
								onFocus={(e) => (e.target.style.borderColor = "rgba(0,229,255,0.30)")}
								onBlur={(e) => (e.target.style.borderColor = "var(--wire)")}
							/>
						</div>

						{/* Refresh */}
						<button
							onClick={() => setUploads(loadUploads())}
							title="Refresh"
							style={{
								width: 36, height: 36,
								display: "flex", alignItems: "center", justifyContent: "center",
								background: "var(--ink2)", border: "1px solid var(--wire)",
								borderRadius: 8, cursor: "pointer", color: "var(--fg3)",
								transition: "all 0.15s ease",
							}}
							onMouseEnter={(e) => {
								(e.currentTarget as HTMLButtonElement).style.color = "var(--fg)";
								(e.currentTarget as HTMLButtonElement).style.borderColor = "var(--wire2)";
							}}
							onMouseLeave={(e) => {
								(e.currentTarget as HTMLButtonElement).style.color = "var(--fg3)";
								(e.currentTarget as HTMLButtonElement).style.borderColor = "var(--wire)";
							}}
						>
							<span
								className="material-symbols-rounded"
								style={{ fontSize: 16, fontVariationSettings: "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 24" }}
							>
								refresh
							</span>
						</button>

						{/* New Upload */}
						<Link
							href="/upload"
							style={{
								height: 36, paddingLeft: 14, paddingRight: 14,
								display: "flex", alignItems: "center", gap: 6,
								background: "rgba(0,229,255,0.06)",
								border: "1px solid rgba(0,229,255,0.20)",
								borderRadius: 8, color: "var(--acid)",
								fontSize: 11, fontWeight: 600, textDecoration: "none",
								transition: "background 0.15s ease",
							}}
							onMouseEnter={(e) => ((e.currentTarget as HTMLAnchorElement).style.background = "rgba(0,229,255,0.10)")}
							onMouseLeave={(e) => ((e.currentTarget as HTMLAnchorElement).style.background = "rgba(0,229,255,0.06)")}
						>
							<span
								className="material-symbols-rounded"
								style={{ fontSize: 15, fontVariationSettings: "'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 24" }}
							>
								add
							</span>
							New Upload
						</Link>
					</div>
				</div>

				{/* ── Stats strip ── */}
				{uploads.length > 0 && (
					<div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
						{[
							{ label: "Total",     value: counts.total,     color: "var(--fg)",   bg: "var(--ink2)",               border: "var(--wire)" },
							{ label: "Completed", value: counts.completed, color: "var(--leaf)", bg: "rgba(0,224,150,0.06)",      border: "rgba(0,224,150,0.15)" },
							{ label: "Pending",   value: counts.pending,   color: "var(--acid)", bg: "rgba(0,229,255,0.05)",      border: "rgba(0,229,255,0.12)" },
							{ label: "Failed",    value: counts.failed,    color: "var(--heat)", bg: "rgba(255,61,107,0.05)",     border: "rgba(255,61,107,0.12)" },
						].map(({ label, value, color, bg, border }) => (
							<div key={label} style={{
								background: bg, border: `1px solid ${border}`,
								borderRadius: 10, padding: "16px 20px", textAlign: "center",
							}}>
								<div style={{
									fontSize: 26, fontWeight: 700, color,
									fontFamily: "'IBM Plex Mono', monospace",
									lineHeight: 1.1,
								}}>
									{value}
								</div>
								<div style={{
									fontSize: 9, color: "var(--fg3)",
									textTransform: "uppercase", letterSpacing: "0.15em", marginTop: 6,
								}}>
									{label}
								</div>
							</div>
						))}
					</div>
				)}

				{/* ── Table ── */}
				<div style={{
					background: "var(--ink2)", border: "1px solid var(--wire)",
					borderRadius: 12, overflow: "hidden",
				}}>
					{/* Column headers */}
					<div style={{
						display: "grid",
						gridTemplateColumns: "1fr 80px 150px 100px",
						padding: "10px 20px",
						borderBottom: "1px solid var(--wire)",
						background: "var(--ink1)",
					}}>
						{["File", "Size", "Submitted", "Status"].map((col) => (
							<div key={col} style={{
								fontSize: 9, textTransform: "uppercase",
								letterSpacing: "0.18em", color: "var(--fg3)", fontWeight: 600,
							}}>
								{col}
							</div>
						))}
					</div>

					{/* Body */}
					{!mounted ? (
						/* Skeleton rows */
						[...Array(3)].map((_, i) => (
							<div key={i} style={{
								display: "grid",
								gridTemplateColumns: "1fr 80px 150px 100px",
								padding: "14px 20px",
								borderBottom: "1px solid var(--wire)",
								gap: 12, alignItems: "center",
							}}>
								<div style={{ display: "flex", alignItems: "center", gap: 10 }}>
									<div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--wire2)", flexShrink: 0 }} />
									<div style={{ flex: 1 }}>
										<div style={{ height: 13, background: "var(--wire)", borderRadius: 4, marginBottom: 6, width: "60%" }} />
										<div style={{ height: 9, background: "var(--wire)", borderRadius: 3, width: "80%", opacity: 0.5 }} />
									</div>
								</div>
								<div style={{ height: 11, background: "var(--wire)", borderRadius: 3 }} />
								<div style={{ height: 11, background: "var(--wire)", borderRadius: 3 }} />
								<div style={{ height: 20, background: "var(--wire)", borderRadius: 4, width: 72 }} />
							</div>
						))
					) : filtered.length === 0 ? (
						/* Empty state */
						<div style={{
							padding: "60px 20px",
							display: "flex", flexDirection: "column",
							alignItems: "center", gap: 16,
						}}>
							<div style={{
								width: 52, height: 52, borderRadius: 14,
								background: "var(--ink3)", border: "1px solid var(--wire)",
								display: "flex", alignItems: "center", justifyContent: "center",
							}}>
								<span
									className="material-symbols-rounded"
									style={{
										fontSize: 24, color: "var(--fg3)",
										fontVariationSettings: "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 24",
									}}
								>
									inbox
								</span>
							</div>
							<div style={{ textAlign: "center" }}>
								<p style={{ fontSize: 14, color: "var(--fg2)", marginBottom: 4 }}>
									{search ? `No results for "${search}"` : "No emails uploaded yet"}
								</p>
								<p style={{ fontSize: 12, color: "var(--fg3)" }}>
									{search ? "Try a different search term" : "Upload a .eml file to get started"}
								</p>
							</div>
							{!search && (
								<Link href="/upload" style={{
									display: "flex", alignItems: "center", gap: 6,
									padding: "8px 18px", borderRadius: 8,
									background: "rgba(0,229,255,0.06)",
									border: "1px solid rgba(0,229,255,0.20)",
									color: "var(--acid)", fontSize: 12, fontWeight: 600,
									textDecoration: "none",
								}}>
									<span className="material-symbols-rounded" style={{ fontSize: 15 }}>
										upload
									</span>
									Upload Email
								</Link>
							)}
						</div>
					) : (
						/* Email rows — entire row is a Link */
						filtered.map((u, idx) => {
							const st = statusInfo(u.status);
							const isLast = idx === filtered.length - 1;
							return (
								<Link
									key={u.email_id}
									href={`/analysis/${u.email_id}`}
									style={{
										display: "grid",
										gridTemplateColumns: "1fr 80px 150px 100px",
										padding: "13px 20px",
										borderBottom: isLast ? "none" : "1px solid var(--wire)",
										textDecoration: "none",
										alignItems: "center",
										gap: 12,
										transition: "background 0.12s ease",
										animation: `rowSlideIn 0.3s ease-out both`,
										animationDelay: `${idx * 35}ms`,
									}}
									onMouseEnter={(e) => ((e.currentTarget as HTMLAnchorElement).style.background = "rgba(255,255,255,0.025)")}
									onMouseLeave={(e) => ((e.currentTarget as HTMLAnchorElement).style.background = "transparent")}
								>
									{/* Filename + ID */}
									<div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
										<div style={{
											width: 7, height: 7, borderRadius: "50%",
											background: st.dot, flexShrink: 0,
											...(st.pulse ? { animation: "stage-pulse 1s ease-in-out infinite" } : {}),
										}} />
										<div style={{ minWidth: 0 }}>
											<p style={{
												fontSize: 13, fontWeight: 500,
												color: "var(--fg)",
												fontFamily: "'Space Grotesk', sans-serif",
												overflow: "hidden", textOverflow: "ellipsis",
												whiteSpace: "nowrap",
											}}>
												{u.original_filename}
											</p>
											<p style={{
												fontSize: 9,
												fontFamily: "'IBM Plex Mono', monospace",
												color: "var(--fg3)", marginTop: 2,
												overflow: "hidden", textOverflow: "ellipsis",
												whiteSpace: "nowrap",
											}}>
												{u.email_id}
											</p>
										</div>
									</div>

									{/* Size */}
									<span style={{
										fontSize: 11,
										fontFamily: "'IBM Plex Mono', monospace",
										color: "var(--fg3)",
									}}>
										{fmtBytes(u.file_size_bytes)}
									</span>

									{/* Submitted */}
									<span style={{
										fontSize: 11,
										fontFamily: "'IBM Plex Mono', monospace",
										color: "var(--fg3)",
									}}>
										{formatUtcDateTime(u.uploaded_at)}
									</span>

									{/* Status badge */}
									<span style={{
										display: "inline-block",
										fontSize: 9, fontWeight: 700,
										letterSpacing: "0.10em", textTransform: "uppercase",
										color: st.color, background: st.bg,
										border: `1px solid ${st.border}`,
										borderRadius: 4, padding: "3px 9px",
									}}>
										{st.label}
									</span>
								</Link>
							);
						})
					)}
				</div>

				{/* Footer note */}
				{mounted && uploads.length > 0 && (
					<p style={{ fontSize: 11, color: "var(--fg3)", textAlign: "center" }}>
						Records are stored in your browser's local storage · No data is sent externally
					</p>
				)}
			</div>
		</AppShell>
	);
}
