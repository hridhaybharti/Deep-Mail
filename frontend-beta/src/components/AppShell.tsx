"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/upload",   icon: "rocket_launch", label: "Analyze"  },
  { href: "/analysis", icon: "inbox",          label: "Archive"  },
  { href: "/settings", icon: "settings",       label: "Settings" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "var(--ink)" }}>
      {/* Sidebar */}
      <aside style={{
        position: "fixed",
        left: 0,
        top: 0,
        height: "100%",
        width: 72,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "16px 0",
        zIndex: 40,
        background: "var(--ink1)",
        borderRight: "1px solid var(--wire)",
      }}>
        {/* Logo / avatar */}
        <div style={{
          width: "100%",
          display: "flex",
          justifyContent: "center",
          marginBottom: 8,
          paddingBottom: 16,
          borderBottom: "1px solid var(--wire)",
        }}>
          <Link href="/" style={{
            width: 36,
            height: 36,
            borderRadius: 8,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "var(--ink4)",
            border: "1px solid var(--wire3)",
            textDecoration: "none",
            fontFamily: "'Space Grotesk', sans-serif",
            fontWeight: 700,
            fontSize: 14,
            color: "var(--fg)",
            flexShrink: 0,
          }}>
            D
          </Link>
        </div>

        {/* Nav items */}
        <nav style={{
          display: "flex",
          flexDirection: "column",
          gap: 4,
          width: "100%",
          padding: "8px 8px",
          flex: 1,
        }}>
          {NAV.map(({ href, icon, label }) => {
            const active = path === href || (href !== "/upload" && path.startsWith(href));
            return (
              <Link
                key={href}
                href={href}
                title={label}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "10px 12px",
                  borderRadius: 8,
                  textDecoration: "none",
                  color: active ? "var(--acid)" : "var(--fg3)",
                  background: active ? "rgba(0,229,255,0.08)" : "transparent",
                  border: `1px solid ${active ? "rgba(0,229,255,0.15)" : "transparent"}`,
                  transition: "background 0.15s ease, color 0.15s ease, border-color 0.15s ease",
                }}
                onMouseEnter={(e) => {
                  if (!active) {
                    const el = e.currentTarget as HTMLAnchorElement;
                    el.style.background = "var(--ink2)";
                    el.style.color = "var(--fg2)";
                  }
                }}
                onMouseLeave={(e) => {
                  if (!active) {
                    const el = e.currentTarget as HTMLAnchorElement;
                    el.style.background = "transparent";
                    el.style.color = "var(--fg3)";
                  }
                }}
              >
                <span
                  className="material-symbols-rounded"
                  style={{
                    fontSize: 22,
                    lineHeight: 1,
                    flexShrink: 0,
                    fontVariationSettings: active
                      ? "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24"
                      : "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 24",
                    transition: "font-variation-settings 0.15s ease",
                  }}
                >
                  {icon}
                </span>
              </Link>
            );
          })}
        </nav>

        {/* Backend status dot */}
        <div title="Backend connected" style={{ paddingBottom: 4 }}>
          <div style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--leaf)" }} />
        </div>
      </aside>

      {/* Main content */}
      <main style={{ flex: 1, marginLeft: 72, minHeight: "100vh" }}>
        {children}
      </main>
    </div>
  );
}
