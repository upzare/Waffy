import { tool } from "ai";
import { z } from "zod";
import { BASE_TOOLS } from "./base";

const coordinate = z.number().min(0).max(1000);
const screenshotPoint = z.object({
  x: coordinate.describe("0 left, 1000 right"),
  y: coordinate.describe("0 top, 1000 bottom"),
});

const keyEnum = z.enum([
  "Enter",
  "Backspace",
  "Delete",
  "Tab",
  "Escape",
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
]);

export const T2_TOOLS = {
  fetchScreen: tool({
    description:
      "See the automation tab and its metadata to target controls or verify a change.",
    inputSchema: z.object({}),
  }),
  getPageContent: tool({
    description:
      "Read the automation tab's main text as Markdown in one call, including text below the fold.",
    inputSchema: z.object({}),
  }),
  click: tool({
    description: "Click a visible control. Newly opened tabs are selected automatically.",
    inputSchema: screenshotPoint,
  }),
  drag: tool({
    description:
      "Drag from first point to last. Add intermediate points for curves.",
    inputSchema: z.object({
      path: z
        .array(screenshotPoint)
        .min(2)
        .describe(
          "Ordered points from press to release."
        ),
    }),
  }),
  typeText: tool({
    description: "Click the field and type in one call. Existing text remains.",
    inputSchema: screenshotPoint.extend({
      text: z.string().describe("Literal text. Each newline presses Enter."),
    }),
  }),
  clearValue: tool({
    description: "Focus a field and remove its existing text.",
    inputSchema: screenshotPoint,
  }),
  keyPress: tool({
    description: "Send one key to the current focus, e.g. Enter to submit.",
    inputSchema: z.object({
      key: keyEnum.describe("One key."),
    }),
  }),
  getOption: tool({
    description: "List a native select field's option values.",
    inputSchema: screenshotPoint,
  }),
  setOption: tool({
    description: "Choose a native select option by value.",
    inputSchema: screenshotPoint.extend({
      value: z.string().describe("Exact option value from getOption."),
    }),
  }),
  scroll: tool({
    description: "Scroll the area at (x,y) by CSS pixels.",
    inputSchema: screenshotPoint.extend({
      xDistance: z.number().describe("Positive right, negative left, 0 for vertical only."),
      yDistance: z.number().describe("Positive down, negative up, 0 for horizontal only."),
    }),
  }),
  loadingState: tool({
    description: "Check loading only if the page appears unfinished.",
    inputSchema: z.object({}),
  }),
  goto: tool({
    description: "Navigate the automation tab to a URL.",
    inputSchema: z.object({
      url: z.string().describe("Full destination URL."),
    }),
  }),
  getOpenedTabs: tool({
    description: "Find open tabs by title or URL and get their IDs.",
    inputSchema: z.object({}),
  }),
  openTab: tool({
    description: "Open a URL in a new tab and select it.",
    inputSchema: z.object({
      url: z.string().describe("Full destination URL."),
    }),
  }),
  switchTab: tool({
    description: "Select an existing tab for automation.",
    inputSchema: z.object({
      tabId: z.number().describe("Tab ID from getOpenedTabs."),
    }),
  }),
  closeTab: tool({
    description: "Close the requested tab by ID.",
    inputSchema: z.object({
      tabId: z.number().describe("Tab ID from getOpenedTabs."),
    }),
  }),
  reload: tool({
    description: "Refresh a stuck tab only if losing unsaved changes is safe.",
    inputSchema: z.object({}),
  }),
  wait: tool({
    description: "Pause briefly for a pending UI update.",
    inputSchema: z.object({
      ms: z.number().nonnegative().describe("Milliseconds."),
    }),
  }),
  webSearch: tool({
    description:
      "Find public links or missing facts without changing tabs. Returns titles, URLs and snippets.",
    inputSchema: BASE_TOOLS.webSearch.inputSchema,
  }),
  webFetch: BASE_TOOLS.webFetch,
};

const taskStatusSchema = z.enum(["success", "failed", "suspended"]);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const reportStatus = tool({
  description: "Record the task outcome once after the final response text.",
  inputSchema: z.object({ status: taskStatusSchema }),
  contextSchema: z
    .object({
      onTaskStatus: z
        .custom<(status: TaskStatus) => void>((value) => typeof value === "function")
        .optional(),
    })
    .default({}),
  execute: ({ status }, { context, abortSignal }) => {
    abortSignal?.throwIfAborted();
    context.onTaskStatus?.(status);
    return { status };
  },
});
