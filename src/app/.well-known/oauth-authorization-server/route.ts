import { authorizationServerMetadataHandler, metadataCorsHandler } from "@clerk/mcp-tools/next";

// For older MCP clients that look for the authorization server on this origin.
const handler = authorizationServerMetadataHandler();
const corsHandler = metadataCorsHandler();

export { handler as GET, corsHandler as OPTIONS };
