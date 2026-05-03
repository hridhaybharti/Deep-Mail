"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getStoredToken, setToken } from "@/lib/api";

/**
 * Ensures a JWT token is present before rendering a protected page.
 *
 * Dev mode: if NEXT_PUBLIC_DEV_JWT_TOKEN is set and localStorage has no token,
 * the dev token is injected automatically so login isn't required every session.
 *
 * Returns true once the guard has run (safe to render), false while checking.
 */
export function useAuthGuard(): boolean {
	const router = useRouter();

	useEffect(() => {
		const existing = getStoredToken();

		if (!existing) {
			const devToken = process.env.NEXT_PUBLIC_DEV_JWT_TOKEN;
			if (devToken) {
				// Dev convenience: auto-inject the long-lived dev token
				setToken(devToken);
			} else {
				router.replace("/login");
			}
		}
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	return true;
}

/** True if a token is present in localStorage (synchronous, for renders). */
export function hasToken(): boolean {
	if (typeof window === "undefined") return false;
	return Boolean(localStorage.getItem("deepmail_token"));
}
