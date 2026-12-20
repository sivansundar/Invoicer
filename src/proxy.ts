import { clerkMiddleware } from "@clerk/nextjs/server";

// Keeps signed-out visitors off the pages. Data is guarded separately: every
// API route checks the session itself.
export default clerkMiddleware(async (auth, req) => {
  // /export is public so people from before accounts existed can still download
  // what their browser holds; it reads nothing from the server. /mcp checks its
  // own OAuth bearer token, and the .well-known metadata must be public for
  // MCP clients to find how to sign in.
  if (!/^\/(sign-in|sign-up|export|mcp|\.well-known)(\/|$)/.test(req.nextUrl.pathname)) await auth.protect();
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
