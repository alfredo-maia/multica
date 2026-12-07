import { useState } from "react";
import { defaultStorage } from "@multica/core/platform";

/** A choice remembered on this computer, "" for none. The key names the person and workspace. */
export function useSaved(key: string): [string, (value: string) => void] {
  const [state, setState] = useState(() => ({ key, value: defaultStorage.getItem(key) ?? "" }));
  if (state.key !== key) setState({ key, value: defaultStorage.getItem(key) ?? "" });
  return [
    state.value,
    (value) => {
      defaultStorage.setItem(key, value);
      setState({ key, value });
    },
  ];
}
