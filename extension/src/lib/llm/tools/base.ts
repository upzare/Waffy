import { tool } from "ai";
import { z } from "zod";

export const BASE_TOOLS = {
  getPageInfo: tool({
    description: "Read the active tab's URL, title and load status.",
    inputSchema: z.object({}),
  }),
  captureScreenshot: tool({
    description:
      "See the active tab's visible layout, images and controls.",
    inputSchema: z.object({}),
  }),
  getPageContent: tool({
    description:
      "Read this tab's main text, title and URL for summaries, quotes or questions.",
    inputSchema: z.object({}),
  }),
  webSearch: tool({
    description:
      "Find public URLs, titles and snippets without leaving this tab. Clear results can answer simple lookups.",
    inputSchema: z.object({
      query: z.string().describe("Short keywords with relevant names, dates or constraints. Omit private data."),
    }),
  }),
  webFetch: tool({
    description:
      "Read a public page as Markdown for details, quotes or verification.",
    inputSchema: z.object({
      url: z.string().describe("Exact HTTP(S) URL from the user or a source."),
    }),
  }),
};
