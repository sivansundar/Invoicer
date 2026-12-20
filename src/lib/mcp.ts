import type { McpAuthOptions } from "@clerk/mcp-tools/next";

const resourceUrl = process.env.MCP_RESOURCE_URL;
if (!resourceUrl) throw new Error("MCP_RESOURCE_URL is not set. See .env.example.");

/** Shared by the /mcp route and its protected-resource metadata route. */
export const mcpAuthOptions = {
  resourceUrl,
  requiredScopes: ["profile"],
  // Every request needs a token, even listing the tools.
  discoverable: false,
} satisfies McpAuthOptions;

