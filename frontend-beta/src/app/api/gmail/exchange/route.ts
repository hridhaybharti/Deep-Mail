import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
	const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
	const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

	if (!clientId || !clientSecret) {
		return NextResponse.json(
			{ error: "Google OAuth credentials not configured on the server" },
			{ status: 500 },
		);
	}

	let code: string, redirectUri: string;
	try {
		({ code, redirectUri } = await req.json());
	} catch {
		return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
	}

	if (!code || !redirectUri) {
		return NextResponse.json({ error: "Missing code or redirectUri" }, { status: 400 });
	}

	const res = await fetch("https://oauth2.googleapis.com/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			code,
			client_id: clientId,
			client_secret: clientSecret,
			redirect_uri: redirectUri,
			grant_type: "authorization_code",
		}),
	});

	const data = (await res.json()) as {
		access_token?: string;
		refresh_token?: string;
		expires_in?: number;
		error?: string;
		error_description?: string;
	};

	if (!res.ok) {
		return NextResponse.json(
			{ error: data.error_description ?? data.error ?? "Token exchange failed" },
			{ status: 400 },
		);
	}

	return NextResponse.json({
		access_token: data.access_token,
		refresh_token: data.refresh_token,
		expires_in: data.expires_in,
	});
}
