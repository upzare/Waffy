import { useEffect, useEffectEvent, useState } from "react";
import { errorMessage } from "@/lib/errors";
import {
  computerKey,
  computerLimits,
  loadComputer,
  type ComputerLimits,
  type ComputerRecord,
} from "./config";
import { connectComputer, type ComputerConnection } from "./connection";
import type { ComputerState, HostEvent } from "./protocol";

export function useComputerRecord() {
  const [record, setRecord] = useState<ComputerRecord>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let changed = false;
    const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (values, area) => {
      if (area !== "local" || !values[computerKey]?.newValue) return;
      changed = true;
      setRecord(values[computerKey].newValue as ComputerRecord);
      setError("");
    };
    chrome.storage.onChanged.addListener(listener);
    void loadComputer().then(
      (current) => {
        if (active && !changed) setRecord(current);
      },
      (error) => {
        if (active && !changed) setError(errorMessage(error));
      }
    );
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(listener);
    };
  }, []);
  return { record, error };
}

export function useComputerLimits() {
  const [limits, setLimits] = useState<ComputerLimits>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void computerLimits().then(
      (value) => {
        if (active) setLimits(value);
      },
      (error) => {
        if (active) setError(errorMessage(error));
      }
    );
    return () => {
      active = false;
    };
  }, []);
  return { limits, error };
}

export function useComputerConnection({
  enabled = true,
  onEvent,
}: {
  enabled?: boolean;
  onEvent?: (event: Exclude<HostEvent, { type: "reply" }>) => void;
} = {}) {
  const [connection, setConnection] = useState<ComputerConnection>();
  const [state, setState] = useState<ComputerState>();
  const [error, setError] = useState("");
  const receive = useEffectEvent((event: Exclude<HostEvent, { type: "reply" }>) => {
    if (event.type === "state") setState(event.state);
    onEvent?.(event);
  });
  useEffect(() => {
    setConnection(undefined);
    setState(undefined);
    setError("");
    if (!enabled) return;
    let active = true;
    let opened: ComputerConnection | undefined;
    void connectComputer(
      (message) => {
        if (active) receive(message);
      },
      () => {
        if (active) {
          setConnection(undefined);
          setState(undefined);
          setError("Connection to the computer closed. Reload this page to reconnect.");
        }
      }
    ).then(
      (client) => {
        if (!active) client.close();
        else {
          opened = client;
          setConnection(client);
        }
      },
      (error) => {
        if (active) setError(errorMessage(error));
      }
    );
    return () => {
      active = false;
      opened?.close();
    };
  }, [enabled]);
  return { connection, state, error };
}
