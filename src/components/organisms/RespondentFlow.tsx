"use client";

import { useState } from "react";

import { ConsentScreen, type ConsentScreenProps } from "./ConsentScreen";
import { ItemRunner, type ItemRunnerProps } from "./ItemRunner";

export type RespondentFlowProps = {
  /** Consent texts; the page builds them on the server. `onAgree` is set here. */
  consent: Omit<ConsentScreenProps, "onAgree">;
  /** Runner props; `submitAction` is the server action bound to the token. */
  runner: ItemRunnerProps;
};

/**
 * Consent screen first, then the item runner (Requirements 7.3, 7.7). The
 * runner mounts on agree, so its start time is the moment the first item is
 * shown (Requirement 8.7). Holds one boolean; every text arrives as a prop.
 */
export function RespondentFlow({ consent, runner }: RespondentFlowProps) {
  const [agreed, setAgreed] = useState(false);
  if (!agreed) {
    return <ConsentScreen {...consent} onAgree={() => setAgreed(true)} />;
  }
  return <ItemRunner {...runner} />;
}
