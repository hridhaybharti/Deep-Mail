"use client";

import { AppShell } from "@/components/AppShell";
import { useAuthGuard } from "@/hooks/useAuthGuard";

const DUMMY_REPORTS = [
	{ id: "REP-198", title: "Quarterly Threat Landscape",  date: "2024-03-28", type: "Executive", items: 450  },
	{ id: "REP-197", title: "Phishing Campaign Analysis",  date: "2024-03-25", type: "Technical", items: 12   },
	{ id: "REP-196", title: "Weekly IOC Export",           date: "2024-03-21", type: "Data Dump", items: 1840 },
	{ id: "REP-195", title: "Zero-Day Heuristics Review",  date: "2024-03-15", type: "Internal",  items: 3    },
];

const TYPE_BADGE: Record<string, string> = {
	Executive: "bg-violet-400/10 border-violet-400/20 text-violet-400",
	Technical: "bg-sky-400/10   border-sky-400/20   text-sky-400",
	"Data Dump": "bg-amber-400/10 border-amber-400/20 text-amber-400",
	Internal:  "bg-white/5      border-white/10      text-white/40",
};

export default function ReportsPage() {
	useAuthGuard();

	return (
		<AppShell>
			<div className="min-h-screen" style={{ background: "#020207" }}>
				<div className="pointer-events-none fixed inset-0" style={{ background: "radial-gradient(ellipse 500px 300px at 60% 10%, rgba(139,92,246,0.04), transparent 60%)" }} />

				<div className="relative z-10 p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
					{/* Header */}
					<div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
						<div>
							<div className="flex items-center gap-2 mb-2">
								<span className="w-1.5 h-1.5 rounded-full bg-violet-400" />
								<span className="text-[10px] uppercase tracking-[0.3em] text-white/30 font-medium">Intelligence</span>
							</div>
							<h1 className="text-3xl font-bold text-white tracking-tight font-display">Reports</h1>
							<p className="text-white/30 mt-1 text-sm">Downloadable executive and technical intelligence reports.</p>
						</div>
						<button className="h-9 px-4 flex items-center gap-1.5 rounded-xl border border-violet-400/20 bg-violet-500/10 text-xs font-semibold text-violet-300 hover:bg-violet-500/20 transition-all">
							<span className="material-symbols-outlined text-sm">add</span>
							Generate Report
						</button>
					</div>

					{/* Table */}
					<div className="glass rounded-2xl overflow-hidden">
						<table className="w-full text-left">
							<thead>
								<tr className="border-b border-white/[0.05]">
									{["Report", "Date", "Type", "Data Points", "Action"].map(h => (
										<th key={h} className="px-6 py-3.5 text-[10px] uppercase tracking-[0.2em] text-white/25 font-medium">{h}</th>
									))}
								</tr>
							</thead>
							<tbody>
								{DUMMY_REPORTS.map((report) => (
									<tr key={report.id} className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors">
										<td className="px-6 py-4">
											<p className="text-sm font-medium text-white/75">{report.title}</p>
											<p className="text-[10px] text-white/25 font-mono mt-0.5">{report.id}</p>
										</td>
										<td className="px-6 py-4">
											<span className="text-xs text-white/35 font-mono">{report.date}</span>
										</td>
										<td className="px-6 py-4">
											<span className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold uppercase tracking-wide ${TYPE_BADGE[report.type] ?? TYPE_BADGE.Internal}`}>
												{report.type}
											</span>
										</td>
										<td className="px-6 py-4">
											<span className="text-xs text-white/40 font-mono tabular-nums">{report.items.toLocaleString()}</span>
										</td>
										<td className="px-6 py-4">
											<button className="flex items-center gap-1.5 text-[11px] text-violet-400 hover:text-violet-300 transition-colors font-medium">
												<span className="material-symbols-outlined text-sm">download</span>
												Export PDF
											</button>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>

					{/* Coming soon notice */}
					<div className="glass rounded-2xl p-5 flex items-start gap-4">
						<span className="material-symbols-outlined text-white/25 text-xl flex-shrink-0 mt-0.5">info</span>
						<div>
							<p className="text-sm font-medium text-white/45">Report generation coming soon</p>
							<p className="text-xs text-white/25 mt-1 leading-relaxed">
								Automated PDF generation will be available once the analysis pipeline workers are deployed.
								Shown reports are demo placeholders.
							</p>
						</div>
					</div>
				</div>
			</div>
		</AppShell>
	);
}
