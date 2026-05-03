"use client";

import { useState, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import type { ThreatGraphHandle } from "@/components/dashboard/ThreatGraph";
import type { GraphNode, GraphLink } from "@/hooks/useThreatGraph";
import type { GraphNodeMock, GraphLinkMock } from "@/lib/mockAnalysis";

// Import ThreatGraph dynamically (uses browser-only canvas API)
const ThreatGraph = dynamic(() => import("@/components/dashboard/ThreatGraph"), {
  ssr: false,
  loading: () => (
    <div style={{
      width: "100%",
      height: "100%",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      color: "var(--fg3)",
      fontSize: 12,
      fontFamily: "'IBM Plex Mono', monospace",
    }}>
      Initializing graph engine...
    </div>
  ),
});

interface GraphTabProps {
  graphData: {
    nodes: GraphNodeMock[];
    links: GraphLinkMock[];
  };
}

type NodeTypeFilter = "email" | "ip" | "domain" | "url" | "file";

const NODE_FILTER_CONFIG: Record<NodeTypeFilter, { label: string; color: string; bg: string }> = {
  email:  { label: "Email",   color: "var(--violet)", bg: "rgba(168,85,247,0.12)" },
  ip:     { label: "IP",      color: "var(--ice)",    bg: "rgba(96,165,250,0.12)" },
  domain: { label: "Domain",  color: "var(--volt)",   bg: "rgba(198,255,0,0.08)" },
  url:    { label: "URL",     color: "var(--heat)",   bg: "rgba(255,61,107,0.10)" },
  file:   { label: "File",    color: "var(--ember)",  bg: "rgba(255,159,0,0.10)" },
};

// Convert mock graph data to ThreatGraph's format
function convertGraphData(
  nodes: GraphNodeMock[],
  links: GraphLinkMock[],
  activeFilters: Set<NodeTypeFilter>
): { nodes: GraphNode[]; links: GraphLink[] } {
  const filteredNodes = nodes.filter(n => activeFilters.has(n.type));
  const filteredNodeIds = new Set(filteredNodes.map(n => n.id));

  const VALID_LINK_TYPES = new Set(["contains", "sent_from", "resolves_to", "attached_to"]);

  return {
    nodes: filteredNodes.map(n => ({
      id: n.id,
      type: n.type,
      value: n.value,
      risk: n.risk,
      isMalicious: n.isMalicious,
      metadata: n.metadata,
    })),
    links: links
      .filter(l => filteredNodeIds.has(l.source) && filteredNodeIds.has(l.target))
      .map(l => ({
        source: l.source,
        target: l.target,
        type: (VALID_LINK_TYPES.has(l.type) ? l.type : "contains") as GraphLink["type"],
      })),
  };
}

// ── Node detail panel ─────────────────────────────────────────────────────────
function NodeDetailPanel({ node, onClose }: { node: GraphNode; onClose: () => void }) {
  const typeColors: Record<string, string> = {
    email:  "var(--violet)",
    ip:     "var(--ice)",
    domain: "var(--volt)",
    url:    "var(--heat)",
    file:   "var(--ember)",
  };
  const color = typeColors[node.type] ?? "var(--fg3)";

  return (
    <div style={{
      position: "absolute",
      top: 0,
      right: 0,
      width: 300,
      height: "100%",
      background: "var(--ink2)",
      borderLeft: "1px solid var(--wire)",
      display: "flex",
      flexDirection: "column",
      zIndex: 10,
    }}>
      {/* Header */}
      <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "14px 16px",
        borderBottom: "1px solid var(--wire)",
      }}>
        <span style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.15em",
          textTransform: "uppercase",
          color,
        }}>
          {node.type} Node
        </span>
        <button
          onClick={onClose}
          style={{
            background: "none",
            border: "none",
            color: "var(--fg3)",
            cursor: "pointer",
            fontSize: 16,
            padding: 0,
            lineHeight: 1,
          }}
        >
          ×
        </button>
      </div>

      {/* Content */}
      <div className="dm-scrollbar" style={{ flex: 1, overflowY: "auto", padding: "14px 16px" }}>
        <div style={{ marginBottom: 16 }}>
          <p style={{ fontSize: 9, color: "var(--fg3)", marginBottom: 4, letterSpacing: "0.1em", textTransform: "uppercase" }}>Value</p>
          <p style={{ fontSize: 12, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg)", wordBreak: "break-all", lineHeight: 1.5 }}>
            {node.value}
          </p>
        </div>

        <div style={{ marginBottom: 16 }}>
          <p style={{ fontSize: 9, color: "var(--fg3)", marginBottom: 4, letterSpacing: "0.1em", textTransform: "uppercase" }}>Risk Level</p>
          <span style={{
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            color: node.risk === "Critical" ? "var(--heat)" : node.risk === "Suspicious" ? "var(--ember)" : "var(--leaf)",
          }}>
            {node.risk}
          </span>
        </div>

        <div style={{ marginBottom: 16 }}>
          <p style={{ fontSize: 9, color: "var(--fg3)", marginBottom: 4, letterSpacing: "0.1em", textTransform: "uppercase" }}>Classification</p>
          <div style={{ display: "flex", gap: 8 }}>
            <span style={{
              fontSize: 9,
              fontWeight: 700,
              color,
              background: `${color}15`,
              border: `1px solid ${color}30`,
              borderRadius: 4,
              padding: "2px 7px",
              textTransform: "uppercase",
              letterSpacing: "0.08em",
            }}>
              {node.type}
            </span>
            {node.isMalicious && (
              <span style={{
                fontSize: 9,
                fontWeight: 700,
                color: "var(--heat)",
                background: "rgba(255,61,107,0.12)",
                border: "1px solid rgba(255,61,107,0.25)",
                borderRadius: 4,
                padding: "2px 7px",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
              }}>
                MALICIOUS
              </span>
            )}
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <p style={{ fontSize: 9, color: "var(--fg3)", marginBottom: 4, letterSpacing: "0.1em", textTransform: "uppercase" }}>Node ID</p>
          <p style={{ fontSize: 10, fontFamily: "'IBM Plex Mono', monospace", color: "var(--fg3)", wordBreak: "break-all" }}>
            {node.id}
          </p>
        </div>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function GraphTab({ graphData }: GraphTabProps) {
  const graphRef = useRef<ThreatGraphHandle>(null);
  const [activeFilters, setActiveFilters] = useState<Set<NodeTypeFilter>>(
    new Set(["email", "ip", "domain", "url", "file"])
  );
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);

  const toggleFilter = useCallback((type: NodeTypeFilter) => {
    setActiveFilters(prev => {
      const next = new Set(prev);
      if (next.has(type)) {
        if (next.size > 1) next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  }, []);

  const convertedData = convertGraphData(graphData.nodes, graphData.links, activeFilters);

  // Count by type
  const typeCounts = graphData.nodes.reduce((acc, n) => {
    acc[n.type] = (acc[n.type] ?? 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 180px)", gap: 0 }}>

      {/* Controls bar */}
      <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 0",
        flexShrink: 0,
      }}>
        {/* Filter toggles */}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {(Object.entries(NODE_FILTER_CONFIG) as [NodeTypeFilter, typeof NODE_FILTER_CONFIG[NodeTypeFilter]][]).map(([type, cfg]) => {
            const active = activeFilters.has(type);
            const count = typeCounts[type] ?? 0;
            return (
              <button
                key={type}
                onClick={() => toggleFilter(type)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  color: active ? cfg.color : "var(--fg3)",
                  background: active ? cfg.bg : "transparent",
                  border: `1px solid ${active ? cfg.color + "40" : "var(--wire)"}`,
                  borderRadius: 5,
                  padding: "5px 10px",
                  cursor: "pointer",
                  transition: "all 0.15s",
                }}
              >
                <span style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: active ? cfg.color : "var(--wire3)",
                  flexShrink: 0,
                }} />
                {cfg.label}
                <span style={{
                  fontSize: 9,
                  color: active ? cfg.color : "var(--fg3)",
                  background: "var(--ink3)",
                  borderRadius: 10,
                  padding: "1px 5px",
                  minWidth: 16,
                  textAlign: "center",
                }}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Zoom controls */}
        <div style={{ display: "flex", gap: 4 }}>
          {[
            { label: "+", title: "Zoom in",       action: () => graphRef.current?.zoomIn() },
            { label: "−", title: "Zoom out",      action: () => graphRef.current?.zoomOut() },
            { label: "⊡", title: "Fit to screen", action: () => graphRef.current?.center() },
          ].map(({ label, title, action }) => (
            <button
              key={label}
              title={title}
              onClick={action}
              style={{
                width: 32,
                height: 32,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 16,
                color: "var(--fg3)",
                background: "var(--ink3)",
                border: "1px solid var(--wire)",
                borderRadius: 6,
                cursor: "pointer",
                transition: "all 0.12s",
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLButtonElement).style.color = "var(--acid)";
                (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--wire2)";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLButtonElement).style.color = "var(--fg3)";
                (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--wire)";
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Graph area */}
      <div style={{
        flex: 1,
        position: "relative",
        background: "var(--ink1)",
        border: "1px solid var(--wire)",
        borderRadius: 10,
        overflow: "hidden",
      }}>
        <ThreatGraph
          ref={graphRef}
          graphData={convertedData}
          onNodeClick={(node) => setSelectedNode(node)}
          showLabels={true}
        />

        {/* Selected node panel */}
        {selectedNode && (
          <NodeDetailPanel
            node={selectedNode}
            onClose={() => setSelectedNode(null)}
          />
        )}

        {/* Stats overlay */}
        <div style={{
          position: "absolute",
          bottom: 12,
          left: 12,
          display: "flex",
          gap: 8,
          pointerEvents: "none",
        }}>
          <div style={{
            fontSize: 10,
            fontFamily: "'IBM Plex Mono', monospace",
            color: "var(--fg3)",
            background: "var(--ink2)",
            border: "1px solid var(--wire)",
            borderRadius: 5,
            padding: "3px 8px",
          }}>
            {convertedData.nodes.length} nodes
          </div>
          <div style={{
            fontSize: 10,
            fontFamily: "'IBM Plex Mono', monospace",
            color: "var(--fg3)",
            background: "var(--ink2)",
            border: "1px solid var(--wire)",
            borderRadius: 5,
            padding: "3px 8px",
          }}>
            {convertedData.links.length} edges
          </div>
        </div>
      </div>
    </div>
  );
}
