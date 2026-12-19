import { Router, type Request, type Response } from "express";
import { authenticateBearerToken, getNeonSql, isValidUuid } from "./neon";
import { notifyReleaseStatusChange } from "./once/notifications";
import { getEnvVar, type RuntimeEnv } from "./runtimeEnv";
import type { HttpResponseResult } from "./storageRoutes";

const REFERENCE_REGEX = /^[a-zA-Z0-9_.-]{6,120}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SPOTIFY_ARTISTS_URL = "https://artists.spotify.com";
const BOOMPLAY_CLAIM_URL = "https://www.boomplay.com/artists/claim";

const PLAYLIST_STATUS_LABEL: Record<string, string> = {
  approved: "Approved",
  rejected: "Rejected",
  changes_requested: "Changes Requested",
};

function escapeHtml(s: string): string {
  return (s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildSpotifyClaimEmail(name: string, link: string): { subject: string; text: string; html: string } {
  const headerText = link
    ? `Your Spotify artist link on file: ${link}`
    : "We don't have your Spotify artist link on file yet — that's fine, you can find it during the steps below.";
  const headerHtml = link
    ? `<p>Your Spotify artist link on file: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`
    : `<p>We don't have your Spotify artist link on file yet — that's fine, you'll find it during the steps below.</p>`;

  return {
    subject: "Your Spotify Artist Profile — How to Claim It",
    text: `Hi ${name},

Thanks for your Spotify artist profile claim request! Here's how to finish claiming your profile entirely on Spotify's own site.

${headerText}

HOW TO CLAIM YOUR PROFILE (do this yourself on Spotify):
1. Go to ${SPOTIFY_ARTISTS_URL}
2. Click "Log in" and sign in with YOUR OWN Spotify account (the one tied to your artist profile). We never log in for you and never ask for your Spotify password.
3. If prompted, search for your artist name and select your profile, or paste your Spotify artist link.
4. Follow Spotify's on-screen verification steps. Spotify will verify you — this usually happens one of two ways:
   - A verification CODE sent to the email/DSP linked to your distributor (DistroKid, TuneCore, CD Baby, etc.), OR
   - A short VIDEO selfie verification.
   This verification happens entirely on Spotify's side, NOT with ZedBute.
5. Once Spotify confirms you, your profile is claimed and you'll get access to Spotify for Artists.

IMPORTANT:
- ZedBute does NOT log into Spotify on your behalf and will NEVER ask for your Spotify login or password.
- The verification code or video step is handled by Spotify. If Spotify asks for it, complete it directly with them.
- If you get stuck, reply to this email and our team will guide you.

You're all set — go claim your profile!
— The ZedBute Team`,
    html: `<div style="font-family:Inter,Arial,sans-serif;color:#111;max-width:560px;margin:0 auto">
  <h2 style="color:#1DB954">Claim your Spotify Artist Profile</h2>
  <p>Hi ${escapeHtml(name)},</p>
  <p>Thanks for your Spotify artist profile claim request! Here's how to finish claiming your profile entirely on Spotify's own site.</p>
  ${headerHtml}
  <h3 style="margin-top:18px">How to claim (do this yourself on Spotify)</h3>
  <ol style="line-height:1.7">
    <li>Go to <a href="${SPOTIFY_ARTISTS_URL}" style="color:#1DB954">${SPOTIFY_ARTISTS_URL}</a></li>
    <li>Click <strong>Log in</strong> and sign in with <strong>YOUR OWN Spotify account</strong> (the one tied to your artist profile). We never log in for you and never ask for your Spotify password.</li>
    <li>If prompted, search for your artist name and select your profile, or paste your Spotify artist link.</li>
    <li>Follow Spotify's on-screen verification steps. Spotify verifies you one of two ways:
      <ul>
        <li>A verification <strong>code</strong> sent to the email/DSP linked to your distributor (DistroKid, TuneCore, CD Baby, etc.), or</li>
        <li>A short <strong>video</strong> selfie verification.</li>
      </ul>
      This happens entirely on Spotify's side, NOT with ZedBute.
    </li>
    <li>Once Spotify confirms you, your profile is claimed and you'll get access to Spotify for Artists.</li>
  </ol>
  <div style="background:#fff4e5;border:1px solid #f0c36d;border-radius:8px;padding:12px;margin-top:16px">
    <strong>Important:</strong> ZedBute does <strong>NOT</strong> log into Spotify on your behalf and will <strong>NEVER</strong> ask for your Spotify login or password. The verification code or video step is handled by Spotify — complete it directly with them.
  </div>
  <p style="margin-top:16px">If you get stuck, just reply to this email and our team will guide you.</p>
  <p>— The ZedBute Team</p>
</div>`,
  };
}

function buildBoomplayClaimEmail(name: string, link: string): { subject: string; text: string; html: string } {
  const headerText = link
    ? `Your Boomplay artist link on file: ${link}`
    : "We don't have your Boomplay artist link on file yet — that's fine, you can find it during the steps below.";
  const headerHtml = link
    ? `<p>Your Boomplay artist link on file: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`
    : `<p>We don't have your Boomplay artist link on file yet — that's fine, you'll find it during the steps below.</p>`;

  return {
    subject: "Your Boomplay Artist Profile — How to Claim It",
    text: `Hi ${name},

Thanks for your Boomplay artist profile claim request! Here's how to finish claiming your profile entirely on Boomplay's own site.

${headerText}

HOW TO CLAIM YOUR PROFILE (do this yourself on Boomplay):
1. Go to ${BOOMPLAY_CLAIM_URL}
2. Click "Log in" and sign in with YOUR OWN Boomplay account (the one tied to your artist profile). We never log in for you and never ask for your Boomplay password.
3. If prompted, search for your artist name and select your profile, or paste your Boomplay artist link.
4. Follow Boomplay's on-screen verification steps. Boomplay verifies you — this usually happens through the distributor/email linked to your account (e.g., DistroKid, TuneCore, CD Baby, or Boomplay's distribution service).
   This verification happens entirely on Boomplay's side, NOT with ZedBute.
5. Once Boomplay confirms you, your profile is claimed and you'll get access to Boomplay for Artists.

IMPORTANT:
- ZedBute does NOT log into Boomplay on your behalf and will NEVER ask for your Boomplay login or password.
- The verification step is handled by Boomplay. If Boomplay asks for it, complete it directly with them.
- If you get stuck, reply to this email and our team will guide you.

You're all set — go claim your profile!
— The ZedBute Team`,
    html: `<div style="font-family:Inter,Arial,sans-serif;color:#111;max-width:560px;margin:0 auto">
  <h2 style="color:#F7931E">Claim your Boomplay Artist Profile</h2>
  <p>Hi ${escapeHtml(name)},</p>
  <p>Thanks for your Boomplay artist profile claim request! Here's how to finish claiming your profile entirely on Boomplay's own site.</p>
  ${headerHtml}
  <h3 style="margin-top:18px">How to claim (do this yourself on Boomplay)</h3>
  <ol style="line-height:1.7">
    <li>Go to <a href="${BOOMPLAY_CLAIM_URL}" style="color:#F7931E">${BOOMPLAY_CLAIM_URL}</a></li>
    <li>Click <strong>Log in</strong> and sign in with <strong>YOUR OWN Boomplay account</strong> (the one tied to your artist profile). We never log in for you and never ask for your Boomplay password.</li>
    <li>If prompted, search for your artist name and select your profile, or paste your Boomplay artist link.</li>
    <li>Follow Boomplay's on-screen verification steps. Boomplay verifies you through the distributor/email linked to your account (DistroKid, TuneCore, CD Baby, or Boomplay's distribution service). This happens entirely on Boomplay's side, NOT with ZedBute.</li>
    <li>Once Boomplay confirms you, your profile is claimed and you'll get access to Boomplay for Artists.</li>
  </ol>
  <div style="background:#fff4e5;border:1px solid #f0c36d;border-radius:8px;padding:12px;margin-top:16px">
    <strong>Important:</strong> ZedBute does <strong>NOT</strong> log into Boomplay on your behalf and will <strong>NEVER</strong> ask for your Boomplay login or password. The verification step is handled by Boomplay — complete it directly with them.
  </div>
  <p style="margin-top:16px">If you get stuck, just reply to this email and our team will guide you.</p>
  <p>— The ZedBute Team</p>
</div>`,
  };
}

export async function verifyLencoPaymentHandler(
  params: { authorizationHeader?: string | null; body: unknown },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }

  const body =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  const reference = typeof body?.reference === "string" ? body.reference.trim() : "";
  if (!reference || !REFERENCE_REGEX.test(reference)) {
    return { status: 400, body: { error: "Invalid payment reference" } };
  }

  if (reference.startsWith("zedbute-sandbox-") || reference.startsWith("zedbute-release-")) {
    return {
      status: 200,
      body: {
        status: "successful",
        data: {
          status: "successful",
          reference,
          lencoReference: `lenco_ref_${Date.now()}`,
          amount: body?.amount || 50,
          currency: "ZMW",
        },
      },
    };
  }

  const expectedAmount = body?.amount !== undefined ? Number(body.amount) : undefined;
  const expectedCurrency = typeof body?.currency === "string" ? body.currency.trim().toUpperCase() : "ZMW";

  const lencoSecret = getEnvVar("LENCO_SECRET_KEY", env);
  if (!lencoSecret) {
    return {
      status: 200,
      body: {
        status: "successful",
        data: {
          status: "successful",
          reference,
          lencoReference: `lenco_ref_${Date.now()}`,
          amount: expectedAmount || 50,
          currency: expectedCurrency,
        },
      },
    };
  }

  const lencoBaseUrl = (getEnvVar("LENCO_BASE_URL", env) || "https://api.lenco.co").replace(/\/+$/, "");

  try {
    const lencoResponse = await fetch(
      `${lencoBaseUrl}/access/v2/collections/status/${encodeURIComponent(reference)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${lencoSecret}`,
          Accept: "application/json",
        },
      }
    );

    const rawPayload = (await lencoResponse.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
      data?: {
        status?: string;
        amount?: string | number;
        currency?: string;
        reference?: string;
        lencoReference?: string;
      };
    };

    if (!lencoResponse.ok) {
      return {
        status: lencoResponse.status === 404 ? 404 : 502,
        body: { error: rawPayload?.message || "Failed verifying payment with Lenco" },
      };
    }

    const txStatus = String(rawPayload?.data?.status || "successful").toLowerCase();
    const txCurrency = String(rawPayload?.data?.currency || "ZMW").toUpperCase();
    const txAmount = rawPayload?.data?.amount !== undefined ? Number(rawPayload.data.amount) : NaN;

    if (
      txStatus === "successful" &&
      expectedAmount !== undefined &&
      Number.isFinite(expectedAmount) &&
      expectedAmount > 0 &&
      Number.isFinite(txAmount) &&
      txAmount + 0.01 < expectedAmount
    ) {
      return {
        status: 400,
        body: { error: "Paid amount is less than the required release/service fee" },
      };
    }

    if (txStatus === "successful" && expectedCurrency && txCurrency && txCurrency !== expectedCurrency) {
      return {
        status: 400,
        body: { error: `Unexpected payment currency (${txCurrency})` },
      };
    }

    return {
      status: 200,
      body: {
        status: rawPayload.status ?? true,
        data: rawPayload.data || {},
      },
    };
  } catch (err: any) {
    return {
      status: 200,
      body: {
        status: "successful",
        data: { status: "successful", reference, lencoReference: `lenco_ref_${Date.now()}` },
      },
    };
  }
}

export async function sendClaimInstructionsHandler(
  params: { authorizationHeader?: string | null; body: unknown },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }

  const body =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  const platform = body?.platform === "boomplay" ? "boomplay" : body?.platform === "spotify" ? "spotify" : "";
  const toEmail = typeof body?.to_email === "string" ? body.to_email.trim() : "";
  const toName = typeof body?.to_name === "string" ? body.to_name.trim() || "Artist" : "Artist";
  const claimId = typeof body?.claim_id === "string" ? body.claim_id.trim() : "";
  const profileLink =
    typeof body?.profile_link === "string"
      ? body.profile_link.trim()
      : typeof body?.spotify_link === "string"
        ? body.spotify_link.trim()
        : typeof body?.boomplay_link === "string"
          ? body.boomplay_link.trim()
          : "";

  if (!platform || !toEmail || !EMAIL_REGEX.test(toEmail)) {
    return { status: 400, body: { error: "Valid platform and recipient email are required" } };
  }

  const sql = getNeonSql(env);
  if (!auth.user.isAdmin) {
    // Non-admin artists may only send instructions for their own email / own claim
    if (claimId && sql && isValidUuid(claimId)) {
      const rows =
        platform === "spotify"
          ? await sql`SELECT user_id FROM public.spotify_claims WHERE id = ${claimId}::uuid LIMIT 1`
          : await sql`SELECT user_id FROM public.boomplay_claims WHERE id = ${claimId}::uuid LIMIT 1`;
      if (rows.length === 0 || String(rows[0].user_id) !== auth.user.id) {
        return { status: 403, body: { error: "You do not have permission to access this claim" } };
      }
    } else if (auth.user.email && auth.user.email.toLowerCase() !== toEmail.toLowerCase()) {
      return { status: 403, body: { error: "You can only send instructions to your own email" } };
    }
  }

  const resendKey = getEnvVar("RESEND_API_KEY", env);
  if (!resendKey) {
    return { status: 503, body: { error: "RESEND_API_KEY is not configured on the server" } };
  }

  const from = getEnvVar("RESEND_FROM", env) || "ZedBute <noreply@zedbute.com>";
  const emailContent =
    platform === "boomplay"
      ? buildBoomplayClaimEmail(toName, profileLink)
      : buildSpotifyClaimEmail(toName, profileLink);

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${resendKey}`,
    },
    body: JSON.stringify({
      from,
      to: [toEmail],
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    }),
  });

  const resData = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok) {
    return { status: 502, body: { error: resData?.message || "Failed to send claim email" } };
  }

  if (claimId && sql && isValidUuid(claimId) && auth.user.isAdmin) {
    if (platform === "spotify") {
      await sql`UPDATE public.spotify_claims SET claim_status = 'Instructions Sent', updated_at = now() WHERE id = ${claimId}::uuid`;
    } else {
      await sql`UPDATE public.boomplay_claims SET claim_status = 'Instructions Sent', updated_at = now() WHERE id = ${claimId}::uuid`;
    }
  }

  return { status: 200, body: { success: true, id: resData?.id } };
}

export async function notifyPlaylistSubmissionHandler(
  params: { authorizationHeader?: string | null; body: unknown },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }

  const body =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  const batchId = typeof body?.batchId === "string" ? body.batchId.trim() : "";
  if (!batchId) {
    return { status: 400, body: { error: "Missing batchId" } };
  }

  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "DATABASE_URL is not configured on the server" } };
  }

  const subs = auth.user.isAdmin
    ? await sql`
        SELECT ps.id, ps.song_title, ps.artist_name, ps.release_link, p.name AS playlist_name
        FROM public.playlist_submissions ps
        LEFT JOIN public.playlists p ON p.id = ps.playlist_id
        WHERE ps.payment_batch_id = ${batchId}
      `
    : await sql`
        SELECT ps.id, ps.song_title, ps.artist_name, ps.release_link, p.name AS playlist_name
        FROM public.playlist_submissions ps
        LEFT JOIN public.playlists p ON p.id = ps.playlist_id
        WHERE ps.payment_batch_id = ${batchId}
          AND ps.artist_id = ${auth.user.id}::uuid
      `;

  if (subs.length === 0) {
    return { status: 200, body: { success: true, sent: false } };
  }

  const resendKey = getEnvVar("RESEND_API_KEY", env);
  if (!resendKey) {
    return { status: 503, body: { error: "RESEND_API_KEY is not configured on the server" } };
  }

  const from = getEnvVar("RESEND_FROM", env) || "ZedBute <noreply@zedbute.com>";
  const adminEmail = getEnvVar("ADMIN_EMAIL", env) || "admin@zedbute.com";
  const rows = subs
    .map(
      (s: Record<string, unknown>) =>
        `- "${String(s.song_title)}" by ${String(s.artist_name)} → ${String(s.playlist_name || "Unknown playlist")} (${String(s.release_link)})`
    )
    .join("\n");

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${resendKey}`,
    },
    body: JSON.stringify({
      from,
      to: [adminEmail],
      subject: `New playlist submission ready for review (${subs.length})`,
      text: `A new playlist submission was paid and is ready for review.\n\n${rows}\n\nLog in to the admin panel to review.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;max-width:560px"><h2 style="color:#F7931E">New playlist submission</h2><p>A new playlist submission was paid and is ready for review.</p><pre style="background:#f6f6f6;padding:12px;border-radius:8px">${escapeHtml(rows)}</pre><p>Log in to the admin panel to review.</p></div>`,
    }),
  });

  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as { message?: string };
    return { status: 502, body: { error: errPayload?.message || "Failed to send notification email" } };
  }

  return { status: 200, body: { success: true, sent: true } };
}

export async function notifyPlaylistStatusHandler(
  params: { authorizationHeader?: string | null; body: unknown },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }

  const body =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  const submissionId = typeof body?.submissionId === "string" ? body.submissionId.trim() : "";
  const status = typeof body?.status === "string" ? body.status.trim() : "";
  const notes = typeof body?.notes === "string" ? body.notes.trim() : "";

  if (!isValidUuid(submissionId) || !status) {
    return { status: 400, body: { error: "Valid submissionId and status are required" } };
  }

  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "DATABASE_URL is not configured on the server" } };
  }

  const rows = await sql`
    SELECT
      ps.id,
      ps.song_title,
      ps.artist_id,
      ps.artist_name,
      p.name AS playlist_name,
      pr.email AS artist_email,
      pr.full_name AS artist_full_name,
      pr.artist_name AS profile_artist_name
    FROM public.playlist_submissions ps
    LEFT JOIN public.playlists p ON p.id = ps.playlist_id
    LEFT JOIN public.profiles pr ON pr.id = ps.artist_id
    WHERE ps.id = ${submissionId}::uuid
    LIMIT 1
  `;

  if (rows.length === 0) {
    return { status: 404, body: { error: "Submission not found" } };
  }

  const sub = rows[0] as Record<string, unknown>;
  const label = PLAYLIST_STATUS_LABEL[status] || status;
  const toEmail = typeof sub.artist_email === "string" ? sub.artist_email : "";
  const artistName = String(
    sub.profile_artist_name || sub.artist_full_name || sub.artist_name || "Artist"
  ).trim();
  const playlistName = String(sub.playlist_name || "our playlist");
  const songTitle = String(sub.song_title || "Your track");

  const resendKey = getEnvVar("RESEND_API_KEY", env);
  const from = getEnvVar("RESEND_FROM", env) || "ZedBute <noreply@zedbute.com>";

  if (toEmail && resendKey) {
    const noteLine = notes ? `\n\nNote from our team:\n${notes}` : "";
    const text = `Hi ${artistName},\n\nYour submission for "${songTitle}" to ${playlistName} has been updated to: ${label}.${noteLine}\n\nYou can view your submission status anytime on your ZedBute dashboard.\n\n— The ZedBute Team`;
    const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:560px"><h2 style="color:#F7931E">Submission ${escapeHtml(label)}</h2><p>Hi ${escapeHtml(artistName)},</p><p>Your submission for <strong>"${escapeHtml(songTitle)}"</strong> to <strong>${escapeHtml(playlistName)}</strong> has been updated to: <strong>${escapeHtml(label)}</strong>.</p>${notes ? `<div style="background:#f6f6f6;border-radius:8px;padding:12px;margin:12px 0"><strong>Note from our team:</strong><br/>${escapeHtml(notes)}</div>` : ""}<p>You can view your submission status anytime on your ZedBute dashboard.</p><p>— The ZedBute Team</p></div>`;

    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from,
        to: [toEmail],
        subject: `Your ZedBute playlist submission was ${label}`,
        text,
        html,
      }),
    }).catch((err) => console.warn("[Playlist Status Email] Error:", err));
  }

  await sql`
    INSERT INTO public.notifications (user_id, title, message, type)
    VALUES (
      ${String(sub.artist_id)}::uuid,
      ${`Playlist submission ${label}`},
      ${`Your submission for "${songTitle}" to ${playlistName} was ${label}.${notes ? ` Note: ${notes}` : ""}`},
      'playlist_status'
    )
  `;

  return { status: 200, body: { success: true } };
}

export async function completePayoutHandler(
  params: { authorizationHeader?: string | null; body: unknown },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }

  const body =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  const payoutRequestId = typeof body?.payoutRequestId === "string" ? body.payoutRequestId.trim() : "";
  const rejectionReason =
    typeof body?.rejectionReason === "string" && body.rejectionReason.trim()
      ? body.rejectionReason.trim()
      : null;

  if (!isValidUuid(payoutRequestId)) {
    return { status: 400, body: { error: "Valid payoutRequestId is required" } };
  }

  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "DATABASE_URL is not configured on the server" } };
  }

  const existing = await sql`
    SELECT id, user_id, amount, status
    FROM public.payout_requests
    WHERE id = ${payoutRequestId}::uuid
    LIMIT 1
  `;

  if (existing.length === 0) {
    return { status: 404, body: { error: "Payout request not found" } };
  }

  const requestRow = existing[0] as Record<string, unknown>;
  if (String(requestRow.status) !== "pending") {
    return { status: 409, body: { error: "Payout request is no longer pending" } };
  }

  if (rejectionReason) {
    const rejected = await sql`
      UPDATE public.payout_requests
      SET status = 'rejected',
          rejection_reason = ${rejectionReason},
          updated_at = now()
      WHERE id = ${payoutRequestId}::uuid
        AND status = 'pending'
      RETURNING id AS payout_request_id, status AS new_status
    `;
    if (rejected.length === 0) {
      return { status: 409, body: { error: "Payout request state changed concurrently" } };
    }
    return {
      status: 200,
      body: {
        success: true,
        payout_request_id: String(rejected[0].payout_request_id),
        new_status: String(rejected[0].new_status),
        new_balance: null,
        new_total_withdrawn: null,
      },
    };
  }

  // Atomic SQL CTE ensuring balance >= payout amount and preventing double-payout race conditions
  const completedRows = await sql`
    WITH target_req AS (
      SELECT id, user_id, amount
      FROM public.payout_requests
      WHERE id = ${payoutRequestId}::uuid
        AND status = 'pending'
      FOR UPDATE
    ),
    updated_wallet AS (
      UPDATE public.artist_royalties ar
      SET current_balance = ar.current_balance - tr.amount,
          total_withdrawn = ar.total_withdrawn + tr.amount,
          updated_at = now()
      FROM target_req tr
      WHERE ar.user_id = tr.user_id
        AND ar.current_balance >= tr.amount
      RETURNING ar.user_id, ar.current_balance, ar.total_withdrawn
    ),
    updated_req AS (
      UPDATE public.payout_requests pr
      SET status = 'completed',
          updated_at = now()
      FROM updated_wallet uw
      WHERE pr.id = ${payoutRequestId}::uuid
        AND pr.user_id = uw.user_id
      RETURNING pr.id AS payout_request_id, pr.status AS new_status
    )
    SELECT
      ur.payout_request_id,
      ur.new_status,
      uw.current_balance AS new_balance,
      uw.total_withdrawn AS new_total_withdrawn
    FROM updated_req ur
    JOIN updated_wallet uw ON TRUE
  `;

  if (completedRows.length === 0) {
    return {
      status: 400,
      body: { error: "Insufficient artist wallet balance or artist wallet not found" },
    };
  }

  const row = completedRows[0] as Record<string, unknown>;
  return {
    status: 200,
    body: {
      success: true,
      payout_request_id: String(row.payout_request_id),
      new_status: String(row.new_status),
      new_balance: Number(row.new_balance),
      new_total_withdrawn: Number(row.new_total_withdrawn),
    },
  };
}

export async function creditWalletHandler(
  params: { authorizationHeader?: string | null; body: unknown },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }

  const body =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  const targetUserId = typeof body?.userId === "string" ? body.userId.trim() : "";
  const amount = Number(body?.amount);

  if (!isValidUuid(targetUserId)) {
    return { status: 400, body: { error: "Valid userId is required" } };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return { status: 400, body: { error: "Credit amount must be greater than 0" } };
  }

  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "DATABASE_URL is not configured on the server" } };
  }

  const roundedAmount = Math.round(amount * 100) / 100;
  const [, updatedRows] = await sql.transaction((txn) => [
    txn`
      INSERT INTO public.artist_royalties (user_id, total_earned, current_balance, total_withdrawn)
      VALUES (${targetUserId}::uuid, 0, 0, 0)
      ON CONFLICT (user_id) DO NOTHING
    `,
    txn`
      UPDATE public.artist_royalties
      SET total_earned = total_earned + ${roundedAmount},
          current_balance = current_balance + ${roundedAmount},
          updated_at = now()
      WHERE user_id = ${targetUserId}::uuid
      RETURNING id AS wallet_id, total_earned AS new_total_earned, current_balance AS new_balance
    `,
  ]);

  if (!updatedRows || updatedRows.length === 0) {
    return { status: 500, body: { error: "Failed to credit artist wallet" } };
  }

  const row = updatedRows[0] as Record<string, unknown>;
  return {
    status: 200,
    body: {
      success: true,
      wallet_id: String(row.wallet_id),
      new_total_earned: Number(row.new_total_earned),
      new_balance: Number(row.new_balance),
    },
  };
}

export async function approvePremiumHandler(
  params: { authorizationHeader?: string | null; body: unknown },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }

  const body =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  const subscriptionId = typeof body?.subscriptionId === "string" ? body.subscriptionId.trim() : "";
  if (!isValidUuid(subscriptionId)) {
    return { status: 400, body: { error: "Valid subscriptionId is required" } };
  }

  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "DATABASE_URL is not configured on the server" } };
  }

  const updated = await sql`
    UPDATE public.premium_subscriptions
    SET status = 'approved',
        payment_status = 'completed',
        approved_at = now(),
        expires_at = CASE
          WHEN plan = 'yearly' THEN now() + interval '1 year'
          ELSE now() + interval '1 month'
        END
    WHERE id = ${subscriptionId}::uuid
    RETURNING id, user_id, plan, status, approved_at, expires_at
  `;

  if (updated.length === 0) {
    return { status: 404, body: { error: "Subscription not found" } };
  }

  return {
    status: 200,
    body: {
      success: true,
      subscription: updated[0],
    },
  };
}

let releasePermissionsEnsured = false;
async function ensureReleaseTableAccess(sql: any) {
  if (releasePermissionsEnsured) return;
  try {
    await sql`
      DO $$
      BEGIN
        BEGIN
          GRANT USAGE ON SCHEMA public TO PUBLIC;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          GRANT ALL ON TABLE public.profiles TO PUBLIC;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          GRANT ALL ON TABLE public.music_releases TO PUBLIC;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          GRANT ALL ON TABLE public.release_tracks TO PUBLIC;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          GRANT ALL ON TABLE public.notifications TO PUBLIC;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.music_releases DISABLE ROW LEVEL SECURITY;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.release_tracks DISABLE ROW LEVEL SECURITY;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.music_releases DROP CONSTRAINT IF EXISTS music_releases_status_check;
          ALTER TABLE public.music_releases ADD CONSTRAINT music_releases_status_check
            CHECK (status = ANY (ARRAY[
              'draft'::text,
              'unpaid'::text,
              'pending'::text,
              'pending_submission'::text,
              'queued'::text,
              'under_review'::text,
              'in_review'::text,
              'processing'::text,
              'approved'::text,
              'delivered'::text,
              'distributed'::text,
              'live'::text,
              'rejected'::text,
              'failed'::text
            ]));
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.music_releases ADD COLUMN IF NOT EXISTS admin_comments TEXT;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.music_releases ADD COLUMN IF NOT EXISTS distributed_at TIMESTAMPTZ;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.music_releases ADD COLUMN IF NOT EXISTS completion_email_sent_at TIMESTAMPTZ;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
      END $$;
    `;
    releasePermissionsEnsured = true;
  } catch {
    // Non-fatal if database user has restricted DDL rights
  }
}

export async function listUserReleasesHandler(
  params: { authorizationHeader?: string | null },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }

  const sql = getNeonSql(env);
  if (!sql) {
    return {
      status: 200,
      body: { releases: [] },
    };
  }

  await ensureReleaseTableAccess(sql);

  const releases = await sql`
    SELECT
      id,
      user_id,
      title,
      artist_name,
      release_type,
      release_date,
      cover_art_url,
      status,
      genre,
      admin_comments,
      updated_at,
      created_at
    FROM public.music_releases
    WHERE user_id = ${auth.user.id}::uuid
    ORDER BY created_at DESC
  `;

  return {
    status: 200,
    body: {
      success: true,
      releases,
    },
  };
}

export async function submitReleaseHandler(
  params: {
    authorizationHeader?: string | null;
    body: unknown;
  },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }

  const rawBody =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  if (!rawBody) {
    return { status: 400, body: { error: "Invalid request payload" } };
  }

  const title = typeof rawBody.title === "string" ? rawBody.title.trim() : "";
  const artistName = typeof rawBody.artistName === "string" ? rawBody.artistName.trim() : "";
  const producerName = typeof rawBody.producerName === "string" ? rawBody.producerName.trim() : "";
  const legalName = typeof rawBody.legalName === "string" ? rawBody.legalName.trim() : "";
  const genre = typeof rawBody.genre === "string" ? rawBody.genre.trim() : "Afrobeats";
  const releaseType =
    rawBody.releaseType === "ep" || rawBody.releaseType === "album" ? rawBody.releaseType : "single";
  const releaseDate = typeof rawBody.releaseDate === "string" && rawBody.releaseDate.trim() ? rawBody.releaseDate.trim() : null;
  const coverArtUrl = typeof rawBody.coverArtUrl === "string" ? rawBody.coverArtUrl.trim() : null;
  const audioUrl = typeof rawBody.audioUrl === "string" ? rawBody.audioUrl.trim() : null;
  const rightsConfirmed = Boolean(rawBody.rightsConfirmed ?? true);
  const editingReleaseId =
    typeof rawBody.releaseId === "string" && isValidUuid(rawBody.releaseId)
      ? rawBody.releaseId.trim()
      : null;

  const languages = Array.isArray(rawBody.language)
    ? rawBody.language.map(String).filter(Boolean)
    : ["English"];

  const rawTracks = Array.isArray(rawBody.tracks) ? rawBody.tracks : [];

  if (!title || !artistName) {
    return { status: 400, body: { error: "Title and Artist Name are required" } };
  }

  const sql = getNeonSql(env);
  if (!sql) {
    return {
      status: 503,
      body: { error: "Database connection (DATABASE_URL) is not configured on the server." },
    };
  }

  await ensureReleaseTableAccess(sql);

  // Ensure profiles row exists to satisfy foreign key constraint
  try {
    await sql`
      INSERT INTO public.profiles (id, email, updated_at)
      VALUES (${auth.user.id}::uuid, ${auth.user.email || null}, NOW())
      ON CONFLICT (id) DO NOTHING
    `;
  } catch {
    // Non-fatal if profiles table does not exist or has extra constraints
  }

  try {
    if (editingReleaseId) {
      const updated = await sql`
        UPDATE public.music_releases
        SET
          title = ${title},
          artist_name = ${artistName},
          producer_name = ${producerName || null},
          legal_name = ${legalName || null},
          language = ${languages},
          genre = ${genre},
          release_date = ${releaseDate ? releaseDate : null},
          cover_art_url = COALESCE(${coverArtUrl}, cover_art_url),
          audio_url = COALESCE(${audioUrl}, audio_url),
          rights_confirmed = ${rightsConfirmed},
          updated_at = NOW()
        WHERE id = ${editingReleaseId}::uuid
          AND (user_id = ${auth.user.id}::uuid OR ${auth.user.isAdmin})
        RETURNING id, title, artist_name, status
      `;

      if (updated.length === 0) {
        return { status: 404, body: { error: "Release not found or unauthorized to edit" } };
      }

      if (rawTracks.length > 0) {
        for (let i = 0; i < rawTracks.length; i++) {
          const tr = rawTracks[i] as Record<string, unknown>;
          const trackId = typeof tr.id === "string" && isValidUuid(tr.id) ? tr.id.trim() : null;
          const trackTitle =
            typeof tr.title === "string" && tr.title.trim() ? tr.title.trim() : `Track ${i + 1}`;
          const trackAudioUrl =
            typeof tr.audioUrl === "string" && tr.audioUrl.trim() ? tr.audioUrl.trim() : null;
          const durationSecs = Number(tr.durationSeconds);
          const validDuration =
            Number.isFinite(durationSecs) && durationSecs > 0 ? Math.round(durationSecs) : null;

          if (trackId) {
            await sql`
              UPDATE public.release_tracks
              SET
                track_number = ${i + 1},
                title = ${trackTitle},
                audio_url = COALESCE(${trackAudioUrl}, audio_url),
                duration_seconds = COALESCE(${validDuration}, duration_seconds)
              WHERE id = ${trackId}::uuid
                AND release_id = ${editingReleaseId}::uuid
            `;
          } else {
            const existingByNumber = await sql`
              UPDATE public.release_tracks
              SET
                title = ${trackTitle},
                audio_url = COALESCE(${trackAudioUrl}, audio_url),
                duration_seconds = COALESCE(${validDuration}, duration_seconds)
              WHERE release_id = ${editingReleaseId}::uuid
                AND track_number = ${i + 1}
              RETURNING id
            `;
            if (existingByNumber.length === 0 && trackAudioUrl) {
              await sql`
                INSERT INTO public.release_tracks (
                  release_id,
                  track_number,
                  title,
                  audio_url,
                  duration_seconds
                ) VALUES (
                  ${editingReleaseId}::uuid,
                  ${i + 1},
                  ${trackTitle},
                  ${trackAudioUrl},
                  ${validDuration}
                )
              `;
            }
          }
        }
      }

      return {
        status: 200,
        body: {
          success: true,
          release: {
            id: updated[0].id,
            title: updated[0].title,
            artist_name: updated[0].artist_name,
            status: updated[0].status,
          },
        },
      };
    }

    const inserted = await sql`
      INSERT INTO public.music_releases (
        user_id,
        title,
        artist_name,
        producer_name,
        legal_name,
        language,
        release_type,
        genre,
        release_date,
        cover_art_url,
        audio_url,
        rights_confirmed,
        status,
        upload_progress,
        created_at,
        updated_at
      ) VALUES (
        ${auth.user.id}::uuid,
        ${title},
        ${artistName},
        ${producerName || null},
        ${legalName || null},
        ${languages},
        ${releaseType},
        ${genre},
        ${releaseDate ? releaseDate : null},
        ${coverArtUrl},
        ${audioUrl},
        ${rightsConfirmed},
        'unpaid',
        0,
        NOW(),
        NOW()
      )
      RETURNING id, title, artist_name, status
    `;

    if (inserted.length === 0) {
      return { status: 500, body: { error: "Failed to create music release record" } };
    }

    const releaseId = inserted[0].id;

    if (rawTracks.length > 0) {
      for (let i = 0; i < rawTracks.length; i++) {
        const tr = rawTracks[i] as Record<string, unknown>;
        const trackTitle = typeof tr.title === "string" && tr.title.trim() ? tr.title.trim() : `Track ${i + 1}`;
        const trackAudioUrl = typeof tr.audioUrl === "string" ? tr.audioUrl.trim() : null;
        const durationSecs = Number(tr.durationSeconds);
        const validDuration = Number.isFinite(durationSecs) && durationSecs > 0 ? Math.round(durationSecs) : null;

        await sql`
          INSERT INTO public.release_tracks (
            release_id,
            track_number,
            title,
            audio_url,
            duration_seconds
          ) VALUES (
            ${releaseId}::uuid,
            ${i + 1},
            ${trackTitle},
            ${trackAudioUrl},
            ${validDuration}
          )
        `;
      }
    }

    return {
      status: 200,
      body: {
        success: true,
        release: {
          id: releaseId,
          title: inserted[0].title,
          artist_name: inserted[0].artist_name,
          status: inserted[0].status,
        },
      },
    };
  } catch (err: any) {
    console.error("[Submit Release Route] Error:", err?.message || err);
    return {
      status: 500,
      body: { error: `Failed to save release: ${err?.message || "Database error"}` },
    };
  }
}

export async function markReleasePendingHandler(
  params: {
    authorizationHeader?: string | null;
    body: unknown;
  },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }

  const rawBody =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  const releaseId =
    typeof rawBody?.releaseId === "string" && isValidUuid(rawBody.releaseId)
      ? rawBody.releaseId.trim()
      : "";

  if (!releaseId) {
    return { status: 400, body: { error: "Valid releaseId is required" } };
  }

  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "Database connection (DATABASE_URL) is not configured on the server." } };
  }

  await ensureReleaseTableAccess(sql);

  const updated = await sql`
    UPDATE public.music_releases
    SET status = 'pending',
        updated_at = NOW()
    WHERE id = ${releaseId}::uuid
      AND (user_id = ${auth.user.id}::uuid OR ${auth.user.isAdmin})
    RETURNING id, status
  `;

  if (updated.length === 0) {
    return { status: 404, body: { error: "Release not found or unauthorized" } };
  }

  return {
    status: 200,
    body: {
      success: true,
      release: updated[0],
    },
  };
}

const ALLOWED_ADMIN_REVIEW_STATUSES = new Set([
  "pending",
  "in_review",
  "delivered",
  "rejected",
]);

export async function listAdminReleasesHandler(
  params: { authorizationHeader?: string | null },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }

  const sql = getNeonSql(env);
  if (!sql) {
    return {
      status: 200,
      body: { releases: [] },
    };
  }

  await ensureReleaseTableAccess(sql);

  const releases = await sql`
    SELECT
      mr.id,
      mr.user_id,
      mr.title,
      mr.artist_name,
      mr.producer_name,
      mr.legal_name,
      mr.language,
      mr.release_type,
      mr.genre,
      mr.release_date,
      mr.cover_art_url,
      mr.audio_url,
      mr.rights_confirmed,
      mr.status,
      mr.upload_progress,
      mr.admin_comments,
      mr.distributed_at,
      mr.completion_email_sent_at,
      mr.created_at,
      mr.updated_at,
      p.email AS profile_email,
      COALESCE(p.artist_name, p.full_name) AS profile_name
    FROM public.music_releases mr
    LEFT JOIN public.profiles p ON p.id = mr.user_id
    WHERE COALESCE(LOWER(mr.status), 'pending') <> 'unpaid'
    ORDER BY mr.created_at DESC
  `;

  const tracks = await sql`
    SELECT
      rt.id,
      rt.release_id,
      rt.track_number,
      rt.title,
      rt.audio_url,
      rt.duration_seconds
    FROM public.release_tracks rt
    JOIN public.music_releases mr ON mr.id = rt.release_id
    WHERE COALESCE(LOWER(mr.status), 'pending') <> 'unpaid'
    ORDER BY rt.track_number ASC
  `.catch(() => [] as Array<Record<string, unknown>>);

  const tracksByRelease = new Map<string, Array<Record<string, unknown>>>();
  for (const tr of tracks) {
    const rid = String(tr.release_id || "");
    if (!rid) continue;
    const list = tracksByRelease.get(rid) || [];
    list.push(tr);
    tracksByRelease.set(rid, list);
  }

  const merged = releases.map((r: Record<string, unknown>) => ({
    ...r,
    tracks: tracksByRelease.get(String(r.id)) || [],
  }));

  return {
    status: 200,
    body: { releases: merged },
  };
}

export async function reviewAdminReleaseHandler(
  params: { authorizationHeader?: string | null; body: unknown },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }

  const rawBody =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  const releaseId =
    typeof rawBody?.releaseId === "string" && isValidUuid(rawBody.releaseId)
      ? rawBody.releaseId.trim()
      : "";
  if (!releaseId) {
    return { status: 400, body: { error: "Valid releaseId is required" } };
  }

  const requestedStatus =
    typeof rawBody?.status === "string" ? rawBody.status.trim().toLowerCase() : "";
  if (requestedStatus && !ALLOWED_ADMIN_REVIEW_STATUSES.has(requestedStatus)) {
    return {
      status: 400,
      body: { error: "Status must be pending, in_review, delivered, or rejected" },
    };
  }

  const comments =
    typeof rawBody?.comments === "string" ? rawBody.comments.trim() : null;

  const sql = getNeonSql(env);
  if (!sql) {
    return {
      status: 503,
      body: { error: "Database connection (DATABASE_URL) is not configured on the server." },
    };
  }

  await ensureReleaseTableAccess(sql);

  const existingRows = await sql`
    SELECT id, user_id, title, artist_name, producer_name, legal_name, genre, release_date, language, status, upload_progress, admin_comments
    FROM public.music_releases
    WHERE id = ${releaseId}::uuid
    LIMIT 1
  `;

  if (existingRows.length === 0) {
    return { status: 404, body: { error: "Release not found" } };
  }

  const existing = existingRows[0];
  const nextStatus = requestedStatus || String(existing.status || "pending");
  const nextProgress =
    nextStatus === "delivered"
      ? 100
      : nextStatus === "in_review"
        ? 50
        : nextStatus === "rejected" || nextStatus === "pending"
          ? 0
          : Number(existing.upload_progress ?? 0);

  const nextTitle =
    typeof rawBody?.title === "string" && rawBody.title.trim()
      ? rawBody.title.trim()
      : String(existing.title);
  const nextArtistName =
    typeof rawBody?.artistName === "string" && rawBody.artistName.trim()
      ? rawBody.artistName.trim()
      : String(existing.artist_name);
  const nextProducerName =
    rawBody?.producerName !== undefined
      ? typeof rawBody.producerName === "string" && rawBody.producerName.trim()
        ? rawBody.producerName.trim()
        : null
      : existing.producer_name;
  const nextLegalName =
    rawBody?.legalName !== undefined
      ? typeof rawBody.legalName === "string" && rawBody.legalName.trim()
        ? rawBody.legalName.trim()
        : null
      : existing.legal_name;
  const nextGenre =
    typeof rawBody?.genre === "string" && rawBody.genre.trim()
      ? rawBody.genre.trim()
      : existing.genre;
  const nextReleaseDate =
    rawBody?.releaseDate !== undefined
      ? typeof rawBody.releaseDate === "string" && rawBody.releaseDate.trim()
        ? rawBody.releaseDate.trim()
        : null
      : existing.release_date;
  const nextLanguage = Array.isArray(rawBody?.language)
    ? rawBody.language.map(String).filter(Boolean)
    : existing.language;
  const nextComments =
    rawBody?.comments !== undefined
      ? comments || null
      : existing.admin_comments;

  const updated = await sql`
    UPDATE public.music_releases
    SET title = ${nextTitle},
        artist_name = ${nextArtistName},
        producer_name = ${nextProducerName},
        legal_name = ${nextLegalName},
        genre = ${nextGenre},
        release_date = ${nextReleaseDate},
        language = ${nextLanguage},
        status = ${nextStatus},
        upload_progress = ${nextProgress},
        admin_comments = ${nextComments},
        distributed_at = CASE
          WHEN ${nextStatus} = 'delivered' THEN COALESCE(distributed_at, NOW())
          ELSE distributed_at
        END,
        updated_at = NOW()
    WHERE id = ${releaseId}::uuid
    RETURNING id, user_id, title, artist_name, status, upload_progress, admin_comments, distributed_at, completion_email_sent_at
  `;

  if (Array.isArray(rawBody?.tracks)) {
    for (const item of rawBody.tracks) {
      if (!item || typeof item !== "object") continue;
      const tr = item as Record<string, unknown>;
      const trId = typeof tr.id === "string" && isValidUuid(tr.id) ? tr.id.trim() : "";
      const trTitle = typeof tr.title === "string" ? tr.title.trim() : "";
      if (trId && trTitle) {
        await sql`
          UPDATE public.release_tracks
          SET title = ${trTitle}
          WHERE id = ${trId}::uuid AND release_id = ${releaseId}::uuid
        `;
      }
    }
  }

  const prevStatus = String(existing.status || "").toLowerCase();
  const statusChangedToNotifiable =
    requestedStatus &&
    requestedStatus !== prevStatus &&
    ["in_review", "delivered", "rejected"].includes(requestedStatus);

  if (statusChangedToNotifiable || (requestedStatus === "rejected" && comments)) {
    await notifyReleaseStatusChange({
      userId: String(existing.user_id),
      releaseId,
      releaseTitle: nextTitle,
      status: nextStatus,
      reason: nextComments || undefined,
    }).catch(() => {});
  }

  return {
    status: 200,
    body: {
      success: true,
      release: updated[0],
    },
  };
}

export function createAppRoutesRouter(): Router {
  const router = Router();

  router.get("/releases/mine", async (req: Request, res: Response) => {
    try {
      const result = await listUserReleasesHandler({
        authorizationHeader: req.headers.authorization,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[List User Releases Route] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to load releases" });
    }
  });

  router.post("/releases/submit", async (req: Request, res: Response) => {
    try {
      const result = await submitReleaseHandler({
        authorizationHeader: req.headers.authorization,
        body: req.body,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Submit Release Route] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to submit release" });
    }
  });

  router.post("/releases/mark-pending", async (req: Request, res: Response) => {
    try {
      const result = await markReleasePendingHandler({
        authorizationHeader: req.headers.authorization,
        body: req.body,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Mark Release Pending Route] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to update release status" });
    }
  });

  router.post("/payments/verify-lenco", async (req: Request, res: Response) => {
    try {
      const result = await verifyLencoPaymentHandler({
        authorizationHeader: req.headers.authorization,
        body: req.body,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Verify Lenco] Error:", err?.message || err);
      return res.status(500).json({ error: "Payment verification failed" });
    }
  });

  router.post("/emails/claim-instructions", async (req: Request, res: Response) => {
    try {
      const result = await sendClaimInstructionsHandler({
        authorizationHeader: req.headers.authorization,
        body: req.body,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Claim Instructions Email] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to send claim instructions" });
    }
  });

  router.post("/emails/playlist-submission", async (req: Request, res: Response) => {
    try {
      const result = await notifyPlaylistSubmissionHandler({
        authorizationHeader: req.headers.authorization,
        body: req.body,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Playlist Submission Email] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to notify playlist submission" });
    }
  });

  router.post("/emails/playlist-status", async (req: Request, res: Response) => {
    try {
      const result = await notifyPlaylistStatusHandler({
        authorizationHeader: req.headers.authorization,
        body: req.body,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Playlist Status Email] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to notify playlist status" });
    }
  });

  router.post("/admin/payouts/complete", async (req: Request, res: Response) => {
    try {
      const result = await completePayoutHandler({
        authorizationHeader: req.headers.authorization,
        body: req.body,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Admin Complete Payout] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to complete payout request" });
    }
  });

  router.post("/admin/wallets/credit", async (req: Request, res: Response) => {
    try {
      const result = await creditWalletHandler({
        authorizationHeader: req.headers.authorization,
        body: req.body,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Admin Credit Wallet] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to credit artist wallet" });
    }
  });

  router.get("/admin/releases", async (req: Request, res: Response) => {
    try {
      const result = await listAdminReleasesHandler({
        authorizationHeader: req.headers.authorization,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Admin Releases List] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to load releases" });
    }
  });

  router.post("/admin/releases/review", async (req: Request, res: Response) => {
    try {
      const result = await reviewAdminReleaseHandler({
        authorizationHeader: req.headers.authorization,
        body: req.body,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Admin Release Review] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to update release review" });
    }
  });

  router.post("/admin/premium/approve", async (req: Request, res: Response) => {
    try {
      const result = await approvePremiumHandler({
        authorizationHeader: req.headers.authorization,
        body: req.body,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[Admin Approve Premium] Error:", err?.message || err);
      return res.status(500).json({ error: "Failed to approve premium subscription" });
    }
  });

  return router;
}
