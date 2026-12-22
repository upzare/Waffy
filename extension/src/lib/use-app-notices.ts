import { useEffect, useState } from "react";
import { useAccount } from "./use-account";
import type { NoticeAction } from "@/components/notices";
import type { ComputerRecord } from "./computer/config";
import { useComputerConnection } from "./computer/hooks";
import { computerNotices } from "./computer/notices";
import { loadBrowserAIInfo, type BrowserAIInfo } from "./llm/browser-ai";
import { getStageConfig } from "./llm/model";
import { modelNotices } from "./llm/model-notices";
import { hasApiKey, PROVIDERS } from "./llm/providers";
import { useModelCatalogs } from "./llm/use-model-catalog";
import type { AppSettings, StageId } from "@/types";

export function useAppNotices(
  settings: AppSettings | undefined,
  { record, error }: { record?: ComputerRecord; error: string },
  options: {
    models?: NoticeAction;
    computer?: NoticeAction;
    stages?: readonly StageId[];
  } = {}
) {
  const [browserAI, setBrowserAI] = useState<BrowserAIInfo>();
  const computer = useComputerConnection();
  const account = useAccount();
  const apiKeys = settings?.apiKeys;
  const stageProviders =
    settings &&
    options.stages?.map((stage) => getStageConfig(settings.settings.models, stage).provider);
  const catalogState = useModelCatalogs({
    modelsDev:
      !!apiKeys &&
      PROVIDERS.some(
        ({ id }) => (!stageProviders || stageProviders.includes(id)) && hasApiKey(apiKeys, id)
      ),
    waffy: !!account && (!stageProviders || stageProviders.includes("waffy")),
  });
  const checkBrowserAI = !options.stages || stageProviders?.includes("browser-ai");

  useEffect(() => {
    if (!checkBrowserAI) return;
    let revision = 0;
    function refresh() {
      const request = ++revision;
      void loadBrowserAIInfo().then(
        (info) => {
          if (request === revision) setBrowserAI(info);
        },
        () => {
          if (request === revision) setBrowserAI({ status: "unavailable" });
        }
      );
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      revision++;
      window.removeEventListener("focus", refresh);
    };
  }, [checkBrowserAI]);

  return {
    notices: [
      ...modelNotices(settings, browserAI, {
        action: options.models,
        signedIn: account === undefined ? undefined : !!account,
        stages: options.stages,
        catalog: catalogState.catalog,
        modelsDevLoading: catalogState.modelsDevStatus === "loading",
        waffyLoading: catalogState.waffyStatus === "loading",
      }),
      ...computerNotices(computer.state, record, error, computer.error, options.computer),
    ],
    account,
    catalogState,
    browserAI,
    setBrowserAI,
    computer,
  };
}
