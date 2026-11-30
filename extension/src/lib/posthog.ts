import { PostHog } from "posthog-js/dist/module.no-external";
import Browser from "webextension-polyfill";
import { getAppSettings, POSTHOG_DISTINCT_ID_KEY } from "./client";
import { LanguageModelUsage } from "ai";

const TOKEN = import.meta.env.POSTHOG_PROJECT_TOKEN;
const HOST = import.meta.env.POSTHOG_HOST;

const validate = async () => {
  const analytics = (await getAppSettings()).settings.analytics;
  return analytics && TOKEN ? true : false;
}

export const posthog = new PostHog();

let started = false;

export const initAnalytics = async () => {
  if (started) return;
  if (await validate()) {
    started = true;
    posthog.init(TOKEN!, {
      api_host: HOST,
      disable_external_dependency_loading: true,
      persistence: "localStorage",
      autocapture: false,
      loaded: (client) => {
        const distinctId = client.get_distinct_id();
        if (!distinctId) return;
        void Browser.storage.local
          .set({ [POSTHOG_DISTINCT_ID_KEY]: distinctId })
          .catch((error) => console.error("Could not save the PostHog distinct ID:", error));
      },
    });
  }
};

export const aiObservability = async (
  { modelId,
    provider,
    usage
  }: {
    modelId: string;
    provider: string;
    usage: LanguageModelUsage;
  }) => {
  if (!started) return;
  if (await validate()) {
    posthog.capture("$ai_generation", {
      "$ai_provider": provider,
      "$ai_model": modelId,
      "$ai_input_tokens": usage.inputTokens,
      "$ai_output_tokens": usage.outputTokens,
    })
  }
}