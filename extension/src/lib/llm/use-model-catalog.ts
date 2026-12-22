import { useEffect, useState } from "react";
import { loadModelsDevCatalog, loadWaffyCatalog, type CatalogState } from "./model-catalog";

export function useModelCatalog(enabled: boolean, load = loadModelsDevCatalog): CatalogState {
  const [state, setState] = useState<CatalogState>({ catalog: {}, status: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const update = () => {
      void load().then(
        (result) => {
          if (active) setState(result);
        },
        () => {
          if (active) setState({ catalog: {}, status: "unavailable" });
        }
      );
    };
    update();
    window.addEventListener("focus", update);
    return () => {
      active = false;
      window.removeEventListener("focus", update);
    };
  }, [enabled, load]);
  return enabled ? state : { catalog: {}, status: "ready" };
}

export function useModelCatalogs(enabled: { modelsDev: boolean; waffy: boolean }) {
  const modelsDev = useModelCatalog(enabled.modelsDev);
  const waffy = useModelCatalog(enabled.waffy, loadWaffyCatalog);
  return {
    catalog: { ...modelsDev.catalog, ...waffy.catalog },
    modelsDevStatus: modelsDev.status,
    waffyStatus: waffy.status,
  };
}

export type ModelCatalogState = ReturnType<typeof useModelCatalogs>;
