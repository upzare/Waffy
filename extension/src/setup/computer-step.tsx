import { useState } from "react";
import {
  stageComputerChange,
  validateComputer,
  type ComputerSettings,
  type ComputerSettingsChange,
} from "@/lib/computer/config";
import { connectComputer } from "@/lib/computer/connection";
import { useComputerLimits, useComputerRecord } from "@/lib/computer/hooks";
import { errorMessage } from "@/lib/errors";
import { ComputeFields, ComputerCard, NetworkFields } from "@/settings/components/computer-fields";
import { SetupStep, type StepNavigation } from "./layout";

export function useComputerSetup() {
  const { record, error: computerError } = useComputerRecord();
  const { limits, error: limitsError } = useComputerLimits();
  const [change, setChange] = useState<ComputerSettingsChange>();
  const computer = change?.draft ?? record?.settings;

  function update<K extends "compute" | "network">(key: K, patch: Partial<ComputerSettings[K]>) {
    if (!record) return;
    setChange((current) => stageComputerChange(record.settings, current, key, patch));
  }

  function validate(): ComputerSettingsChange {
    if (!record || !computer || !limits) throw new Error("Computer settings are still loading.");
    return {
      original: change?.original ?? record.settings,
      draft: validateComputer(computer, limits),
    };
  }

  return {
    computer,
    limits,
    computerError,
    limitsError,
    update,
    validate,
    ready: !!(record && computer && limits),
  };
}

interface ComputerStepProps {
  navigation: StepNavigation;
  setup: ReturnType<typeof useComputerSetup>;
  modelReady: boolean;
}

export function ComputerStep({ navigation, setup, modelReady }: ComputerStepProps) {
  const { computer, limits, computerError, limitsError } = setup;
  const [error, setError] = useState("");

  const changeComputer: typeof setup.update = (key, patch) => {
    setError("");
    setup.update(key, patch);
  };

  function continueSetup() {
    try {
      setup.validate();
      navigation.onNext();
    } catch (error) {
      setError(errorMessage(error, "Could not validate the computer settings."));
    }
  }

  return (
    <SetupStep
      navigation={{ ...navigation, onNext: continueSetup }}
      title="Configure Waffy's Computer"
      body="Choose its virtual CPUs, memory, and network settings."
      canContinue={setup.ready && modelReady}
      error={error}
    >
      <div className="mt-8">
        {computer ? (
          <>
            <ComputerCard title="Compute">
              <ComputeFields
                value={computer.compute}
                limits={limits}
                advanced={false}
                change={(patch) => changeComputer("compute", patch)}
              />
            </ComputerCard>
            <ComputerCard title="Connectivity">
              <NetworkFields
                value={computer.network}
                change={(patch) => changeComputer("network", patch)}
              />
            </ComputerCard>
          </>
        ) : (
          !computerError && (
            <p role="status" className="text-sm text-white/55">
              Loading computer settings…
            </p>
          )
        )}
        {computerError && (
          <p role="alert" className="text-sm text-red">
            {computerError}
          </p>
        )}
        {limitsError && (
          <p role="alert" className="text-sm text-red">
            {limitsError}
          </p>
        )}
      </div>
    </SetupStep>
  );
}

export async function startComputer() {
  const connection = await connectComputer(() => {});
  try {
    await connection.request({ type: "power", action: "start" });
  } finally {
    connection.close();
  }
}
