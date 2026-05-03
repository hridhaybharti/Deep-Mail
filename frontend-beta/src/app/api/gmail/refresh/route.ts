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

	let refreshToken: string;
	try {
		({ refreshToken } = await req.json());
	} catch {
		return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
	}

	if (!refreshToken) {
		return NextResponse.json({ error: "Missing refreshToken" }, { status: 400 });
	}

	const res = await fetch("https://oauth2.googleapis.com/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			refresh_token: refreshToken,
			client_id: clientId,
			client_secret: clientSecret,
			grant_type: "refresh_token",
		}),
	});

	const data = (await res.json()) as {
		access_token?: string;
		expires_in?: number;
		error?: string;
		error_description?: string;
	};

	if (!res.ok) {
		return NextResponse.json(
			{ error: data.error_description ?? data.error ?? "Token refresh failed" },
			{ status: 400 },
		);
	}

	return NextResponse.json({
		access_token: data.access_token,
		expires_in: data.expires_in,
	});
}
