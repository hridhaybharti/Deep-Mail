export const GMAIL_SCOPES = "https://www.googleapis.com/auth/gmail.readonly";

export interface GmailToken {
	access_token: string;
	refresh_token?: string;
	expires_at: number;
}

export interface GmailMessage {
	id: string;
	threadId: string;
	snippet: string;
	from: string;
	fromName: string;
	subject: string;
	date: string;
	sizeEstimate: number;
}

export interface MessagesPage {
	messages: GmailMessage[];
	nextPageToken?: string;
}

// ── OAuth ──────────────────────────────────────────────────────────────────────

export function getGmailAuthUrl(redirectUri: string): string {
	const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
	if (!clientId) throw new Error("NEXT_PUBLIC_GOOGLE_CLIENT_ID is not set");

	const params = new URLSearchParams({
		client_id: clientId,
		redirect_uri: redirectUri,
		response_type: "code",
		scope: GMAIL_SCOPES,
		access_type: "offline",
		prompt: "consent",
		state: "gmail",
	});

	return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

// ── Token storage (sessionStorage) ────────────────────────────────────────────

const TOKEN_KEY = "dm_gmail_token";

export function saveGmailToken(token: GmailToken): void {
	sessionStorage.setItem(TOKEN_KEY, JSON.stringify(token));
}

export function loadGmailToken(): GmailToken | null {
	try {
		const raw = sessionStorage.getItem(TOKEN_KEY);
		if (!raw) return null;
		const t: GmailToken = JSON.parse(raw);
		if (t.expires_at < Date.now() + 30_000) return null; // expire with 30s buffer
		return t;
	} catch {
		return null;
	}
}

export function clearGmailToken(): void {
	sessionStorage.removeItem(TOKEN_KEY);
}

// ── Header parsing helpers ─────────────────────────────────────────────────────

function parseFromHeader(from: string): { name: string; email: string } {
	const match = from.match(/^"?([^"<]+)"?\s*<([^>]+)>$/);
	if (match) return { name: match[1].trim(), email: match[2].trim() };
	return { name: from, email: from };
}

export function formatGmailDate(dateStr: string): string {
	if (!dateStr) return "";
	const d = new Date(dateStr);
	if (isNaN(d.getTime())) return dateStr;
	const now = new Date();
	const diffMs = now.getTime() - d.getTime();
	const diffDays = Math.floor(diffMs / 86_400_000);
	if (diffDays === 0) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	if (diffDays < 7) return d.toLocaleDateString([], { weekday: "short" });
	if (diffDays < 365) return d.toLocaleDateString([], { month: "short", day: "numeric" });
	return d.toLocaleDateString([], { year: "numeric", month: "short" });
}

// ── Gmail API ──────────────────────────────────────────────────────────────────

async function gmailFetch(path: string, accessToken: string): Promise<unknown> {
	const res = await fetch(`https://gmail.googleapis.com/gmail/v1${path}`, {
		headers: { Authorization: `Bearer ${accessToken}` },
	});
	if (res.status === 401) throw new GmailAuthError("Access token expired");
	if (!res.ok) throw new Error(`Gmail API ${res.status}: ${await res.text()}`);
	return res.json();
}

export class GmailAuthError extends Error {}

export async function listMessages(
	accessToken: string,
	query = "in:inbox",
	pageToken?: string,
): Promise<MessagesPage> {
	const params = new URLSearchParams({ q: query, maxResults: "25" });
	if (pageToken) params.set("pageToken", pageToken);

	const data = (await gmailFetch(
		`/users/me/messages?${params}`,
		accessToken,
	)) as { messages?: { id: string; threadId: string }[]; nextPageToken?: string };

	const stubs = data.messages ?? [];
	if (stubs.length === 0) return { messages: [] };

	// Fetch metadata for each stub in parallel
	const metas = await Promise.allSettled(
		stubs.map((s) => getMessageMeta(accessToken, s.id)),
	);

	const messages = metas
		.filter((r): r is PromiseFulfilledResult<GmailMessage> => r.status === "fulfilled")
		.map((r) => r.value);

	return { messages, nextPageToken: data.nextPageToken };
}

export async function getMessageMeta(
	accessToken: string,
	messageId: string,
): Promise<GmailMessage> {
	const data = (await gmailFetch(
		`/users/me/messages/${messageId}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
		accessToken,
	)) as {
		id: string;
		threadId: string;
		snippet?: string;
		sizeEstimate?: number;
		payload?: { headers?: { name: string; value: string }[] };
	};

	const h = (name: string) =>
		data.payload?.headers?.find((x) => x.name.toLowerCase() === name.toLowerCase())?.value ?? "";

	const fromRaw = h("From");
	const { name: fromName } = parseFromHeader(fromRaw);

	return {
		id: data.id,
		threadId: data.threadId,
		snippet: data.snippet ?? "",
		from: fromRaw,
		fromName: fromName || fromRaw,
		subject: h("Subject") || "(no subject)",
		date: h("Date"),
		sizeEstimate: data.sizeEstimate ?? 0,
	};
}

export async function fetchRawEmail(
	accessToken: string,
	messageId: string,
	filename: string,
): Promise<File> {
	const data = (await gmailFetch(
		`/users/me/messages/${messageId}?format=raw`,
		accessToken,
	)) as { raw: string };

	// base64url → binary
	const b64 = data.raw.replace(/-/g, "+").replace(/_/g, "/");
	const binary = atob(b64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

	return new File([bytes], filename, { type: "message/rfc822" });
}
