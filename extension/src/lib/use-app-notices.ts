import { useEffect, useState } from "react";
import type { NoticeAction } from "@/components/notices";
import type { ComputerRecord } from "./computer/config";
import { useComputerConnection } from "./computer/hooks";
import { computerNotices } from "./computer/notices";
import { getBrowserAIStatus, type BrowserAIStatus } from "./llm/browser-ai";
import { modelNotices } from "./llm/model-notices";
import type { AppSettings } from "@/types";

export function useAppNotices(
  settings: AppSettings | undefined,
  { record, error }: { record?: ComputerRecord; error: string },
  links: { models?: NoticeAction; computer?: NoticeAction } = {}
) {
  const [browserAIStatus, setBrowserAIStatus] = useState<BrowserAIStatus>();
  const computer = useComputerConnection();

  useEffect(() => {
    let revision = 0;
    function refresh() {
      const request = ++revision;
      void getBrowserAIStatus().then(
        (status) => {
          if (request === revision) setBrowserAIStatus(status);
        },
        () => {
          if (request === revision) setBrowserAIStatus("unavailable");
        }
      );
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      revision++;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return {
    notices: [
      ...modelNotices(settings, browserAIStatus, { action: links.models }),
      ...computerNotices(computer.state, record, error, computer.error, links.computer),
    ],
    browserAIStatus,
    setBrowserAIStatus,
    computer,
  };
}
