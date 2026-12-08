import { useEffect, useState } from "react";
import { loadModelCatalog, type CatalogState } from "./model-catalog";

export function useModelCatalog(enabled = true): CatalogState {
  const [state, setState] = useState<CatalogState>({ catalog: {}, status: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const update = () => {
      void loadModelCatalog().then(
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
  }, [enabled]);
  return state;
}
