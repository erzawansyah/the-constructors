"use client";

import { Check, Share2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export type ShareButtonProps = {
  /** `/s/{token}` path or full URL; a path is resolved against the current origin. */
  url: string;
  label: string;
  confirmText: string;
};

/**
 * Share_Scale_Control (Requirements 9.17–9.20): copies the full `/s/{token}`
 * URL to the clipboard and shows the confirmation text.
 */
export function ShareButton({ url, label, confirmText }: ShareButtonProps) {
  const [copied, setCopied] = useState(false);

  async function copyUrl() {
    const full = url.startsWith("/") ? `${window.location.origin}${url}` : url;
    await navigator.clipboard.writeText(full);
    setCopied(true);
  }

  return (
    <div data-slot="share-button" className="flex flex-col items-start gap-2">
      <Button type="button" variant="outline" onClick={copyUrl}>
        <Share2 aria-hidden="true" />
        {label}
      </Button>
      {copied ? (
        <p role="status" className="flex items-center gap-1 text-sm text-kept">
          <Check aria-hidden="true" className="size-4" />
          {confirmText}
        </p>
      ) : null}
    </div>
  );
}
